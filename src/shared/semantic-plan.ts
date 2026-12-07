import { z } from 'zod';
import { abstractSourceSchema, sourceAllowedForTarget } from './ai';
import type { FieldDescriptor } from './types';
import type { WorkflowUsage } from './ai-workflow';

/** Internal source proposal, never a user binding or an executable action. */
export const semanticBindingSchema = z.object({
  source: abstractSourceSchema,
  expectedFingerprint: z.string().min(1).max(120),
  pageGroupId: z.string().max(120).nullable(),
}).strict();
export type SemanticBinding = z.infer<typeof semanticBindingSchema>;
export type SemanticSource = SemanticBinding['source'];
export type SemanticDecision = 'review' | 'admit' | 'ignore';
export interface SemanticAnalysis {
  status: 'disabled' | 'no-targets' | 'completed' | 'failed';
  failureReason?: 'input-size' | 'timeout' | 'provider-error' | 'invalid-output';
  simulationCalls: number;
  modelCalls?: number;
  omittedTargets: number;
  items: Array<{ fieldId: string; disposition: 'review' | 'admitted' | 'unresolved'; source: SemanticSource | null; expectedFingerprint?: string; pageGroupId?: string | null }>;
  /** M3 internal simulation ledger, not a record of paid model usage. */
  simulationUsage?: WorkflowUsage;
  usage?: WorkflowUsage;
}

export function allowedSemanticBinding(field: FieldDescriptor, raw: unknown): SemanticBinding | null {
  const parsed = semanticBindingSchema.safeParse(raw);
  if (!parsed.success || !field.empty || ['checkbox', 'radio'].includes(field.controlKind) ||
      !field.normalizedLabel || field.label === '(未命名字段)') return null;
  const binding = parsed.data;
  if (binding.expectedFingerprint !== field.semanticFingerprint || binding.pageGroupId !== field.recordInstanceId ||
      !sourceAllowedForTarget(field, binding.source)) return null;
  // Contradictory applicant observations cannot turn a third-party label into applicant data.
  if (binding.source.section === 'personal' && ['fullName','phone','email'].includes(binding.source.field) &&
      /(证明人|推荐人|紧急联系|家属|亲属|父亲|母亲|担保人)/.test(field.normalizedLabel)) return null;
  return binding;
}
