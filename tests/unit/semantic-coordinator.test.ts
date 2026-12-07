import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createEmptyState } from '../../src/background/migrations';
import { semanticOptions, semanticField, phoneSuggestion } from '../fixtures/semantic-planning';
import type { SemanticProvider } from '../../src/background/semantic-provider';
const f=vi.hoisted(()=>({state:null as any,scan:null as any,active:[] as any[],provider:null as SemanticProvider|null,
 admit:false,locked:false,dispatched:[] as any[],url:'http://127.0.0.1:4173/semantic.html'}));
vi.mock('../../src/background/semantic-provider',()=>({workflowSemanticProvider:()=>f.provider}));
vi.mock('../../src/shared/semantic-decision',()=>({decideSemanticSource:()=>f.admit?'admit':'review'}));
vi.mock('../../src/background/storage',()=>({
 getState:async()=>structuredClone(f.state),getUnreadable:()=>null,
 vaultSessionId:()=>{if(f.locked)throw new Error('locked');return 'fixture-vault';},
 assertVaultSession:()=>{if(f.locked)throw new Error('locked');},
 mutate:async(_opts:any,work:any)=>{const next=work({state:structuredClone(f.state)});f.state=next.state;return next.data;},
 getActiveRuns:async()=>structuredClone(f.active),setActiveRuns:async(value:any[])=>{f.active=value;},
 upsertActiveRun:async(meta:any)=>{f.active=[...f.active.filter(r=>r.runId!==meta.runId),meta];},
 removeActiveRun:async(id:string)=>{f.active=f.active.filter(r=>r.runId!==id);},
}));
let coordinator:typeof import('../../src/background/coordinator');
beforeEach(async()=>{
 vi.resetModules();f.active=[];f.dispatched=[];f.admit=false;f.locked=false;f.provider=null;f.url='http://127.0.0.1:4173/semantic.html';
 const options=semanticOptions([semanticField(),semanticField({fieldId:'name',label:'姓名',normalizedLabel:'姓名',semanticFingerprint:'name'})]);
 f.scan=options.scan;f.state={...createEmptyState(),profiles:[options.profile],activeProfileVersionId:options.profile.profileVersionId};
 vi.stubGlobal('fetch',vi.fn(()=>{throw new Error('No remote model in M2');}));
 vi.stubGlobal('chrome',{
  scripting:{executeScript:vi.fn(async()=>[{documentId:'fixture-document'}])},
  storage:{local:{get:vi.fn(async()=>({})),set:vi.fn(async()=>{})}},
  tabs:{get:vi.fn(async()=>({id:44,url:f.url,active:true})),update:vi.fn(async()=>({})),sendMessage:vi.fn(async(_tab:number,message:any)=>{
   if(message.type==='SCAN_PAGE')return {ok:true,data:structuredClone(f.scan)};
   if(message.type==='ADD_RECORDS')return {ok:true,data:{scan:structuredClone(f.scan),notes:[]}};
   if(message.type==='EXECUTE_PLAN'){f.dispatched.push(message.payload);return {ok:true,data:{started:true}};}
   return {ok:true,data:{cancelled:true}};
  })},
 });
 coordinator=await import('../../src/background/coordinator');
});
afterEach(async()=>{await coordinator?.lockAllRuns();vi.unstubAllGlobals();});
const start=()=>coordinator.prepareRun({targetTabId:44,profileVersionId:f.state.activeProfileVersionId,applicationId:null,mode:'fill'});
function simulate(){const analyze=vi.fn(async()=>({suggestions:[phoneSuggestion()]}));f.provider={kind:'simulation',analyze};return analyze;}
it('production-null provider retains the local plan and zero model requests',async()=>{
 const run=await start();await vi.waitFor(()=>expect(f.dispatched).toHaveLength(1));
 expect(f.dispatched[0].actions.map((a:any)=>a.source.field)).toEqual(['fullName']);
 expect((await coordinator.getRun(run.runId)).report.modelCalls).toBe(0);expect(fetch).not.toHaveBeenCalled();
});
it('the very first plan includes a fixture-admitted semantic source, without an AI_APPLY or retry pass',async()=>{
 const analyze=simulate();f.admit=true;const run=await start();await vi.waitFor(()=>expect(f.dispatched).toHaveLength(1));
 expect(f.dispatched[0]).toMatchObject({runId:run.runId});
 expect(f.dispatched[0].actions.map((a:any)=>a.source.field)).toEqual(['phone','fullName']);
 expect(f.dispatched[0].actions[0].value).toBe(f.state.profiles[0].data.personal.phone);
 expect(analyze).toHaveBeenCalledTimes(1);expect((await coordinator.getRun(run.runId)).semanticAnalysis?.simulationCalls).toBe(1);
 expect(fetch).not.toHaveBeenCalled();expect(chrome.storage.local.set).not.toHaveBeenCalled();
});
it('a zero-action local baseline is not completed before semantic analysis can contribute',async()=>{
 f.scan.descriptors=f.scan.descriptors.filter((d:any)=>d.fieldId==='phone');simulate();f.admit=true;
 const run=await start();expect(run.phase).toBe('scanning');await vi.waitFor(()=>expect(f.dispatched).toHaveLength(1));expect(f.dispatched[0].actions[0].source.field).toBe('phone');
});
it('unvalidated suggestions remain pending and do not expand the first execution',async()=>{
 simulate();const run=await start();await vi.waitFor(()=>expect(f.dispatched).toHaveLength(1));
 const snapshot=await coordinator.getRun(run.runId);expect(snapshot.semanticAnalysis?.items[0]?.disposition).toBe('review');
 expect(f.dispatched[0].actions.map((a:any)=>a.source.field)).toEqual(['fullName']);
 expect(snapshot.report.fields.find(field=>field.fieldId==='phone')?.outcome).toBe('pending');
});
it.each(['page','record','profile'] as const)('analysis invalidated by %s change cannot dispatch',async kind=>{
 let release:(value:any)=>void=()=>{};const analyze=vi.fn(async()=>new Promise(resolve=>{release=resolve;}));f.provider={kind:'simulation',analyze};f.admit=true;
 const run=await start();await vi.waitFor(()=>expect(analyze).toHaveBeenCalledTimes(1));
 if(kind==='page')f.url+='?different-job=1';
 if(kind==='record')f.scan.descriptors[0].recordInstanceId='different-record';
 if(kind==='profile')f.state.revision++;
 release({suggestions:[phoneSuggestion()]});await vi.waitFor(async()=>expect((await coordinator.getRun(run.runId)).report.phase).toBe('interrupted'));
 expect(f.dispatched).toHaveLength(0);expect(f.active).toHaveLength(0);
});
it('cancellation aborts preparation and late provider output cannot trigger local fallback or writes',async()=>{
 let release:(value:any)=>void=()=>{};let signal:AbortSignal|undefined;
 const analyze=vi.fn(async(_input:any,received:AbortSignal)=>{signal=received;return new Promise(resolve=>{release=resolve;});});f.provider={kind:'simulation',analyze};f.admit=true;
 const run=await start();await vi.waitFor(()=>expect(analyze).toHaveBeenCalledTimes(1));await coordinator.cancelRun(run.runId);
 expect(signal?.aborted).toBe(true);release({suggestions:[phoneSuggestion()]});await Promise.resolve();await Promise.resolve();
 expect((await coordinator.getRun(run.runId)).report.phase).toBe('cancelled');expect(f.dispatched).toHaveLength(0);
});
it('a failed simulation falls back to the existing local plan, without a second attempt',async()=>{
 const analyze=simulate();analyze.mockRejectedValue(new Error('fixture provider failed'));const run=await start();await vi.waitFor(()=>expect(f.dispatched).toHaveLength(1));
 expect(f.dispatched[0].actions.map((a:any)=>a.source.field)).toEqual(['fullName']);expect(analyze).toHaveBeenCalledTimes(1);
 expect((await coordinator.getRun(run.runId)).semanticAnalysis?.status).toBe('failed');
});
it('read-only scan never obtains or runs a semantic capability',async()=>{
 const analyze=simulate();const run=await coordinator.prepareRun({targetTabId:44,profileVersionId:f.state.activeProfileVersionId,applicationId:null,mode:'scan'});
 expect(run.phase).toBe('planned');expect(analyze).not.toHaveBeenCalled();expect(f.dispatched).toHaveLength(0);
});
it('a simulation task snapshots saved limits and uses them for the whole analysis',async()=>{
 f.scan=semanticOptions(Array.from({length:18},(_,i)=>semanticField({fieldId:`field-${i}`,semanticFingerprint:`fp-${i}`}))).scan;
 const saved={version:1,revision:1,limits:{maxRequests:4,batchSize:4,timeoutMs:3_000,totalMs:9_000}};
 vi.mocked(chrome.storage.local.get).mockImplementation(async()=>({'applygo.ai.workflow-limits.v1':saved}) as any);
 const analyze=vi.fn(async(input:any)=>{
  // Editing saved preferences during the task must not enlarge its current budget.
  saved.limits.maxRequests=10;
  return {suggestions:input.targets.map((t:any)=>phoneSuggestion({targetId:t.targetId}))};
 });
 f.provider={kind:'simulation',analyze};const run=await start();
 await vi.waitFor(async()=>expect((await coordinator.getRun(run.runId)).report.phase).toBe('completed'));
 expect(analyze).toHaveBeenCalledTimes(4);
 expect((await coordinator.getRun(run.runId)).semanticAnalysis).toMatchObject({simulationCalls:4,omittedTargets:2});
 expect(fetch).not.toHaveBeenCalled();expect(f.dispatched).toHaveLength(0);
});
