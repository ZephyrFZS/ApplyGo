import type { aiCatalog, AiTarget } from '../shared/ai';
import type { AiUsage } from '../shared/ai';
import type { WorkflowLimits } from '../shared/ai-workflow';
import { getWorkflowProvider } from './ai';

export interface SemanticInput { targets: AiTarget[]; catalog: ReturnType<typeof aiCatalog> }
/** A task owns either a test simulation or a purpose-authorized metadata provider. */
export interface SemanticProvider {
  kind: 'simulation' | 'authorized';
  limits?: WorkflowLimits;
  analyze(input: SemanticInput, signal: AbortSignal, hooks?: { beforeSend(): Promise<void>; onUsage(usage: AiUsage): void }): Promise<unknown>;
}

/** No Key, disabled AI or missing/changed consent returns no external capability. */
export async function workflowSemanticProvider(runId: string): Promise<SemanticProvider | null> {
  try { return await getWorkflowProvider(runId); }
  catch { return null; } // Optional AI settings cannot block the deterministic path; run guards still enforce vault/page identity.
}
