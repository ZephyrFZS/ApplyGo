import type { DegreeLevel, EndDate, PartialDate, ProfileData } from '../types';
import type { ParsedResumeRecord, ResumeSection } from './structure';
import { isResumePresent, parseResumeDateToken } from './dates';

export type PendingFieldKey =
  | 'school'
  | 'degreeLevel'
  | 'academicDegree'
  | 'major'
  | 'department'
  | 'company'
  | 'title'
  | 'city'
  | 'name'
  | 'role'
  | 'startDate'
  | 'endDate'
  | 'description';

export interface PendingFieldOffer {
  key: PendingFieldKey;
  label: string;
  raw: string;
  /** 将写入草稿的展示值 */
  display: string;
  /** 默认是否勾选（仅草稿为空时） */
  defaultSelected: boolean;
  /** 不可选原因：冲突、无法解析、草稿已有等 */
  blockedReason?: string;
}

export interface PendingConflictOffer {
  key: PendingFieldKey;
  label: string;
  candidates: string[];
  /** 与 candidates 对齐的展示文案 */
  displays: string[];
}

export interface PendingReplaceOffer {
  key: PendingFieldKey;
  label: string;
  raw: string;
  display: string;
  existingDisplay: string;
}

export interface PendingRecordAnalysis {
  section: ResumeSection;
  sectionLabel: string;
  writeCta: string;
  title: string;
  writable: PendingFieldOffer[];
  conflicts: PendingConflictOffer[];
  replaceable: PendingReplaceOffer[];
  /** @deprecated 同 replaceable 的提示形态，保留兼容旧调用 */
  skippedExisting: PendingFieldOffer[];
  stillMissing: string[];
}

export interface PendingTargetOption {
  id: string;
  summary: string;
  recordId: string | null;
}

export interface PendingAdoptUndo {
  recordIndex: number;
  recordBefore: ParsedResumeRecord;
  section: ResumeSection;
  /** null = 新建后删除 */
  previousRecord: unknown | null;
  recordId: string;
  created: boolean;
  afterRecord?: Record<string, unknown>;
  written?: Array<{ key: PendingFieldKey; label: string; rawKeys: string[] }>;
}

export interface PendingAdoptResult {
  writtenLabels: string[];
  skippedMessages: string[];
  stillMissing: string[];
  recordId: string;
  targetSummary: string;
  undo: PendingAdoptUndo;
  /** 采用后是否仍保留待补条（有残留缺口或字段） */
  keepPending: boolean;
}

export interface PendingAdoptPreview {
  lines: string[];
  writeCount: number;
  buttonLabel: string;
}

export const PENDING_SECTION_OPTIONS: Array<{ section: ResumeSection; label: string }> = [
  { section: 'education', label: '教育经历' },
  { section: 'workExperiences', label: '工作经历' },
  { section: 'internships', label: '实习经历' },
  { section: 'projects', label: '项目经历' },
];

const DEGREE_LABEL: Record<DegreeLevel, string> = {
  bachelor: '本科',
  master: '硕士',
  doctor: '博士',
  associate: '大专',
  other: '其他',
};

const SECTION_LABEL: Record<ResumeSection, string> = {
  education: '教育经历',
  workExperiences: '工作经历',
  internships: '实习经历',
  projects: '项目经历',
};

export function pendingSectionLabel(section: ResumeSection): string {
  return SECTION_LABEL[section];
}

function parseResumeDate(text: string | undefined): PartialDate | null {
  return parseResumeDateToken(text);
}

function isPresent(text: string | undefined): boolean {
  return isResumePresent(text);
}

export function normalizeResumeDegree(value: string | undefined): DegreeLevel | undefined {
  const text = value?.trim().toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ') ?? '';
  const aliases: Record<string, DegreeLevel> = {
    bachelor: 'bachelor', master: 'master', phd: 'doctor', 'ph.d.': 'doctor', doctor: 'doctor', doctorate: 'doctor',
    associate: 'associate', other: 'other', 本科: 'bachelor', 学士: 'bachelor', 本科学历: 'bachelor', 学士学位: 'bachelor',
    硕士: 'master', 硕士研究生: 'master', 硕士学位: 'master', 博士: 'doctor', 博士研究生: 'doctor', 博士学位: 'doctor',
    大专: 'associate', 专科: 'associate', 其他: 'other',
  };
  if (aliases[text]) return aliases[text];
  if (/^bachelor(?:'s)? (?:degree|of [a-z][a-z &-]*)$/.test(text)) return 'bachelor';
  if (/^master(?:'s)? (?:degree|of [a-z][a-z &-]*)$/.test(text)) return 'master';
  if (/^doctor of [a-z][a-z &-]*$/.test(text)) return 'doctor';
  if (/^associate(?:'s)? (?:degree|of [a-z][a-z &-]*)$/.test(text)) return 'associate';
  return undefined;
}

function fieldRaw(fields: Record<string, string>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = fields[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (typeof value === 'object') return false;
  return false;
}

function formatExistingDisplay(value: unknown): string {
  if (typeof value === 'string') return value.trim() || '已填内容';
  if (value && typeof value === 'object') {
    if ('present' in (value as object) && (value as { present?: boolean }).present) return '至今';
    const date = value as PartialDate;
    if (date.year) return date.month ? `${date.year}-${String(date.month).padStart(2, '0')}` : String(date.year);
    if ('degreeLevel' in (value as object)) return String(value);
  }
  if (typeof value === 'string' && value in DEGREE_LABEL) return DEGREE_LABEL[value as DegreeLevel];
  return '已填内容';
}

function formatDegreeExisting(value: unknown): string {
  if (typeof value === 'string' && value in DEGREE_LABEL) return DEGREE_LABEL[value as DegreeLevel];
  return formatExistingDisplay(value);
}

function recordList(data: ProfileData, section: ResumeSection): Array<Record<string, unknown>> {
  const list = data[section];
  return Array.isArray(list) ? (list as unknown as Array<Record<string, unknown>>) : [];
}

function titleOf(record: ParsedResumeRecord): string {
  const fromFields = fieldRaw(record.fields, '学校', '学校名称', '公司', '公司名称', '项目名称');
  if (fromFields) return fromFields;
  const stripped = record.label.replace(/^(?:教育经历|工作经历|实习经历|项目经历)\s*/u, '').trim();
  return stripped || record.label;
}

function conflictKeysFor(key: PendingFieldKey, label: string, section: ResumeSection): string[] {
  if (key === 'degreeLevel') return ['学历', '学位'];
  if (key === 'school') return ['学校', '学校名称'];
  if (key === 'company') return ['公司', '公司名称'];
  if (key === 'name') return ['项目名称'];
  if (key === 'description') return ['描述', '职责', '项目描述'];
  if (key === 'startDate') return ['开始时间', '入学时间'];
  if (key === 'endDate') return ['结束时间', '毕业时间'];
  if (key === 'department') return section === 'education' ? ['院系'] : ['部门'];
  if (key === 'title') return ['职位', '岗位'];
  if (key === 'city') return ['城市', '工作地点', 'city'];
  if (key === 'role') return ['角色', '项目角色'];
  if (key === 'major') return ['专业'];
  if (key === 'academicDegree') return ['学位'];
  return [label];
}

function uniqueCandidates(record: ParsedResumeRecord, keys: string[]): string[] | null {
  for (const key of keys) {
    const values = record.conflicts?.[key];
    if (!values) continue;
    const unique = [...new Set(values.map((item) => item.trim()).filter(Boolean))];
    if (unique.length > 1) return unique;
  }
  return null;
}

function displayForOffer(key: PendingFieldKey, raw: string): string {
  if (key === 'degreeLevel') {
    const degree = normalizeResumeDegree(raw);
    return degree ? DEGREE_LABEL[degree] : raw;
  }
  return raw;
}

function parseOkFor(key: PendingFieldKey, raw: string): { ok: boolean; reason?: string } {
  if (key === 'degreeLevel') {
    const degree = normalizeResumeDegree(raw);
    return degree ? { ok: true } : { ok: false, reason: '学历无法可靠对应，请手工选择' };
  }
  if (key === 'startDate') {
    const parsed = parseResumeDate(raw);
    return parsed ? { ok: true } : { ok: false, reason: '日期未能可靠识别，不编造' };
  }
  if (key === 'endDate') {
    if (isPresent(raw)) return { ok: true };
    const parsed = parseResumeDate(raw);
    return parsed ? { ok: true } : { ok: false, reason: '日期未能可靠识别，不编造' };
  }
  return { ok: true };
}

function buildOffers(record: ParsedResumeRecord): Array<Omit<PendingFieldOffer, 'defaultSelected' | 'blockedReason'> & { parseOk: boolean; parseFailReason?: string }> {
  const f = record.fields;
  const out: Array<Omit<PendingFieldOffer, 'defaultSelected' | 'blockedReason'> & { parseOk: boolean; parseFailReason?: string }> = [];
  const push = (
    key: PendingFieldKey,
    label: string,
    raw: string | undefined,
    display: string | undefined,
    parseOk = true,
    parseFailReason?: string,
  ) => {
    if (!raw) return;
    out.push({ key, label, raw, display: display ?? raw, parseOk, parseFailReason });
  };

  if (record.section === 'education') {
    push('school', '学校', fieldRaw(f, '学校', '学校名称'), fieldRaw(f, '学校', '学校名称'));
    const degreeRaw = fieldRaw(f, '学历');
    const degree = normalizeResumeDegree(degreeRaw);
    if (degreeRaw) {
      push('degreeLevel', '学历', degreeRaw, degree ? DEGREE_LABEL[degree] : degreeRaw, Boolean(degree), degree ? undefined : '学历无法可靠对应，请手工选择');
    } else if (uniqueCandidates(record, ['学历'])) {
      // 冲突时 fields 可能只留一个，仍要用冲突键生成占位 offer
      const first = uniqueCandidates(record, ['学历'])![0]!;
      const normalized = normalizeResumeDegree(first);
      push('degreeLevel', '学历', first, normalized ? DEGREE_LABEL[normalized] : first, Boolean(normalized), normalized ? undefined : '学历无法可靠对应，请手工选择');
    }
    push('academicDegree', '学位', fieldRaw(f, '学位'), fieldRaw(f, '学位'));
    push('major', '专业', fieldRaw(f, '专业'), fieldRaw(f, '专业'));
    push('department', '院系', fieldRaw(f, '院系'), fieldRaw(f, '院系'));
  } else if (record.section === 'projects') {
    push('name', '项目名称', fieldRaw(f, '项目名称'), fieldRaw(f, '项目名称'));
    push('role', '角色', fieldRaw(f, '角色', '项目角色'), fieldRaw(f, '角色', '项目角色'));
  } else {
    push('company', '公司', fieldRaw(f, '公司', '公司名称'), fieldRaw(f, '公司', '公司名称'));
    push('title', '职位', fieldRaw(f, '职位', '岗位'), fieldRaw(f, '职位', '岗位'));
    push('department', '部门', fieldRaw(f, '部门'), fieldRaw(f, '部门'));
    push('city', '城市', fieldRaw(f, '城市', '工作地点', 'city'), fieldRaw(f, '城市', '工作地点', 'city'));
  }

  const startRaw = fieldRaw(f, '开始时间', '入学时间');
  if (startRaw) {
    const parsed = parseResumeDate(startRaw);
    push('startDate', record.section === 'education' ? '入学时间' : '开始时间', startRaw, startRaw, Boolean(parsed), parsed ? undefined : '日期未能可靠识别，不编造');
  }
  const endRaw = fieldRaw(f, '结束时间', '毕业时间');
  if (endRaw) {
    const present = isPresent(endRaw);
    const parsed = present ? null : parseResumeDate(endRaw);
    push('endDate', record.section === 'education' ? '毕业时间' : '结束时间', endRaw, endRaw, present || Boolean(parsed), present || parsed ? undefined : '日期未能可靠识别，不编造');
  }
  push('description', '描述/职责', fieldRaw(f, '描述', '职责', '项目描述', '工作职责'), fieldRaw(f, '描述', '职责', '项目描述', '工作职责'));
  return out;
}

function profilePath(_section: ResumeSection, key: PendingFieldKey): string {
  if (key === 'name') return 'name';
  if (key === 'role') return 'role';
  return key;
}

function getProfileField(record: Record<string, unknown>, key: PendingFieldKey): unknown {
  return record[profilePath('projects', key)];
}

export function analyzePendingRecord(record: ParsedResumeRecord, data: ProfileData, targetRecordId: string | null = null): PendingRecordAnalysis {
  const sectionLabel = SECTION_LABEL[record.section];
  const writeCta = `写入到${sectionLabel}`;
  const title = titleOf(record);
  const target = targetRecordId ? recordList(data, record.section).find((item) => item.id === targetRecordId) ?? null : null;
  const writable: PendingFieldOffer[] = [];
  const conflicts: PendingConflictOffer[] = [];
  const replaceable: PendingReplaceOffer[] = [];
  const skippedExisting: PendingFieldOffer[] = [];
  const stillMissing: string[] = [];

  for (const issue of record.issues) {
    if (/冲突/.test(issue)) stillMissing.push(issue);
    else if (/缺少明确学历|未能识别标题/.test(issue)) stillMissing.push(issue);
    else stillMissing.push(issue);
  }

  for (const offer of buildOffers(record)) {
    const keys = conflictKeysFor(offer.key, offer.label, record.section);
    const candidates = uniqueCandidates(record, keys);
    if (candidates) {
      conflicts.push({
        key: offer.key,
        label: offer.label,
        candidates,
        displays: candidates.map((item) => displayForOffer(offer.key, item)),
      });
      stillMissing.push(`${offer.label}：需你选定（均来自本段导入原文）`);
      continue;
    }
    if (!offer.parseOk) {
      stillMissing.push(`${offer.label}：${offer.parseFailReason ?? '无法写入'}`);
      continue;
    }
    if (target) {
      const current = getProfileField(target, offer.key);
      if (!isEmptyValue(current)) {
        const existingDisplay = offer.key === 'degreeLevel' ? formatDegreeExisting(current) : formatExistingDisplay(current);
        replaceable.push({
          key: offer.key,
          label: offer.label,
          raw: offer.raw,
          display: offer.display,
          existingDisplay,
        });
        skippedExisting.push({
          ...offer,
          defaultSelected: false,
          blockedReason: `草稿已有「${existingDisplay}」，默认不改动`,
        });
        continue;
      }
    }
    writable.push({ ...offer, defaultSelected: true });
  }

  const uniqueMissing = [...new Set(stillMissing)];
  return {
    section: record.section,
    sectionLabel,
    writeCta,
    title,
    writable,
    conflicts,
    replaceable,
    skippedExisting,
    stillMissing: uniqueMissing,
  };
}

/** 改派分区：只改 section，字段原文保留；目标需重新选择。 */
export function reassignPendingRecordSection(record: ParsedResumeRecord, section: ResumeSection): ParsedResumeRecord {
  if (record.section === section) return structuredClone(record);
  const next = structuredClone(record);
  next.section = section;
  const bare = titleOf(record);
  next.label = `${SECTION_LABEL[section]} ${bare}`.trim();
  return next;
}

export function listPendingTargets(data: ProfileData, section: ResumeSection): PendingTargetOption[] {
  const degreeText = (level: unknown) => (typeof level === 'string' && level in DEGREE_LABEL ? DEGREE_LABEL[level as DegreeLevel] : '');
  const formatDate = (value: unknown): string => {
    if (!value || typeof value !== 'object') return '?';
    if ('present' in (value as object) && (value as { present?: boolean }).present) return '至今';
    const date = value as PartialDate;
    if (!date.year) return '?';
    return date.month ? `${date.year}-${String(date.month).padStart(2, '0')}` : String(date.year);
  };
  const options: PendingTargetOption[] = recordList(data, section).map((item) => {
    if (section === 'education') {
      return {
        id: String(item.id),
        recordId: String(item.id),
        summary: `已有 · ${degreeText(item.degreeLevel) || '学历待定'} · ${String(item.school || '未命名学校')} · ${formatDate(item.startDate)} – ${formatDate(item.endDate)}`,
      };
    }
    if (section === 'projects') {
      return {
        id: String(item.id),
        recordId: String(item.id),
        summary: `已有 · ${String(item.name || '未命名项目')} · ${formatDate(item.startDate)} – ${formatDate(item.endDate)}`,
      };
    }
    return {
      id: String(item.id),
      recordId: String(item.id),
      summary: `已有 · ${String(item.company || '未命名公司')} · ${String(item.title || '职位待定')} · ${formatDate(item.startDate)} – ${formatDate(item.endDate)}`,
    };
  });
  options.push({
    id: '__new__',
    recordId: null,
    summary: `新建一条${SECTION_LABEL[section]}`,
  });
  return options;
}

function blankRecord(section: ResumeSection, id: string): Record<string, unknown> {
  if (section === 'education') {
    return {
      id, school: '', department: null, degreeLevel: 'bachelor', academicDegree: null, enrollmentStatus: null,
      major: null, startDate: null, endDate: null, gpa: null, gpaScale: null, description: null,
    };
  }
  if (section === 'projects') {
    return { id, name: '', role: null, startDate: null, endDate: null, url: null, description: null };
  }
  return {
    id, company: '', department: null, title: null, city: null, startDate: null, endDate: null, description: null,
  };
}

function writeField(record: Record<string, unknown>, offer: PendingFieldOffer): void {
  switch (offer.key) {
    case 'degreeLevel': {
      const degree = normalizeResumeDegree(offer.raw);
      if (degree) record.degreeLevel = degree;
      return;
    }
    case 'startDate': {
      record.startDate = parseResumeDate(offer.raw);
      return;
    }
    case 'endDate': {
      record.endDate = isPresent(offer.raw) ? ({ present: true } satisfies EndDate) : parseResumeDate(offer.raw);
      return;
    }
    case 'school':
      record.school = offer.raw;
      return;
    case 'company':
      record.company = offer.raw;
      return;
    case 'name':
      record.name = offer.raw;
      return;
    case 'title':
      record.title = offer.raw;
      return;
    case 'role':
      record.role = offer.raw;
      return;
    case 'major':
      record.major = offer.raw;
      return;
    case 'department':
      record.department = offer.raw;
      return;
    case 'city':
      record.city = offer.raw;
      return;
    case 'academicDegree':
      record.academicDegree = offer.raw;
      return;
    case 'description':
      record.description = offer.raw;
      return;
    default:
      return;
  }
}

function requiredForCreate(section: ResumeSection, selected: PendingFieldOffer[]): string | null {
  if (section === 'education') {
    if (!selected.some((item) => item.key === 'school')) return '新建教育经历需要先写入学校';
    if (!selected.some((item) => item.key === 'degreeLevel')) return '新建教育经历需要可识别的学历（存在冲突时请先选定）';
  } else if (section === 'projects') {
    if (!selected.some((item) => item.key === 'name')) return '新建项目需要先写入项目名称';
  } else if (!selected.some((item) => item.key === 'company')) {
    return '新建工作/实习需要先写入公司';
  }
  return null;
}

function offerFromConflict(conflict: PendingConflictOffer, chosenRaw: string): PendingFieldOffer | { error: string } {
  const index = conflict.candidates.findIndex((item) => item === chosenRaw);
  if (index < 0) return { error: `${conflict.label}的选定值不在导入候选中` };
  const parsed = parseOkFor(conflict.key, chosenRaw);
  if (!parsed.ok) return { error: `${conflict.label}：${parsed.reason ?? '无法写入'}` };
  return {
    key: conflict.key,
    label: conflict.label,
    raw: chosenRaw,
    display: conflict.displays[index] ?? displayForOffer(conflict.key, chosenRaw),
    defaultSelected: true,
  };
}

export function describePendingAdoptPreview(input: {
  analysis: PendingRecordAnalysis;
  selectedKeys: PendingFieldKey[];
  conflictChoices: Partial<Record<PendingFieldKey, string>>;
  replaceKeys: PendingFieldKey[];
}): PendingAdoptPreview {
  const { analysis, selectedKeys, conflictChoices, replaceKeys } = input;
  const lines: string[] = [];
  let writeCount = 0;

  for (const offer of analysis.writable) {
    if (selectedKeys.includes(offer.key)) {
      lines.push(`${offer.label}：将写入「${offer.display}」`);
      writeCount += 1;
    } else {
      lines.push(`${offer.label}：这次不写入`);
    }
  }

  for (const conflict of analysis.conflicts) {
    const chosen = conflictChoices[conflict.key];
    if (chosen && selectedKeys.includes(conflict.key)) {
      const display = displayForOffer(conflict.key, chosen);
      lines.push(`${conflict.label}：已选「${display}」（待确认写入）`);
      writeCount += 1;
    } else if (chosen) {
      lines.push(`${conflict.label}：已选「${displayForOffer(conflict.key, chosen)}」，这次先不写入（仍留在仍缺）`);
    } else {
      lines.push(`${conflict.label}：未选，这次不写入`);
    }
  }

  for (const offer of analysis.replaceable) {
    if (replaceKeys.includes(offer.key) && selectedKeys.includes(offer.key)) {
      lines.push(`${offer.label}：将把「${offer.existingDisplay}」改为「${offer.display}」`);
      writeCount += 1;
    } else {
      lines.push(`${offer.label}：保留草稿「${offer.existingDisplay}」`);
    }
  }

  const hasDegree = writeCount > 0 && selectedKeys.includes('degreeLevel') && Boolean(conflictChoices.degreeLevel || analysis.writable.some((item) => item.key === 'degreeLevel'));
  const buttonLabel =
    writeCount === 0
      ? '确认写入'
      : hasDegree && writeCount > 1
        ? `确认写入 ${writeCount} 项（含学历）`
        : `确认写入 ${writeCount} 项`;

  return { lines, writeCount, buttonLabel };
}

/** 将勾选字段写入草稿；冲突须选定，替换须显式；不自动核对。 */
export function applyPendingAdopt(input: {
  data: ProfileData;
  records: ParsedResumeRecord[];
  recordIndex: number;
  targetId: string;
  selectedKeys: PendingFieldKey[];
  conflictChoices?: Partial<Record<PendingFieldKey, string>>;
  replaceKeys?: PendingFieldKey[];
}): { data: ProfileData; records: ParsedResumeRecord[]; result: PendingAdoptResult } | { error: string } {
  const record = input.records[input.recordIndex];
  if (!record) return { error: '找不到这条待补内容' };
  const conflictChoices = input.conflictChoices ?? {};
  const replaceKeys = new Set(input.replaceKeys ?? []);
  const analysis = analyzePendingRecord(record, input.data, input.targetId === '__new__' ? null : input.targetId);

  const selected: PendingFieldOffer[] = [];
  for (const offer of analysis.writable) {
    if (input.selectedKeys.includes(offer.key)) selected.push(offer);
  }
  for (const conflict of analysis.conflicts) {
    if (!input.selectedKeys.includes(conflict.key)) continue;
    const chosen = conflictChoices[conflict.key];
    if (!chosen) return { error: `请先选定${conflict.label}` };
    const offer = offerFromConflict(conflict, chosen);
    if ('error' in offer) return offer;
    selected.push(offer);
  }
  for (const offer of analysis.replaceable) {
    if (!replaceKeys.has(offer.key) || !input.selectedKeys.includes(offer.key)) continue;
    selected.push({
      key: offer.key,
      label: offer.label,
      raw: offer.raw,
      display: offer.display,
      defaultSelected: false,
    });
  }

  if (!selected.length) return { error: '请至少选择一项可写入字段' };

  const created = input.targetId === '__new__';
  if (created) {
    const problem = requiredForCreate(record.section, selected);
    if (problem) return { error: problem };
  }

  const list = recordList(input.data, record.section);
  if (created && list.length >= 20) return { error: '该分区已有 20 条，请先整理后再写入' };

  let target: Record<string, unknown>;
  let previousRecord: unknown | null = null;
  let recordId: string;
  if (created) {
    recordId = `adopt-${record.section}-${Date.now().toString(36)}`;
    target = blankRecord(record.section, recordId);
  } else {
    const existing = list.find((item) => item.id === input.targetId);
    if (!existing) return { error: '目标经历不存在，请重新选择' };
    previousRecord = structuredClone(existing);
    target = structuredClone(existing);
    recordId = String(existing.id);
  }

  for (const offer of selected) writeField(target, offer);

  const nextData = structuredClone(input.data);
  const nextList = recordList(nextData, record.section);
  if (created) nextList.push(target);
  else {
    const index = nextList.findIndex((item) => item.id === recordId);
    if (index >= 0) nextList[index] = target;
  }
  (nextData as ProfileData)[record.section] = nextList as never;

  const writtenKeys = new Set(selected.map((item) => item.key));
  const rawKeysToStrip = new Set<string>();
  const conflictKeysToStrip = new Set<string>();
  for (const offer of selected) {
    const keys = conflictKeysFor(offer.key, offer.label, record.section);
    keys.forEach((k) => {
      rawKeysToStrip.add(k);
      conflictKeysToStrip.add(k);
    });
  }

  const nextFields = { ...record.fields };
  for (const key of rawKeysToStrip) delete nextFields[key];

  const nextConflicts = { ...(record.conflicts ?? {}) };
  for (const key of conflictKeysToStrip) delete nextConflicts[key];
  const hasConflictsLeft = Object.values(nextConflicts).some((values) => new Set(values).size > 1);

  const remainingMissing: string[] = [];
  for (const text of analysis.stillMissing) {
    const resolvedConflict = analysis.conflicts.some(
      (conflict) => writtenKeys.has(conflict.key) && text.includes(conflict.label),
    );
    if (resolvedConflict) continue;
    if (/同一字段存在冲突/.test(text) && !hasConflictsLeft) continue;
    remainingMissing.push(text);
  }
  // 未写入的冲突/空字段仍提示
  for (const conflict of analysis.conflicts) {
    if (writtenKeys.has(conflict.key)) continue;
    remainingMissing.push(`${conflict.label}：这次先不写入（仍留在仍缺）`);
  }
  for (const offer of analysis.writable) {
    if (writtenKeys.has(offer.key)) continue;
    // 用户主动不写的空字段不强制进仍缺，除非原本有 issues
  }

  const nextIssues = [...new Set(remainingMissing)];
  const keepPending = nextIssues.length > 0 || Object.keys(nextFields).length > 0 || hasConflictsLeft;
  const nextRecord: ParsedResumeRecord = {
    ...structuredClone(record),
    fields: nextFields,
    conflicts: hasConflictsLeft ? nextConflicts : undefined,
    issues: nextIssues.length ? nextIssues : keepPending ? ['还有内容待你对照补充'] : [],
    label: titleOf({ ...record, fields: { ...record.fields, ...Object.fromEntries(selected.map((s) => [s.label, s.raw])) } }),
  };

  const nextRecords = input.records.slice();
  if (keepPending) nextRecords[input.recordIndex] = nextRecord;
  else nextRecords.splice(input.recordIndex, 1);

  const skippedMessages: string[] = [];
  for (const offer of analysis.replaceable) {
    if (writtenKeys.has(offer.key)) continue;
    skippedMessages.push(`${offer.label}：保留草稿「${offer.existingDisplay}」`);
  }
  for (const conflict of analysis.conflicts) {
    if (writtenKeys.has(conflict.key)) continue;
    skippedMessages.push(`${conflict.label}：这次先不写入（仍留在仍缺）`);
  }

  const targetSummary =
    listPendingTargets(nextData, record.section).find((item) => item.recordId === recordId)?.summary.replace(/^已有 · /, '') ??
    titleOf(record);

  return {
    data: nextData,
    records: nextRecords,
    result: {
      writtenLabels: selected.map((item) => item.label),
      skippedMessages,
      stillMissing: nextIssues,
      recordId,
      targetSummary,
      keepPending,
      undo: {
        recordIndex: input.recordIndex,
        recordBefore: structuredClone(record),
        section: record.section,
        previousRecord,
        recordId,
        created,
        afterRecord: structuredClone(target),
        written: selected.map(offer => ({ key: offer.key, label: offer.label, rawKeys: conflictKeysFor(offer.key, offer.label, record.section) })),
      },
    },
  };
}

export function undoPendingAdopt(input: {
  data: ProfileData; records: ParsedResumeRecord[]; undo: PendingAdoptUndo;
}): { data: ProfileData; records: ParsedResumeRecord[]; revertedLabels: string[]; preservedLabels: string[] } {
  const nextData = structuredClone(input.data);
  const list = recordList(nextData, input.undo.section);
  const index = list.findIndex(item => item.id === input.undo.recordId);
  const written = input.undo.written ?? [];
  const preservedLabels: string[] = [];
  const revertedLabels: string[] = [];
  const unchanged = () => ({ data: nextData, records: input.records, revertedLabels, preservedLabels });
  if (index < 0 || !input.undo.afterRecord || !written.length) {
    preservedLabels.push('目标已变化或撤销记录不完整，未改动当前内容');
    return unchanged();
  }
  const current = list[index]!;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  let reverted = written;
  if (input.undo.created) {
    if (!same(current, input.undo.afterRecord)) {
      preservedLabels.push('新建经历已有后续修改，整条保留');
      return unchanged();
    }
    list.splice(index, 1);
  } else {
    const before = input.undo.previousRecord as Record<string, unknown>;
    reverted = written.filter(item => {
      const key = profilePath(input.undo.section, item.key);
      if (!same(current[key], input.undo.afterRecord![key])) { preservedLabels.push(item.label); return false; }
      if (Object.hasOwn(before, key)) current[key] = structuredClone(before[key]);
      else delete current[key];
      return true;
    });
  }
  revertedLabels.push(...reverted.map(item => item.label));
  if (!reverted.length) return unchanged();
  (nextData as ProfileData)[input.undo.section] = list as never;
  const nextRecords = structuredClone(input.records);
  const existingIndex = nextRecords.findIndex(item => item.sourceBlockIds.join('|') === input.undo.recordBefore.sourceBlockIds.join('|'));
  if (reverted.length === written.length) {
    if (existingIndex >= 0) nextRecords[existingIndex] = structuredClone(input.undo.recordBefore);
    else nextRecords.splice(Math.min(input.undo.recordIndex, nextRecords.length), 0, structuredClone(input.undo.recordBefore));
  } else {
    // Restore only the sources actually withdrawn, never re-offer retained manual edits.
    const restored = existingIndex >= 0 ? nextRecords[existingIndex]! : {
      ...structuredClone(input.undo.recordBefore), fields: {}, conflicts: undefined, issues: [],
    };
    for (const item of reverted) for (const key of item.rawKeys) {
      if (key in input.undo.recordBefore.fields) restored.fields[key] = input.undo.recordBefore.fields[key]!;
      const conflict = input.undo.recordBefore.conflicts?.[key];
      if (conflict) { restored.conflicts ??= {}; restored.conflicts[key] = structuredClone(conflict); }
    }
    if (existingIndex < 0) nextRecords.splice(Math.min(input.undo.recordIndex, nextRecords.length), 0, restored);
  }
  return { data: nextData, records: nextRecords, revertedLabels, preservedLabels };
}

export function pendingRecordHeadline(record: ParsedResumeRecord, data: ProfileData): {
  canWriteCount: number;
  canOpenFlow: boolean;
  missingLine: string;
  canWriteLine: string;
} {
  const analysis = analyzePendingRecord(record, data, null);
  const canWriteLine = analysis.writable.length
    ? `可写入：${analysis.writable.map((item) => item.label).join('、')}`
    : analysis.conflicts.length
      ? `需你选定：${analysis.conflicts.map((item) => item.label).join('、')}`
      : '暂无可靠可写入字段（请对照原文或处理冲突）';
  const missingLine = analysis.stillMissing.length
    ? `仍缺：${analysis.stillMissing.slice(0, 3).join('；')}${analysis.stillMissing.length > 3 ? '…' : ''}`
    : analysis.replaceable.length
      ? `草稿里已有部分字段，默认不会覆盖`
      : '';
  return {
    canWriteCount: analysis.writable.length,
    canOpenFlow: analysis.writable.length > 0 || analysis.conflicts.length > 0,
    canWriteLine,
    missingLine,
  };
}
