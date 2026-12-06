import { readRememberedAiSettings, writeRememberedAiSettings } from '../../src/background/storage';
import { AI_PROVIDERS, aiProviderParameters, inferAiProvider } from '../../src/shared/ai-providers';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { profileFileImportSchema } from '../../src/shared/schemas';
import { fieldDescriptorSchema, scanResultSchema } from '../../src/shared/protocol';
import { synchronizeStandardPolicies } from '../../src/shared/profile-draft';
import { eligibleAiFields, aiTarget, parseAiEndpoint, validateAiResult } from '../../src/shared/ai';
import { prepareExtraAi, analyzeExtraAi, aiHttpError, aiStatus, configureAi, clearAiSession, forgetAi, prepareAi, analyzeAi, applyAi, cancelAi } from '../../src/background/ai';
import { saveVerifiedSemantic, cachedPlanRun, clearSemanticCache } from '../../src/background/semantic-cache';
import { planRun } from '../../src/background/planner';
import { aiRunContext, recordAiAttempt, recordAiUsage, retryField } from '../../src/background/coordinator';
import type { ProfileFile, FieldResult } from '../../src/shared/types';
vi.mock('../../src/background/storage',()=>({readRememberedAiSettings:vi.fn(),writeRememberedAiSettings:vi.fn()}));
vi.mock('../../src/background/coordinator',()=>({aiRunContext:vi.fn(),recordAiAttempt:vi.fn(),recordAiUsage:vi.fn(),retryField:vi.fn()}));
const endpoint='https://ai.fixture.test/v1/chat/completions',apiKey='fictional-ai-key-never-export';
const field=fieldDescriptorSchema.parse({fieldId:'field-0',section:'personal',sectionInstanceId:'sec-personal',recordInstanceId:null,label:'联系手机',normalizedLabel:'联系手机',nameHint:null,placeholderHint:null,controlKind:'text',required:false,disabled:false,readOnly:false,visible:true,empty:true,maxLength:null,options:[],semanticFingerprint:'f-phone',datePart:null,datePrecision:null,datePresentValue:null,degreeHint:null,recordIdentityHint:null,unsupportedReason:null,sensitive:false,observation:{labelCandidates:['联系手机'],headingCandidates:['基础信息'],owner:'applicant'}});
const scan=scanResultSchema.parse({origin:'https://jobs.fixture.test',routeKey:'/apply',pageTitle:'fixture',descriptors:[field],recordInstances:[],addActions:[],adapterBindings:[],orderFallbackSections:[],jobCandidate:null,adapterId:'generic',adapterVersion:1,truncated:false,truncationReason:null,formFingerprint:'form-fixture'});
const profile=profileFileImportSchema.parse(JSON.parse(readFileSync(new URL('../../fixtures/profile.demo.json',import.meta.url),'utf8'))) as ProfileFile;
synchronizeStandardPolicies(profile.data);for(const policy of profile.data.fieldAuthorizations)policy.confirmedAt=profile.createdAt;
const pending:FieldResult={fieldId:'field-0',section:'personal',label:field.label,source:null,outcome:'pending',reasonCode:'NO_MATCH',elapsedMs:0};
let disk:Record<string,unknown>,sessionDisk:Record<string,unknown>,ctx:Awaited<ReturnType<typeof aiRunContext>>;
const suggestion=(patch:Record<string,unknown>={})=>({targetId:'field-0',status:'suggested',source:{section:'personal',field:'phone'},pageGroupId:null,explanation:'标签描述为申请人联系电话',...patch});
function response(items:unknown[]=[suggestion()],usage:unknown={prompt_tokens:777,completion_tokens:88}){return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({suggestions:items})},finish_reason:'stop'}],...(usage?{usage}:{})}),{status:200});}
async function configure(){return configureAi({enabled:true,endpoint,model:'fixture-model',apiKey});}
beforeEach(async()=>{
 disk={};sessionDisk={};let remembered:unknown=null;vi.mocked(readRememberedAiSettings).mockImplementation(async()=>structuredClone(remembered));vi.mocked(writeRememberedAiSettings).mockImplementation(async value=>{remembered=structuredClone(value);});
 const store=(data:Record<string,unknown>)=>({get:vi.fn(async(key:string|null)=>key?{[key]:data[key]}:structuredClone(data)),set:vi.fn(async(values:Record<string,unknown>)=>{Object.assign(data,structuredClone(values));}),remove:vi.fn(async(keys:string|string[])=>{for(const key of Array.isArray(keys)?keys:[keys])delete data[key];}),setAccessLevel:vi.fn(async()=>{})});
 vi.stubGlobal('chrome',{storage:{local:store(disk),session:store(sessionDisk)},permissions:{contains:vi.fn(async()=>true)}});
 vi.stubGlobal('fetch',vi.fn(async()=>response()));
 ctx={scan:structuredClone(scan),profile:structuredClone(profile),report:{id:'run-fixture',profileVersionId:profile.profileVersionId,applicationId:null,origin:scan.origin,routeKey:scan.routeKey,phase:'planned',startedAt:profile.createdAt,finishedAt:profile.createdAt,modelCalls:0,fields:[structuredClone(pending)]},userRecordBindings:new Map(),stamp:'stamp-initial'};
 vi.mocked(aiRunContext).mockImplementation(async()=>ctx);vi.mocked(recordAiAttempt).mockResolvedValue(undefined);vi.mocked(recordAiUsage).mockResolvedValue(undefined);
 vi.mocked(retryField).mockResolvedValue({verified:true,outcome:{fieldId:'field-0',outcome:'filled',reasonCode:'FILLED_VERIFIED',message:'',elapsedMs:1},descriptor:{label:field.label,section:field.section,controlKind:field.controlKind,fingerprint:field.semanticFingerprint}});
 await clearAiSession();await clearSemanticCache();vi.clearAllMocks();
});
afterEach(async()=>{await clearAiSession();vi.unstubAllGlobals();vi.useRealTimers();});

it('endpoint contract rejects credentials, queries, HTTP, ports and guessed base paths',()=>{
 expect(parseAiEndpoint(endpoint).permission).toBe('https://ai.fixture.test/*');
 for(const value of ['http://ai.fixture.test/v1/chat/completions','https://u:p@ai.fixture.test/v1/chat/completions',endpoint+'?key=secret',endpoint+'#fragment','https://ai.fixture.test:8443/v1/chat/completions','https://ai.fixture.test/v1','https://*/v1/chat/completions','https://*.fixture.test/v1/chat/completions'])expect(()=>parseAiEndpoint(value)).toThrow();
});
it('AI is off by default, has no network calls or disk credentials',async()=>{
 expect(await aiStatus()).toMatchObject({enabled:false,hasKey:false,attempts:0});await expect(prepareAi('run-fixture')).rejects.toThrow(/设置|启用/);expect(fetch).not.toHaveBeenCalled();expect(JSON.stringify(disk)).not.toContain(apiKey);
});
it('requires the selected origin permission; saving only uses trusted session storage',async()=>{
 vi.mocked(chrome.permissions.contains).mockImplementationOnce(()=>Promise.resolve(false) as never);await expect(configure()).rejects.toThrow(/授权/);expect(sessionDisk).toEqual({});
 await configure();expect(chrome.storage.session.setAccessLevel).toHaveBeenCalledWith({accessLevel:'TRUSTED_CONTEXTS'});expect(fetch).not.toHaveBeenCalled();expect(JSON.stringify(await aiStatus())).not.toContain(apiKey);expect(JSON.stringify(disk)).not.toContain(apiKey);
});
it('previews exact metadata-only request and does not call the model before acceptance',async()=>{
 await configure();const preview=await prepareAi('run-fixture'),text=JSON.stringify(preview);
 expect(text).not.toContain(apiKey);expect(text).not.toContain(profile.data.personal.phone!);expect(text).not.toContain(profile.data.personal.fullName);expect(text).not.toContain('profileVersionId');expect(preview.included).toBe(1);expect(fetch).not.toHaveBeenCalled();
 const batch=await analyzeAi(preview.previewId);expect(batch.usage).toEqual({inputTokens:777,outputTokens:88});expect(recordAiAttempt).toHaveBeenCalledTimes(1);expect(fetch).toHaveBeenCalledTimes(1);expect(fetch).toHaveBeenCalledWith(endpoint,expect.objectContaining({redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',body:JSON.stringify(preview.request)}));
 expect(retryField).not.toHaveBeenCalled();await expect(analyzeAi(preview.previewId)).rejects.toThrow(/失效/);expect(fetch).toHaveBeenCalledTimes(1);
});
it('endpoint/key changes invalidate old previews; clear removes credentials',async()=>{
 await configure();const preview=await prepareAi('run-fixture');await configureAi({enabled:true,endpoint:'https://other.fixture.test/v1/chat/completions',model:'fixture-model',apiKey:'replacement-fixture-key'});await expect(analyzeAi(preview.previewId)).rejects.toThrow(/失效/);expect(fetch).not.toHaveBeenCalled();await clearAiSession();expect(JSON.stringify(sessionDisk)).not.toContain('replacement-fixture-key');
});
it('does not spend tokens on readonly, unsupported, nonempty, missing or unreviewed fields',()=>{
 for(const patch of [{readOnly:true},{disabled:true},{visible:false},{empty:false},{sensitive:true},{controlKind:'unsupported' as const}])expect(eligibleAiFields([{...field,...patch}],[pending])).toEqual([]);
 expect(eligibleAiFields([field],[{...pending,reasonCode:'SOURCE_MISSING'}])).toEqual([]);expect(eligibleAiFields([field],[{...pending,reasonCode:'REQUIRES_USER_ACTION',authorizationReason:'UNCONFIRMED'}])).toEqual([]);
});
it('untrusted output cannot inject unknown targets, IDs, sources, actions or group membership',()=>{
 const targets=[aiTarget(field)];
 for(const item of [suggestion({targetId:'unknown'}),suggestion({source:{section:'personal',field:'inventedField'}}),suggestion({source:{section:'personal',field:'phone',recordId:'forged'}}),suggestion({pageGroupId:'foreign'}),suggestion({action:'submit'})])expect(()=>validateAiResult({suggestions:[item]},targets)).toThrow();
 expect(()=>validateAiResult({suggestions:[suggestion(),suggestion()]},targets)).toThrow();expect(validateAiResult({suggestions:[]},targets)[0]?.status).toBe('no_match');
});
it('third-party/unknown contacts are rejected locally even if the model recommends applicant phone',()=>{
 for(const owner of ['third-party','unknown'] as const){const target=aiTarget({...field,section:'unknown',observation:{...field.observation!,owner}});expect(validateAiResult({suggestions:[suggestion()]},[target])[0]).toMatchObject({status:'ambiguous',source:null});}
});
it('HTTP failures never expose provider bodies/keys and never auto-retry',async()=>{
 await configure();vi.mocked(fetch).mockResolvedValueOnce(new Response(apiKey,{status:401}));const preview=await prepareAi('run-fixture');await expect(analyzeAi(preview.previewId)).rejects.toThrow(/HTTP 401/);expect(fetch).toHaveBeenCalledTimes(1);expect(await aiStatus()).toMatchObject({attempts:1});expect(recordAiAttempt).toHaveBeenCalledTimes(1);expect(retryField).not.toHaveBeenCalled();
});
it('missing usage remains unknown; oversize and invalid model replies are rejected',async()=>{
 await configure();vi.mocked(fetch).mockResolvedValueOnce(response([suggestion()],null));let preview=await prepareAi('run-fixture');expect((await analyzeAi(preview.previewId)).usage).toEqual({inputTokens:null,outputTokens:null});
 vi.mocked(fetch).mockResolvedValueOnce(new Response('x'.repeat(65537)));preview=await prepareAi('run-fixture');await expect(analyzeAi(preview.previewId)).rejects.toThrow(/过长/);
 vi.mocked(fetch).mockResolvedValueOnce(response([suggestion({targetId:'not-target'})]));preview=await prepareAi('run-fixture');await expect(analyzeAi(preview.previewId)).rejects.toThrow(/非法/);expect(retryField).not.toHaveBeenCalled();
});
it('stale run before dispatch prevents calls; stale results are discarded after dispatch',async()=>{
 await configure();let preview=await prepareAi('run-fixture');ctx.stamp='changed';await expect(analyzeAi(preview.previewId)).rejects.toThrow(/改变/);expect(fetch).not.toHaveBeenCalled();
 preview=await prepareAi('run-fixture');vi.mocked(fetch).mockImplementationOnce(async()=>{ctx.stamp='changed-again';return response();});await expect(analyzeAi(preview.previewId)).rejects.toThrow(/丢弃/);expect(retryField).not.toHaveBeenCalled();
});
it('one in-flight request, cancellation, no silent retry or guarantee of zero cost',async()=>{
 await configure();const first=await prepareAi('run-fixture'),second=await prepareAi('run-fixture');
 vi.mocked(fetch).mockImplementationOnce(async(_url,init)=>new Promise((_resolve,reject)=>{init?.signal?.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')),{once:true});}));
 const pendingRequest=analyzeAi(first.previewId).catch(error=>error);await vi.waitFor(()=>expect(fetch).toHaveBeenCalledTimes(1));await expect(analyzeAi(second.previewId)).rejects.toThrow(/进行中/);cancelAi();expect((await pendingRequest).message).toContain('可能仍会计费');expect(fetch).toHaveBeenCalledTimes(1);
});
it('applying a suggestion uses existing retry authorization; caches only after verified success',async()=>{
 await configure();let preview=await prepareAi('run-fixture');let batch=await analyzeAi(preview.previewId);
 vi.mocked(retryField).mockResolvedValueOnce({verified:false,outcome:{fieldId:'field-0',outcome:'pending',reasonCode:'REQUIRES_USER_ACTION',message:'unreviewed',elapsedMs:0},descriptor:{label:field.label,section:field.section,controlKind:field.controlKind,fingerprint:field.semanticFingerprint}});
 expect((await applyAi({batchId:batch.id,targetId:'field-0',remember:true})).cached).toBe(false);expect(await aiStatus()).toMatchObject({cacheEntries:0});
 preview=await prepareAi('run-fixture');batch=await analyzeAi(preview.previewId);expect((await applyAi({batchId:batch.id,targetId:'field-0',remember:true})).cached).toBe(true);
 expect(retryField).toHaveBeenLastCalledWith({runId:'run-fixture',fieldId:'field-0',source:{section:'personal',field:'phone'},overwriteExisting:false});
 const text=JSON.stringify(disk);expect(text).not.toContain(profile.data.personal.phone!);expect(text).not.toContain(profile.profileVersionId);expect(text).not.toContain(apiKey);await expect(applyAi({batchId:batch.id,targetId:'field-0',remember:true})).rejects.toThrow(/已经处理/);
});
it('verified structural plans replay without inference and fail closed on structure/owner changes',async()=>{
 const options={scan:structuredClone(scan),profile:structuredClone(profile),rules:[]};expect(planRun(options).actions).toHaveLength(0);expect(await saveVerifiedSemantic(options.scan,'field-0',{section:'personal',field:'phone'})).toBe(true);
 const replay=await cachedPlanRun(options);expect(replay.actions[0]?.source).toEqual({section:'personal',field:'phone'});expect(replay.actions[0]?.value).toBe(profile.data.personal.phone);expect(fetch).not.toHaveBeenCalled();
 options.scan.descriptors[0]!.empty=false;expect((await cachedPlanRun(options)).actions[0]?.source.field).toBe('phone');
 options.scan.descriptors[0]!.observation!.headingCandidates=['资料证明人'];options.scan.descriptors[0]!.observation!.owner='third-party';expect((await cachedPlanRun(options)).actions).toEqual([]);
});
it('duplicate field shapes are never cached, and repeated sources do not store record IDs or choose first',async()=>{
 const duplicated=structuredClone(scan);duplicated.descriptors.push({...duplicated.descriptors[0]!,fieldId:'field-duplicate'});expect(await saveVerifiedSemantic(duplicated,'field-0',{section:'personal',field:'phone'})).toBe(false);
 const repeated=structuredClone(scan);Object.assign(repeated.descriptors[0]!,{section:'education',label:'院校全称',normalizedLabel:'院校全称',semanticFingerprint:'edu-fixture',observation:{labelCandidates:['院校全称'],headingCandidates:['教育经历'],owner:'unknown'}});
 expect(await saveVerifiedSemantic(repeated,'field-0',{section:'education',field:'school',recordId:profile.data.education[0]!.id})).toBe(true);expect(JSON.stringify(disk)).not.toContain(profile.data.education[0]!.id);
 const result=await cachedPlanRun({scan:repeated,profile,rules:[]});expect(result.actions).toEqual([]);expect(result.results[0]?.reasonCode).toBe('AMBIGUOUS_RECORD');
});

it('timeouts are counted, abort once, and never imply zero billing',async()=>{
 await configure();const preview=await prepareAi('run-fixture');vi.useFakeTimers();
 vi.mocked(fetch).mockImplementationOnce(async(_url,init)=>new Promise((_resolve,reject)=>{init?.signal?.addEventListener('abort',()=>reject(new DOMException('abort','AbortError')),{once:true});}));
 const request=analyzeAi(preview.previewId).catch(error=>error);await vi.advanceTimersByTimeAsync(0);expect(fetch).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(20001);const error=await request;expect(error.code).toBe('AI_TIMEOUT');expect(error.message).toContain('可能仍会计费');expect(fetch).toHaveBeenCalledTimes(1);
});
it('a changed page after a verified write reports the actual success but never caches stale structure',async()=>{
 await configure();const preview=await prepareAi('run-fixture'),batch=await analyzeAi(preview.previewId);
 vi.mocked(aiRunContext).mockResolvedValueOnce(ctx).mockRejectedValueOnce(new Error('structure changed'));
 expect(await applyAi({batchId:batch.id,targetId:'field-0',remember:true})).toMatchObject({verified:true,cached:false,needsRescan:true});expect(await aiStatus()).toMatchObject({cacheEntries:0});
});
it('clearing credentials invalidates a late response, including a transport that ignores abort',async()=>{
 await configure();const preview=await prepareAi('run-fixture');let resolve!:(value:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise<Response>(done=>{resolve=done;}));
 const request=analyzeAi(preview.previewId).catch(error=>error);await vi.waitFor(()=>expect(fetch).toHaveBeenCalledTimes(1));await clearAiSession();resolve(response());expect((await request).code).toBe('AI_CANCELLED');expect(await aiStatus()).toMatchObject({enabled:false,hasKey:false});expect(retryField).not.toHaveBeenCalled();
});
it('truncated scans are never analyzed/cached; cached mappings still obey current fact authorization',async()=>{
 await configure();ctx.scan.truncated=true;await expect(prepareAi('run-fixture')).rejects.toThrow(/截断/);expect(fetch).not.toHaveBeenCalled();expect(await saveVerifiedSemantic(ctx.scan,'field-0',{section:'personal',field:'phone'})).toBe(false);
 const clean=structuredClone(scan);await saveVerifiedSemantic(clean,'field-0',{section:'personal',field:'phone'});const unreviewed=structuredClone(profile);unreviewed.data.fieldAuthorizations.find(policy=>policy.source.section==='personal'&&policy.source.field==='phone')!.confirmedAt=null;
 const blocked=await cachedPlanRun({scan:clean,profile:unreviewed,rules:[]});expect(blocked.actions).toEqual([]);expect(blocked.results[0]?.authorizationReason).toBe('UNCONFIRMED');
});

it.each(AI_PROVIDERS.filter(item=>item.id!=='custom'))('official $id preset previews and sends the exact provider-compatible JSON request',async preset=>{
 await configureAi({enabled:true,endpoint:preset.endpoint,model:preset.model,apiKey});
 const preview=await prepareAi('run-fixture');
 expect(inferAiProvider(preset.endpoint)).toBe(preset.id);
 expect(preview.request).toMatchObject({model:preset.model,response_format:{type:'json_object'},...aiProviderParameters(preset.endpoint,preset.model)});
 await analyzeAi(preview.previewId);
 expect(fetch).toHaveBeenCalledTimes(1);
 expect(fetch).toHaveBeenCalledWith(preset.endpoint,expect.objectContaining({body:JSON.stringify(preview.request)}));
});
it('regional Qwen endpoint is recognized without leaking provider parameters to other hosts or models',()=>{
 expect(aiProviderParameters('https://llm-test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions','qwen-plus')).toEqual({enable_thinking:false});
 for(const address of ['https://dashscope.aliyuncs.com.evil.test/chat/completions','https://api.deepseek.com.evil.test/chat/completions',endpoint])expect(aiProviderParameters(address,'qwen-plus')).toEqual({});
 expect(aiProviderParameters(AI_PROVIDERS[1].endpoint,'custom-model')).toEqual({});
 expect(aiProviderParameters(AI_PROVIDERS[2].endpoint,'deepseek-chat')).toEqual({});
});

it('opt-in remembers credentials across session loss; locking clears only memory, explicit close forgets them',async()=>{
 await configureAi({enabled:true,remember:true,endpoint,model:'fixture-model',apiKey});
 expect(await aiStatus()).toMatchObject({enabled:true,remembered:true,hasKey:true});
 await clearAiSession();sessionDisk={};
 expect(await aiStatus()).toMatchObject({enabled:true,remembered:true,hasKey:true,attempts:0});
 expect(JSON.stringify(await aiStatus())).not.toContain(apiKey);
 await forgetAi();expect(await aiStatus()).toMatchObject({enabled:false,remembered:false,hasKey:false});
 expect(fetch).not.toHaveBeenCalled();
});
it('switching from remembered to session-only removes old saved credentials',async()=>{
 await configureAi({enabled:true,remember:true,endpoint,model:'fixture-model',apiKey});
 await configure();await clearAiSession();
 expect(await aiStatus()).toMatchObject({enabled:false,remembered:false,hasKey:false});
});

it('connection check is explicit, metadata-only, one request and verifies JSON output',async()=>{
 await configure();const preview=await prepareExtraAi('connection');
 expect(fetch).not.toHaveBeenCalled();expect(JSON.stringify(preview)).not.toContain(apiKey);expect(JSON.stringify(preview)).not.toContain(profile.data.personal.fullName);
 vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({choices:[{message:{content:'{"ok":true}'},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5}})));
 expect(await analyzeExtraAi(preview.previewId)).toEqual({kind:'connection',usage:{inputTokens:10,outputTokens:5}});
 expect(fetch).toHaveBeenCalledTimes(1);expect(recordAiAttempt).not.toHaveBeenCalled();
 await expect(analyzeExtraAi(preview.previewId)).rejects.toThrow(/失效/);
});
it('401 authentication and 402 balance errors are distinct, with no provider body or key leakage',async()=>{
 await configure();expect(aiHttpError(401)).toContain('密钥认证失败');expect(aiHttpError(402)).toContain('余额不足');
 const preview=await prepareExtraAi('connection');vi.mocked(fetch).mockResolvedValueOnce(new Response(apiKey,{status:401}));
 await expect(analyzeExtraAi(preview.previewId)).rejects.toThrow(/401.*密钥认证失败/);expect(fetch).toHaveBeenCalledTimes(1);
});
it('resume preparation previews source only on demand, validates evidence, and makes no profile mutations',async()=>{
 await configure();const text='姓名：虚构导入用户\n手机号：00000000000';const preview=await prepareExtraAi('resume',text);
 expect(JSON.stringify(preview.request)).toContain('虚构导入用户');expect(JSON.stringify(preview)).not.toContain(apiKey);expect(fetch).not.toHaveBeenCalled();
 vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({entries:[{section:'personal',record:null,field:'fullName',value:'虚构导入用户',quote:'姓名：虚构导入用户'}]})},finish_reason:'stop'}]})));
 expect(await analyzeExtraAi(preview.previewId)).toMatchObject({kind:'resume',entries:[{value:'虚构导入用户'}]});expect(retryField).not.toHaveBeenCalled();expect(recordAiAttempt).not.toHaveBeenCalled();
});
it('extra previews expire and configuration changes invalidate them; no retries or oversized source uploads',async()=>{
 await configure();const preview=await prepareExtraAi('resume','姓名：测试');await configure();await expect(analyzeExtraAi(preview.previewId)).rejects.toThrow(/失效/);
 await expect(prepareExtraAi('resume','字'.repeat(20001))).rejects.toThrow(/2万/);
 await expect(prepareExtraAi('resume','字'.repeat(20000))).rejects.toThrow(/64KiB/);
 const expiring=await prepareExtraAi('connection');vi.useFakeTimers();vi.advanceTimersByTime(300001);await expect(analyzeExtraAi(expiring.previewId)).rejects.toThrow(/失效/);expect(fetch).not.toHaveBeenCalled();
});
