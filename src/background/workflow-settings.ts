import { z } from 'zod';
import { DEFAULT_WORKFLOW_LIMITS, workflowLimitsSchema, workflowLimitsUpdateSchema, type WorkflowLimitsSettings } from '../shared/ai-workflow';
import { assertVaultSession, vaultSessionId } from './storage';

/** Bounded, non-secret preferences only; excluded from profiles/backups/AI credentials. */
const KEY = 'applygo.ai.workflow-limits.v1';
const storedSchema = z.object({version:z.literal(1),revision:z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),limits:workflowLimitsSchema}).strict();
let queue: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();
export function onWorkflowLimitsChanged(listener: () => void): void { listeners.add(listener); }
const failure = (code:string,message:string) => Object.assign(new Error(message),{code});
export async function getWorkflowLimits(): Promise<WorkflowLimitsSettings> {
  const session = vaultSessionId();
  const data = await chrome.storage.local.get(KEY); assertVaultSession(session);
  const raw = data[KEY], parsed = storedSchema.safeParse(raw);
  if (parsed.success) return {revision:parsed.data.revision,limits:parsed.data.limits,needsRepair:false};
  return {revision:0,limits:{...DEFAULT_WORKFLOW_LIMITS},needsRepair:raw != null};
}
export function setWorkflowLimits(raw: unknown): Promise<WorkflowLimitsSettings> {
  const input = workflowLimitsUpdateSchema.parse(raw), session = vaultSessionId();
  const task = queue.catch(()=>undefined).then(async()=>{
    assertVaultSession(session);
    const current = await getWorkflowLimits(); assertVaultSession(session);
    if (current.revision !== input.expectedRevision) throw failure('AI_LIMITS_CHANGED','限制已在其他窗口更新，请重新读取后保存');
    const next = {version:1 as const,revision:current.revision+1,limits:input.limits};
    await chrome.storage.local.set({[KEY]:next}); assertVaultSession(session);
    listeners.forEach(listener=>listener());
    return {revision:next.revision,limits:{...next.limits},needsRepair:false};
  });
  queue = task; return task;
}
