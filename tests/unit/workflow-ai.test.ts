import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { semanticField, semanticOptions, phoneSuggestion } from '../fixtures/semantic-planning';
import { aiTarget, aiCatalog } from '../../src/shared/ai';
import { uiMessageSchema, contentMessageSchema } from '../../src/shared/protocol';
const f=vi.hoisted(()=>({remembered:null as any,vault:'fixture',locked:false,attempt:vi.fn(),usage:vi.fn()}));
vi.mock('../../src/background/storage',()=>({
 readRememberedAiSettings:vi.fn(async()=>structuredClone(f.remembered)),writeRememberedAiSettings:vi.fn(async(value:any)=>{f.remembered=structuredClone(value);}),
 vaultSessionId:()=>{if(f.locked)throw new Error('locked');return f.vault;},
 assertVaultSession:(id:string)=>{if(f.locked||id!==f.vault)throw new Error('locked');},
}));
vi.mock('../../src/background/coordinator',()=>({recordAiAttempt:f.attempt,recordAiUsage:f.usage,aiRunContext:vi.fn(),retryField:vi.fn(),getRun:vi.fn()}));
let ai:typeof import('../../src/background/ai'),settings:typeof import('../../src/background/workflow-settings');
let disk:Record<string,any>,temporary:Record<string,any>;
const config={enabled:true,remember:true,endpoint:'https://ai.fixture.test/v1/chat/completions',model:'fixture-model',apiKey:'fictional-workflow-private-key'};
const input={targets:[aiTarget(semanticField())],catalog:aiCatalog()};
function response(usage=true){return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({suggestions:[phoneSuggestion()]})},finish_reason:'stop'}],...(usage?{usage:{prompt_tokens:30,completion_tokens:4}}:{})}));}
async function grant(){const preview=await ai.prepareWorkflowConsent();return ai.grantWorkflowConsent(preview.previewId);}
beforeEach(async()=>{
 vi.resetModules();f.remembered=null;f.vault='fixture';f.locked=false;f.attempt.mockReset();f.usage.mockReset().mockResolvedValue(undefined);disk={};temporary={};
 vi.stubGlobal('__APPLYGO_WORKFLOW_PREVIEW__',true);
 vi.stubGlobal('chrome',{permissions:{contains:vi.fn(async()=>true)},storage:{
  local:{get:vi.fn(async(key:string)=>({[key]:disk[key]})),set:vi.fn(async(value:any)=>{Object.assign(disk,structuredClone(value));}),remove:vi.fn(async(key:string)=>{delete disk[key];})},
  session:{get:vi.fn(async(key:string)=>({[key]:temporary[key]})),set:vi.fn(async(value:any)=>{Object.assign(temporary,structuredClone(value));}),remove:vi.fn(async(key:string)=>{delete temporary[key];}),setAccessLevel:vi.fn(async()=>{})},
 }});
 vi.stubGlobal('fetch',vi.fn(async()=>response()));
 ai=await import('../../src/background/ai');settings=await import('../../src/background/workflow-settings');
});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('old/no-Key settings remain disabled; configuring and consent preview perform zero requests',async()=>{
 expect(await ai.getWorkflowProvider('run')).toBeNull();await ai.configureAi(config);
 expect(await ai.getWorkflowProvider('run')).toBeNull();expect(await ai.workflowAiStatus()).toMatchObject({active:false,reason:'no-consent'});
 await ai.prepareWorkflowConsent();expect(fetch).not.toHaveBeenCalled();
});
it('explicit grant enables metadata-only requests with usage and per-send guards; no facts or credentials in body',async()=>{
 await ai.configureAi(config);expect(await grant()).toMatchObject({active:true});
 const provider=(await ai.getWorkflowProvider('run-fixture'))!,beforeSend=vi.fn(async()=>{}),onUsage=vi.fn();
 expect(await provider.analyze(input,new AbortController().signal,{beforeSend,onUsage})).toMatchObject({suggestions:[phoneSuggestion()]});
 expect(beforeSend).toHaveBeenCalled();expect(f.attempt).toHaveBeenCalledWith('run-fixture');expect(onUsage).toHaveBeenCalledWith({inputTokens:30,outputTokens:4});
 const [url,options]=vi.mocked(fetch).mock.calls[0] as any;expect(url).toBe(config.endpoint);expect(options).toMatchObject({redirect:'error',credentials:'omit'});
 const body=options.body as string;expect(body).not.toContain(config.apiKey);expect(body).not.toContain(semanticOptions().profile.data.personal.phone!);
 expect(JSON.parse(JSON.parse(body).messages[1].content)).toEqual(input);
});
it('grant survives session restoration only when remembered; revoke removes it without deleting Key',async()=>{
 await ai.configureAi(config);await grant();temporary={};expect(await ai.getWorkflowProvider('new')).not.toBeNull();
 await ai.revokeWorkflowConsent();expect(await ai.workflowAiStatus()).toMatchObject({active:false});
 expect(await ai.aiStatus()).toMatchObject({enabled:true,hasKey:true});temporary={};vi.resetModules();ai=await import('../../src/background/ai');
 expect(await ai.getWorkflowProvider('restart')).toBeNull();expect(f.remembered).not.toHaveProperty('workflowConsent');
});
it('non-remembered consent disappears with the session',async()=>{
 await ai.configureAi({...config,remember:false});await grant();expect(await ai.getWorkflowProvider('one')).not.toBeNull();temporary={};
 expect(await ai.getWorkflowProvider('two')).toBeNull();expect(f.remembered).toBeNull();
});
it('changed model/config or raised limits requires new grant; lower limits remain covered',async()=>{
 await ai.configureAi(config);await settings.setWorkflowLimits({expectedRevision:0,limits:{maxRequests:3,batchSize:10,timeoutMs:5_000,totalMs:20_000}});await grant();
 await settings.setWorkflowLimits({expectedRevision:1,limits:{maxRequests:1,batchSize:5,timeoutMs:3_000,totalMs:10_000}});
 expect(await ai.workflowAiStatus()).toMatchObject({active:true});
 await settings.setWorkflowLimits({expectedRevision:2,limits:{maxRequests:4,batchSize:5,timeoutMs:3_000,totalMs:10_000}});
 expect(await ai.getWorkflowProvider('more')).toBeNull();expect(await ai.workflowAiStatus()).toMatchObject({reason:'changed'});
 await grant();await ai.configureAi({...config,model:'new-model'});expect(await ai.getWorkflowProvider('changed')).toBeNull();
});
it('a stale or expired consent preview cannot authorize a different saved limit',async()=>{
 await ai.configureAi(config);const preview=await ai.prepareWorkflowConsent();
 await settings.setWorkflowLimits({expectedRevision:0,limits:{maxRequests:2,batchSize:5,timeoutMs:3_000,totalMs:9_000}});
 await expect(ai.grantWorkflowConsent(preview.previewId)).rejects.toThrow();expect(await ai.getWorkflowProvider('one')).toBeNull();
 vi.useFakeTimers();const next=await ai.prepareWorkflowConsent();vi.advanceTimersByTime(300_001);await expect(ai.grantWorkflowConsent(next.previewId)).rejects.toThrow();
});
it('revocation aborts the in-flight request and forbids subsequent use of captured capability',async()=>{
 await ai.configureAi(config);await grant();const provider=(await ai.getWorkflowProvider('one'))!;let signal:AbortSignal|undefined;
 vi.mocked(fetch).mockImplementation(async(_url,options)=>{signal=options?.signal as AbortSignal;return new Promise((_resolve,reject)=>signal!.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError'))));});
 const task=provider.analyze(input,new AbortController().signal).catch(e=>e);await vi.waitFor(()=>expect(fetch).toHaveBeenCalledTimes(1));
 await ai.revokeWorkflowConsent();expect(signal?.aborted).toBe(true);expect(await task).toMatchObject({code:'AI_CANCELLED'});
 await expect(provider.analyze(input,new AbortController().signal)).rejects.toThrow();expect(fetch).toHaveBeenCalledTimes(1);
});
it('removing host permission or changing protected session prevents dispatch',async()=>{
 await ai.configureAi(config);await grant();const provider=(await ai.getWorkflowProvider('one'))!;
 (chrome.permissions.contains as ReturnType<typeof vi.fn>).mockResolvedValue(false);await expect(provider.analyze(input,new AbortController().signal)).rejects.toThrow();expect(fetch).not.toHaveBeenCalled();
 f.vault='rotated';await expect(provider.analyze(input,new AbortController().signal)).rejects.toThrow('locked');
});
it('HTTP errors do not retry and missing usage remains unknown',async()=>{
 await ai.configureAi(config);await grant();const provider=(await ai.getWorkflowProvider('one'))!;
 vi.mocked(fetch).mockResolvedValueOnce(new Response('{}',{status:429}));await expect(provider.analyze(input,new AbortController().signal)).rejects.toThrow('429');expect(fetch).toHaveBeenCalledTimes(1);
 vi.mocked(fetch).mockResolvedValueOnce(response(false));const usage=vi.fn();await provider.analyze(input,new AbortController().signal,{beforeSend:async()=>{},onUsage:usage});
 expect(usage).toHaveBeenCalledWith({inputTokens:null,outputTokens:null});
});
it('consent cannot be forged by content messages or by adding limits to the grant payload',()=>{
 const payload={previewId:crypto.randomUUID(),accepted:true};const message={type:'AI_WORKFLOW_CONSENT_GRANT',payload};
 expect(uiMessageSchema.safeParse(message).success).toBe(true);expect(contentMessageSchema.safeParse(message).success).toBe(false);
 expect(uiMessageSchema.safeParse({...message,payload:{...payload,limits:{maxRequests:100}}}).success).toBe(false);
 expect(uiMessageSchema.safeParse({...message,payload:{...payload,accepted:false}}).success).toBe(false);
});

it('closed production release gate refuses stored consent and cannot be bypassed by UI messages',async()=>{
 await ai.configureAi(config);await grant();vi.stubGlobal('__APPLYGO_WORKFLOW_PREVIEW__',false);
 expect(await ai.getWorkflowProvider('closed')).toBeNull();expect(await ai.workflowAiStatus()).toMatchObject({active:false,previewAvailable:false,reason:'not-released'});
 await expect(ai.prepareWorkflowConsent()).rejects.toThrow('未开放');expect(fetch).not.toHaveBeenCalled();
});
