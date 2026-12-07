import { expect, it } from 'vitest';
import { SemanticBudget } from '../../src/background/semantic-budget';
import { workflowConsentSchema } from '../../src/shared/ai-workflow';
const limits = { maxRequests: 3, batchSize: 25 as const, timeoutMs: 20_000 as const, totalMs: 60_000 };
it('reserves synchronously and never releases charged attempts, including failures', () => {
  const b = new SemanticBudget(limits); expect([b.reserve(),b.reserve(),b.reserve(),b.reserve()]).toEqual([1,2,3,null]);
  expect(b.snapshot()).toMatchObject({requests:3,unknownUsageRequests:3,stopReason:'request-limit'});
});
it('counts known tokens once; missing usage is unknown, not free', () => {
  const b = new SemanticBudget(limits); const id=b.reserve()!;
  b.settle(id,{inputTokens:7,outputTokens:3}); b.settle(id,{inputTokens:7,outputTokens:3});
  b.settle(b.reserve()!,{inputTokens:4,outputTokens:null});
  expect(b.snapshot()).toMatchObject({requests:2,inputTokens:11,outputTokens:3,unknownUsageRequests:1});
});
it('a deadline blocks new calls independently of remaining request count', () => {
  let time=0; const b = new SemanticBudget(limits,()=>time); time=60_000;
  expect(b.reserve()).toBeNull(); expect(b.snapshot()).toMatchObject({requests:0,stopReason:'deadline'});
});
it.each(['failed','cancelled','revoked'] as const)('%s stops all subsequent reservations without resetting history', reason => {
  const b=new SemanticBudget(limits); b.reserve();b.stop(reason);
  expect(b.reserve()).toBeNull(); expect(b.snapshot()).toMatchObject({requests:1,stopReason:reason});
});
it('unknown or invalid token values never become negative or NaN totals',()=>{
  const b=new SemanticBudget(limits);b.settle(b.reserve()!,{inputTokens:NaN,outputTokens:-2});
  expect(b.snapshot()).toMatchObject({inputTokens:0,outputTokens:0,unknownUsageRequests:1});
});
it('rejects bypasses of the engineering ceilings and purpose/data-scope contract',()=>{
  expect(()=>new SemanticBudget({...limits,maxRequests:11})).toThrow();
  const consent={version:1,purpose:'form-field-semantics',dataScope:'field-metadata-catalog-v1',id:crypto.randomUUID(),configId:'fixture',acceptedAt:new Date().toISOString(),limits};
  expect(workflowConsentSchema.safeParse(consent).success).toBe(true);
  expect(workflowConsentSchema.safeParse({...consent,purpose:'resume'}).success).toBe(false);
  expect(workflowConsentSchema.safeParse({...consent,apiKey:'forbidden'}).success).toBe(false);
});
