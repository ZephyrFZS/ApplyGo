import { derivationVersionFor, isDerivedFact } from '../shared/fact-resolution';
import { appendProfile, availableProfiles, isProfileAvailable, profileMetadata } from '../shared/profile-metadata';
import { synchronizeStandardPolicies, resetImportedFacts, grantNonSensitiveAutoFacts } from '../shared/profile-draft';
import { factSignature, readFieldValue, validateFieldRef } from '../shared/field-catalog';
import { profileFileImportSchema, profileDataSchema } from '../shared/schemas';
import type { AppState, FieldRef, ProfileData, ProfileFile } from '../shared/types';

/** 履历版本管理：编辑保存生成新的不可变快照，历史版本保留。 */

export class ProfileError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'ProfileError';
  }
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
}

export function sameProfileContent(a: ProfileFile, b: ProfileFile): boolean {
  return stableStringify({ name: a.name, source: a.source, data: a.data }) ===
    stableStringify({ name: b.name, source: b.source, data: b.data });
}

export function nextVersionId(state: AppState, profileId: string): string {
  const metadata = profileMetadata(state);
  const existing = new Set([...state.profiles.map((profile) => profile.profileVersionId), ...Object.keys(metadata.versionNumbers)]);
  let index = (metadata.versionCounters[profileId] ?? 0) + 1;
  let candidate = `${profileId}-v${index}`;
  while (existing.has(candidate)) candidate = `${profileId}-v${++index}`;
  return candidate;
}

export function findProfile(state: AppState, profileVersionId: string): ProfileFile | null {
  return availableProfiles(state).find((profile) => profile.profileVersionId === profileVersionId) ?? null;
}

export function getActiveProfile(state: AppState): ProfileFile | null {
  if (!state.activeProfileVersionId) return null;
  return findProfile(state, state.activeProfileVersionId);
}

export type ImportOutcome =
  | { kind: 'idempotent'; profileVersionId: string }
  | { kind: 'imported'; profileVersionId: string }
  | { kind: 'saved-as-new'; profileVersionId: string };

/** 导入履历：同 versionId 且内容相同为幂等；内容不同必须由用户选择另存。 */
export function importProfile(
  state: AppState,
  file: ProfileFile,
  onConflict: 'reject' | 'save-as-new',
  reviewedSources: FieldRef[] = [],
): { state: AppState; outcome: ImportOutcome } {
  file = structuredClone(profileFileImportSchema.parse(file));
  // Imported timestamps are untrusted; only this explicit UI review can confirm facts.
  resetImportedFacts(file.data);
  const reviewed = new Set(reviewedSources.map((source) => stableStringify(source)));
  for (const source of reviewedSources) {
    if (!validateFieldRef(source).ok || readFieldValue(file.data, source).kind === 'missing') throw new ProfileError('SOURCE_MISSING', '核对的字段不存在或尚未填写');
  }
  const now = new Date().toISOString();
  const approve = () => {
    for (const policy of file.data.fieldAuthorizations) if (reviewed.has(stableStringify(policy.source))) {policy.confirmedAt = now;if(isDerivedFact(file.data,policy.source))policy.derivationVersion=derivationVersionFor(policy.source);}
    for (const field of file.data.customFields) if (reviewed.has(stableStringify({ section: 'customFields', recordId: field.id, field: 'value' }))) field.confirmedAt = now;
  };
  const rawExisting = state.profiles.find((profile) => profile.profileVersionId === file.profileVersionId);
  if ((!isProfileAvailable(state, file.profileVersionId) || (!rawExisting && profileMetadata(state).versionNumbers[file.profileVersionId])) && onConflict === 'reject') throw new ProfileError('VERSION_CONFLICT', '此版本已删除，与可用资料内容不同。请恢复原资料或明确另存为新版本。');
  if (!rawExisting && profileMetadata(state).versionNumbers[file.profileVersionId] || rawExisting && !isProfileAvailable(state, file.profileVersionId)) file.profileVersionId = nextVersionId(state, file.profileId);
  const existing = findProfile(state, file.profileVersionId);
  if (existing) {
    const comparable = structuredClone(existing);
    synchronizeStandardPolicies(comparable.data);
    for (const policy of comparable.data.fieldAuthorizations) {policy.confirmedAt = null;delete policy.derivationVersion;}
    for (const field of comparable.data.customFields) field.confirmedAt = null;
    if (sameProfileContent(comparable, file)) {
      return {
        state: { ...state, activeProfileVersionId: existing.profileVersionId },
        outcome: { kind: 'idempotent', profileVersionId: existing.profileVersionId },
      };
    }
    if (onConflict === 'reject') {
      throw new ProfileError(
        'VERSION_CONFLICT',
        `已存在同名版本 ${file.profileVersionId} 且内容不同。快照不会被覆盖，可以选择另存为新版本。`,
      );
    }
    approve();
    const versionId = nextVersionId(state, file.profileId);
    const copy: ProfileFile = { ...file, profileVersionId: versionId, createdAt: new Date().toISOString() };
    return {
      state: appendProfile(state, copy),
      outcome: { kind: 'saved-as-new', profileVersionId: versionId },
    };
  }
  approve();
  return {
    state: appendProfile(state, file),
    outcome: { kind: 'imported', profileVersionId: file.profileVersionId },
  };
}

/**
 * 保存编辑：生成新版本快照。
 * demo/fictional 标识不可在编辑器中切换为真实资料。
 */
export function saveProfileVersion(
  state: AppState,
  profileId: string,
  name: string,
  data: ProfileData,
  reviewedSources: FieldRef[] = [], activate = true,
): { state: AppState; profileVersionId: string } {
  const series = availableProfiles(state).filter((profile) => profile.profileId === profileId);
  const base = series[series.length - 1];
  if (!base) throw new ProfileError('PROFILE_NOT_FOUND', `找不到履历系列 ${profileId}`);

  // Changed values lose prior consent; formal save then re-grants non-sensitive auto facts only.
  const reviewedData = structuredClone(data);
  for (const authorization of reviewedData.fieldAuthorizations) {
    const previous = base.data.fieldAuthorizations.find((item) => stableStringify(item.source) === stableStringify(authorization.source));
    if (!previous || previous.confirmedAt !== authorization.confirmedAt || previous.derivationVersion!==authorization.derivationVersion ||
        factSignature(base.data,authorization.source)!==factSignature(data,authorization.source)) {
      authorization.confirmedAt = null;
    }
  }
  for (const field of reviewedData.customFields) {
    const previous = base.data.customFields.find((item) => item.id === field.id);
    const fact = (item: typeof field) => ({ label: item.label, aliases: item.aliases, type: item.type, value: item.value, choices: item.type === 'choice' ? item.choices : null, scope: item.scope ?? null });
    if (!previous || previous.confirmedAt !== field.confirmedAt || stableStringify(fact(previous)) !== stableStringify(fact(field))) {
      field.confirmedAt = null;
    }
  }
  synchronizeStandardPolicies(reviewedData);
  applyFactReview(reviewedData, reviewedSources);
  grantNonSensitiveAutoFacts(reviewedData);
  const comparable: ProfileFile = { ...base, name, data: reviewedData };
  if (sameProfileContent(base, comparable)) return { state: { ...state, activeProfileVersionId: activate ? base.profileVersionId : state.activeProfileVersionId }, profileVersionId: base.profileVersionId };
  const versionId = nextVersionId(state, profileId);
  const snapshot: ProfileFile = {
    kind: 'applygo-profile',
    schemaVersion: 2,
    profileId,
    profileVersionId: versionId,
    name,
    createdAt: new Date().toISOString(),
    source: base.source,
    data: reviewedData,
  };
  return {
    state: { ...appendProfile(state, snapshot, activate),
      mappings: state.mappings.filter((rule) => {
        if (rule.section !== 'customFields' || rule.recordSelector.kind !== 'record' || rule.recordSelector.profileId !== profileId) return true;
        const old = base.data.customFields.find((field) => field.id === (rule.recordSelector.kind === 'record' ? rule.recordSelector.recordId : ''));
        const next = reviewedData.customFields.find((field) => field.id === (rule.recordSelector.kind === 'record' ? rule.recordSelector.recordId : ''));
        return Boolean(old && next && stableStringify({ label: old.label, aliases: old.aliases, type: old.type }) === stableStringify({ label: next.label, aliases: next.aliases, type: next.type }));
      }),
    },
    profileVersionId: versionId,
  };
}

/** Create only after validation; no empty placeholder file is ever persisted. */
export function createProfile(state: AppState, name: string, data: ProfileData, documentSource?: { name: string; format: 'pdf' | 'docx' | 'image' }, reviewedSources: FieldRef[] = [], activate = true, fictional = false): { state: AppState; profileVersionId: string } {
  if (!data.personal.fullName.trim()) throw new ProfileError('INVALID_PROFILE', '姓名不能为空');
  const reviewed = structuredClone(data);
  synchronizeStandardPolicies(reviewed);
  for (const policy of reviewed.fieldAuthorizations) policy.confirmedAt = null;
  for (const field of reviewed.customFields) field.confirmedAt = null;
  applyFactReview(reviewed, reviewedSources);
  grantNonSensitiveAutoFacts(reviewed);
  profileDataSchema.parse(reviewed);
  const profileId = `profile-${crypto.randomUUID()}`;
  const profile: ProfileFile = { kind: 'applygo-profile', schemaVersion: 2, profileId, profileVersionId: `${profileId}-v1`, name,
    createdAt: new Date().toISOString(), source: { type: documentSource ? 'import' : 'manual', status: fictional ? 'fictional' : 'user-reviewed', note: documentSource ? `来自 ${documentSource.format.toUpperCase()}：${documentSource.name}；事实以字段核对状态为准。` : null }, data: reviewed };
  return { state: appendProfile(state, profile, activate), profileVersionId: profile.profileVersionId };
}

function applyFactReview(data: ProfileData, sources: FieldRef[]): void {
  const now = new Date().toISOString();
  const seen = new Set<string>();
  for (const source of sources) {
    const key = stableStringify(source);
    if (seen.has(key)) continue;
    seen.add(key);
    const valid = validateFieldRef(source);
    if (!valid.ok || readFieldValue(data, source).kind === 'missing') throw new ProfileError('SOURCE_MISSING', '核对的字段不存在或尚未填写');
    if (source.section === 'customFields') {
      data.customFields.find((field) => field.id === source.recordId)!.confirmedAt ??= now;
    } else {
      let policy = data.fieldAuthorizations.find((item) => stableStringify(item.source) === key);
      if (!policy) {
        const copy = structuredClone(data);
        synchronizeStandardPolicies(copy);
        policy = copy.fieldAuthorizations.find((item) => stableStringify(item.source) === key)!;
        data.fieldAuthorizations.push(policy);
      }
      policy.confirmedAt ??= now;
      if(isDerivedFact(data,source)){if(policy.derivationVersion!==derivationVersionFor(policy.source))policy.confirmedAt=now;policy.derivationVersion=derivationVersionFor(policy.source);}
    }
  }
  profileDataSchema.parse(data);
}

/** Trusted UI fact review is separate from saving and from a one-time permission to fill. */
export function confirmProfileFacts(state: AppState, versionId: string, sources: FieldRef[]): { state: AppState; profileVersionId: string } {
  const base = findProfile(state, versionId);
  if (!base) throw new ProfileError('PROFILE_NOT_FOUND', '找不到要核对的档案版本');
  if (getActiveProfile(state)?.profileVersionId !== versionId) throw new ProfileError('REVISION_CONFLICT', '当前档案已切换，请重新打开后核对');
  const data = structuredClone(base.data);
  applyFactReview(data, sources);
  profileDataSchema.parse(data);
  const profileVersionId = nextVersionId(state, base.profileId);
  const snapshot: ProfileFile = { ...base, profileVersionId, createdAt: new Date().toISOString(), data };
  return { state: appendProfile(state, snapshot), profileVersionId };
}

/** 虚构资料只能在 loopback 演示页面填写。 */
export function isDemoProfile(profile: ProfileFile): boolean {
  return profile.source.type === 'demo' || profile.source.status === 'fictional';
}

export function isLoopbackOrigin(origin: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
}
