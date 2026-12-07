import { aiCatalog, aiTarget, eligibleAiFields, validateAiResult, type AiSuggestion } from '../shared/ai';
import { allowedSemanticBinding, type SemanticAnalysis, type SemanticBinding, type SemanticDecision } from '../shared/semantic-plan';
import { decideSemanticSource } from '../shared/semantic-decision';
import type { FieldDescriptor } from '../shared/types';
import { cachedPlanRun } from './semantic-cache';
import type { PlanOptions, PlanResult } from './planner';
import type { SemanticProvider } from './semantic-provider';
import { DEFAULT_WORKFLOW_LIMITS, type WorkflowLimits } from '../shared/ai-workflow';
import { SemanticBudget } from './semantic-budget';

interface SemanticPlanningOptions {
  options: PlanOptions;
  baseline: PlanResult;
  provider: SemanticProvider | null;
  signal: AbortSignal;
  assertCurrent(stage: 'preflight' | 'result' | 'commit'): Promise<void>;
  onStart?(): void;
  /** Background-owned policy; never supplied by a webpage, model or UI message. */
  decide?: (field: FieldDescriptor, suggestion: AiSuggestion) => SemanticDecision;
  /** Internal simulation fixture only. No UI message accepts task limits. */
  simulationLimits?: WorkflowLimits;
}

function awaitAnalysis(work: (signal: AbortSignal) => Promise<unknown>, signal: AbortSignal, timeoutMs: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let done = false;
    const request = new AbortController();
    const finish = (error: unknown, value?: unknown) => {
      if (done) return; done = true;
      clearTimeout(timer); signal.removeEventListener('abort', abort);
      if (error) { request.abort(); reject(error); } else resolve(value);
    };
    const abort = () => finish(new Error('SEMANTIC_CANCELLED'));
    const timer = setTimeout(() => finish(new Error('SEMANTIC_TIMEOUT')), timeoutMs);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) { abort(); return; }
    Promise.resolve().then(() => { if (done || signal.aborted) throw new Error('SEMANTIC_CANCELLED'); return work(request.signal); }).then(value => finish(null, value), error => finish(error));
  });
}

/** Analysis produces sources only. Planner re-reads facts and authorizations before any action. */
export async function planWithSemantic(input: SemanticPlanningOptions): Promise<{ plan: PlanResult; analysis: SemanticAnalysis }> {
  const { options, baseline, provider, signal } = input;
  const analysis: SemanticAnalysis = { status: 'disabled', simulationCalls: 0, omittedTargets: 0, items: [] };
  if (!provider || !['simulation','authorized'].includes(provider.kind) || options.scan.truncated) return { plan: baseline, analysis };
  const fields = eligibleAiFields(options.scan.descriptors, baseline.results);
  if (!fields.length) return { plan: baseline, analysis: { ...analysis, status: 'no-targets' } };
  const budget = new SemanticBudget(provider.limits ?? input.simulationLimits ?? DEFAULT_WORKFLOW_LIMITS);
  const bindings = new Map<string, SemanticBinding>();
  let dispatchedTargets = 0;
  analysis.status = 'completed';
  for (let offset = 0; offset < fields.length; offset += budget.limits.batchSize) {
    const targets = fields.slice(offset, offset + budget.limits.batchSize).map(aiTarget);
    const context = { targets, catalog: aiCatalog() };
    if (new TextEncoder().encode(JSON.stringify(context)).length > 64 * 1024) {
      analysis.status = 'failed'; analysis.failureReason = 'input-size'; budget.stop('failed'); break;
    }
    await input.assertCurrent('preflight');
    if (signal.aborted) throw new Error('SEMANTIC_CANCELLED');
    const reservation = budget.reserve();
    if (reservation === null) break;
    if (analysis.simulationCalls === 0 && !analysis.modelCalls) input.onStart?.();
    let raw: unknown;
    try {
      if(provider.kind==='simulation')analysis.simulationCalls++;else analysis.modelCalls=(analysis.modelCalls??0)+1;
      dispatchedTargets += targets.length;
      // The provider receives its own metadata-only copy; mutation cannot change validation targets.
      raw = await awaitAnalysis(requestSignal => provider.analyze(structuredClone(context), requestSignal,{
        beforeSend:()=>input.assertCurrent('preflight'),onUsage:usage=>budget.settle(reservation,usage),
      }), signal,
        Math.min(budget.limits.timeoutMs, budget.remainingMs()));
    } catch (error) {
      await input.assertCurrent('result');
      if (signal.aborted) throw new Error('SEMANTIC_CANCELLED');
      analysis.status = 'failed'; analysis.failureReason = error instanceof Error && error.message === 'SEMANTIC_TIMEOUT' ? 'timeout' : 'provider-error';
      budget.stop((error as {code?:string})?.code==='AI_REVOKED'?'revoked':budget.remainingMs() ? 'failed' : 'deadline'); break;
    }
    await input.assertCurrent('result');
    if (signal.aborted) throw new Error('SEMANTIC_CANCELLED');
    let suggestions: AiSuggestion[];
    try {
      if (new TextEncoder().encode(JSON.stringify(raw)).length > 64 * 1024) throw new Error('SEMANTIC_SIZE');
      suggestions = validateAiResult(raw, targets);
      if (suggestions.some(item => item.pageGroupId !== targets.find(target => target.targetId === item.targetId)?.pageGroupId)) {
        throw new Error('SEMANTIC_GROUP');
      }
    } catch { analysis.status = 'failed'; analysis.failureReason = 'invalid-output'; budget.stop('failed'); break; }
    for (const item of suggestions) {
      const field = fields.find(field => field.fieldId === item.targetId)!;
      const binding = item.source && item.status === 'suggested' ? allowedSemanticBinding(field, {
        source: item.source, expectedFingerprint: field.semanticFingerprint, pageGroupId: item.pageGroupId,
      }) : null;
      const decision = binding ? (input.decide ?? decideSemanticSource)(field, item) : 'ignore';
      if (binding && decision === 'admit') bindings.set(field.fieldId, binding);
      analysis.items.push({ fieldId: field.fieldId, disposition: !binding || decision === 'ignore' ? 'unresolved'
        : decision === 'admit' ? 'admitted' : 'review', source: binding?.source ?? null,
        ...(provider.kind==='authorized'?{expectedFingerprint:field.semanticFingerprint,pageGroupId:field.recordInstanceId}:{}) });
    }
  }
  analysis.omittedTargets = Math.max(0, fields.length - dispatchedTargets);
  if(provider.kind==='simulation')analysis.simulationUsage=budget.snapshot();else analysis.usage=budget.snapshot();
  const plan = bindings.size ? await cachedPlanRun({ ...options, semanticBindings: bindings }) : baseline;
  await input.assertCurrent('commit');
  if (signal.aborted) throw new Error('SEMANTIC_CANCELLED');
  return { plan, analysis };
}
