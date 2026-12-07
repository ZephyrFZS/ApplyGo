import { z } from 'zod';

/** Central engineering ceilings; defaults/preferences never grant model-call consent. */
export const WORKFLOW_LIMIT_BOUNDS = Object.freeze({
  maxRequests: 10, batchSize: 25, timeoutMs: 60_000, totalMs: 300_000,
});
export const DEFAULT_WORKFLOW_LIMITS = Object.freeze({
  maxRequests: 1, batchSize: 25, timeoutMs: 20_000, totalMs: 20_000,
});
export const workflowLimitsSchema = z.object({
  maxRequests: z.number().int().min(1).max(WORKFLOW_LIMIT_BOUNDS.maxRequests),
  batchSize: z.number().int().min(1).max(WORKFLOW_LIMIT_BOUNDS.batchSize),
  timeoutMs: z.number().int().min(1_000).max(WORKFLOW_LIMIT_BOUNDS.timeoutMs).multipleOf(1_000),
  totalMs: z.number().int().min(1_000).max(WORKFLOW_LIMIT_BOUNDS.totalMs).multipleOf(1_000),
}).strict().refine(value => value.timeoutMs <= value.totalMs, {path:['totalMs'],message:'总分析时限不能短于单批时限'});
export type WorkflowLimits = z.infer<typeof workflowLimitsSchema>;
export const workflowLimitsUpdateSchema = z.object({
  expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1),
  limits: workflowLimitsSchema,
}).strict();
export interface WorkflowLimitsSettings { revision: number; limits: WorkflowLimits; needsRepair: boolean }
export const workflowConsentSchema = z.object({
  version: z.literal(1), purpose: z.literal('form-field-semantics'),
  dataScope: z.literal('field-metadata-catalog-v1'),
  id: z.string().uuid(), configId: z.string().min(1).max(120),
  acceptedAt: z.string().datetime(), limits: workflowLimitsSchema,
}).strict();
export type WorkflowConsent = z.infer<typeof workflowConsentSchema>;
export interface WorkflowAiStatus {
  configured: boolean; active: boolean; previewAvailable: boolean; endpoint: string; model: string; remembered: boolean;
  reason: 'not-released' | 'not-configured' | 'no-consent' | 'changed' | 'active';
  limits: WorkflowLimits; acceptedAt: string | null;
}
export interface WorkflowConsentPreview {
  previewId: string; endpoint: string; model: string; remembered: boolean; limits: WorkflowLimits;
}
/** Reduced limits remain within a grant. Raising ANY dimension requires new consent. */
export function consentCoversLimits(raw: unknown, configId: string, rawLimits: unknown): boolean {
  const grant = workflowConsentSchema.safeParse(raw), limits = workflowLimitsSchema.safeParse(rawLimits);
  return grant.success && limits.success && grant.data.configId === configId &&
    (Object.keys(limits.data) as Array<keyof WorkflowLimits>).every(key => limits.data[key] <= grant.data.limits[key]);
}
export interface WorkflowUsage {
  requests: number; inputTokens: number; outputTokens: number;
  unknownUsageRequests: number;
  stopReason: 'request-limit' | 'deadline' | 'failed' | 'cancelled' | 'revoked' | null;
}

export function emptyWorkflowUsage(): WorkflowUsage {
  return { requests: 0, inputTokens: 0, outputTokens: 0, unknownUsageRequests: 0, stopReason: null };
}
