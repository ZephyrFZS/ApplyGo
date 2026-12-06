import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createProfileDraft, reviewableStandardSources } from '../../src/shared/profile-draft';
import { createProfile, confirmProfileFacts, saveProfileVersion } from '../../src/background/profiles';
import { createEmptyState } from '../../src/background/migrations';
import { profileDataSchema, profileFileImportSchema, appStateSchema } from '../../src/shared/schemas';
import { readFieldValue, standardFieldSources } from '../../src/shared/field-catalog';
import type { ProfileData } from '../../src/shared/types';

function data(): ProfileData {
  const draft = createProfileDraft(); draft.personal.fullName = '虚构用户';
  draft.customFields = [{ id: 'count', label: '任务次数', aliases: [], type: 'number', value: 0, fillPolicy: 'auto', confirmedAt: '2026-11-18T00:00:00.000Z', sensitive: false, decisionField: false, applicableDomains: [] }];
  return draft;
}

describe('空白建档与独立事实核对', () => {
  it('空白草稿无假事实，未填写姓名不能持久化', () => {
    expect(createProfileDraft().personal.fullName).toBe('');
    expect(profileDataSchema.safeParse(createProfileDraft()).success).toBe(false);
    expect(() => createProfile(createEmptyState(), '新档案', createProfileDraft())).toThrow();
  });
  it('正式创建授信非敏感 auto，核对仍可生成新快照', () => {
    const created = createProfile(createEmptyState(), '虚构档案', data());
    const first = created.state.profiles[0]!;
    expect(first.source.type).toBe('manual');
    expect(first.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt).not.toBeNull();
    expect(first.data.customFields[0]!.confirmedAt).not.toBeNull();
    expect(first.data.fieldAuthorizations.filter((policy) => policy.fillPolicy === 'confirm' || policy.sensitive).every((policy) => policy.confirmedAt === null)).toBe(true);
    const result = confirmProfileFacts(created.state, first.profileVersionId, [
      { section: 'personal', field: 'fullName' }, { section: 'customFields', recordId: 'count', field: 'value' },
    ]);
    expect(result.state.profiles).toHaveLength(2);
    const next = result.state.profiles[1]!;
    expect(next.profileId).toBe(first.profileId);
    expect(next.profileVersionId).not.toBe(first.profileVersionId);
    expect(next.data.customFields[0]!.value).toBe(0);
    expect(next.data.customFields[0]!.confirmedAt).not.toBeNull();
    expect(first.data.customFields[0]!.confirmedAt).not.toBeNull();
    expect(appStateSchema.safeParse(result.state).success).toBe(true);
  });
  it('批量核对只覆盖存储中的可见事实，不默认为无工作经验等推导背书', () => {
    const draft = data();
    const sources = reviewableStandardSources(draft);
    expect(sources).toContainEqual({ section: 'personal', field: 'fullName' });
    expect(sources.some((source) => source.field === 'noWorkExperience')).toBe(false);
    expect(sources.some((source) => source.section === 'customFields')).toBe(false);
  });
  it('不存在的答案和非当前版本不能核对', () => {
    const created = createProfile(createEmptyState(), '虚构档案', data());
    expect(() => confirmProfileFacts(created.state, created.profileVersionId, [{ section: 'customFields', recordId: 'deleted', field: 'value' }])).toThrow(/不存在/);
    const next = confirmProfileFacts(created.state, created.profileVersionId, [{ section: 'customFields', recordId: 'count', field: 'value' }]);
    expect(() => confirmProfileFacts(next.state, created.profileVersionId, [{ section: 'personal', field: 'fullName' }])).toThrow(/已切换/);
  });
  it('改变事实清除旧确认后，正式保存重新授信非敏感 auto', () => {
    const created = createProfile(createEmptyState(), '虚构档案', data());
    const confirmed = confirmProfileFacts(created.state, created.profileVersionId, [{ section: 'personal', field: 'fullName' }]);
    const draft = structuredClone(confirmed.state.profiles[1]!.data);
    const previousName = confirmed.state.profiles[1]!.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt;
    draft.personal.fullName = '新的虚构姓名'; draft.personal.email = 'fiction@example.com';
    const saved = saveProfileVersion(confirmed.state, confirmed.state.profiles[1]!.profileId, '新版本', draft);
    const latest = saved.state.profiles[2]!;
    expect(latest.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')?.confirmedAt).not.toBeNull();
    expect(latest.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')?.confirmedAt).not.toBe(previousName);
    expect(latest.data.fieldAuthorizations.find((policy) => policy.source.field === 'email')?.confirmedAt).not.toBeNull();
  });
  it('删除或改变自定义问题后旧映射失效，其他规则保留', () => {
    const created = createProfile(createEmptyState(), '虚构档案', data());
    const base = created.state.profiles[0]!;
    const mapping = { id: 'rule', origin: 'https://jobs.example.com', routeKey: '/', formFingerprint: 'form', section: 'customFields' as const, fieldLabel: '任务次数', controlKind: 'text' as const, fieldFingerprint: 'field', sourceField: 'value', recordSelector: { kind: 'record' as const, profileId: base.profileId, recordId: 'count' }, createdAt: base.createdAt, updatedAt: base.createdAt, lastVerifiedAt: base.createdAt };
    const state = { ...created.state, mappings: [mapping, { ...mapping, id: 'other-profile', recordSelector: { ...mapping.recordSelector, profileId: 'another' } }] };
    const draft = structuredClone(base.data); draft.customFields = [];
    const saved = saveProfileVersion(state, base.profileId, '删除后', draft);
    expect(saved.state.mappings.map((rule) => rule.id)).toEqual(['other-profile']);
    expect(base.data.customFields).toHaveLength(1);
  });
  it('各分区达到记录上限时，默认授权总量仍可保存', () => {
    const profile = profileFileImportSchema.parse(JSON.parse(readFileSync(path.resolve(__dirname, '../../fixtures/profile.demo.json'), 'utf8')));
    const full = profile.data;
    for (const section of ['education', 'workExperiences', 'internships', 'projects', 'languages', 'awards', 'publications', 'certificates'] as const) {
      const record = full[section]![0]!;
      (full as unknown as Record<string, unknown>)[section] = Array.from({ length: 20 }, (_, index) => ({ ...record, id: `${section}-${index}`, primary: index === 0 }));
    }
    const result = createProfile(createEmptyState(), '全量虚构档案', full);
    expect(standardFieldSources(full).length).toBeGreaterThan(1000);
    expect(appStateSchema.safeParse(result.state).success).toBe(true);
    expect(readFieldValue(result.state.profiles[0]!.data, { section: 'customFields', recordId: 'deleted', field: 'value' })).toEqual({ kind: 'missing' });
  });
});
