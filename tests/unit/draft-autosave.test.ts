import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createProfileDraft } from '../../src/shared/profile-draft';
const transport = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../../src/ui/common', () => ({ send: transport.send, describeError: (error: Error) => error.message }));
import { DraftAutosave } from '../../src/ui/draft-autosave';
const snapshot = (name = '草稿') => ({ name, data: createProfileDraft(), profileId: null, baseVersionId: null });
beforeEach(() => { transport.send.mockReset(); });
describe('草稿放弃失败恢复', () => {
  it('删除失败明确提示，后续输入仍会保存，不能保留误导的已保存状态', async () => {
    const statuses: string[] = [];
    transport.send.mockImplementation(async (type, payload) => { if (type === 'DELETE_EDITOR_DRAFT') throw Error('写入失败'); return { id: 'draft', revision: (payload.expectedDraftRevision ?? 0) + 1 }; });
    const autosave = new DraftAutosave(undefined, 'session', (text) => statuses.push(text));
    await autosave.flush(snapshot()); await expect(autosave.discard()).rejects.toThrow('写入失败');
    expect(statuses.at(-1)).toContain('放弃失败');
    autosave.schedule(snapshot('后续修改')); await autosave.flush();
    expect(transport.send.mock.calls.filter(([type]) => type === 'SAVE_EDITOR_DRAFT')).toHaveLength(2);
    expect(transport.send.mock.calls.at(-1)![1].name).toBe('后续修改');
    expect(statuses.at(-1)).toBe('草稿已自动保存到本机'); autosave.cancel();
  });
  it('成功放弃后不复活，锁定期间失败也不能恢复旧会话', async () => {
    transport.send.mockImplementation(async (type, payload) => type === 'SAVE_EDITOR_DRAFT' ? { revision: (payload.expectedDraftRevision ?? 0) + 1 } : null);
    const autosave = new DraftAutosave(undefined, 'session', () => undefined); await autosave.flush(snapshot()); await autosave.discard();
    autosave.schedule(snapshot('不能复活')); await autosave.flush();
    expect(transport.send.mock.calls.filter(([type]) => type === 'SAVE_EDITOR_DRAFT')).toHaveLength(1);
    const other = new DraftAutosave(undefined, 'session', () => undefined); await other.flush(snapshot());
    transport.send.mockImplementation(async () => { other.cancel(); throw Error('已锁定'); });
    await expect(other.discard()).rejects.toThrow();
    const count = transport.send.mock.calls.length; other.schedule(snapshot()); await other.flush(); expect(transport.send.mock.calls).toHaveLength(count);
  });
});

it('重复点击放弃等待同一次删除，不能提前清空编辑器', async () => {
  let release!: () => void;
  transport.send.mockImplementation(async (type, payload) => {
    if (type === 'DELETE_EDITOR_DRAFT') return new Promise<void>((resolve) => { release = resolve; });
    return { revision: (payload.expectedDraftRevision ?? 0) + 1 };
  });
  const autosave = new DraftAutosave(undefined, 'session', () => undefined); await autosave.flush(snapshot());
  const first = autosave.discard(); const second = autosave.discard(); expect(second).toBe(first);
  await vi.waitFor(() => expect(release).toBeDefined()); release(); await first;
  expect(transport.send.mock.calls.filter(([type]) => type === 'DELETE_EDITOR_DRAFT')).toHaveLength(1);
});

it('旧快照完成不能将较新输入标记为已保存', async () => {
  let release!: () => void; let count = 0; const statuses: string[] = [];
  transport.send.mockImplementation(async () => { count++; if (count === 1) return new Promise((resolve) => { release = () => resolve({ revision: 1 }); }); return { revision: 2 }; });
  const autosave = new DraftAutosave(undefined, 'session', (text) => statuses.push(text));
  const first = autosave.flush(snapshot('A')); await vi.waitFor(() => expect(release).toBeDefined());
  autosave.schedule(snapshot('B')); release(); await first;
  expect(statuses.at(-1)).toBe('草稿待保存…');
  await autosave.flush(); expect(statuses.at(-1)).toBe('草稿已自动保存到本机'); autosave.cancel();
});
it('版本冲突停止自动重试并通知恢复入口，不能误报继续修改会保存', async () => {
  const onConflict = vi.fn(); const statuses: string[] = [];
  transport.send.mockRejectedValue(Object.assign(new Error('草稿已变化'), { code: 'DRAFT_CONFLICT' }));
  const autosave = new DraftAutosave(undefined, 'session', (text) => statuses.push(text), onConflict);
  await expect(autosave.flush(snapshot())).rejects.toThrow();
  expect(autosave.conflicted).toBe(true); expect(onConflict).toHaveBeenCalled(); expect(statuses.at(-1)).toContain('冲突');
  const count = transport.send.mock.calls.length; autosave.schedule(snapshot('不覆盖')); await expect(autosave.flush()).rejects.toThrow(/冲突/);
  expect(transport.send.mock.calls).toHaveLength(count); autosave.cancel();
});

it('keeps dirty state after save failure until a later successful retry', async () => {
  const autosave = new DraftAutosave(undefined, 'session', () => undefined);
  transport.send.mockRejectedValueOnce(new Error('存储失败'));
  autosave.schedule(snapshot());expect(autosave.hasUnsavedChanges).toBe(true);
  await expect(autosave.flush()).rejects.toThrow('存储失败');
  expect(autosave.hasUnsavedChanges).toBe(true);
  transport.send.mockResolvedValueOnce({revision:1});await autosave.flush(snapshot());
  expect(autosave.hasUnsavedChanges).toBe(false);autosave.cancel();
});
