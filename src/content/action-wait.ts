import type { ReasonCode } from '../shared/types';

export type WaitGuard = () => 'USER_CANCELLED' | 'STALE_PAGE' | 'TIMEOUT' | null;
export class ActionWaitError extends Error {
  constructor(public readonly reasonCode: ReasonCode) { super(reasonCode); }
}
let activeGuard: WaitGuard | undefined;
export const captureWaitGuard = () => activeGuard;
export function assertActionActive(guard?: WaitGuard): void {
  const reason = guard?.();
  if (reason) throw new ActionWaitError(reason);
}
export function actionIsActive(): boolean { return !activeGuard?.(); }
/** Execution is sequential. Never release the lease while its driver is still running. */
export async function withWaitGuard<T>(guard: WaitGuard, body: () => Promise<T>): Promise<T> {
  if (activeGuard) throw new ActionWaitError('USER_CANCELLED');
  assertActionActive(guard);
  activeGuard = guard;
  try { const result = await body(); assertActionActive(guard); return result; }
  finally { activeGuard = undefined; }
}

export function guardedDelay(ms: number): Promise<void> {
  const guard = activeGuard;
  if (!guard) return new Promise(resolve => setTimeout(resolve, ms));
  return new Promise((resolve, reject) => {
    const end = Date.now() + ms;
    const tick = () => {
      try { assertActionActive(guard); }
      catch (error) { reject(error); return; }
      const left = end - Date.now();
      if (left <= 0) resolve();
      else setTimeout(tick, Math.min(50, left));
    };
    tick();
  });
}
