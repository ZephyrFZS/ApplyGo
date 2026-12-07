import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_WORKFLOW_LIMITS, consentCoversLimits, workflowLimitsSchema } from '../../src/shared/ai-workflow';
import { uiMessageSchema, contentMessageSchema } from '../../src/shared/protocol';
const f=vi.hoisted(()=>({session:'fixture',locked:false}));
vi.mock('../../src/background/storage',()=>({
  vaultSessionId:()=>{if(f.locked)throw new Error('locked');return f.session;},
  assertVaultSession:(id:string)=>{if(f.locked||f.session!==id)throw new Error('locked');},
}));
let disk:Record<string,unknown>;
let settings:typeof import('../../src/background/workflow-settings');
const limits={maxRequests:4,batchSize:7,timeoutMs:5_000,totalMs:30_000};
beforeEach(async()=>{
  vi.resetModules();disk={};f.session='fixture';f.locked=false;
  vi.stubGlobal('fetch',vi.fn(()=>{throw new Error('No request allowed');}));
  vi.stubGlobal('chrome',{storage:{local:{get:vi.fn(async(key:string)=>({[key]:structuredClone(disk[key])})),set:vi.fn(async(data:any)=>{Object.assign(disk,structuredClone(data));})}}});
  settings=await import('../../src/background/workflow-settings');
});
afterEach(()=>vi.unstubAllGlobals());
it('old installs receive conservative defaults without writing or requiring an API Key',async()=>{
  expect(await settings.getWorkflowLimits()).toEqual({revision:0,limits:DEFAULT_WORKFLOW_LIMITS,needsRepair:false});
  expect(chrome.storage.local.set).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();
});
it('custom values persist across module restart in one bounded preferences record',async()=>{
  expect(await settings.setWorkflowLimits({expectedRevision:0,limits})).toMatchObject({revision:1,limits});
  vi.resetModules();settings=await import('../../src/background/workflow-settings');
  expect((await settings.getWorkflowLimits()).limits).toEqual(limits);
  expect(Object.keys(disk)).toEqual(['applygo.ai.workflow-limits.v1']);
  expect(JSON.stringify(disk)).not.toMatch(/apiKey|endpoint|profile|consent|enabled/);expect(fetch).not.toHaveBeenCalled();
});
it('concurrent/stale saves cannot overwrite an accepted edit',async()=>{
  const results=await Promise.allSettled([settings.setWorkflowLimits({expectedRevision:0,limits}),settings.setWorkflowLimits({expectedRevision:0,limits:{...limits,batchSize:9}})]);
  expect(results.map(r=>r.status)).toEqual(['fulfilled','rejected']);expect((await settings.getWorkflowLimits()).limits).toEqual(limits);
});
it('a failed write preserves old limits and does not poison later saves',async()=>{
  await settings.setWorkflowLimits({expectedRevision:0,limits});
  vi.mocked(chrome.storage.local.set).mockRejectedValueOnce(new Error('quota'));
  await expect(settings.setWorkflowLimits({expectedRevision:1,limits:DEFAULT_WORKFLOW_LIMITS})).rejects.toThrow('quota');
  expect((await settings.getWorkflowLimits()).limits).toEqual(limits);
  expect(await settings.setWorkflowLimits({expectedRevision:1,limits:DEFAULT_WORKFLOW_LIMITS})).toMatchObject({revision:2});
});
it('corrupt settings expose repair state and never inherit excessive limits',async()=>{
  disk['applygo.ai.workflow-limits.v1']={version:1,revision:9,limits:{...limits,maxRequests:999}};
  expect(await settings.getWorkflowLimits()).toEqual({revision:0,limits:DEFAULT_WORKFLOW_LIMITS,needsRepair:true});
  await settings.setWorkflowLimits({expectedRevision:0,limits});expect((await settings.getWorkflowLimits()).needsRepair).toBe(false);
});
it('lock/session rotation blocks queued edits before storage writes',async()=>{
  const task=settings.setWorkflowLimits({expectedRevision:0,limits});f.session='new';
  await expect(task).rejects.toThrow('locked');expect(chrome.storage.local.set).not.toHaveBeenCalled();
  f.locked=true;await expect(settings.getWorkflowLimits()).rejects.toThrow('locked');
});
it.each([
  {maxRequests:0},{maxRequests:11},{batchSize:26},{batchSize:1.5},{timeoutMs:0},{timeoutMs:60_001},{totalMs:301_000},{totalMs:4_000},
])('rejects invalid or inconsistent limits %j',patch=>{
  expect(workflowLimitsSchema.safeParse({...limits,...patch}).success).toBe(false);
});
it('only the strict UI configuration message accepts limits, without enable/consent or model injection',()=>{
  const message={type:'AI_WORKFLOW_LIMITS_SET',payload:{expectedRevision:0,limits}};
  expect(uiMessageSchema.safeParse(message).success).toBe(true);expect(contentMessageSchema.safeParse(message).success).toBe(false);
  expect(uiMessageSchema.safeParse({...message,payload:{...message.payload,enabled:true}}).success).toBe(false);
  expect(uiMessageSchema.safeParse({...message,payload:{...message.payload,limits:{...limits,apiKey:'no'}}}).success).toBe(false);
});
it('unchanged or reduced budgets are covered; raising any dimension or changing config invalidates coverage',()=>{
  const grant={version:1,purpose:'form-field-semantics',dataScope:'field-metadata-catalog-v1',id:crypto.randomUUID(),configId:'fixture',acceptedAt:new Date().toISOString(),limits};
  expect(consentCoversLimits(grant,'fixture',limits)).toBe(true);
  expect(consentCoversLimits(grant,'fixture',{...limits,maxRequests:1,batchSize:1,timeoutMs:1_000,totalMs:1_000})).toBe(true);
  for(const key of ['maxRequests','batchSize','timeoutMs','totalMs'] as const){
    const next={...limits,[key]:limits[key]+(key.endsWith('Ms')?1000:1)};
    expect(consentCoversLimits(grant,'fixture',next)).toBe(false);
  }
  expect(consentCoversLimits(grant,'other',limits)).toBe(false);expect(consentCoversLimits(null,'fixture',limits)).toBe(false);
});
