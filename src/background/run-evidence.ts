import { z } from 'zod';
import { fieldDescriptorSchema } from '../shared/protocol';
import { fieldRefSchema, fieldResultSchema } from '../shared/schemas';
import type { RunSnapshot } from './coordinator';
import type { FieldRef } from '../shared/types';

type Evidence = Pick<RunSnapshot, 'diagnosticContext' | 'descriptors'>;
const sourceSchema = fieldRefSchema.omit({ recordId: true });
const reasonsSchema = z.array(z.enum(['user-rule', 'site-adapter', 'section-alias', 'placeholder-hint', 'name-hint', 'manual-binding', 'custom-alias', 'ai-semantic'])).max(8);
const candidateSchema = z.object({ source: sourceSchema, score: z.number(), reasons: reasonsSchema }).strict();
const formItemRootSchema = z.enum(['ud-formily-item', 'atsx-form-item', 'form-item', 'am-list-item', 'none']);
/** 引擎内固定文案；拒绝任意 DOM/用户自由文本混入会话缓存。 */
const ENGINE_UNSUPPORTED_REASONS = [
  '内嵌页面（iframe）需要手动处理',
  '富文本编辑器暂不支持自动填写',
  '多选列表需要手动选择',
  '附件需要你自己上传',
  '这是页面自定义的控件，扩展无法安全操作',
  '声明与授权类勾选需要你自己确认',
  '这是网站自定义的日期选择器，扩展不会去点它的日历，请手动选择',
  '敏感信息默认不自动填写；只有履历明确保存且当前站点经过精确适配时才会使用',
  '网页将此字段设为禁用或只读，请在网页中处理或修改来源资料',
] as const;
const unsupportedReasonSchema = z.enum(ENGINE_UNSUPPORTED_REASONS);
const cachedEvidenceSchema = fieldDescriptorSchema.shape.evidence.unwrap().extend({
  formItemRoot: formItemRootSchema.nullable().optional(),
}).strict();
const cachedFieldSchema = fieldDescriptorSchema.pick({
  fieldId: true, label: true, section: true, controlKind: true, datePrecision: true,
  required: true, empty: true, disabled: true, readOnly: true, visible: true,
}).extend({
  options: z.number().int().min(0).max(400),
  unsupportedReason: unsupportedReasonSchema.nullable(),
  recordInstanceId: z.literal('archived-group').nullable(),
  evidence: cachedEvidenceSchema.nullable(),
  matchEvidence: z.union([
    candidateSchema.extend({ kind: z.literal('matched'), score: z.number().nullable() }),
    z.object({
      kind: z.literal('rejected'),
      reasonCode: fieldResultSchema.shape.reasonCode,
      message: z.literal(''),
      candidates: z.array(candidateSchema).max(5),
    }).strict(),
  ]).nullable(),
}).strict();
const entrySchema = z.object({
  capturedAt: z.number().int().min(0),
  evidence: z.object({
    diagnosticContext: z.object({
      adapterId: z.string().max(80).nullable(),
      adapterVersion: z.number().int().min(0).nullable(),
      truncated: z.boolean(),
      truncationReason: z.null(),
    }).strict(),
    descriptors: z.array(cachedFieldSchema).max(300),
  }).strict(),
}).strict();
const PREFIX = 'applygo.run-evidence.';
const LIMIT = 10;
let queue: Promise<void> = Promise.resolve();
let lastCapturedAt = 0;
const source = (ref: FieldRef): FieldRef => ({ section: ref.section, field: ref.field });

function sanitizeUnsupportedReason(value: string | null): typeof ENGINE_UNSUPPORTED_REASONS[number] | null {
  if (!value) return null;
  const parsed = unsupportedReasonSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function sanitizeEvidence(
  evidence: NonNullable<RunSnapshot['descriptors'][number]['evidence']> | null,
): z.infer<typeof cachedEvidenceSchema> | null {
  if (!evidence) return null;
  const formItemRoot = evidence.formItemRoot == null
    ? null
    : (formItemRootSchema.safeParse(evidence.formItemRoot).success ? evidence.formItemRoot : 'none');
  return {
    labelSource: evidence.labelSource.slice(0, 40),
    sectionSource: evidence.sectionSource,
    sectionHeading: evidence.sectionHeading,
    componentId: evidence.componentId,
    formItemRoot,
  };
}

/** Session-only evidence survives worker sleep; no page values, raw DOM or resume record IDs. */
export async function saveRunEvidence(runId: string, snapshot: RunSnapshot): Promise<void> {
  const session = chrome.storage.session;
  if (!session || !snapshot.diagnosticContext) return;
  const evidence: Evidence = {
    diagnosticContext: { ...snapshot.diagnosticContext, truncationReason: null },
    descriptors: snapshot.descriptors.map((field) => {
      const decision = field.matchEvidence;
      return {
        fieldId: field.fieldId, label: field.label, section: field.section,
        controlKind: field.controlKind, datePrecision: field.datePrecision,
        required: field.required, empty: field.empty, disabled: field.disabled,
        readOnly: field.readOnly, visible: field.visible, options: field.options,
        evidence: sanitizeEvidence(field.evidence ?? null),
        unsupportedReason: sanitizeUnsupportedReason(field.unsupportedReason),
        // Opaque grouping membership is sufficient for exported diagnosis; never restore bindings.
        recordInstanceId: field.recordInstanceId === null ? null : 'archived-group',
        matchEvidence: !decision ? null : decision.kind === 'matched'
          ? { ...decision, source: source(decision.source) }
          : {
            ...decision,
            message: '',
            candidates: decision.candidates.slice(0, 5).map((candidate) => ({
              ...candidate, source: source(candidate.source),
            })),
          },
      };
    }),
  };
  queue = queue.catch(() => undefined).then(async () => {
    lastCapturedAt = Math.max(Date.now(), lastCapturedAt + 1);
    await session.set({ [PREFIX + runId]: { capturedAt: lastCapturedAt, evidence } });
    const entries = Object.entries(await session.get(null))
      .filter(([key]) => key.startsWith(PREFIX))
      .map(([key, value]) => ({ key, value: entrySchema.safeParse(value) }))
      .sort((a, b) => (b.value.success ? b.value.data.capturedAt : 0) - (a.value.success ? a.value.data.capturedAt : 0));
    const excess = entries.slice(LIMIT).map((entry) => entry.key);
    if (excess.length) await session.remove(excess);
  });
  // Cache failures must not turn a successful form operation into an execution error.
  await queue.catch(() => undefined);
}

export async function loadRunEvidence(runId: string): Promise<Evidence | undefined> {
  try {
    if (!chrome.storage.session) return undefined;
    const stored = (await chrome.storage.session.get(PREFIX + runId))[PREFIX + runId];
    const parsed = entrySchema.safeParse(stored);
    return parsed.success ? parsed.data.evidence : undefined;
  } catch { return undefined; }
}
