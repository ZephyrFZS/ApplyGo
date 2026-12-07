import { expect, it } from 'vitest';
import { LocalWorkflow } from '../../src/background/workflow';
import { isActiveRun } from '../../src/shared/workflow';

it.each(['completed', 'cancelled', 'interrupted', 'failed'] as const)('late continuation cannot revive %s', terminal => {
  const flow = new LocalWorkflow();
  flow.advance('preparing-records');
  flow.advance(terminal);
  flow.advance('executing');
  flow.advance('settling');
  expect(flow.snapshot()).toEqual({ version: 1, mode: 'local', stage: terminal });
  expect(flow.ended).toBe(true);
});
it('stopping before dispatch is synchronous and cannot be undone by a late completion', () => {
  const flow = new LocalWorkflow();
  flow.stop(); flow.advance('completed');
  expect(flow.cancelled).toBe(true);
  expect(flow.snapshot().stage).toBe('cancelled');
});
it('runtime snapshot cannot mutate the controller or grant AI/execution permissions', () => {
  const flow = new LocalWorkflow();
  const snapshot = flow.snapshot(); snapshot.stage = 'executing';
  expect(flow.snapshot().stage).toBe('validating');
  expect(Object.keys(flow.snapshot()).sort()).toEqual(['mode', 'stage', 'version']);
});
it('preparation and execution are stoppable; finished and old planned reports are not running', () => {
  expect(isActiveRun('scanning', null)).toBe(true);
  expect(isActiveRun('filling', null)).toBe(true);
  for (const phase of ['planned','completed','cancelled','interrupted','failed']) expect(isActiveRun(phase, null)).toBe(false);
  expect(isActiveRun('scanning','2026-12-06T00:00:00.000Z')).toBe(false);
});
