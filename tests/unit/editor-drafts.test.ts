import { describe, expect, it } from 'vitest';
import { createEmptyState } from '../../src/background/migrations';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { editorDraftInputSchema, appStateSchema, profileDataSchema } from '../../src/shared/schemas';
import { saveEditorDraft, deleteEditorDraft, finishEditorDraft } from '../../src/background/drafts';
import { createProfile } from '../../src/background/profiles';
import { checkOcrImage } from '../../src/shared/resume/ocr';
const input = () => ({ id: 'draft-test', expectedDraftRevision: null as number | null, name: '', data: createProfileDraft(), profileId: null, baseVersionId: null });
describe('结构化草稿', () => {
  it('空白姓名、未填学校和未完成日期可保存在草稿中，正式履历仍须通过校验', () => {
    const draft = input(); draft.data.education.push({ id: 'edu', school: '', degreeLevel: 'bachelor', enrollmentStatus: null, department: null, major: null, startDate: { year: 20, month: 13 }, endDate: null, gpa: null, gpaScale: null, description: null });
    expect(editorDraftInputSchema.safeParse(draft).success).toBe(true);
    expect(profileDataSchema.safeParse(draft.data).success).toBe(false);
    const state = createEmptyState(); saveEditorDraft(state, draft);
    expect(state.editorDrafts[0]!.data.education[0]!.startDate).toEqual({ year: 20, month: 13 });
    expect(appStateSchema.safeParse(state).success).toBe(true);
    expect(state.revision).toBe(0); expect(state.profiles).toEqual([]);
  });
  it('草稿清除核对时间，不恢复核对勾选或隐式授权，不接受未知原文字段', () => {
    const draft = input(); draft.data.personal.fullName = '虚构用户';
    draft.data.customFields.push({ id: 'skill', label: '技能', aliases: [], type: 'text', value: 'SQL', fillPolicy: 'confirm', confirmedAt: new Date().toISOString(), sensitive: false, decisionField: false, applicableDomains: [] });
    const state = createEmptyState(); const saved = saveEditorDraft(state, draft);
    expect(saved.data.customFields[0]!.confirmedAt).toBeNull();
    expect(saved.data.fieldAuthorizations.every((policy) => policy.confirmedAt === null)).toBe(true);
    expect(editorDraftInputSchema.safeParse({ ...draft, rawText: 'private source' }).success).toBe(false);
  });
  it('多页面冲突和删除后的迟到写入不能覆盖或复活草稿', () => {
    const state = createEmptyState(); const draft = input(); saveEditorDraft(state, draft);
    saveEditorDraft(state, { ...draft, id: 'other' });
    expect(state.editorDrafts).toHaveLength(2);
    expect(() => saveEditorDraft(state, draft)).toThrow(/其他页面/);
    expect(() => deleteEditorDraft(state, draft.id, 2)).toThrow(/变化/);
    deleteEditorDraft(state, draft.id, 1);
    expect(() => saveEditorDraft(state, { ...draft, expectedDraftRevision: 1 })).toThrow(/删除/);
    expect(state.editorDrafts.map((draft) => draft.id)).toEqual(['other']);
  });
  it('正式保存只能消费匹配版本草稿；旧档案变化时保留草稿与新版本', () => {
    const data = createProfileDraft(); data.personal.fullName = '虚构用户';
    const created = createProfile(createEmptyState(), '旧档案', data);
    const state = created.state; const draft = input(); saveEditorDraft(state, { ...draft, data, profileId: state.profiles[0]!.profileId, baseVersionId: created.profileVersionId });
    expect(() => finishEditorDraft(state, draft.id, undefined, undefined, 2)).toThrow(/其他页面/);
    expect(() => finishEditorDraft(state, draft.id, 'changed-version', state.profiles[0]!.profileId, 1)).toThrow(/原档案已更新/);
    expect(state.editorDrafts[0]).toBeDefined();
    finishEditorDraft(state, draft.id, created.profileVersionId, state.profiles[0]!.profileId, 1);
    expect(state.editorDrafts[0]).toBeUndefined(); expect(state.profiles).toHaveLength(1);
  });
  it('超长、未知结构和错误类型草稿不写入', () => {
    expect(editorDraftInputSchema.safeParse({ ...input(), data: { personal: { fullName: 42 } } }).success).toBe(false);
    expect(editorDraftInputSchema.safeParse({ ...input(), data: { ...input().data, injected: true } }).success).toBe(false);
  });
});
it('OCR 图片尺寸在解码前校验，不分配超大或损坏图片', () => {
  const bytes = new Uint8Array(24); bytes.set([137, 80, 78, 71]); const view = new DataView(bytes.buffer);
  view.setUint32(16, 1000); view.setUint32(20, 1400); expect(() => checkOcrImage(bytes)).not.toThrow();
  view.setUint32(16, 20000); expect(() => checkOcrImage(bytes)).toThrow(/2000 万像素/);
  expect(() => checkOcrImage(new Uint8Array([1, 2, 3]))).toThrow(/损坏/);
});

it('主动基于历史资料编辑可创建新版本，同时保留并发更新保护', async () => {
  const { saveProfileVersion } = await import('../../src/background/profiles');
  const old = createProfileDraft(); old.personal.fullName = '旧版本';
  const first = createProfile(createEmptyState(), '档案', old); const profileId = first.state.profiles[0]!.profileId;
  const newer = structuredClone(old); newer.personal.email = 'new@example.com';
  const second = saveProfileVersion(first.state, profileId, '档案', newer);
  const draft = input();
  saveEditorDraft(second.state, { ...draft, data: old, profileId, baseVersionId: second.profileVersionId, sourceVersionId: first.profileVersionId });
  finishEditorDraft(second.state, draft.id, second.profileVersionId, profileId, 1);
  const third = saveProfileVersion(second.state, profileId, '从历史创建', old);
  expect(third.state.profiles).toHaveLength(3);
  expect(third.state.profiles[1]!.data.personal.email).toBe('new@example.com');
  expect(third.state.profiles[2]!.data.personal.email).toBeNull();
  saveEditorDraft(third.state, { ...draft, data: old, profileId, baseVersionId: third.profileVersionId, sourceVersionId: first.profileVersionId });
  const fourth = saveProfileVersion(third.state, profileId, '其他页面更新', newer);
  expect(() => finishEditorDraft(fourth.state, draft.id, third.profileVersionId, profileId, 1)).toThrow(/原档案已更新/);
  expect(fourth.state.editorDrafts[0]).toBeDefined();
});
