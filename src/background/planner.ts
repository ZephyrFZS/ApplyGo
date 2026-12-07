import type { SemanticBinding } from '../shared/semantic-plan';
import { questionScopeAllowed } from '../shared/question-scope';
import { languageRecordProjection } from './language-record-projection';
import {academicScore} from '../shared/resume/grades';
import { derivationVersionFor, isDerivedFact } from '../shared/fact-resolution';
import { authorizeFill } from '../shared/applygo/authorization';
import { getCatalogField, getSection, isRepeatedSection, readFieldValue, getSourceField } from '../shared/field-catalog';
import { bindRecords, matchField, matchSemanticField, type MatchContext, type RecordInstance, type RecordSummary } from '../shared/matching';
import { projectValue } from '../shared/projection';
import type { ScanResult } from '../shared/protocol';
import type {
  FieldDescriptor, FieldRef, FieldResult, FillAction, KnownSection, ProfileData, ProfileFile,
  SavedMapping, SectionKind,
} from '../shared/types';

/** 由扫描结果与履历生成有依据的填写计划。纯函数，便于单元测试。 */

export interface PlanOptions {
  scan: ScanResult;
  scopeKeys?: string[];
  profile: ProfileFile;
  rules: SavedMapping[];
  /** 用户本轮手动绑定：fieldId -> 用户明确选定的完整 FieldRef。 */
  manualBindings?: Map<string, FieldRef>;
  /** Internal, validated source proposals; never model values/record IDs or user authorization. */
  semanticBindings?: Map<string, SemanticBinding>;
  /** 允许覆盖已有不同值的字段（必须由用户针对该项发起）。 */
  overwriteFieldIds?: Set<string>;
  /** 只为这些 fieldId 生成动作；为空表示全部。 */
  onlyFieldIds?: Set<string>;
  /** 用户为整组网页经历指定的履历记录：recordInstanceId -> recordId。 */
  userRecordBindings?: Map<string, string>;
  /** Internal preview/consumed-grant path only, never accepted from page messages. */
  confirmationFieldIds?: Set<string>;
}

export interface PlanResult {
  /** Empty language section: add one authorized slot, then inspect its semantics. */
  languageProbe?: boolean;
  matchEvidence: Record<string, import('../shared/matching').MatchDecision>;
  actions: FillAction[];
  results: FieldResult[];
  addRequests: Array<{ section: SectionKind; sectionInstanceId: string; count: number }>;
  recordBindingNotes: string[];
  /** 网页记录数超过履历且整条记录仍为空；详情页会按记录折叠展示。 */
  excessEmptyRecordInstanceIds: string[];
}

const REPEATED_SECTIONS: KnownSection[] = [
  'education', 'workExperiences', 'internships', 'projects', 'languages', 'awards', 'publications', 'certificates',
  'familyMembers', 'campusRoles',
];

/** Missing metadata fails closed; every automatic path shares the same lower bounds. */
function authorizeSource(data: ProfileData, source: FieldRef, origin: string, scopeKeys?: string[]) {
  if (source.section === 'customFields') {
    const field = data.customFields.find(item=>item.id===source.recordId);
    if (field && !questionScopeAllowed(field,scopeKeys)) return { kind: 'deny' as const, reason: 'DOMAIN_MISMATCH' as const };
  }
  const configured = source.section === 'customFields'
    ? data.customFields.find((field) => field.id === source.recordId)
    : data.fieldAuthorizations.find((policy) => policy.source.section === source.section && policy.source.field === source.field && policy.source.recordId === source.recordId);
  const catalog = getSourceField(data, source);
  const value = readFieldValue(data, source);
  return authorizeFill({
    metadata: {
      fillPolicy: 'auto', confirmedAt: null, applicableDomains: [], ...configured,
      ...(isDerivedFact(data,source)&&(!configured||!('derivationVersion' in configured)||configured.derivationVersion!==derivationVersionFor(source))?{confirmedAt:null}:{}),
      sensitive: configured?.sensitive === true || catalog?.sensitiveAutofill === true,
      decisionField: configured?.decisionField === true || catalog?.requiresConfirmation === true || (source.section === 'preferences' && ['currentSalary', 'expectedSalary', 'acceptsRelocation', 'availabilityText'].includes(source.field)),
    },
    value: value.kind === 'missing' ? null : value.value, origin, blockedTarget: !catalog,
  });
}

function identityOf(section: KnownSection, record: Record<string, unknown>): string {
  const value = record['school'] ?? record['company'] ?? record['name'] ?? record['language'] ?? '';
  return typeof value === 'string' ? value : '';
}

export function recordSummaries(data: ProfileData, section: KnownSection): RecordSummary[] {
  const list = (data as unknown as Record<string, unknown>)[section];
  if (!Array.isArray(list)) return [];
  return (list as Array<Record<string, unknown>>).map((record) => ({
    id: String(record['id']),
    primary: record['primary'] === true,
    degreeLevel: section === 'education' ? ((record['degreeLevel'] as RecordSummary['degreeLevel']) ?? null) : null,
    identity: identityOf(section, record),
  }));
}

function resultFor(
  descriptor: FieldDescriptor,
  outcome: FieldResult['outcome'],
  reasonCode: FieldResult['reasonCode'],
  source: FieldRef | null = null,
): FieldResult {
  return {
    fieldId: descriptor.fieldId,
    section: descriptor.section,
    source,
    outcome,
    reasonCode,
    label: descriptor.label,
    elapsedMs: 0,
    stage: 'plan',
  };
}

export function planRun(options: PlanOptions): PlanResult {
  const { scan, profile } = options;
  const data = profile.data;
  // 2) 适配器绑定（仍需通过白名单校验）。
  const adapterBindings = new Map<string, Omit<FieldRef, 'recordId'>>();
  for (const binding of scan.adapterBindings) {
    if (binding.section === 'unknown') continue;
    const section = binding.section as KnownSection;
    if (!getCatalogField(section, binding.field)) continue;
    adapterBindings.set(binding.fieldId, { section, field: binding.field });
  }
  // Section-level facts (for example "no work experience") can inherit a
  // structural record ID. Only explicit, catalog-validated non-record bindings
  // justify excluding such a container; unknown or mixed record fields stay.
  const recordInstances = scan.recordInstances.filter(instance => {
    const fields = scan.descriptors.filter(d => d.recordInstanceId === instance.recordInstanceId);
    return !fields.length || !fields.every(d => {
      const binding = adapterBindings.get(d.fieldId);
      return binding && binding.section !== instance.section && !isRepeatedSection(binding.section);
    });
  });
  const languageProjection = languageRecordProjection(scan, data);
  const summariesFor = (section: KnownSection, includeExplicit = false) => {
    const records = recordSummaries(data, section);
    if (section !== 'languages' || !languageProjection) return records;
    const explicit = includeExplicit ? new Set(recordInstances.filter(i => i.section === 'languages')
      .map(i => options.userRecordBindings?.get(i.recordInstanceId)).filter(Boolean)) : new Set<string>();
    return records.filter(r => languageProjection.ids.includes(r.id) || explicit.has(r.id));
  };

  // 1) 重复经历绑定。
  const recordBindings = new Map<string, ReturnType<typeof bindRecords> extends Map<string, infer V> ? V : never>();
  const recordBindingNotes: string[] = [...(scan.diagnostics ?? [])];
  const excessEmptyRecordInstanceIds = new Set<string>();
  const excessCounts = new Map<KnownSection, number>();
  for (const section of REPEATED_SECTIONS) {
    const instances: RecordInstance[] = recordInstances
      .filter((instance) => instance.section === section)
      .map((instance) => ({
        recordInstanceId: instance.recordInstanceId,
        degreeHint: instance.degreeHint,
        identityHint: instance.identityHint,
        order: instance.order,
      }));
    if (instances.length === 0) continue;
    const summaries = section === 'languages' && languageProjection?.conflict
      ? recordSummaries(data, section) : summariesFor(section, true);
    const defaultRecordId = summaries.find((record) => record.primary)?.id;
    const bound = bindRecords(instances, summaries, {
      allowOrderFallback: scan.orderFallbackSections.includes(section),
      ...(defaultRecordId ? { defaultRecordId } : {}),
      ...(options.userRecordBindings ? { userBindings: options.userRecordBindings } : {}),
    });
    for (const [key, value] of bound) {
      if (section === 'languages' && languageProjection?.conflict && !options.userRecordBindings?.has(key)) {
        recordBindings.set(key, { ok: false, reasonCode: 'AMBIGUOUS_RECORD', message: '同一语种的能力资料不一致，请明确选择一条来源' });
        recordBindingNotes.push('同一语种的能力资料不一致，请明确选择一条来源');
        continue;
      }
      recordBindings.set(key, value);
      if (!value.ok) {
        const fields = scan.descriptors.filter((descriptor) => descriptor.recordInstanceId === key);
        const excessEmpty = value.reasonCode === 'SOURCE_MISSING' && fields.length > 0 && fields.every((field) => field.empty);
        if (excessEmpty) {
          excessEmptyRecordInstanceIds.add(key);
          excessCounts.set(section, (excessCounts.get(section) ?? 0) + 1);
        } else {
          recordBindingNotes.push(`${getSection(section)?.label ?? section}：${value.message}`);
        }
      }
    }
  }
  for (const [section, count] of excessCounts) {
    recordBindingNotes.push(
      recordSummaries(data, section).length === 0
        ? `${getSection(section)?.label ?? section}：履历尚未添加此类经历，网页字段保持原样；如需填写，请先在档案中补充并核对。`
        : `${getSection(section)?.label ?? section}：网页多出 ${count} 条完全空白的记录，履历中没有对应经历；详情已按记录折叠，请在网页删除空记录或手动补充。`,
    );
  }


  const context: MatchContext = {
    data,
    profileId: profile.profileId,
    origin: scan.origin,
    scopeKeys: options.scopeKeys,
    rules: options.rules,
    adapterBindings,
    manualBindings: options.manualBindings ?? new Map(),
    recordBindings,
  };

  const matchEvidence: PlanResult['matchEvidence'] = {};
  const actions: FillAction[] = [];
  const results: FieldResult[] = [];

  for (const descriptor of scan.descriptors) {
    if (options.onlyFieldIds && !options.onlyFieldIds.has(descriptor.fieldId)) continue;

    if (descriptor.controlKind === 'unsupported') {
      results.push({...resultFor(descriptor, 'pending', 'UNSUPPORTED_WIDGET'),detail:{code:'unsupported_control',stage:'plan'}});
      continue;
    }
    if (descriptor.sensitive) {
      // 默认仍不碰敏感字段。只有用户主动保存在履历中的少数白名单字段，且
      // 当前站点适配器给出明确绑定时才继续；通用别名和手动规则都不能放宽。
      const explicit = adapterBindings.get(descriptor.fieldId);
      const allowed = explicit ? getCatalogField(explicit.section, explicit.field)?.sensitiveAutofill === true : false;
      if (!allowed) {
        results.push({...resultFor(descriptor, 'pending', 'REQUIRES_USER_ACTION'),detail:{code:'sensitive_target',stage:'plan'}});
        continue;
      }
    }
    if (descriptor.disabled || descriptor.readOnly || !descriptor.visible) {
      results.push({...resultFor(descriptor, 'pending', 'REQUIRES_USER_ACTION'),detail:{code:descriptor.disabled?'disabled':descriptor.readOnly?'readonly':'not_visible',stage:'plan'}});
      continue;
    }

    let decision = matchField(descriptor, context);
    const semantic = !scan.truncated && options.semanticBindings?.get(descriptor.fieldId);
    if (semantic) decision = matchSemanticField(descriptor, context, decision, semantic);
    matchEvidence[descriptor.fieldId] = decision;
    if (decision.kind === 'rejected') {
      results.push({...resultFor(descriptor, 'pending', decision.reasonCode),...(decision.reasonCode==='SOURCE_MISSING'?{detail:{code:'source_unavailable' as const,stage:'plan' as const}}:{})});
      continue;
    }
    if (descriptor.sensitive) {
      const explicit = adapterBindings.get(descriptor.fieldId);
      if (!explicit || decision.source.section !== explicit.section || decision.source.field !== explicit.field) {
        results.push({...resultFor(descriptor, 'pending', 'REQUIRES_USER_ACTION'),detail:{code:'sensitive_target',stage:'plan'}});
        continue;
      }
    }

    const catalogField = getSourceField(data, decision.source);
    if (!catalogField) {
      results.push(resultFor(descriptor, 'pending', 'NO_MATCH', decision.source));
      continue;
    }

    const value = readFieldValue(data, decision.source);
    const authorization = authorizeSource(data, decision.source, scan.origin, options.scopeKeys);
    const confirmedOnce = authorization.kind === 'confirm' && options.confirmationFieldIds?.has(descriptor.fieldId) === true;
    if (authorization.kind !== 'allow' && !confirmedOnce) {
      results.push({ ...resultFor(descriptor, 'pending', value.kind === 'missing' ? 'SOURCE_MISSING' : 'REQUIRES_USER_ACTION', decision.source), ...(value.kind==='missing'?{detail:{code:'value_missing' as const,stage:'plan' as const}}:{}),authorizationReason: value.kind === 'missing' ? 'SOURCE_MISSING' as const : authorization.reason });
      continue;
    }
    const education=decision.source.section==='education'?data.education.find(record=>record.id===decision.source.recordId):undefined;
    const projection = projectValue(value, descriptor, confirmedOnce ? { ...catalogField, requiresConfirmation: false } : catalogField,education?academicScore(education).scale:undefined);
    if (!projection.ok) {
      results.push({...resultFor(descriptor, 'pending', projection.reasonCode, decision.source),...(projection.detail?{detail:projection.detail}:{})});
      continue;
    }

    actions.push({
      fieldId: descriptor.fieldId,
      source: decision.source,
      expectedFingerprint: descriptor.semanticFingerprint,
      kind: descriptor.controlKind,
      value: projection.value,
      overwrite: options.overwriteFieldIds?.has(descriptor.fieldId) ? 'user-approved' : false,
    });
  }

  // “至今”常同时呈现为一个不可填写的结束日期框和一个复选框。复选框已经能
  // 完整表达履历中的 present=true 时，不再把同一来源的空日期框重复列为待处理。
  const presentCheckboxSources = new Set(
    actions
      .filter((action) => action.kind === 'checkbox' && action.value === true)
      .map((action) => `${action.source.section}::${action.source.recordId ?? ''}::${action.source.field}`),
  );
  const checkedPresentRecordInstances = new Set(
    scan.descriptors
      .filter((descriptor) => descriptor.controlKind === 'checkbox' && !descriptor.empty && /至今$/.test(descriptor.normalizedLabel))
      .map((descriptor) => descriptor.recordInstanceId)
      .filter((id): id is string => Boolean(id)),
  );
  // 真实 Phoenix 会先把结束日期框标成 disabled/readOnly，再把同记录的“至今”
  // 复选框作为唯一可写控件。前者因此在字段匹配前就产生 source=null，不能只靠
  // 来源字段去重；只要本轮已经计划勾选同记录的“至今”，结构上也已完整表达结束状态。
  for (const action of actions) {
    if (action.kind !== 'checkbox' || action.value !== true) continue;
    const descriptor = scan.descriptors.find((item) => item.fieldId === action.fieldId);
    if (descriptor?.recordInstanceId && /至今$/.test(descriptor.normalizedLabel)) {
      checkedPresentRecordInstances.add(descriptor.recordInstanceId);
    }
  }
  const representedResults = results.filter((result) => {
    if (result.reasonCode !== 'REQUIRES_USER_ACTION') return true;
    const descriptor = scan.descriptors.find((item) => item.fieldId === result.fieldId);
    if (!descriptor || (descriptor.controlKind !== 'date-picker' && descriptor.controlKind !== 'date' && descriptor.controlKind !== 'month')) {
      return true;
    }
    const endDateDescriptor = descriptor.datePart?.edge === 'end' || /(?:结束|截止|终止|离职)时间/.test(descriptor.normalizedLabel);
    if (endDateDescriptor && descriptor.recordInstanceId !== null && checkedPresentRecordInstances.has(descriptor.recordInstanceId)) {
      return false;
    }
    if (!result.source) return true;
    const key = `${result.source.section}::${result.source.recordId ?? ''}::${result.source.field}`;
    return !presentCheckboxSources.has(key) && !(
      result.source.field === 'endDate' &&
      descriptor.recordInstanceId !== null &&
      checkedPresentRecordInstances.has(descriptor.recordInstanceId)
    );
  });

  // 3) 新增经历：只有适配器提供按钮的分区才请求，且不超过履历实际条数。
  const addRequests: PlanResult['addRequests'] = [];
  let languageProbe = false;
  const addSectionsSeen = new Set<string>();
  for (const action of scan.addActions) {
    if (action.section === 'unknown') continue;
    const section = action.section as KnownSection;
    if (section === 'languages' && languageProjection?.conflict) continue;
    if (!getSection(section)) continue;
    if (addSectionsSeen.has(section)) continue;
    addSectionsSeen.add(section);
    const selfIntroduction = section === 'selfIntroduction';
    if (!selfIntroduction && !isRepeatedSection(section)) continue;
    // Adding blank record slots is also a page mutation. Require an auto-authorized
    // fact in every record; do not filter/reorder records and risk binding them incorrectly.
    const eligible = selfIntroduction
      ? authorizeSource(data, { section: 'selfIntroduction', field: 'text' }, scan.origin).kind === 'allow'
      : summariesFor(section).every((record) => data.fieldAuthorizations.some((policy) => policy.source.section === section && policy.source.recordId === record.id &&
        (section !== 'languages' || !languageProjection || languageProjection.fields.has(policy.source.field)) &&
        authorizeSource(data, policy.source, scan.origin).kind === 'allow'));
    if (!eligible) continue;
    const pageCount = selfIntroduction
      ? Number(scan.descriptors.some((descriptor) => descriptor.section === section))
      : recordInstances.filter((instance) => instance.section === section).length;
    const profileCount = selfIntroduction
      ? Number(Boolean(data.selfIntroduction?.trim()))
      : summariesFor(section).length;
    const missing = profileCount - pageCount;
    if (missing > 0) {
      const probe = section === 'languages' && !scan.descriptors.some(d => d.section === 'languages');
      if (probe) languageProbe = true;
      addRequests.push({ section, sectionInstanceId: action.sectionInstanceId, count: selfIntroduction || probe ? 1 : Math.min(missing, 5) });
    }
  }

  return {
    languageProbe,
    actions,
    results: representedResults,
    matchEvidence,
    addRequests,
    recordBindingNotes,
    excessEmptyRecordInstanceIds: [...excessEmptyRecordInstanceIds],
  };
}

/** A retry has a single explicit source; source and projected value must stay inseparable. */
export function planFieldRetry(input: {
  scan: ScanResult;
  scopeKeys?: string[];
  profile: ProfileFile;
  fieldId: string;
  source: FieldRef;
  overwriteExisting: boolean;
  confirmedOnce?: boolean;
}): PlanResult {
  return planRun({
    scan: input.scan,
    scopeKeys: input.scopeKeys,
    profile: input.profile,
    rules: [],
    confirmationFieldIds: input.confirmedOnce ? new Set([input.fieldId]) : new Set(),
    manualBindings: new Map([[input.fieldId, input.source]]),
    onlyFieldIds: new Set([input.fieldId]),
    overwriteFieldIds: input.overwriteExisting ? new Set([input.fieldId]) : new Set(),
  });
}
