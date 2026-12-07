import {feedbackDetailSchema,coverageNoticeSchema} from './feedback-detail';
import { workflowLimitsUpdateSchema } from './ai-workflow';
import { pageObservationSchema, aiConfigureSchema, aiApplySchema } from './ai';
import { editorDraftInputSchema } from './schemas';
import { vaultEnvelopeSchema } from './applygo/vault-format';
import { z } from 'zod';
import {
  applicationRecordBaseSchema, applicationRecordSchema, backupFileImportSchema, blockerSchema, idSchema,
  controlKindSchema, degreeLevelSchema, fieldRefSchema, profileFileImportSchema, profileDataSchema, recordSelectorSchema,
  sectionKindSchema, applicationStatusSchema,
} from './schemas';

/** 消息协议。每个端只接受本文件允许的消息类型，来源以 sender 实际值判断。 */

export const PROTOCOL_VERSION = 1;
export const REQUEST_TIMEOUT_MS = 10_000;

export const fieldOptionSchema = z.object({ label: z.string().max(300), value: z.string().max(300) }).strict();

export const datePartSchema = z
  .object({ edge: z.enum(['start', 'end', 'single']), unit: z.enum(['year', 'month']) })
  .strict();

export const fieldDescriptorSchema = z
  .object({
    fieldId: z.string().min(1).max(120),
    section: sectionKindSchema,
    sectionInstanceId: z.string().max(120),
    recordInstanceId: z.string().max(120).nullable(),
    label: z.string().max(300),
    normalizedLabel: z.string().max(300),
    observation: pageObservationSchema.optional(),
    evidence: z.object({
      labelSource: z.string().max(40),
      sectionSource: z.enum(['adapter', 'heading', 'field-label', 'none']),
      sectionHeading: z.string().max(300).nullable(),
      componentId: z.string().max(120).nullable(),
      formItemRoot: z.enum(['ud-formily-item', 'atsx-form-item', 'form-item', 'am-list-item', 'none']).nullable().optional(),
    }).strict().optional(),
    nameHint: z.string().max(200).nullable(),
    placeholderHint: z.string().max(300).nullable(),
    controlKind: controlKindSchema,
    required: z.boolean(),
    disabled: z.boolean(),
    readOnly: z.boolean(),
    visible: z.boolean(),
    empty: z.boolean(),
    maxLength: z.number().int().min(0).nullable(),
    options: z.array(fieldOptionSchema).max(400),
    semanticFingerprint: z.string().max(120),
    datePart: datePartSchema.nullable(),
    datePrecision: z.enum(['year', 'month', 'day']).nullable(),
    datePresentValue: z.string().max(40).nullable(),
    degreeHint: degreeLevelSchema.nullable(),
    recordIdentityHint: z.string().max(300).nullable(),
    unsupportedReason: z.string().max(200).nullable(),
    sensitive: z.boolean(),
  })
  .strict();

export const recordInstanceInfoSchema = z
  .object({
    section: sectionKindSchema,
    sectionInstanceId: z.string().max(120),
    recordInstanceId: z.string().max(120),
    degreeHint: degreeLevelSchema.nullable(),
    identityHint: z.string().max(300).nullable(),
    order: z.number().int().min(0),
  })
  .strict();

export const jobCandidateSchema = z
  .object({
    company: z.string().max(200).nullable(),
    role: z.string().max(200).nullable(),
    location: z.string().max(200).nullable(),
    externalJobId: z.string().max(200).nullable(),
    sourceUrl: z.string().max(2048).nullable(),
    evidence: z.enum(['json-ld', 'adapter', 'heuristic']),
  })
  .strict();

export const scanResultSchema = z
  .object({
    routeKey: z.string().max(500),
    origin: z.string().max(300),
    pageTitle: z.string().max(300),
    descriptors: z.array(fieldDescriptorSchema).max(300),
    recordInstances: z.array(recordInstanceInfoSchema).max(120),
    addActions: z
      .array(z.object({ section: sectionKindSchema, sectionInstanceId: z.string().max(120), label: z.string().max(200) }).strict())
      .max(20),
    adapterBindings: z
      .array(z.object({ fieldId: z.string().max(120), section: sectionKindSchema, field: z.string().max(60) }).strict())
      .max(300),
    orderFallbackSections: z.array(sectionKindSchema).max(12),
    jobCandidate: jobCandidateSchema.nullable(),
    adapterId: z.string().max(80).nullable(),
    adapterVersion: z.number().int().min(0).optional(),
    truncated: z.boolean(),
    truncationReason: z.string().max(200).nullable(),
    formFingerprint: z.string().max(120),
    coverageNotices: z.array(coverageNoticeSchema).max(30).optional(),
    diagnostics: z.array(z.string().max(200)).max(30).optional(),
  })
  .strict();

export const fillActionSchema = z
  .object({
    fieldId: z.string().min(1).max(120),
    source: fieldRefSchema,
    expectedFingerprint: z.string().max(120),
    kind: controlKindSchema,
    value: z.union([z.string().max(20_000), z.boolean(), z.array(z.string().max(300)).max(50)]),
    overwrite: z.union([z.literal(false), z.literal('user-approved')]),
    confirmationStamp: z.string().max(120).optional(),
  })
  .strict();

export const fieldOutcomeSchema = z.enum(['ready', 'filled', 'unchanged', 'preserved', 'pending', 'failed']);
export const reasonCodeSchema = z.enum([
  'READY_TO_FILL', 'FILLED_VERIFIED', 'VALUE_ALREADY_EQUAL', 'EXISTING_VALUE', 'SOURCE_MISSING',
  'AMBIGUOUS_FIELD', 'AMBIGUOUS_RECORD', 'AMBIGUOUS_OPTION', 'UNSUPPORTED_WIDGET',
  'PRECISION_MISMATCH', 'TEXT_TOO_LONG', 'REQUIRES_USER_ACTION', 'STALE_PAGE',
  'VALIDATION_FAILED', 'TIMEOUT', 'USER_CANCELLED', 'NO_MATCH', 'RULE_STALE',
]);

/** 进度与结果不携带字段值，只有 fieldId、结果与原因。 */
export const executionOutcomeSchema = z
  .object({
    stage:z.enum(['plan','execute','verify']).optional(),
    detail: feedbackDetailSchema.optional(),
    fieldId: z.string().max(120),
    outcome: fieldOutcomeSchema,
    reasonCode: reasonCodeSchema,
    message: z.string().max(300),
    elapsedMs: z.number().int().min(0),
  })
  .strict();

const expectedRevision = z.number().int().min(0);
const requestIdSchema = z.string().min(1).max(120);

export const profileDeleteTargetSchema = z.object({ kind: z.enum(['profile', 'version']), id: idSchema }).strict();
const passphraseSchema = z.string().max(1024).refine((value) => Array.from(value).length >= 12, '口令至少需要 12 个字符');
const newPassphrasePayload = z.object({ passphrase: passphraseSchema, confirmation: z.string().max(1024) }).strict().refine((value) => value.passphrase === value.confirmation, '两次口令不一致');

/** UI（popup.html / app.html）可以发给后台的消息。 */
export const uiMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('SAVE_EDITOR_DRAFT'), payload: editorDraftInputSchema.extend({ sessionId: idSchema }).strict() }).strict(),
  z.object({ type: z.literal('DELETE_EDITOR_DRAFT'), payload: z.object({ sessionId: idSchema, id: idSchema, expectedDraftRevision: z.number().int().min(1) }).strict() }).strict(),
  z.object({ type: z.literal('GET_DROPDOWN_FEATURE'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('SET_DROPDOWN_FEATURE'), payload: z.object({ enabled: z.boolean() }).strict() }).strict(),
  z.object({ type: z.literal('GET_VAULT_STATUS'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('SETUP_VAULT'), payload: newPassphrasePayload }).strict(),
  z.object({ type: z.literal('UNLOCK_VAULT'), payload: z.object({ passphrase: z.string().max(1024) }).strict() }).strict(),
  z.object({ type: z.literal('DISABLE_VAULT'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('LOCK_VAULT'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('TOUCH_VAULT'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('PREVIEW_BACKUP'), payload: z.object({ file: z.union([vaultEnvelopeSchema, backupFileImportSchema]), passphrase: z.string().max(1024).optional() }).strict() }).strict(),
  z.object({ type: z.literal('RESTORE_BACKUP'), payload: z.object({ previewId: idSchema, expectedRevision }).strict() }).strict(),
  z.object({ type: z.literal('PREVIEW_DRAFTS_PACKAGE'), payload: z.object({ file: vaultEnvelopeSchema, passphrase: z.string().min(1).max(1024) }).strict() }).strict(),
  z.object({
    type: z.literal('IMPORT_DRAFTS_PACKAGE'),
    payload: z.object({
      previewId: idSchema,
      expectedRevision,
      strategy: z.enum(['replace-all', 'skip-existing', 'save-as-new']),
    }).strict(),
  }).strict(),
  z.object({ type: z.literal('PREVIEW_CONFIRMATION'), payload: z.object({ runId: idSchema, fieldId: idSchema, source: fieldRefSchema, overwriteExisting: z.boolean() }).strict() }).strict(),
  z.object({ type: z.literal('EXECUTE_CONFIRMATION'), payload: z.object({ previewId: idSchema, approved: z.literal(true) }).strict() }).strict(),
  z.object({ type: z.literal('CANCEL_CONFIRMATION'), payload: z.object({ previewId: idSchema }).strict() }).strict(),
  z.object({ type: z.literal('PREVIEW_PROFILE_DELETE'), payload: z.object({ target: profileDeleteTargetSchema }).strict() }).strict(),
  z.object({ type: z.literal('STOP_PROFILE_RUNS'), payload: z.object({ target: profileDeleteTargetSchema }).strict() }).strict(),
  z.object({ type: z.literal('TRASH_PROFILE'), payload: z.object({ target: profileDeleteTargetSchema, replacementVersionId: idSchema.nullable(), expectedDraftRevision: z.number().int().min(1).nullable(), expectedDrafts: z.record(idSchema, z.number().int().min(1)), draftDisposition: z.enum(['detach', 'discard']), expectedRevision }).strict() }).strict(),
  z.object({ type: z.literal('PURGE_PROFILE_DIRECT'), payload: z.object({ permanentConfirmed: z.literal(true), target: profileDeleteTargetSchema, replacementVersionId: idSchema.nullable(), expectedDraftRevision: z.number().int().min(1).nullable(), expectedDrafts: z.record(idSchema, z.number().int().min(1)), draftDisposition: z.enum(['detach', 'discard']), expectedRevision }).strict() }).strict(),
  z.object({ type: z.literal('RESTORE_PROFILE_TRASH'), payload: z.object({ trashId: idSchema, useVersionId: idSchema.nullable().default(null), undo: z.boolean().default(false), expectedRevision }).strict() }).strict(),
  z.object({ type: z.literal('PURGE_PROFILE_TRASH'), payload: z.object({ trashId: idSchema.nullable(), expectedRevision }).strict() }).strict(),
  z.object({ type: z.literal('GET_TRASH_PROFILE'), payload: z.object({ versionId: idSchema }).strict() }).strict(),
  z.object({ type: z.literal('TRASH_APPLICATION'), payload: z.object({ recordId: idSchema, expectedRevision }).strict() }).strict(),
  z.object({ type: z.literal('RESTORE_APPLICATION'), payload: z.object({ recordId: idSchema, expectedRevision }).strict() }).strict(),
  z.object({ type: z.literal('PURGE_APPLICATION'), payload: z.object({ recordId: idSchema, expectedRevision }).strict() }).strict(),
  z.object({ type: z.literal('SET_RUN_HOME_DISMISSED'), payload: z.object({ runId: idSchema, dismissed: z.boolean(), expectedRevision }).strict() }).strict(),
  z.object({ type: z.literal('SET_FIELD_REVIEW_DECISION'), payload: z.object({ runId: idSchema, fieldId: idSchema, decision: z.enum(['keep-web','skip']).nullable() }).strict() }).strict(),
  z.object({ type: z.literal('INVALIDATE_RUN'), payload: z.object({ runId: idSchema }).strict() }).strict(),
  z.object({ type: z.literal('RESCAN_RUN'), payload: z.object({ runId: idSchema, profileVersionId: idSchema }).strict() }).strict(),
  z.object({ type: z.literal('FILL_FROM_RUN'), payload: z.object({ runId: idSchema }).strict() }).strict(),
  z.object({
    type: z.literal('SET_FIELD_USER_RESOLVED'),
    payload: z.object({ runId: idSchema, fieldId: idSchema, resolved: z.boolean() }).strict(),
  }).strict(),
  z.object({ type: z.literal('PREVIEW_PROFILE_IMPORT'), payload: z.object({ file: z.unknown(), passphrase: z.string().max(1024).optional() }).strict() }).strict(),
  z.object({ type: z.literal('EXPORT_PROFILE'), payload: z.object({ profileVersionId: idSchema, encrypted: z.boolean(), passphrase: z.string().max(1024).optional(), confirmation: z.string().max(1024).optional() }).strict().superRefine((value, ctx) => { if (value.encrypted && (!value.passphrase || Array.from(value.passphrase).length < 12 || value.passphrase !== value.confirmation)) ctx.addIssue({ code: 'custom', message: '加密导出口令至少 12 个字符，两次输入需一致。' }); }) }).strict(),
  z.object({ type:z.literal('AI_EXTRA_PREPARE'),payload:z.object({kind:z.enum(['connection','resume']),text:z.string().max(20000).optional()}).strict() }).strict(),
  z.object({ type:z.literal('AI_EXTRA_ANALYZE'),payload:z.object({previewId:z.string().max(120)}).strict() }).strict(),
  z.object({ type: z.literal('AI_STATUS'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('AI_WORKFLOW_LIMITS_GET'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('AI_WORKFLOW_LIMITS_SET'), payload: workflowLimitsUpdateSchema }).strict(),
  z.object({ type: z.literal('AI_WORKFLOW_STATUS'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('AI_WORKFLOW_CONSENT_PREPARE'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('AI_WORKFLOW_CONSENT_GRANT'), payload: z.object({previewId:z.string().uuid(),accepted:z.literal(true)}).strict() }).strict(),
  z.object({ type: z.literal('AI_WORKFLOW_REVOKE'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('AI_WORKFLOW_APPLY'), payload: z.object({runId:idSchema,targetId:idSchema,recordId:idSchema.optional(),remember:z.boolean().default(false)}).strict() }).strict(),
  z.object({ type: z.literal('AI_CONFIGURE'), payload: aiConfigureSchema }).strict(),
  z.object({ type: z.literal('AI_CLEAR'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('AI_CLEAR_CACHE'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('AI_PREPARE'), payload: z.object({runId:z.string().max(120)}).strict() }).strict(),
  z.object({ type: z.literal('AI_ANALYZE'), payload: z.object({previewId:z.string().max(120)}).strict() }).strict(),
  z.object({ type: z.literal('AI_CANCEL'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('AI_APPLY'), payload: aiApplySchema }).strict(),
  z.object({ type: z.literal('GET_STATE'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('GET_TARGET_TAB'), payload: z.object({}).strict() }).strict(),
  z.object({ type: z.literal('LIST_TARGET_TABS'), payload: z.object({}).strict() }).strict(),
  z.object({
    type: z.literal('IMPORT_PROFILE'),
    payload: z.object({ file: profileFileImportSchema, reviewedSources: z.array(fieldRefSchema).max(2100).default([]), expectedRevision, onConflict: z.enum(['reject', 'save-as-new']).default('reject') }).strict(),
  }).strict(),
  z.object({ type: z.literal('CREATE_PROFILE'), payload: z.object({ name: z.string().trim().min(1).max(200), data: profileDataSchema, reviewedSources: z.array(fieldRefSchema).max(2100).default([]), activate: z.boolean().default(true), sourceVersionId: idSchema.optional(), draftId: idSchema.optional(), draftRevision: z.number().int().min(1).optional(), documentSource: z.object({ name: z.string().min(1).max(200), format: z.enum(['pdf', 'docx', 'image']) }).strict().optional(), expectedRevision }).strict() }).strict(),
  z.object({ type: z.literal('CONFIRM_PROFILE_FACTS'), payload: z.object({ profileVersionId: idSchema, sources: z.array(fieldRefSchema).min(1).max(2100), expectedRevision }).strict() }).strict(),
  z.object({
    type: z.literal('SAVE_PROFILE'),
    payload: z.object({ profileId: z.string().max(120), name: z.string().max(200), data: profileDataSchema, reviewedSources: z.array(fieldRefSchema).max(2100).default([]), activate: z.boolean().default(true), sourceVersionId: idSchema.optional(), draftId: idSchema.optional(), draftRevision: z.number().int().min(1).optional(), baseVersionId: idSchema.optional(), expectedRevision }).strict(),
  }).strict(),
  z.object({
    type: z.literal('SET_ACTIVE_PROFILE'),
    payload: z.object({ profileVersionId: z.string().max(120), expectedRevision }).strict(),
  }).strict(),
  z.object({
    type: z.literal('PREPARE_RUN'),
    payload: z.object({
      targetTabId: z.number().int(),
      profileVersionId: z.string().max(120),
      mode: z.enum(['scan', 'fill']),
      applicationId: z.string().max(120).nullable().default(null),
    }).strict(),
  }).strict(),
  z.object({ type: z.literal('GET_TARGET_RUN'), payload: z.object({ tabId: z.number().int() }).strict() }).strict(),
  z.object({ type: z.literal('GET_RUN'), payload: z.object({ runId: z.string().max(120) }).strict() }).strict(),
  z.object({ type: z.literal('CANCEL_RUN'), payload: z.object({ runId: z.string().max(120) }).strict() }).strict(),
  z.object({
    type: z.literal('RETRY_FIELD'),
    payload: z.object({
      runId: z.string().max(120),
      fieldId: z.string().max(120),
      source: fieldRefSchema,
      remember: z.boolean(),
      overwriteExisting: z.boolean(),
    }).strict(),
  }).strict(),
  z.object({
    type: z.literal('BIND_RECORD'),
    payload: z.object({
      runId: z.string().max(120),
      recordInstanceId: z.string().max(120),
      recordId: idSchema,
      remember: z.boolean().default(false),
    }).strict(),
  }).strict(),
  z.object({
    type: z.literal('LOCATE_FIELD'),
    payload: z.object({ runId: z.string().max(120), fieldId: z.string().max(120) }).strict(),
  }).strict(),
  z.object({
    type: z.literal('DELETE_MAPPING'),
    payload: z.object({ mappingId: z.string().max(120), expectedRevision }).strict(),
  }).strict(),
  z.object({
    type: z.literal('UPSERT_APPLICATION'),
    payload: z.object({
      // 界面只提交用户可编辑的字段；dedupeKey、时间戳、证据与 timeline 由后台生成。
      record: applicationRecordBaseSchema
        .omit({ dedupeKey: true, timeline: true, createdAt: true, updatedAt: true, appliedAt: true, submissionEvidence: true })
        .extend({
          id: z.string().max(120).nullable(),
          appliedAt: z.null().default(null),
          submissionEvidence: z.null().default(null),
        })
        .strict(),
      expectedRevision,
      allowDuplicate: z.boolean().default(false),
    }).strict(),
  }).strict(),
  z.object({
    type: z.literal('CONFIRM_SUBMITTED'),
    payload: z.object({
      recordId: z.string().max(120),
      successSeen: z.literal(true),
      appliedAt: z.string().max(40),
      note: z.string().max(500).nullable().default(null),
      expectedRevision,
    }).strict(),
  }).strict(),
  z.object({
    type: z.literal('SET_APPLICATION_STATUS'),
    payload: z.object({
      recordId: z.string().max(120),
      status: applicationStatusSchema,
      blocker: blockerSchema.default('none'),
      reason: z.string().max(300).nullable().default(null),
      expectedRevision,
    }).strict(),
  }).strict(),
  z.object({
    type: z.literal('IMPORT_APPLICATIONS'),
    payload: z.object({
      records: z.array(applicationRecordSchema).max(5000),
      strategy: z.enum(['skip-identical', 'append-as-new', 'replace-by-id']),
      expectedRevision,
    }).strict(),
  }).strict(),
  z.object({
    type: z.literal('EXPORT_BACKUP'),
    payload: z.object({
      passphrase: passphraseSchema,
      confirmation: z.string().max(1024),
      includeDrafts: z.boolean().optional(),
      legacyQuestions: z.boolean().optional(),
    }).strict().refine((value) => value.passphrase === value.confirmation, '两次口令不一致'),
  }).strict(),
  z.object({
    type: z.literal('EXPORT_DRAFTS_PACKAGE'),
    payload: z.object({
      passphrase: passphraseSchema,
      confirmation: z.string().max(1024),
    }).strict().refine((value) => value.passphrase === value.confirmation, '两次口令不一致'),
  }).strict(),
  z.object({
    type: z.literal('IMPORT_BACKUP'),
    payload: z.object({ file: backupFileImportSchema, expectedRevision }).strict(),
  }).strict(),
  z.object({
    type: z.literal('SAVE_MAPPING'),
    payload: z.object({
      runId: z.string().max(120),
      fieldId: z.string().max(120),
      source: fieldRefSchema,
      recordSelector: recordSelectorSchema,
      expectedRevision,
    }).strict(),
  }).strict(),
]);

/** 内容脚本可回传已登记运行的扫描与进度、读取非敏感下拉开关，不能设置配置或调用管理接口。 */
export const contentMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('GET_DROPDOWN_FEATURE'), payload: z.object({}).strict() }).strict(),
  z.object({
    type: z.literal('REGISTER_DOCUMENT'),
    payload: z.object({ url: z.string().max(2048), title: z.string().max(300), contentVersion: z.string().max(40) }).strict(),
  }).strict(),
  z.object({
    type: z.literal('RUN_PROGRESS'),
    payload: z.object({
      runId: z.string().max(120),
      nonce: z.string().max(120),
      seq: z.number().int().min(0),
      completed: z.number().int().min(0),
      total: z.number().int().min(0),
      outcome: executionOutcomeSchema.nullable(),
    }).strict(),
  }).strict(),
  z.object({
    type: z.literal('RUN_FINISHED'),
    payload: z.object({
      runId: z.string().max(120),
      nonce: z.string().max(120),
      seq: z.number().int().min(0),
      phase: z.enum(['completed', 'cancelled', 'interrupted', 'failed']),
      outcomes: z.array(executionOutcomeSchema).max(400),
      message: z.string().max(300).nullable(),
    }).strict(),
  }).strict(),
]);

/** 后台发给内容脚本的命令。 */
export const backgroundCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('CHECK_FIELD'), payload: z.object({ runId: idSchema, nonce: idSchema, fieldId: idSchema }).strict() }).strict(),
  z.object({
    type: z.literal('SCAN_PAGE'),
    payload: z.object({ runId: z.string().max(120), nonce: z.string().max(120) }).strict(),
  }).strict(),
  z.object({
    type: z.literal('EXECUTE_PLAN'),
    payload: z.object({
      runId: z.string().max(120),
      nonce: z.string().max(120),
      planRevision: z.number().int().min(0),
      actions: z.array(fillActionSchema).max(300),
      addRecordActions: z
        .array(z.object({ section: sectionKindSchema, sectionInstanceId: z.string().max(120), count: z.number().int().min(1).max(5) }).strict())
        .max(10),
      budgetMs: z.number().int().min(1000).max(120_000),
    }).strict(),
  }).strict(),
  z.object({
    type: z.literal('ADD_RECORDS'),
    payload: z.object({
      runId: z.string().max(120),
      nonce: z.string().max(120),
      requests: z
        .array(z.object({ section: sectionKindSchema, sectionInstanceId: z.string().max(120), count: z.number().int().min(1).max(5) }).strict())
        .max(10),
    }).strict(),
  }).strict(),
  z.object({
    type: z.literal('CANCEL_EXECUTION'),
    payload: z.object({ runId: z.string().max(120), nonce: z.string().max(120) }).strict(),
  }).strict(),
  z.object({
    type: z.literal('HIGHLIGHT_FIELD'),
    payload: z.object({ runId: z.string().max(120), nonce: z.string().max(120), fieldId: z.string().max(120) }).strict(),
  }).strict(),
  z.object({
    type: z.literal('PING_RUN'),
    payload: z.object({ runId: z.string().max(120), nonce: z.string().max(120) }).strict(),
  }).strict(),
]);

export type UiMessage = z.infer<typeof uiMessageSchema>;
export type ContentMessage = z.infer<typeof contentMessageSchema>;
export type BackgroundCommand = z.infer<typeof backgroundCommandSchema>;
export type ScanResult = z.infer<typeof scanResultSchema>;
export type ExecutionOutcome = z.infer<typeof executionOutcomeSchema>;
export type RecordInstanceInfo = z.infer<typeof recordInstanceInfoSchema>;

export interface Envelope<T> {
  protocolVersion: typeof PROTOCOL_VERSION;
  requestId: string;
  type: string;
  payload: T;
}

export type Reply<T> =
  | { ok: true; requestId: string; data: T }
  | { ok: false; requestId: string; error: { code: string; message: string } };

export const envelopeShellSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: requestIdSchema,
    type: z.string().min(1).max(60),
    payload: z.unknown(),
  })
  .strict();

export function makeEnvelope<T>(type: string, payload: T, requestId?: string): Envelope<T> {
  return {
    protocolVersion: PROTOCOL_VERSION,
    requestId: requestId ?? newRequestId(),
    type,
    payload,
  };
}

export function newRequestId(): string {
  return crypto.randomUUID();
}

export function failure(requestId: string, code: string, message: string): Reply<never> {
  return { ok: false, requestId, error: { code, message } };
}

export function success<T>(requestId: string, data: T): Reply<T> {
  return { ok: true, requestId, data };
}

/** 管理接口只接受扩展自己的 popup.html / app.html。 */
export function isTrustedUiSender(sender: chrome.runtime.MessageSender, extensionId: string): boolean {
  if (sender.id !== extensionId) return false;
  if (sender.tab !== undefined && sender.frameId !== undefined && sender.frameId !== 0) return false;
  const url = sender.url ?? '';
  if (!url.startsWith(`chrome-extension://${extensionId}/`)) return false;
  const path = url.slice(`chrome-extension://${extensionId}/`.length).split(/[?#]/)[0];
  return path === 'popup.html' || path === 'app.html';
}

/** 内容脚本必须来自真实标签页的主框架。 */
export function isContentSender(sender: chrome.runtime.MessageSender, extensionId: string): boolean {
  if (sender.id !== extensionId) return false;
  if (!sender.tab || sender.tab.id === undefined) return false;
  if (sender.frameId !== 0) return false;
  const url = sender.url ?? '';
  return url.startsWith('http://') || url.startsWith('https://');
}
