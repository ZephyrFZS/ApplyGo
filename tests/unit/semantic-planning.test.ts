import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { planRun } from '../../src/background/planner';
import { planWithSemantic } from '../../src/background/semantic-planning';
import { cachedPlanRun, saveVerifiedSemantic } from '../../src/background/semantic-cache';
import { LocalWorkflow } from '../../src/background/workflow';
import { semanticBinding, semanticField, semanticOptions, phoneSuggestion } from '../fixtures/semantic-planning';

let disk: Record<string,unknown>;
beforeEach(()=>{
 disk={};vi.stubGlobal('chrome',{storage:{local:{get:vi.fn(async(key:string)=>({[key]:disk[key]})),set:vi.fn(async(data:Record<string,unknown>)=>{Object.assign(disk,data);})}}});
 vi.stubGlobal('fetch',vi.fn(()=>{throw new Error('No network allowed');}));
});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
function input(options=semanticOptions()) {
 return {options,baseline:planRun(options),signal:new AbortController().signal,assertCurrent:vi.fn(async()=>{}),
  provider:{kind:'simulation' as const,analyze:vi.fn(async()=>({suggestions:[phoneSuggestion()]}))}};
}
it('disabled provider preserves the exact local plan and performs no analysis or guards',async()=>{
 const x=input();const result=await planWithSemantic({...x,provider:null});expect(result.plan).toBe(x.baseline);expect(result.analysis.simulationCalls).toBe(0);expect(x.assertCurrent).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();
});
it('no candidates and truncated scans never call a provider',async()=>{
 for(const x of [input(semanticOptions([semanticField({label:'手机号',normalizedLabel:'手机号'})])),input()]){
  if(x.options.scan.descriptors[0]?.label!=='手机号')x.options.scan.truncated=true;
  const r=await planWithSemantic(x);expect(r.plan).toBe(x.baseline);expect(x.provider.analyze).not.toHaveBeenCalled();
 }
});
it('default policy leaves valid suggestions for review, without filling or automatic memory',async()=>{
 const x=input();const r=await planWithSemantic(x);expect(r.plan).toBe(x.baseline);expect(r.analysis.items[0]?.disposition).toBe('review');expect(r.plan.actions).toHaveLength(0);expect(chrome.storage.local.set).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();
});
it('a fixture-only admission policy generates real-source values through Planner, with null rule score',async()=>{
 const x=input();const r=await planWithSemantic({...x,decide:()=> 'admit'});
 expect(r.plan.actions[0]).toMatchObject({source:{section:'personal',field:'phone'},value:x.options.profile.data.personal.phone,overwrite:false});
 expect(r.plan.matchEvidence.phone).toMatchObject({kind:'matched',score:null,reasons:['ai-semantic']});
 expect(chrome.storage.local.set).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();
});
it('metadata-only provider input does not contain a resume, values, keys or execution options',async()=>{
 const x=input();await planWithSemantic(x);const payload=JSON.stringify(x.provider.analyze.mock.calls);
 expect(payload).toContain('targets');expect(payload).toContain('catalog');expect(payload).not.toContain(x.options.profile.data.personal.fullName);
 expect(payload).not.toContain(x.options.profile.data.personal.phone!);expect(payload).not.toMatch(/profileVersionId|apiKey|overwrite|confirmationFieldIds/);
});
it.each([
 phoneSuggestion({targetId:'foreign'}),phoneSuggestion({source:{section:'personal',field:'phone',recordId:'invented'}}),
 phoneSuggestion({source:{section:'personal',field:'identityNumber'}}),phoneSuggestion({action:'submit'}),
 phoneSuggestion({pageGroupId:'another-record'}),
])('invalid target/source/group/action falls back to the local plan',async item=>{
 const x=input();x.provider.analyze.mockResolvedValue({suggestions:[item]} as any);
 const r=await planWithSemantic({...x,decide:()=> 'admit'});expect(r.analysis.status).toBe('failed');expect(r.plan).toBe(x.baseline);expect(x.provider.analyze).toHaveBeenCalledTimes(1);
});
it('provider mutations cannot expand the trusted target set; missing output remains unresolved',async()=>{
 const x=input();x.provider.analyze=vi.fn(async (context:any)=>{context.targets[0].targetId='forged';return {suggestions:[phoneSuggestion({targetId:'forged'})]};}) as any;
 expect((await planWithSemantic({...x,decide:()=> 'admit'})).analysis.status).toBe('failed');
 const y=input();y.provider.analyze.mockResolvedValue({suggestions:[]});const r=await planWithSemantic(y);expect(r.analysis.items).toEqual([{fieldId:'phone',source:null,disposition:'unresolved'}]);
});
it('simulation is single-call capped at 25 targets; omitted targets are counted, not silently retried',async()=>{
 const fields=Array.from({length:26},(_,i)=>semanticField({fieldId:`phone-${i}`,semanticFingerprint:`phone-${i}`}));
 const x=input(semanticOptions(fields));x.provider.analyze.mockResolvedValue({suggestions:[]});const r=await planWithSemantic(x);
 expect((x.provider.analyze.mock.calls[0] as any)[0].targets).toHaveLength(25);expect(r.analysis.omittedTargets).toBe(1);expect(x.provider.analyze).toHaveBeenCalledTimes(1);
});
it('provider rejection preserves ready local actions, without retries',async()=>{
 const options=semanticOptions([semanticField(),semanticField({fieldId:'name',label:'姓名',normalizedLabel:'姓名',semanticFingerprint:'name'})]);
 const x=input(options);x.provider.analyze.mockRejectedValue(new Error('fixture error'));
 const r=await planWithSemantic(x);expect(r.plan).toBe(x.baseline);expect(r.plan.actions[0]?.source.field).toBe('fullName');expect(x.provider.analyze).toHaveBeenCalledTimes(1);
});
it('timeout aborts the provider signal and ignores late output without retry',async()=>{
 vi.useFakeTimers();const x=input();let received:AbortSignal|undefined;
 x.provider.analyze=vi.fn(async (_context:any,signal:AbortSignal)=>{received=signal;return new Promise<never>(()=>{});}) as any;
 const task=planWithSemantic({...x,decide:()=> 'admit'});await vi.advanceTimersByTimeAsync(20_001);const r=await task;
 expect(received?.aborted).toBe(true);expect(r.plan).toBe(x.baseline);expect(r.analysis.failureReason).toBe('timeout');expect(x.provider.analyze).toHaveBeenCalledTimes(1);
});
it('stop aborts an uncooperative provider; cancellation cannot fall through to local dispatch',async()=>{
 const flow=new LocalWorkflow();const x=input();let release:(value:any)=>void=()=>{};
 x.provider.analyze=vi.fn(async()=>new Promise(resolve=>{release=resolve;})) as any;
 const task=planWithSemantic({...x,signal:flow.signal,assertCurrent:async()=>{if(flow.ended)throw new Error('stopped');}}).catch(e=>e);
 await vi.waitFor(()=>expect(x.provider.analyze).toHaveBeenCalledTimes(1));flow.stop();expect((await task).message).toBe('stopped');release({suggestions:[phoneSuggestion()]});expect(flow.cancelled).toBe(true);
});
it('stale post-analysis guard rejects the result instead of applying or retrying it',async()=>{
 const x=input();x.assertCurrent.mockImplementation(async(stage?:any)=>{if(stage==='result')throw new Error('stale');});
 await expect(planWithSemantic({...x,decide:()=> 'admit'})).rejects.toThrow('stale');expect(chrome.storage.local.set).not.toHaveBeenCalled();
});
it.each(['unconfirmed','manual','confirm','domain','missing'] as const)('semantic sources do not bypass %s source authorization',async kind=>{
 const x=input();const policy=x.options.profile.data.fieldAuthorizations.find(p=>p.source.section==='personal'&&p.source.field==='phone')!;
 if(kind==='unconfirmed')policy.confirmedAt=null;if(kind==='manual'||kind==='confirm')policy.fillPolicy=kind;if(kind==='domain')policy.applicableDomains=['elsewhere.test'];if(kind==='missing')x.options.profile.data.personal.phone=null;
 const r=await planWithSemantic({...x,decide:()=> 'admit'});expect(r.plan.actions).toHaveLength(0);expect(r.plan.results[0]?.reasonCode).toBe(kind==='missing'?'SOURCE_MISSING':'REQUIRES_USER_ACTION');
});
it('record selection stays deterministic; a model cannot choose one of ambiguous education records',async()=>{
 const f=semanticField({fieldId:'phone',section:'education',label:'课程方向',normalizedLabel:'课程方向',recordInstanceId:'education-a'});const x=input(semanticOptions([f]));
 for(const r of x.options.profile.data.education)r.primary=false;
 x.options.scan.recordInstances=[{section:'education',sectionInstanceId:'education',recordInstanceId:'education-a',degreeHint:null,identityHint:null,order:0}];
 x.baseline=planRun(x.options);x.provider.analyze.mockResolvedValue({suggestions:[phoneSuggestion({source:{section:'education',field:'major'},pageGroupId:'education-a'})]});
 const r=await planWithSemantic({...x,decide:()=> 'admit'});expect(r.plan.actions).toHaveLength(0);expect(r.plan.results[0]?.reasonCode).toBe('AMBIGUOUS_RECORD');
 x.options.userRecordBindings=new Map([['education-a',x.options.profile.data.education[1]!.id]]);
 const next=await planWithSemantic({...x,decide:()=> 'admit'});expect(next.plan.actions[0]?.source.recordId).toBe(x.options.profile.data.education[1]!.id);expect(next.plan.actions[0]?.value).toBe(x.options.profile.data.education[1]!.major);
});
it('stale bindings and nonempty/third-party controls cannot use the internal semantic channel',()=>{
 for(const patch of [{empty:false},{recordInstanceId:'other'},{semanticFingerprint:'changed'},{normalizedLabel:'证明人联系电话'}]){
  const field=semanticField();const options=semanticOptions([{...field,...patch}]);options.semanticBindings=new Map([[field.fieldId,semanticBinding(field)]]);expect(planRun(options).actions).toHaveLength(0);
 }
 const options=semanticOptions();options.semanticBindings=new Map([['phone',{...semanticBinding(options.scan.descriptors[0]!),source:{section:'personal',field:'phone',recordId:'injected'}} as any]]);expect(planRun(options).actions).toHaveLength(0);
});
it('reliable aliases, manual sources and newly available cache entries win over semantic proposals',async()=>{
 const f=semanticField({label:'姓名',normalizedLabel:'姓名'});const options=semanticOptions([f]);options.semanticBindings=new Map([['phone',semanticBinding(f)]]);expect(planRun(options).actions[0]?.source.field).toBe('fullName');
 const unknown=semanticOptions();unknown.manualBindings=new Map([['phone',{section:'personal',field:'fullName'}]]);unknown.semanticBindings=new Map([['phone',semanticBinding(unknown.scan.descriptors[0]!)] ]);expect(planRun(unknown).actions[0]?.source.field).toBe('fullName');
 const cached=semanticOptions();await saveVerifiedSemantic(cached.scan,'phone',{section:'personal',field:'fullName'});cached.semanticBindings=new Map([['phone',semanticBinding(cached.scan.descriptors[0]!)] ]);const result=await cachedPlanRun(cached);expect(result.actions[0]?.source.field).toBe('fullName');expect(result.matchEvidence.phone?.kind==='matched'&&result.matchEvidence.phone.reasons).not.toContain('ai-semantic');
});

it('remote provider kinds are rejected before analysis while M3 is unavailable',async()=>{
 const x=input();const r=await planWithSemantic({...x,provider:{...x.provider,kind:'remote'} as any});
 expect(r.plan).toBe(x.baseline);expect(x.provider.analyze).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();
});
it('oversized metadata is rejected before dispatch, without silently truncating its meaning',async()=>{
 const fields=Array.from({length:25},(_,i)=>semanticField({fieldId:`large-${i}`,label:'长'.repeat(300),normalizedLabel:'长'.repeat(300),observation:{owner:'applicant',labelCandidates:Array(8).fill('字'.repeat(120)),headingCandidates:Array(6).fill('字'.repeat(120))}}));
 const x=input(semanticOptions(fields));const r=await planWithSemantic(x);expect(r.analysis.failureReason).toBe('input-size');expect(r.analysis.simulationCalls).toBe(0);expect(x.provider.analyze).not.toHaveBeenCalled();
});
it('web/UI request schemas do not expose internal proposals or a provider injection switch',async()=>{
 const {uiMessageSchema}=await import('../../src/shared/protocol');
 const base={type:'PREPARE_RUN',payload:{targetTabId:1,profileVersionId:'fixture-version',mode:'fill',applicationId:null}};
 expect(uiMessageSchema.safeParse({...base,payload:{...base.payload,semanticBindings:{phone:{source:{section:'personal',field:'phone'}}}}}).success).toBe(false);
 expect(uiMessageSchema.safeParse({type:'SET_SEMANTIC_PROVIDER',payload:{kind:'simulation'}}).success).toBe(false);
});
