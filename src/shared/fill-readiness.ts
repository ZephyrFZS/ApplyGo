import { hasSourceValue } from './applygo/authorization';
import { readFieldValue } from './field-catalog';
import { nonSensitiveAutoSources } from './profile-draft';
import type { FieldRef, ProfileData } from './types';
import { attemptFillHeadline } from './run-session';

function sourceKey(source: { section: string; recordId?: string | null; field: string }): string {
  return JSON.stringify([source.section, source.recordId ?? null, source.field]);
}

/** Non-sensitive auto facts that still need a formal save before autofill. */
export function countNeedsSaveForAutofill(data: ProfileData): number {
  return pendingNonsensitiveSources(data).length;
}

/** 履历侧：已填未确认的非敏感可自动填项（主卡摘要确认用）。 */
export function pendingNonsensitiveSources(data: ProfileData): FieldRef[] {
  const eligible = new Set(nonSensitiveAutoSources(data).map(sourceKey));
  const refs: FieldRef[] = [];
  for (const policy of data.fieldAuthorizations) {
    if (!eligible.has(sourceKey(policy.source)) || policy.confirmedAt) continue;
    refs.push(policy.source);
  }
  for (const field of data.customFields) {
    const key = sourceKey({ section: 'customFields', recordId: field.id, field: 'value' });
    if (!eligible.has(key) || field.confirmedAt) continue;
    refs.push({ section: 'customFields', recordId: field.id, field: 'value' });
  }
  return refs;
}

/** 履历侧：已填未确认的敏感／决策项（与 run 的 CONFIRMATION_REQUIRED 分开）。 */
export function pendingProfileSensitiveSources(data: ProfileData): FieldRef[] {
  const refs: FieldRef[] = [];
  for (const policy of data.fieldAuthorizations) {
    if (policy.confirmedAt || readFieldValue(data, policy.source).kind === 'missing') continue;
    if (!policy.sensitive && !policy.decisionField) continue;
    refs.push(policy.source);
  }
  for (const field of data.customFields) {
    if (field.confirmedAt || !hasSourceValue(field.value)) continue;
    if (!field.sensitive && !field.decisionField) continue;
    refs.push({ section: 'customFields', recordId: field.id, field: 'value' });
  }
  return refs;
}

/** Filled facts still awaiting any confirmation (incl. sensitive / decision / derived). */
export function countPendingReview(data: ProfileData): number {
  return data.fieldAuthorizations.filter((policy) => !policy.confirmedAt && readFieldValue(data, policy.source).kind !== 'missing').length
    + data.customFields.filter((field) => !field.confirmedAt && hasSourceValue(field.value)).length;
}

/**
 * 弹窗「履历未核对」提示：只在非收束主路径显示敏感／决策未核对数。
 * 避免与「本页 N 项待办」抢注意力；needsSave 时主按钮已是去确认，不再重复。
 */
export function shouldShowPopupProfileReviewHint(input: {
  needsSave: number;
  pendingSensitive: number;
  primaryAction: PopupPrimaryAction;
}): boolean {
  if (input.needsSave > 0 || input.pendingSensitive <= 0) return false;
  if (input.primaryAction === 'save_profile' || input.primaryAction === 'open_pending' || input.primaryAction === 'open_result') {
    return false;
  }
  return true;
}

export type PopupPrimaryAction =
  | 'import'
  | 'save_profile'
  | 'fill_page'
  | 'fill_planned'
  | 'open_reasons'
  | 'open_pending'
  | 'open_result'
  | 'none';

export interface PopupReadiness {
  headline: string;
  primaryAction: PopupPrimaryAction;
  primaryLabel: string;
  showScanLink: boolean;
  showRefillLink: boolean;
  canRun: boolean;
}

export function popupReadiness(input: {
  hasProfiles: boolean;
  active: ProfileData | null;
  injectable: boolean;
  pageMessage: string | null;
  unreadable: boolean;
  busy: boolean;
  running: boolean;
  lastPhase: string | null;
  planned: number | null;
  hasFields: boolean;
  settle?: boolean;
  pendingCount?: number;
}): PopupReadiness {
  const base = { showRefillLink: false };
  if (input.unreadable) {
    return { ...base, headline: '本地资料无法读取，请先处理数据保护。', primaryAction: 'none', primaryLabel: '填写本页', showScanLink: false, canRun: false };
  }
  if (input.running) {
    return { ...base, headline: '正在填写…', primaryAction: 'none', primaryLabel: '填写中…', showScanLink: false, canRun: false };
  }
  if (!input.hasProfiles) {
    return { ...base, headline: '还没有可用履历', primaryAction: 'import', primaryLabel: '去导入简历', showScanLink: false, canRun: false };
  }
  if (!input.active) {
    return { ...base, headline: '请选择用于填写的履历', primaryAction: 'none', primaryLabel: '填写本页', showScanLink: false, canRun: false };
  }
  const needsSave = countNeedsSaveForAutofill(input.active);
  if (needsSave > 0) {
    return {
      ...base,
      headline: needsSave === 1
        ? '还有 1 项非敏感已填资料需确认后才能自动填写'
        : `还有 ${needsSave} 项非敏感已填资料需确认后才能自动填写`,
      primaryAction: 'save_profile',
      primaryLabel: '去确认并用于填写',
      showScanLink: input.injectable && !input.busy,
      canRun: false,
    };
  }
  if (!input.injectable) {
    return {
      ...base,
      headline: input.pageMessage ?? '请切换到招聘申请页面后重新打开插件',
      primaryAction: 'none',
      primaryLabel: '填写本页',
      showScanLink: false,
      canRun: false,
    };
  }
  if (input.busy) {
    return { ...base, headline: '处理中…', primaryAction: 'none', primaryLabel: '填写本页', showScanLink: false, canRun: false };
  }
  if (input.settle) {
    const pending = input.pendingCount ?? 0;
    if (pending > 0) {
      return {
        headline: pending === 1 ? '本页已写入，还有 1 项待办' : `本页已写入，还有 ${pending} 项待办`,
        primaryAction: 'open_pending',
        primaryLabel: pending === 1 ? '查看这 1 项待办' : `查看这 ${pending} 项待办`,
        showScanLink: false,
        showRefillLink: true,
        canRun: false,
      };
    }
    return {
      headline: '本页已处理完，请自行检查后提交',
      primaryAction: 'open_result',
      primaryLabel: '打开结果',
      showScanLink: false,
      showRefillLink: true,
      canRun: false,
    };
  }
  if (input.lastPhase === 'planned' && input.planned !== null) {
    if (input.planned > 0) {
      return {
        ...base,
        headline: attemptFillHeadline(input.planned),
        primaryAction: 'fill_planned',
        primaryLabel: `填写这 ${input.planned} 项`,
        showScanLink: true,
        canRun: true,
      };
    }
    return {
      ...base,
      headline: input.hasFields ? '本页暂无自动可填项' : '未识别到可填写字段',
      primaryAction: 'open_reasons',
      primaryLabel: '查看原因并处理',
      showScanLink: true,
      canRun: true,
    };
  }
  return {
    ...base,
    // 就绪态不与主按钮复读「可以填写」；进行中／失败／收束再占 status。
    headline: '',
    primaryAction: 'fill_page',
    primaryLabel: '填写本页',
    showScanLink: true,
    canRun: true,
  };
}

export function profileCardStatus(data: ProfileData): string {
  const needsSave = countNeedsSaveForAutofill(data);
  const pending = countPendingReview(data);
  if (needsSave > 0) return `还需确认非敏感已填资料后才能自动填写（${needsSave} 项）`;
  if (pending > 0) return `可自动填写；另有 ${pending} 项需本次确认或核对`;
  return '可自动填写；敏感及决策项仍需本次确认';
}

/**
 * 弹窗／结果页统一：已保存履历 vs 编辑器草稿（草稿从不参与 PREPARE_RUN）。
 * 无草稿保持安静；有未保存草稿时一句对照，不挂徽章避免与文案双响。
 */
export interface FillSourceSummary {
  badge: string | null;
  /** 情境提示；无草稿且已选履历时为空（弹窗另写切换重扫句）。 */
  line: string | null;
  draftNote: string | null;
}

export function fillSourceSummary(input: {
  activeName: string | null;
  versionLabel: string | null;
  linkedDraftCount: number;
}): FillSourceSummary {
  if (!input.activeName || !input.versionLabel) {
    return {
      badge: null,
      line: '请选择履历后再填写。编辑中的草稿不会用于填写。',
      draftNote: null,
    };
  }
  if (input.linkedDraftCount > 0) {
    const drafts = input.linkedDraftCount === 1
      ? '编辑器里还有未保存草稿，不会用于填写'
      : `编辑器里还有 ${input.linkedDraftCount} 份未保存草稿，不会用于填写`;
    return {
      badge: null,
      line: `本次用已保存的 ${input.versionLabel}。${drafts}。切换后请重新扫描。`,
      draftNote: null,
    };
  }
  return {
    badge: null,
    line: null,
    draftNote: null,
  };
}

export function linkedDraftCountForProfile(
  drafts: Array<{ profileId: string | null }>,
  profileId: string | null | undefined,
): number {
  if (!profileId) return 0;
  return drafts.filter((draft) => draft.profileId === profileId).length;
}
