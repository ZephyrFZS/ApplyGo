import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { planRun } from '../../src/background/planner';
import { planWithSemantic } from '../../src/background/semantic-planning';
import { semanticField, semanticOptions, phoneSuggestion } from '../fixtures/semantic-planning';
const limits={maxRequests:3,batchSize:25 as const,timeoutMs:20_000 as const,totalMs:60_000};
function setup(count=76) {
  const options=semanticOptions(Array.from({length:count},(_,i)=>semanticField({fieldId:`field-${i}`,semanticFingerprint:`fp-${i}`})));
  const analyze=vi.fn(async (input:any)=>({suggestions:input.targets.map((t:any)=>phoneSuggestion({targetId:t.targetId}))}));
  return {options,baseline:planRun(options),provider:{kind:'simulation' as const,analyze},
    signal:new AbortController().signal,assertCurrent:vi.fn(async(_stage:string)=>{}),simulationLimits:limits,
    decide:()=> 'admit' as const};
}
beforeEach(()=>{
  vi.stubGlobal('chrome',{storage:{local:{get:vi.fn(async()=>({})),set:vi.fn()}}});
  vi.stubGlobal('fetch',vi.fn(()=>{throw new Error('No remote request permitted');}));
});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('partitions disjoint targets, stops at the explicit cap and merges once into the same plan',async()=>{
  const x=setup();const r=await planWithSemantic(x);
  expect(x.provider.analyze).toHaveBeenCalledTimes(3);expect(r.plan.actions).toHaveLength(75);
  const ids=x.provider.analyze.mock.calls.flatMap(([value])=>value.targets.map((t:any)=>t.targetId));
  expect(new Set(ids).size).toBe(75);expect(r.analysis).toMatchObject({simulationCalls:3,omittedTargets:1,simulationUsage:{requests:3,unknownUsageRequests:3,stopReason:'request-limit'}});
  expect(fetch).not.toHaveBeenCalled();expect(chrome.storage.local.set).not.toHaveBeenCalled();
});
it('a later failure keeps earlier validated candidates and never retries or starts the third batch',async()=>{
  const x=setup();x.provider.analyze.mockRejectedValueOnce(new Error('first fail'));
  const first=await planWithSemantic(x);expect(first.plan).toBe(x.baseline);expect(first.analysis.simulationCalls).toBe(1);
  const y=setup();y.provider.analyze.mockImplementationOnce(async input=>({suggestions:input.targets.map((t:any)=>phoneSuggestion({targetId:t.targetId}))})).mockRejectedValueOnce(new Error('second fail'));
  const r=await planWithSemantic(y);expect(r.plan.actions).toHaveLength(25);expect(y.provider.analyze).toHaveBeenCalledTimes(2);
  expect(r.analysis).toMatchObject({status:'failed',failureReason:'provider-error',omittedTargets:26,simulationUsage:{requests:2,unknownUsageRequests:2,stopReason:'failed'}});
});
it('a response cannot refer to a target belonging to another batch',async()=>{
  const x=setup();x.provider.analyze.mockResolvedValueOnce({suggestions:[phoneSuggestion({targetId:'field-30'})]});
  const r=await planWithSemantic(x);expect(r.plan).toBe(x.baseline);expect(r.analysis.failureReason).toBe('invalid-output');expect(x.provider.analyze).toHaveBeenCalledTimes(1);
});
it('stale state between batches discards the entire preparation, including earlier candidates',async()=>{
  const x=setup();let checks=0;
  x.assertCurrent.mockImplementation(async stage=>{if(stage==='preflight'&&++checks===2)throw new Error('stale');});
  await expect(planWithSemantic(x)).rejects.toThrow('stale');expect(x.provider.analyze).toHaveBeenCalledTimes(1);
});
it('cancellation in batch two aborts its signal and cannot start a third batch',async()=>{
  const x=setup();const controller=new AbortController();let received:AbortSignal|undefined;
  x.provider.analyze.mockImplementationOnce(async input=>({suggestions:input.targets.map((t:any)=>phoneSuggestion({targetId:t.targetId}))}))
    .mockImplementationOnce(async(_input:any,signal?:AbortSignal)=>{received=signal;return new Promise<never>(()=>{});});
  const task=planWithSemantic({...x,signal:controller.signal}).catch(e=>e);
  await vi.waitFor(()=>expect(x.provider.analyze).toHaveBeenCalledTimes(2));controller.abort();
  expect((await task).message).toBe('SEMANTIC_CANCELLED');expect(received?.aborted).toBe(true);expect(x.provider.analyze).toHaveBeenCalledTimes(2);
});
it('the total deadline shortens a later batch and retains valid earlier suggestions',async()=>{
  vi.useFakeTimers();const x=setup();x.simulationLimits={...limits,totalMs:20_000};
  x.provider.analyze.mockImplementation(async input=>new Promise(resolve=>setTimeout(()=>resolve({suggestions:input.targets.map((t:any)=>phoneSuggestion({targetId:t.targetId}))}),12_000)));
  const task=planWithSemantic(x);await vi.advanceTimersByTimeAsync(20_001);const r=await task;
  expect(r.plan.actions).toHaveLength(25);expect(r.analysis).toMatchObject({failureReason:'timeout',simulationCalls:2,simulationUsage:{stopReason:'deadline'}});
  await vi.advanceTimersByTimeAsync(20_000);expect(x.provider.analyze).toHaveBeenCalledTimes(2);
});
it('review policy never grants automatic writes even when multiple batches are valid',async()=>{
  const x=setup(51);const r=await planWithSemantic({...x,decide:undefined});
  expect(r.plan).toBe(x.baseline);expect(r.plan.actions).toHaveLength(0);expect(r.analysis.items).toHaveLength(51);
  expect(r.analysis.items.every(i=>i.disposition==='review')).toBe(true);expect(r.analysis.omittedTargets).toBe(0);
});
it('custom batch size/request cap drive real splitting rather than the old fixed 25/3 values',async()=>{
  const x=setup(18);const r=await planWithSemantic({...x,simulationLimits:{maxRequests:4,batchSize:4,timeoutMs:3_000,totalMs:9_000}});
  expect(x.provider.analyze.mock.calls.map(([input])=>input.targets.length)).toEqual([4,4,4,4]);
  expect(r.plan.actions).toHaveLength(16);expect(r.analysis).toMatchObject({simulationCalls:4,omittedTargets:2,simulationUsage:{stopReason:'request-limit'}});
});
it('a shorter configurable per-batch timeout aborts before the task deadline',async()=>{
  vi.useFakeTimers();const x=setup();x.provider.analyze.mockImplementation(async()=>new Promise<never>(()=>{}));
  const task=planWithSemantic({...x,simulationLimits:{maxRequests:4,batchSize:4,timeoutMs:2_000,totalMs:9_000}});
  await vi.advanceTimersByTimeAsync(2_001);const r=await task;
  expect(r.analysis).toMatchObject({failureReason:'timeout',simulationCalls:1,simulationUsage:{stopReason:'failed'}});
});
