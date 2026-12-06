import { describe, expect, it } from 'vitest';
import { createEmptyState } from '../../src/background/migrations';
import { createProfile, importProfile, saveProfileVersion } from '../../src/background/profiles';
import { createProfileDraft, grantNonSensitiveAutoFacts, nonSensitiveAutoSources, resetImportedFacts } from '../../src/shared/profile-draft';
import type { ProfileData, ProfileFile } from '../../src/shared/types';

function draft(): ProfileData {
  const data = createProfileDraft();
  data.personal.fullName = '虚构用户';
  data.personal.email = 'demo@example.com';
  data.personal.identityNumber = '110101199001011234';
  data.preferences.availabilityText = '随时到岗';
  data.customFields = [
    { id: 'skill', label: '技能', aliases: [], type: 'text', value: 'SQL', fillPolicy: 'auto', confirmedAt: null, sensitive: false, decisionField: false, applicableDomains: [] },
    { id: 'secret', label: '密题', aliases: [], type: 'text', value: '答案', fillPolicy: 'confirm', confirmedAt: null, sensitive: true, decisionField: false, applicableDomains: [] },
  ];
  return data;
}

describe('正式保存授信非敏感 auto 事实', () => {
  it('排除敏感、决策、confirm；导入文件本身不授信', () => {
    const data = draft();
    resetImportedFacts(data);
    expect(nonSensitiveAutoSources(data).some((source) => source.field === 'fullName')).toBe(true);
    expect(nonSensitiveAutoSources(data).some((source) => source.field === 'identityNumber')).toBe(false);
    expect(nonSensitiveAutoSources(data).some((source) => source.field === 'availabilityText')).toBe(false);
    expect(grantNonSensitiveAutoFacts(data)).toBeGreaterThan(0);
    expect(data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt).not.toBeNull();
    expect(data.fieldAuthorizations.find((policy) => policy.source.field === 'identityNumber')!.confirmedAt).toBeNull();
    expect(data.fieldAuthorizations.find((policy) => policy.source.field === 'availabilityText')!.confirmedAt).toBeNull();
    expect(data.customFields.find((field) => field.id === 'skill')!.confirmedAt).not.toBeNull();
    expect(data.customFields.find((field) => field.id === 'secret')!.confirmedAt).toBeNull();

    const file: ProfileFile = {
      kind: 'applygo-profile',
      schemaVersion: 2,
      profileId: 'profile-import',
      profileVersionId: 'profile-import-v1',
      name: '导入档案',
      createdAt: '2026-11-18T00:00:00.000Z',
      source: { type: 'import', status: 'user-reviewed', note: null },
      data: draft(),
    };
    file.data.fieldAuthorizations = [{ source: { section: 'personal', field: 'fullName' }, fillPolicy: 'auto', confirmedAt: '2026-11-18T00:00:00.000Z', sensitive: false, decisionField: false, applicableDomains: [] }];
    const imported = importProfile(createEmptyState(), file, 'reject');
    expect(imported.state.profiles[0]!.data.fieldAuthorizations.every((policy) => policy.confirmedAt === null)).toBe(true);
  });

  it('create/save 授信，修改值后再次保存重新授信；敏感项仍不授信', () => {
    const created = createProfile(createEmptyState(), '档案', draft());
    const first = created.state.profiles[0]!;
    expect(first.data.fieldAuthorizations.find((policy) => policy.source.field === 'email')!.confirmedAt).not.toBeNull();
    expect(first.data.fieldAuthorizations.find((policy) => policy.source.field === 'identityNumber')!.confirmedAt).toBeNull();
    const nextData = structuredClone(first.data);
    nextData.personal.email = 'changed@example.com';
    const saved = saveProfileVersion(created.state, first.profileId, first.name, nextData);
    const next = saved.state.profiles.at(-1)!;
    expect(next.data.fieldAuthorizations.find((policy) => policy.source.field === 'email')!.confirmedAt).not.toBeNull();
    expect(next.data.fieldAuthorizations.find((policy) => policy.source.field === 'email')!.confirmedAt)
      .not.toBe(first.data.fieldAuthorizations.find((policy) => policy.source.field === 'email')!.confirmedAt);
    expect(next.data.fieldAuthorizations.find((policy) => policy.source.field === 'identityNumber')!.confirmedAt).toBeNull();
  });
});
