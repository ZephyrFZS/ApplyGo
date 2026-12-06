import {
  isOpenTodo,
  pendingReasonBuckets,
  todoGroupCounts,
  type FieldTodoSlice,
  type PendingReasonBucket,
} from './run-feedback';
import type { FieldResult } from './types';

/** 填写轮次收束：填完有终点，并可明确退出再填。 */

export const SETTLE_TTL_MS = 30 * 60 * 1000;

export const ATTEMPT_FILL_HINT = '与网页相同的会跳过，不会覆盖你改过的内容';

/** 整页再填：诚实粒度，不说成「只重试 N 项」。 */
export const REFILL_PAGE_LABEL = '再填写本页';
export const REFILL_PAGE_HINT = '再填写本页（与网页相同的会跳过，不会覆盖你改过的内容）';

/** 行内单字段真重试（RETRY_FIELD）；禁止写成「重试 N 项」。 */
export const RETRY_ONE_FIELD_LABEL = '再试这一项';
export const RETRY_ONE_FIELD_HINT = '只再试这一项；与网页相同会跳过。';

export function attemptFillLabel(n: number): string {
  return `将尝试填写 ${n} 项`;
}

export function attemptFillHeadline(n: number): string {
  return n > 0 ? `将尝试填写 ${n} 项（相同则跳过）` : '本页暂无可自动填写项';
}

/**
 * 事后结论：最多两句。优先用字段算三组待办（排除已勾网页完成）；无字段时回退 summary。
 */
export function postFillSummary(
  summary: Partial<Record<'filled' | 'unchanged' | 'preserved' | 'pending' | 'failed' | 'ready', number>>,
  fields?: FieldTodoSlice[] | null,
): string {
  const filled = summary.filled ?? 0;
  const unchanged = summary.unchanged ?? 0;
  const preserved = summary.preserved ?? 0;
  const first: string[] = [];
  if (filled > 0) first.push(`已写入 ${filled} 项`);
  else first.push('本轮没有新写入');
  if (unchanged > 0) first.push(`${unchanged} 项与网页相同已跳过`);
  if (preserved > 0) first.push(`${preserved} 项保留了网页原有内容`);

  const groups = fields ? todoGroupCounts(fields) : [];
  const open = fields
    ? fields.filter(isOpenTodo).length
    : (summary.pending ?? 0) + (summary.failed ?? 0);

  if (open <= 0) {
    return `${first.join('；')}。没有需要你再处理的项。`;
  }
  if (groups.length > 0) {
    const detail = groups.map((item) => `${item.count} ${item.label}`).join(' · ');
    return `${first.join('；')}。还有 ${open} 项待办：${detail}。`;
  }
  return `${first.join('；')}。还有 ${open} 项待办。`;
}

export function processPendingLabel(todoCount: number): string {
  if (todoCount <= 0) return '查看填写详情';
  if (todoCount === 1) return '查看这 1 项待办';
  return `查看这 ${todoCount} 项待办`;
}

export interface RunRoundContext {
  tabId: number;
  origin: string;
  routeKey: string;
  runId: string;
  phase: string;
  profileVersionId: string;
  finishedAt: string | null;
  planned: number;
  pendingCount: number;
  filledCount: number;
  wroteSomething: boolean;
  needsRescan: boolean;
}

export function shouldSettle(input: {
  target: { tabId: number; origin: string; routeKey: string } | null;
  round: RunRoundContext | null;
  activeProfileVersionId: string | null;
  userForceRefill: boolean;
  now?: number;
}): boolean {
  if (input.userForceRefill) return false;
  const round = input.round;
  const target = input.target;
  if (!round || !target) return false;
  if (round.phase !== 'completed') return false;
  if (!round.wroteSomething) return false;
  if (round.needsRescan) return false;
  if (round.tabId !== target.tabId) return false;
  if (round.origin !== target.origin || round.routeKey !== target.routeKey) return false;
  if (!input.activeProfileVersionId || input.activeProfileVersionId !== round.profileVersionId) return false;
  if (!round.finishedAt) return false;
  const finished = Date.parse(round.finishedAt);
  if (!Number.isFinite(finished)) return false;
  const now = input.now ?? Date.now();
  if (now - finished > SETTLE_TTL_MS) return false;
  return true;
}

export type ResultPrimaryAction =
  | { action: 'fill_n'; n: number }
  | { action: 'batch_confirm'; n: number }
  | { action: 'process_pending' }
  | { action: 'specialize'; bucket: PendingReasonBucket }
  | { action: 'done' }
  | { action: 'none' };

const SPECIALIZE_BUCKETS = new Set<PendingReasonBucket>(['unconfirmed', 'missing', 'records']);

export function pickResultPrimaryCta(input: {
  phase: string;
  planned: number;
  fields: Array<Pick<FieldResult, 'outcome' | 'authorizationReason' | 'reasonCode' | 'userResolved' | 'reviewDecision'> & {
    source?: FieldResult['source'];
  }>;
  needsRescan?: boolean;
}): ResultPrimaryAction {
  if (input.needsRescan) return { action: 'none' };
  if (input.phase === 'planned') {
    if (input.planned > 0) return { action: 'fill_n', n: input.planned };
    return { action: 'none' };
  }
  if (input.phase !== 'completed') return { action: 'none' };
  const open = input.fields.filter(isOpenTodo);
  if (open.length <= 0) return { action: 'done' };
  const confirmable = open.filter((field) => field.authorizationReason === 'CONFIRMATION_REQUIRED' && field.source);
  if (confirmable.length > 0) return { action: 'batch_confirm', n: confirmable.length };
  const buckets = pendingReasonBuckets(open);
  // 仅履历侧单桶时可专化；「这次没写上」不直接整页再填，仍走查看待办。
  if (buckets.length === 1 && SPECIALIZE_BUCKETS.has(buckets[0]!.bucket)) {
    return { action: 'specialize', bucket: buckets[0]!.bucket };
  }
  return { action: 'process_pending' };
}

export function batchConfirmLabel(n: number): string {
  return n <= 0 ? '确认并填写' : `一键确认并填写这 ${n} 项`;
}

export function specializeCtaLabel(bucket: PendingReasonBucket): string {
  switch (bucket) {
    case 'unconfirmed':
      return '去核对并保存';
    case 'missing':
      return '去补充履历';
    case 'records':
      return '先选定对应经历';
    default:
      return '查看待办';
  }
}
