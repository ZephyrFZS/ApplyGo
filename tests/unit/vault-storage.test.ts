import { legacyEmptyState } from '../legacy-state';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createEmptyState } from '../../src/background/migrations';
import { decryptVault, encryptVault } from '../../src/shared/applygo/vault-format';
const pass = 'fictional-local-vault-pass';
const backupPass = 'fictional-separate-backup-pass';
function fake() {
  const legacy = JSON.parse(readFileSync(path.resolve(__dirname, '../../fixtures/profile.demo.json'), 'utf8'));
  const data: Record<string, unknown> = { 'applykit.state.v1': { ...legacyEmptyState(), schemaVersion: 1, profiles: [legacy], activeProfileVersionId: legacy.profileVersionId } };
  const store = { data, writes: 0 };
  vi.stubGlobal('chrome', { storage: { local: { get: async (key: string) => ({ [key]: structuredClone(data[key]) }), set: async (next: Record<string, unknown>) => { for (const [key, value] of Object.entries(structuredClone(next))) data[key] = value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value; store.writes++; }, setAccessLevel: async () => undefined } } });
  return store;
}

describe('加密存储生命周期', () => {
  beforeEach(() => { vi.resetModules(); fake(); });
  afterEach(async () => { vi.useRealTimers(); (await import('../../src/background/storage')).__resetForTests(); vi.unstubAllGlobals(); });
  it('初始化后不会立即过期；同键落盘不包含口令或个人事实', async () => {
    const store = fake(); const storage = await import('../../src/background/storage');
    await storage.setupVault(pass);
    expect((await storage.vaultStatus()).unlocked).toBe(true);
    expect(store.writes).toBe(1);
    expect(JSON.stringify(store.data)).not.toContain('林示例');
    expect(JSON.stringify(store.data)).not.toContain(pass);
    const state = JSON.parse(await decryptVault(store.data[storage.STATE_KEY], pass, 'local'));
    expect(state.profiles[0].data.personal.fullName).toBe('林示例');
    await storage.mutate({ requestId: 'edit' }, ({ state }) => ({ state: { ...state, settings: { timezone: 'UTC' } }, data: null }));
    expect(store.writes).toBe(2);
    expect((JSON.parse(await decryptVault(store.data[storage.STATE_KEY], pass, 'local'))).settings.timezone).toBe('UTC');
  });
  it('锁定后不能读取或写入，错误口令不改变密文', async () => {
    const store = fake(); const storage = await import('../../src/background/storage'); await storage.setupVault(pass);
    const before = structuredClone(store.data[storage.STATE_KEY]);
    await storage.lockVault();
    await expect(storage.getState()).rejects.toThrow(/锁定/);
    await expect(storage.mutate({ requestId: 'locked' }, ({ state }) => ({ state, data: null }))).rejects.toThrow(/锁定/);
    await expect(storage.unlockStoredVault('incorrect-test-password')).rejects.toThrow(/口令错误/);
    expect(store.data[storage.STATE_KEY]).toEqual(before);
    expect((await storage.vaultStatus()).unlocked).toBe(false);
    await storage.unlockStoredVault(pass); expect((await storage.getState()).profiles).toHaveLength(1);
  });
  it('无操作期限不能被轮询延长，过期后用户活动也不能复活会话', async () => {
    const storage = await import('../../src/background/storage'); await storage.setupVault(pass);
    const now = Date.now(); vi.useFakeTimers({ now });
    for (let index = 1; index <= 14; index++) { vi.setSystemTime(now + index * 60_000); expect((await storage.vaultStatus()).unlocked).toBe(true); }
    vi.setSystemTime(now + 15 * 60_000);
    expect(() => storage.touchVault()).toThrow(/锁定/);
    expect((await storage.vaultStatus()).unlocked).toBe(false);
    await storage.lockVault();
  });
  it('锁定期间未提交的异步 mutation 不能在解锁后复活', async () => {
    const store = fake(); const storage = await import('../../src/background/storage'); await storage.setupVault(pass);
    const before = structuredClone(store.data[storage.STATE_KEY]);
    let release!: () => void; let entered!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const inside = new Promise<void>((resolve) => { entered = resolve; });
    const operation = storage.mutate({ requestId: 'inflight' }, async ({ state }) => { entered(); await gate; return { state: { ...state, settings: { timezone: 'UTC' } }, data: null }; });
    await inside;
    const rejection = expect(operation).rejects.toThrow(/锁定/);
    const locking = storage.lockVault();
    await expect(storage.getState()).rejects.toThrow(/锁定/);
    release(); await rejection; await locking;
    expect(store.data[storage.STATE_KEY]).toEqual(before);
    await storage.unlockStoredVault(pass); expect((await storage.getState()).settings.timezone).toBe('Asia/Shanghai');
  });
  it('重启清除会话凭据，必须用口令重新解锁', async () => {
    const storage = await import('../../src/background/storage'); await storage.setupVault(pass);
    const id = storage.vaultSessionId(); storage.__resetForTests();
    await expect(storage.getState()).rejects.toThrow(/锁定/);
    await storage.unlockStoredVault(pass); expect(storage.vaultSessionId()).not.toBe(id);
  });
});

describe('加密备份与恢复预览', () => {
  beforeEach(() => { vi.resetModules(); fake(); });
  afterEach(async () => { (await import('../../src/background/storage')).__resetForTests(); vi.unstubAllGlobals(); });
  it('备份使用独立口令，预览只返回计数，恢复仍为密文且不可重复消费', async () => {
    const storage = await import('../../src/background/storage'); await storage.setupVault(pass);
    const backups = await import('../../src/background/backups');
    const encrypted = await backups.exportEncryptedBackup(backupPass);
    expect(encrypted.purpose).toBe('backup');
    await expect(decryptVault(encrypted, pass, 'backup')).rejects.toThrow();
    const preview = await backups.previewBackup(encrypted, backupPass);
    expect(preview.profiles).toBe(1); expect(JSON.stringify(preview)).not.toContain('林示例');
    const restored = await backups.restoreBackup(preview.previewId, 'restore', preview.revision);
    expect(restored.profiles).toHaveLength(1);
    await expect(backups.restoreBackup(preview.previewId, 'replay', preview.revision)).rejects.toThrow(/过期/);
  });
  it('默认不含草稿；勾选后加密往返保留待补且不含 AI 密钥', async () => {
    const storage = await import('../../src/background/storage');
    await storage.setupVault(pass);
    await storage.writeRememberedAiSettings({ kind: 'private-ai-test', apiKey: 'fictional-backup-ai-key' });
    const drafts = await import('../../src/background/drafts');
    const { proposeResume } = await import('../../src/shared/resume/candidates');
    const { pendingImportReview } = await import('../../src/shared/resume/structure');
    const { createProfileDraft } = await import('../../src/shared/profile-draft');
    const proposal = proposeResume('姓名：虚构备份用户\n教育经历\n学校：待补学院\n学历：本科\n学历：硕士');
    const review = pendingImportReview(proposal)!;
    await storage.mutate({ requestId: 'seed-pending-draft', bumpRevision: false }, ({ state }) => {
      drafts.saveEditorDraft(state, {
        id: 'pending-backup-draft',
        name: '待补草稿',
        data: createProfileDraft(),
        profileId: null,
        baseVersionId: null,
        expectedDraftRevision: null,
        importReview: review,
      });
      return { state, data: null };
    });
    const backups = await import('../../src/background/backups');
    const without = JSON.parse(await decryptVault(await backups.exportEncryptedBackup(backupPass), backupPass, 'backup'));
    expect(without.state.editorDrafts).toEqual([]);
    expect(JSON.stringify(without)).not.toContain('fictional-backup-ai-key');
    const withDrafts = await backups.exportEncryptedBackup(backupPass, { includeDrafts: true });
    const plain = JSON.parse(await decryptVault(withDrafts, backupPass, 'backup'));
    expect(plain.state.editorDrafts).toHaveLength(1);
    expect(plain.state.editorDrafts[0].importReview.records[0].fields['学校']).toBe('待补学院');
    expect(JSON.stringify(plain)).not.toContain('fictional-backup-ai-key');
    await storage.mutate({ requestId: 'clear-drafts', bumpRevision: false }, ({ state }) => {
      state.editorDrafts = [];
      return { state, data: null };
    });
    const preview = await backups.previewBackup(withDrafts, backupPass);
    expect(preview.drafts).toBe(1);
    const restored = await backups.restoreBackup(preview.previewId, 'restore-drafts', preview.revision);
    expect(restored.editorDrafts).toHaveLength(1);
    expect(restored.editorDrafts[0]!.importReview!.records[0]!.fields['学校']).toBe('待补学院');
  });
  it('锁定、版本变化或错误备份口令不能恢复', async () => {
    const store = fake(); const storage = await import('../../src/background/storage'); await storage.setupVault(pass);
    const backups = await import('../../src/background/backups');
    const encrypted = await backups.exportEncryptedBackup(backupPass);
    const before = structuredClone(store.data[storage.STATE_KEY]);
    await expect(backups.previewBackup(encrypted, 'incorrect-backup-pass')).rejects.toThrow();
    expect(store.data[storage.STATE_KEY]).toEqual(before);
    const preview = await backups.previewBackup(encrypted, backupPass);
    await storage.mutate({ requestId: 'change' }, ({ state }) => ({ state, data: null }));
    await expect(backups.restoreBackup(preview.previewId, 'stale', preview.revision)).rejects.toThrow(/重新载入/);
    const another = await backups.previewBackup(encrypted, backupPass);
    await storage.lockVault(); await storage.unlockStoredVault(pass);
    await expect(backups.restoreBackup(another.previewId, 'wrong-session', another.revision)).rejects.toThrow(/会话/);
  });
  it('旧明文备份预览与直接导入均清除外部确认时间，加密备份保留核对记录', async () => {
    const storage = await import('../../src/background/storage'); await storage.setupVault(pass);
    const profiles = await import('../../src/background/profiles');
    const state = await storage.getState();
    const confirmed = profiles.confirmProfileFacts(state, state.activeProfileVersionId!, [{ section: 'personal', field: 'fullName' }]);
    await storage.replaceState(confirmed.state, 'seed-reviewed', state.revision);
    const backups = await import('../../src/background/backups');
    const cipher = await backups.exportEncryptedBackup(backupPass);
    const plain = JSON.parse(await decryptVault(cipher, backupPass, 'backup'));
    const preview = await backups.previewBackup(plain);
    const restored = await backups.restoreBackup(preview.previewId, 'plain-preview', preview.revision);
    expect(restored.profiles.every((profile) => profile.data.fieldAuthorizations.every((policy) => policy.confirmedAt === null))).toBe(true);
    await backups.restoreLegacyBackup(plain.state, 'direct', restored.revision);
    expect((await storage.getState()).profiles.every((profile) => profile.data.fieldAuthorizations.every((policy) => policy.confirmedAt === null))).toBe(true);
    const secure = await backups.previewBackup(cipher, backupPass);
    const recovered = await backups.restoreBackup(secure.previewId, 'secure', secure.revision);
    expect(recovered.profiles.at(-1)!.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt).not.toBeNull();
  });
  it('备份容器允许 7 MiB 状态之外的包装开销，本地容器仍严格限制', async () => {
    const text = 'x'.repeat(7 * 1024 * 1024 + 128);
    await expect(encryptVault(text, backupPass, 'local')).rejects.toThrow(/大小/);
    const encrypted = await encryptVault(text, backupPass, 'backup');
    expect(await decryptVault(encrypted, backupPass, 'backup')).toBe(text);
  }, 15000);
});

describe('可选本地保护', () => {
  beforeEach(() => { vi.resetModules(); });
  afterEach(async () => { vi.useRealTimers(); (await import('../../src/background/storage')).__resetForTests(); vi.unstubAllGlobals(); });
  it('新用户默认关闭，无需口令即可写入；闲置和重启不会锁定', async () => {
    const store = fake(); delete store.data['applykit.state.v1'];
    const storage = await import('../../src/background/storage');
    expect(await storage.vaultStatus()).toMatchObject({ enabled: false, configured: false, unlocked: true });
    expect(store.writes).toBe(0);
    await storage.mutate({ requestId: 'plain-edit' }, ({ state }) => ({ state: { ...state, settings: { timezone: 'UTC' } }, data: null }));
    expect(store.data[storage.STATE_KEY]).toMatchObject({ schemaVersion: 5, settings: { timezone: 'UTC' } });
    vi.useFakeTimers(); vi.advanceTimersByTime(20 * 60_000);
    storage.touchVault(); await storage.lockVault(); expect((await storage.vaultStatus()).unlocked).toBe(true);
    storage.__resetForTests(); expect((await storage.getState()).settings.timezone).toBe('UTC');
    expect((await storage.vaultStatus()).enabled).toBe(false);
  });
  it('旧明文资料直接迁移可用，开启与关闭不改变事实、版本、投递和确认策略', async () => {
    const store = fake(); const storage = await import('../../src/background/storage');
    const before = structuredClone(await storage.getState()); const firstSession = storage.vaultSessionId();
    expect(before.profiles).toHaveLength(1); expect(store.writes).toBe(0);
    await storage.setupVault(pass); expect(storage.vaultSessionId()).not.toBe(firstSession);
    expect(await storage.vaultStatus()).toMatchObject({ enabled: true, unlocked: true });
    expect(JSON.stringify(store.data[storage.STATE_KEY])).not.toContain('林示例');
    expect(await storage.getState()).toEqual(before);
    const encryptedSession = storage.vaultSessionId(); await storage.disableVault();
    expect(storage.vaultSessionId()).not.toBe(encryptedSession);
    expect(await storage.vaultStatus()).toMatchObject({ enabled: false, unlocked: true });
    expect(store.data[storage.STATE_KEY]).toEqual(before); expect(await storage.getState()).toEqual(before);
    storage.__resetForTests(); expect(await storage.getState()).toEqual(before);
    await storage.setupVault(pass); expect(await storage.getState()).toEqual(before);
  });
  it('已有密文保持开启，重启后必须解锁才能关闭；错误口令不改变数据', async () => {
    const store = fake(); const storage = await import('../../src/background/storage'); await storage.setupVault(pass);
    const before = structuredClone(store.data[storage.STATE_KEY]); storage.__resetForTests();
    expect(await storage.vaultStatus()).toMatchObject({ enabled: true, unlocked: false });
    await expect(storage.disableVault()).rejects.toThrow(/锁定/);
    await expect(storage.unlockStoredVault('incorrect-passphrase')).rejects.toThrow(/口令错误/);
    expect(store.data[storage.STATE_KEY]).toEqual(before);
    await storage.unlockStoredVault(pass); await storage.disableVault();
    expect((await storage.getState()).profiles).toHaveLength(1);
  });
  it('开启或关闭时写入失败保留原格式、内容及可用会话', async () => {
    const store = fake(); const storage = await import('../../src/background/storage');
    const before = structuredClone(store.data[storage.STATE_KEY]); await storage.getState();
    const originalSet = chrome.storage.local.set;
    chrome.storage.local.set = vi.fn().mockRejectedValue(new Error('quota'));
    await expect(storage.setupVault(pass)).rejects.toThrow(/写入失败/);
    expect(store.data[storage.STATE_KEY]).toEqual(before);
    expect(await storage.vaultStatus()).toMatchObject({ enabled: false, unlocked: true });
    chrome.storage.local.set = originalSet; await storage.setupVault(pass);
    const encrypted = structuredClone(store.data[storage.STATE_KEY]); const session = storage.vaultSessionId();
    chrome.storage.local.set = vi.fn().mockRejectedValue(new Error('quota'));
    await expect(storage.disableVault()).rejects.toThrow(/保留/);
    expect(store.data[storage.STATE_KEY]).toEqual(encrypted); expect(storage.vaultSessionId()).toBe(session);
    expect(await storage.vaultStatus()).toMatchObject({ enabled: true, unlocked: true });
  });
  it('关闭后仍可导出独立口令加密备份，恢复遵守当前存储模式', async () => {
    const store = fake(); const storage = await import('../../src/background/storage');
    const backups = await import('../../src/background/backups');
    const before = await storage.getState(); const cipher = await backups.exportEncryptedBackup(backupPass);
    expect(cipher.kind).toBe('applygo-vault');
    expect((JSON.parse(await decryptVault(cipher, backupPass, 'backup'))).state.profiles).toEqual(before.profiles);
    const preview = await backups.previewBackup(cipher, backupPass);
    await backups.restoreBackup(preview.previewId, 'restore-plain', preview.revision);
    expect(store.data[storage.STATE_KEY]).toMatchObject({ schemaVersion: 5 });
    expect((await storage.vaultStatus()).enabled).toBe(false);
  });
});

describe('记住AI密钥的私有存储',()=>{
 beforeEach(()=>{vi.resetModules();fake();});
 afterEach(async()=>{(await import('../../src/background/storage')).__resetForTests();vi.unstubAllGlobals();});
 it('跨重启保留，开启保护时一起加密；锁定后阻止读取，解锁恢复，关闭保护还原',async()=>{
  const store=fake(),storage=await import('../../src/background/storage');
  const secret={kind:'private-ai-test',apiKey:'fictional-remembered-ai-key'};
  await storage.writeRememberedAiSettings(secret);
  storage.__resetForTests();expect(await storage.readRememberedAiSettings()).toEqual(secret);
  expect(JSON.stringify(await storage.getState())).not.toContain(secret.apiKey);
  await storage.setupVault(pass);
  expect(JSON.stringify(store.data)).not.toContain(secret.apiKey);
  expect(await storage.readRememberedAiSettings()).toEqual(secret);
  await storage.lockVault();await expect(storage.readRememberedAiSettings()).rejects.toThrow(/锁定/);
  storage.__resetForTests();await storage.unlockStoredVault(pass);
  expect(await storage.readRememberedAiSettings()).toEqual(secret);
  const backups=await import('../../src/background/backups');
  const backup=await backups.exportEncryptedBackup(backupPass);
  expect(await decryptVault(backup,backupPass,'backup')).not.toContain(secret.apiKey);
  await storage.disableVault();expect(store.data[storage.AI_CREDENTIALS_KEY]).toEqual(secret);
  await storage.writeRememberedAiSettings(null);storage.__resetForTests();expect(await storage.readRememberedAiSettings()).toBeNull();
 });
 it('保护转换写入失败不会一边加密资料一边遗留明文密钥',async()=>{
  const store=fake(),storage=await import('../../src/background/storage');const secret={apiKey:'fictional-atomic-secret'};
  await storage.writeRememberedAiSettings(secret);
  const before=structuredClone(store.data),original=chrome.storage.local.set;
  chrome.storage.local.set=vi.fn(async()=>{throw new Error('disk failure');});
  await expect(storage.setupVault(pass)).rejects.toThrow(/写入失败/);
  expect(store.data).toEqual(before);chrome.storage.local.set=original;
  expect((await storage.vaultStatus()).enabled).toBe(false);
 });
});
