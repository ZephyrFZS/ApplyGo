import { describe, expect, it, vi } from 'vitest';
import { createEmptyState } from '../../src/background/migrations';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { availableProfiles } from '../../src/shared/profile-metadata';
import { appStateSchema, appStateImportSchema, backupFileImportSchema } from '../../src/shared/schemas';
import { createProfile, saveProfileVersion, findProfile, importProfile } from '../../src/background/profiles';
import { deletionImpact, moveProfileToTrash, purgeProfileTrash, permanentlyDeleteProfile, restoreProfileTrash } from '../../src/background/profile-lifecycle';
import { finishEditorDraft, saveEditorDraft } from '../../src/background/drafts';
import type { AppState } from '../../src/shared/types';
const facts = () => { const data = createProfileDraft(); data.personal.fullName = '仅用于删除验收的虚构姓名'; return data; };
const review = [{ section: 'personal' as const, field: 'fullName' }];
function seed() { const first = createProfile(createEmptyState(), '产品经理版', facts(), undefined, review); const state = first.state; return { state, id: first.profileVersionId, profileId: state.profiles[0]!.profileId }; }
function trash(state: AppState, id: string) { return moveProfileToTrash(state, { target: { kind: 'version', id }, replacementVersionId: null, expectedDraftRevision: state.editorDrafts[0]?.revision ?? null, draftDisposition: 'detach' }); }
describe('资料生命周期与稳定版本', () => {
  it('保存并核对只生成一个最终快照；失败不污染输入；无变化不创建新版本', () => {
    const { state, id, profileId } = seed(); expect(state.profiles).toHaveLength(1); expect(state.profiles[0]!.data.fieldAuthorizations.find((p) => p.source.field === 'fullName')!.confirmedAt).not.toBeNull();
    expect(state.versionNumbers[id]).toBe(1);
    const before = structuredClone(state); expect(() => createProfile(state, '错误', facts(), undefined, [{ section: 'education', recordId: 'missing', field: 'school' }])).toThrow(); expect(state).toEqual(before);
    const noChange = saveProfileVersion(state, profileId, '产品经理版', state.profiles[0]!.data, review); expect(noChange.state.profiles).toHaveLength(1);
    const changed = structuredClone(state.profiles[0]!.data); changed.personal.fullName = '核对后的用户'; const saved = saveProfileVersion(state, profileId, '产品经理版', changed, review);
    expect(saved.state.profiles).toHaveLength(2); expect(saved.state.versionNumbers[saved.profileVersionId]).toBe(2); expect(saved.state.profiles[1]!.data.fieldAuthorizations.find((p) => p.source.field === 'fullName')!.confirmedAt).not.toBeNull(); expect(state).toEqual(before);
  });
  it('删除当前最后版本清空选择，不销毁投递引用；回收站版本不能被使用', () => {
    const { state, id } = seed(); state.applications = [{ id: 'application', profileVersionId: id, company: '公司', role: '岗位' } as AppState['applications'][number]];
    const moved = trash(state, id); expect(moved.impact.kind).toBe('profile'); expect(moved.impact.applicationCount).toBe(1);
    expect(moved.state.activeProfileVersionId).toBeNull(); expect(availableProfiles(moved.state)).toHaveLength(0); expect(findProfile(moved.state, id)).toBeNull(); expect(moved.state.applications).toEqual(state.applications);
    expect(() => saveProfileVersion(moved.state, state.profiles[0]!.profileId, '不可保存', facts())).toThrow();
  });
  it('按删除批次恢复，不复活之前单独删除的版本', () => {
    const first = seed(); const second = saveProfileVersion(first.state, first.profileId, '新版', { ...facts(), selfIntroduction: '版本2' });
    const one = trash(second.state, first.id); const whole = moveProfileToTrash(one.state, { target: { kind: 'profile', id: first.profileId }, replacementVersionId: null, expectedDraftRevision: null, draftDisposition: 'detach' });
    const restored = restoreProfileTrash(whole.state, whole.entry.id, null, false);
    expect(availableProfiles(restored.state).map((p) => p.profileVersionId)).toEqual([second.profileVersionId]); expect(restored.state.trash).toHaveLength(1); expect(restored.state.activeProfileVersionId).toBeNull();
  });
  it('撤销在无后续选择时恢复选择，有后续选择或任务时不覆盖', () => {
    const { state, id } = seed(); const moved = trash(state, id); moved.state.selectionEpoch = moved.entry.undoSelectionEpoch;
    expect(restoreProfileTrash(moved.state, moved.entry.id, null, true).state.activeProfileVersionId).toBe(id);
    expect(restoreProfileTrash({ ...moved.state, selectionEpoch: moved.state.selectionEpoch + 1 }, moved.entry.id, null, true).state.activeProfileVersionId).toBeNull();
    expect(restoreProfileTrash(moved.state, moved.entry.id, null, true, false).state.activeProfileVersionId).toBeNull();
  });
  it('彻底删除正文后，投递引用与编号保持，后续版本不复用被删 ID', () => {
    const first = seed(), second = saveProfileVersion(first.state, first.profileId, '新版', { ...facts(), selfIntroduction: '版本2' });
    const moved = trash(second.state, second.profileVersionId), purged = purgeProfileTrash(moved.state, moved.entry.id);
    const saved = saveProfileVersion(purged.state, first.profileId, '第三版', { ...facts(), selfIntroduction: '版本3' });
    expect(saved.profileVersionId).not.toBe(second.profileVersionId); expect(saved.state.versionNumbers[saved.profileVersionId]).toBe(3); expect(saved.state.versionNumbers[first.id]).toBe(1);
    const last = trash(first.state, first.id); const removed = purgeProfileTrash(last.state, last.entry.id); expect(JSON.stringify(removed.state)).not.toContain(facts().personal.fullName); expect(removed.state.profiles).toHaveLength(0);
    expect(() => importProfile(removed.state, first.state.profiles[0]!, 'reject')).toThrow(/已删除/);
  });
  it('关联草稿保留为新 ID、脱离版本，不允许旧页面覆盖或复活', () => {
    const { state, id, profileId } = seed(); state.profiles[0]!.source.status = 'fictional';
    saveEditorDraft(state, { id: 'old-draft', name: '草稿', data: facts(), profileId, baseVersionId: id, expectedDraftRevision: null });
    const old = structuredClone(state.editorDrafts[0]!); expect(() => moveProfileToTrash(state, { target: { kind: 'profile', id: profileId }, expectedDraftRevision: null, replacementVersionId: null, draftDisposition: 'detach' })).toThrow(/草稿已变化/);
    const moved = trash(state, id); expect(moved.state.editorDrafts[0]).toMatchObject({ profileId: null, baseVersionId: null, fictional: true }); expect(moved.state.editorDrafts[0]!.id).not.toBe(old.id);
    expect(() => saveEditorDraft(moved.state, { ...old, expectedDraftRevision: old.revision })).toThrow();
    const independent = structuredClone(moved.state); independent.editorDrafts = [];
    expect(() => saveEditorDraft(independent, { ...old, expectedDraftRevision: null })).toThrow(/已删除/);
  });
  it('V3 与备份回读保留删除批次，非法当前版本／重复归属被拒绝', () => {
    const { state, id } = seed(); const moved = trash(state, id);
    const parsed = appStateSchema.parse(moved.state); expect(appStateImportSchema.parse(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
    const backup = backupFileImportSchema.parse({ kind: 'applygo-backup', schemaVersion: 5, exportedAt: new Date().toISOString(), state: parsed }); expect(backup.state.trash).toEqual(parsed.trash);
    expect(appStateSchema.safeParse({ ...parsed, activeProfileVersionId: id }).success).toBe(false);
    expect(appStateSchema.safeParse({ ...parsed, trash: [...parsed.trash, { ...parsed.trash[0], id: 'duplicate' }] }).success).toBe(false);
  });
});

describe('原子写入与失败保护', () => {
  it('一次写入同时保存核对及清理草稿，写入失败保留原数据，同请求只提交一次', async () => {
    vi.resetModules(); let failed = true; let writes = 0; const initial = createEmptyState(); saveEditorDraft(initial, { id: 'atomic-draft', name: '原子保存', data: facts(), profileId: null, baseVersionId: null, expectedDraftRevision: null }); const disk: Record<string, unknown> = { 'applykit.state.v1': structuredClone(initial) };
    vi.stubGlobal('chrome', { storage: { local: { get: async (key: string) => ({ [key]: structuredClone(disk[key]) }), setAccessLevel: async () => undefined, set: async (data: Record<string, unknown>) => { writes++; if (failed) throw new Error('配额不足'); Object.assign(disk, structuredClone(data)); } } } });
    const storage = await import('../../src/background/storage');
    try {
      const save = () => storage.mutate({ requestId: 'one-save', expectedRevision: 0 }, ({ state }) => { finishEditorDraft(state, 'atomic-draft', undefined, undefined, 1); const created = createProfile(state, '原子保存', facts(), undefined, review); return { state: created.state, data: created.profileVersionId }; });
      await expect(save()).rejects.toThrow(/保留上一次/); expect((await storage.getState()).profiles).toHaveLength(0); expect(disk[storage.STATE_KEY]).toEqual(initial); expect((await storage.getState()).editorDrafts[0]!.id).toBe('atomic-draft');
      failed = false; await save(); await save(); expect((await storage.getState()).profiles).toHaveLength(1); expect(writes).toBe(2); expect((await storage.getState()).editorDrafts[0]).toBeUndefined();
    } finally { storage.__resetForTests(); vi.unstubAllGlobals(); }
  });
});


it('超过软容量时回收站失败保留原件，明确彻底删除仍可缩小数据清理', async () => {
  vi.resetModules(); let state = createEmptyState();
  const data = facts(); data.customFields = Array.from({ length: 100 }, (_, i) => ({ id: `large-${i}`, label: `容量样本${i}`, aliases: [], type: 'text' as const, value: 'x'.repeat(9000), fillPolicy: 'confirm' as const, confirmedAt: null, sensitive: false, decisionField: false, applicableDomains: [] }));
  for (let i = 0; i < 9; i++) state = createProfile(state, `容量履历${i}`, data).state;
  const original = structuredClone(state); let writes = 0; const disk: Record<string, unknown> = { 'applykit.state.v1': structuredClone(state) };
  vi.stubGlobal('chrome', { storage: { local: { get: async (key: string) => ({ [key]: structuredClone(disk[key]) }), setAccessLevel: async () => undefined, set: async (values: Record<string, unknown>) => { writes++; Object.assign(disk, structuredClone(values)); } } } });
  const storage = await import('../../src/background/storage');
  const input = { target: { kind: 'profile' as const, id: state.profiles[0]!.profileId }, replacementVersionId: null, expectedDraftRevision: null, draftDisposition: 'detach' as const };
  try {
    await expect(storage.mutate({ requestId: 'full-trash', expectedRevision: 0 }, ({ state }) => ({ state: moveProfileToTrash(state, input).state, data: null }))).rejects.toThrow('接近上限');
    expect(writes).toBe(0); expect((await storage.getState()).trash).toHaveLength(0); expect(disk[storage.STATE_KEY]).toEqual(original);
    await storage.mutate({ requestId: 'explicit-purge', expectedRevision: 0 }, ({ state }) => ({ state: permanentlyDeleteProfile(state, input).state, data: null }));
    expect(writes).toBe(1); expect((await storage.getState()).profiles).toHaveLength(8);
  } finally { storage.__resetForTests(); vi.unstubAllGlobals(); }
});


it('V2 首次写回 V3 的回读异常停止后续修改，可导出已验证资料并显式恢复', async () => {
  vi.resetModules();
  const { versionNumbers: _n, versionCounters: _c, trash: _t, selectionEpoch: _e, editorDrafts: _drafts, applicationTrash: _apps, ...empty } = createEmptyState();
  const old = { ...empty, schemaVersion: 2 }; const disk: Record<string, unknown> = { 'applykit.state.v1': structuredClone(old) }; let corruptRead = true, writes = 0;
  vi.stubGlobal('chrome', { storage: { local: { setAccessLevel: async () => undefined, get: async (key: string) => ({ [key]: key === 'applykit.state.v1' && writes && corruptRead ? { ...(disk[key] as object), revision: 999 } : structuredClone(disk[key]) }), set: async (values: Record<string, unknown>) => { writes++; Object.assign(disk, structuredClone(values)); } } } });
  const storage = await import('../../src/background/storage');
  try {
    await expect(storage.mutate({ requestId: 'migration-write', expectedRevision: 0 }, ({ state }) => ({ state: { ...state, settings: { timezone: 'UTC' } }, data: null }))).rejects.toThrow('回读校验失败');
    expect(storage.getUnreadable()).not.toBeNull(); expect((await storage.getState()).revision).toBe(0);
    await expect(storage.mutate({ requestId: 'must-block' }, ({ state }) => ({ state, data: null }))).rejects.toThrow('只读保护'); expect(writes).toBe(1);
    const backup = await (await import('../../src/background/backups')).exportEncryptedBackup('readback-recovery-test-pass');
    const { decryptVault } = await import('../../src/shared/applygo/vault-format'); const verified = JSON.parse(await decryptVault(backup, 'readback-recovery-test-pass', 'backup'));
    expect(verified.state.settings.timezone).toBe('Asia/Shanghai');
    corruptRead = false; await storage.replaceState(old, 'explicit-recovery', 0); expect(storage.getUnreadable()).toBeNull();
    await storage.mutate({ requestId: 'after-recovery', expectedRevision: 1 }, ({ state }) => ({ state, data: null })); expect(writes).toBe(3);
  } finally { storage.__resetForTests(); vi.unstubAllGlobals(); }
});
