import type { WorkflowSnapshot, WorkflowStage } from '../shared/workflow';

const terminal = new Set<WorkflowStage>(['completed', 'cancelled', 'interrupted', 'failed']);
/** Local-only M1 lifecycle. Owns no runs, storage, provider, DOM or execution. */
export class LocalWorkflow {
  private stage: WorkflowStage = 'validating';
  private readonly controller = new AbortController();
  get signal(): AbortSignal { return this.controller.signal; }
  get cancelled(): boolean { return this.stage === 'cancelled'; }
  get ended(): boolean { return terminal.has(this.stage); }
  snapshot(): WorkflowSnapshot { return { version: 1, mode: 'local', stage: this.stage }; }
  advance(stage: WorkflowStage): void {
    // A late continuation cannot revive a cancelled or otherwise ended task.
    if (!this.ended) { this.stage = stage; if (terminal.has(stage)) this.controller.abort(); }
  }
  stop(): void { this.advance('cancelled'); }
}
