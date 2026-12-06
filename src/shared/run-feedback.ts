import { intentTaxonomyTodoReason, isIntentTaxonomyLabel } from './intent-taxonomy';
import {userFieldReason} from './user-feedback';
import type { FieldResult } from './types';

export type PendingReasonBucket =
  | 'unconfirmed'
  | 'missing'
  | 'unsupported'
  | 'unmatched'
  | 'records'
  | 'retryable'
  | 'other';

/** 对外待办组；确认类单独成组，避免和「缺资料／对不上」混成一团。 */
export type TodoGroup = 'unwritten' | 'confirm' | 'profile' | 'page';

export const TODO_GROUP_ORDER: TodoGroup[] = ['unwritten', 'confirm', 'profile', 'page'];

export const todoGroupLabels: Record<TodoGroup, string> = {
  unwritten: '检查网页填写结果',
  confirm: '确认后写入',
  profile: '检查资料或对应关系',
  page: '请在网页完成',
};

const bucketLabels: Record<PendingReasonBucket, string> = {
  unconfirmed: '资料待核对',
  missing: '履历缺资料',
  unsupported: '控件暂不支持或识别失败',
  unmatched: '还没对上履历字段',
  records: '经历待选定',
  retryable: '检查网页填写结果',
  other: '请在网页完成',
};

export type FieldTodoSlice = Pick<FieldResult, 'outcome' | 'authorizationReason' | 'reasonCode'> & {
  userResolved?: FieldResult['userResolved'];
  reviewDecision?: FieldResult['reviewDecision'];
};

/** Prefer authorization gate over generic reason codes when explaining a pending field. */
export function classifyPendingField(field: Pick<FieldResult, 'authorizationReason' | 'reasonCode'> & { outcome?: FieldResult['outcome'] }): PendingReasonBucket {
  if (field.authorizationReason === 'UNCONFIRMED' || field.authorizationReason === 'CONFIRMATION_REQUIRED') return 'unconfirmed';
  if (field.authorizationReason === 'SOURCE_MISSING' || field.reasonCode === 'SOURCE_MISSING') return 'missing';
  if (field.authorizationReason === 'MANUAL_ONLY' || field.authorizationReason === 'BLOCKED_TARGET') return 'other';
  if (field.reasonCode === 'UNSUPPORTED_WIDGET') return 'unsupported';
  if (field.reasonCode === 'NO_MATCH' || field.reasonCode === 'AMBIGUOUS_FIELD' || field.reasonCode === 'RULE_STALE') return 'unmatched';
  if (field.reasonCode === 'AMBIGUOUS_RECORD') return 'records';
  if (
    field.reasonCode === 'TIMEOUT'
    || field.reasonCode === 'VALIDATION_FAILED'
    || field.reasonCode === 'STALE_PAGE'
    || field.reasonCode === 'AMBIGUOUS_OPTION'
  ) {
    return 'retryable';
  }
  return 'other';
}

export function todoGroupForField(field: Pick<FieldResult, 'authorizationReason' | 'reasonCode'> & { outcome?: FieldResult['outcome']; label?: string }): TodoGroup {
  if (field.authorizationReason === 'CONFIRMATION_REQUIRED') return 'confirm';
  if (field.reasonCode === 'NO_MATCH' && isIntentTaxonomyLabel(field.label ?? '')) return 'page';
  const bucket = classifyPendingField(field);
  if (bucket === 'retryable') return 'unwritten';
  if (bucket === 'unconfirmed' || bucket === 'missing' || bucket === 'records' || bucket === 'unmatched') return 'profile';
  return 'page';
}

export function isAttentionOutcome(outcome: FieldResult['outcome'] | string): boolean {
  return outcome === 'pending' || outcome === 'failed';
}

export function isUserResolved(field: { userResolved?: FieldResult['userResolved']; reviewDecision?: FieldResult['reviewDecision'] } | null | undefined): boolean {
  return field?.userResolved === 'page-done' || field?.reviewDecision === 'keep-web' || field?.reviewDecision === 'skip';
}

/** 仍需用户处理的待办（含失败，排除已勾「在网页完成」）。 */
export function isOpenTodo(field: FieldTodoSlice): boolean {
  return (isAttentionOutcome(field.outcome) || field.outcome === 'preserved') && !isUserResolved(field);
}

export function attentionCount(
  summary: Partial<Record<'pending' | 'failed', number>> | null | undefined,
  fields?: FieldTodoSlice[] | null,
): number {
  if (fields) return fields.filter(isOpenTodo).length;
  return (summary?.pending ?? 0) + (summary?.failed ?? 0);
}

export function pendingReasonBuckets(fields: FieldTodoSlice[]): Array<{ bucket: PendingReasonBucket; label: string; count: number }> {
  const counts = new Map<PendingReasonBucket, number>();
  for (const field of fields) {
    if (!isOpenTodo(field)) continue;
    const bucket = classifyPendingField(field);
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([bucket, count]) => ({ bucket, label: bucketLabels[bucket], count }));
}

export function todoGroupCounts(fields: FieldTodoSlice[]): Array<{ group: TodoGroup; label: string; count: number }> {
  const counts: Record<TodoGroup, number> = { unwritten: 0, confirm: 0, profile: 0, page: 0 };
  for (const field of fields) {
    if (!isOpenTodo(field)) continue;
    counts[todoGroupForField(field)] += 1;
  }
  return TODO_GROUP_ORDER
    .filter((group) => counts[group]! > 0)
    .map((group) => ({ group, label: todoGroupLabels[group], count: counts[group]! }));
}

/** 行内一句话原因：中性、可行动，不裁决「是谁的锅」。 */
export function fieldTodoReason(field: Pick<FieldResult, 'authorizationReason' | 'reasonCode'> & { detail?: FieldResult['detail']; label?: string }): string {
  if (field.reasonCode === 'NO_MATCH' && isIntentTaxonomyLabel(field.label ?? '')) return intentTaxonomyTodoReason();
  return userFieldReason(field);
}

export function showFieldMappingControls(field: Pick<FieldResult, 'authorizationReason' | 'reasonCode'> & { label?: string }): boolean {
  if (isIntentTaxonomyLabel(field.label ?? '')) return false;
  const bucket = classifyPendingField(field);
  return bucket === 'unmatched' || bucket === 'records';
}

/** 结果行是否可接已有 RETRY_FIELD（须有绑定来源；不替代整页再填主 CTA）。 */
export function canRetryOneField(
  field: Pick<FieldResult, 'outcome' | 'authorizationReason' | 'reasonCode' | 'source' | 'userResolved' | 'reviewDecision'> & {detail?: FieldResult['detail']},
  needsRescan = false,
): boolean {
  if (needsRescan || !field.source || ['option_missing','option_multiple','readonly','disabled','sensitive_target'].includes(field.detail?.code ?? '')) return false;
  if (!isOpenTodo(field)) return false;
  return classifyPendingField(field) === 'retryable' && todoGroupForField(field) === 'unwritten';
}

export type EmptyFillCta = 'save_profile' | 'edit_missing' | 'open_review';

export function emptyFillCta(fields: Pick<FieldResult, 'authorizationReason' | 'reasonCode'>[]): EmptyFillCta {
  if (fields.length === 0) return 'open_review';
  const unreviewed = fields.filter((field) => field.authorizationReason === 'UNCONFIRMED').length;
  const missing = fields.filter((field) => classifyPendingField(field) === 'missing').length;
  if (unreviewed > 0) return 'save_profile';
  if (missing > 0) return 'edit_missing';
  return 'open_review';
}

export function emptyFillCtaLabel(cta: EmptyFillCta): string {
  switch (cta) {
    case 'save_profile':
      return '去核对并保存';
    case 'edit_missing':
      return '去补充履历';
    default:
      return '查看详情并处理';
  }
}

/** Empty plans are a blocked/no-op result, never progress 0/0 or a successful write. */
export function emptyFillMessage(fields: Pick<FieldResult, 'authorizationReason' | 'reasonCode'>[]): string {
  if (fields.length === 0) return '未识别到可填写字段。请确认已打开简历编辑表单、页面已加载，再重新扫描；若仍为 0，请导出诊断。';
  const unreviewed = fields.filter((field) => field.authorizationReason === 'UNCONFIRMED').length;
  const confirmation = fields.filter(field=>field.authorizationReason==='CONFIRMATION_REQUIRED').length;
  const missing = fields.filter((field) => field.authorizationReason === 'SOURCE_MISSING' || field.reasonCode === 'SOURCE_MISSING').length;
  const unmatched = fields.filter((field) => field.reasonCode === 'NO_MATCH' || field.reasonCode === 'AMBIGUOUS_FIELD').length;
  const records = fields.filter((field) => field.reasonCode === 'AMBIGUOUS_RECORD').length;
  const unsupported = fields.filter((field) => field.reasonCode === 'UNSUPPORTED_WIDGET').length;
  const reasons = [
    unreviewed ? `${unreviewed} 项资料待核对` : '',
    confirmation ? `${confirmation} 项需单次确认` : '',
    missing ? `${missing} 项资料待检查` : '',
    unmatched ? `${unmatched} 项对应关系待处理` : '',
    records ? `${records} 项经历待绑定` : '',
    unsupported ? `${unsupported} 项控件暂不支持` : '',
  ].filter(Boolean);
  const cta = emptyFillCta(fields);
  const nextStep = '请打开结果详情逐项处理；补充或核对资料并保存后，重新扫描。';
  return `本轮未执行填写：已识别 ${fields.length} 个字段，当前没有可自动填写项。${reasons.length ? reasons.join('；') + '。' : '请查看详情中的已有值、缺资料或网页限制原因。'}${nextStep}`;
}
