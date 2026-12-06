import { legacyEmptyState } from '../legacy-state';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { importProfile, saveProfileVersion, confirmProfileFacts } from '../../src/background/profiles';
import { createEmptyState, fillDefaults, migrateState } from '../../src/background/migrations';
import { profileFileImportSchema } from '../../src/shared/schemas';
import { synchronizeStandardPolicies } from '../../src/shared/profile-draft';
import type { FieldRef } from '../../src/shared/types';
const raw = JSON.parse(readFileSync(path.resolve(__dirname, '../../fixtures/profile.demo.json'), 'utf8'));
const name: FieldRef = { section: 'personal', field: 'fullName' };
function file() {
  const profile = profileFileImportSchema.parse(structuredClone(raw));
  synchronizeStandardPolicies(profile.data);
  for (const policy of profile.data.fieldAuthorizations) policy.confirmedAt = '2026-11-18T00:00:00.000Z';
  profile.data.customFields = [{ id: 'answer', label: '自定义测试', aliases: [], type: 'number', value: 0, fillPolicy: 'auto', sensitive: false, decisionField: false, confirmedAt: '2026-11-18T00:00:00.000Z', applicableDomains: [] }];
  return profile;
}
describe('导入授权边界', () => {
  it('V1 缺省策略不捏造核对时间；V2 文件自带的标准及自定义确认时间均被清除', () => {
    for (const input of [profileFileImportSchema.parse(raw), file()]) {
      const result = importProfile(createEmptyState(), input, 'reject');
      const data = result.state.profiles[0]!.data;
      expect(data.fieldAuthorizations.length).toBeGreaterThan(0);
      expect(data.fieldAuthorizations.every((policy) => policy.confirmedAt === null)).toBe(true);
      expect(data.customFields.every((field) => field.confirmedAt === null)).toBe(true);
      expect(data.fieldAuthorizations.find((policy) => policy.source.field === 'identityNumber')!.fillPolicy).toBe('confirm');
    }
  });
  it('只有可信界面明确列出的事实才能在初次导入时确认，0 可核对，不能修改传入文件', () => {
    const input = file(); const before = structuredClone(input);
    const result = importProfile(createEmptyState(), input, 'reject', [name, { section: 'customFields', recordId: 'answer', field: 'value' }]);
    const data = result.state.profiles[0]!.data;
    expect(data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt).not.toBeNull();
    expect(data.fieldAuthorizations.find((policy) => policy.source.field === 'identityNumber')!.confirmedAt).toBeNull();
    expect(data.customFields[0]!.confirmedAt).not.toBeNull(); expect(input).toEqual(before);
    expect(() => importProfile(createEmptyState(), input, 'reject', [{ section: 'customFields', recordId: 'absent', field: 'value' }])).toThrow(/不存在/);
  });
  it('重复导入幂等，不撤销或偷偷提升原快照的核对状态；冲突另存依然清除外部时间', () => {
    const first = importProfile(createEmptyState(), file(), 'reject', [name]);
    const same = importProfile(first.state, file(), 'reject');
    expect(same.outcome.kind).toBe('idempotent'); expect(same.state.profiles).toEqual(first.state.profiles);
    const unreviewed = importProfile(createEmptyState(), file(), 'reject');
    expect(importProfile(unreviewed.state, file(), 'reject', [name]).state.profiles).toEqual(unreviewed.state.profiles);
    const different = file(); different.data.personal.fullName = '变更的虚构姓名';
    expect(() => importProfile(first.state, different, 'reject')).toThrow(/内容不同/);
    expect(importProfile(first.state, different, 'save-as-new').state.profiles[1]!.data.fieldAuthorizations.every((policy) => policy.confirmedAt === null)).toBe(true);
  });
  it('旧库加载只补未确认策略；编辑保存不能借删除策略或伪造时间恢复授权，显式核对生成新版本', () => {
    const old = { ...legacyEmptyState(), schemaVersion: 1, profiles: [raw], activeProfileVersionId: raw.profileVersionId };
    const migrated = migrateState(old); if (migrated.status === 'unreadable') throw new Error('invalid fixture');
    const state = fillDefaults(migrated.state); const base = state.profiles[0]!;
    expect(base.profileVersionId).toBe(raw.profileVersionId);
    expect(base.data.personal).toEqual(raw.data.personal);
    expect(base.data.fieldAuthorizations.every((policy) => policy.confirmedAt === null)).toBe(true);
    const confirmed = confirmProfileFacts(state, base.profileVersionId, [name]);
    const previous = confirmed.state.profiles.at(-1)!.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt;
    const draft = structuredClone(confirmed.state.profiles.at(-1)!.data); draft.fieldAuthorizations = [];
    const saved = saveProfileVersion(confirmed.state, base.profileId, base.name, draft);
    const granted = saved.state.profiles.at(-1)!.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt;
    expect(granted).not.toBeNull();
    expect(granted).not.toBe(previous);
    expect(confirmed.state.profiles.at(-1)!.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt).toBe(previous);
  });
});
