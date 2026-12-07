import { emptyWorkflowUsage, workflowLimitsSchema, type WorkflowLimits, type WorkflowUsage } from '../shared/ai-workflow';
import type { AiUsage } from '../shared/ai';

/** One task owns one ledger. Reservations consume quota even on failure/cancellation. */
export class SemanticBudget {
  readonly limits: WorkflowLimits;
  private readonly startedAt: number;
  private readonly usage = emptyWorkflowUsage();
  private readonly open = new Set<number>();
  constructor(limits: WorkflowLimits, private readonly now: () => number = Date.now) {
    this.limits = workflowLimitsSchema.parse(limits); this.startedAt = now();
  }
  remainingMs(): number { return Math.max(0, this.limits.totalMs - (this.now() - this.startedAt)); }
  reserve(): number | null {
    if (this.usage.stopReason) return null;
    if (!this.remainingMs()) { this.stop('deadline'); return null; }
    if (this.usage.requests >= this.limits.maxRequests) { this.stop('request-limit'); return null; }
    const id = ++this.usage.requests; this.open.add(id); this.usage.unknownUsageRequests++;
    return id;
  }
  settle(id: number, usage: AiUsage): void {
    if (!this.open.delete(id)) return;
    const known = (v: number | null) => v !== null && Number.isSafeInteger(v) && v >= 0;
    if (known(usage.inputTokens)) this.usage.inputTokens += usage.inputTokens!;
    if (known(usage.outputTokens)) this.usage.outputTokens += usage.outputTokens!;
    if (known(usage.inputTokens) && known(usage.outputTokens)) this.usage.unknownUsageRequests--;
  }
  stop(reason: NonNullable<WorkflowUsage['stopReason']>): void { this.usage.stopReason ??= reason; }
  snapshot(): WorkflowUsage { return { ...this.usage }; }
}
