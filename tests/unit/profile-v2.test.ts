import { legacyEmptyState } from '../legacy-state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  appStateImportSchema, appStateSchema, backupFileImportSchema, backupFileSchema,
  fieldAuthorizationSchema, profileDataSchema, profileFileImportSchema, profileFileSchema,
  parseImportText, MAX_CUSTOM_FIELDS,
} from '../../src/shared/schemas';
import { createEmptyState, migrateState } from '../../src/background/migrations';
import { importProfile, saveProfileVersion } from '../../src/background/profiles';
import { uiMessageSchema } from '../../src/shared/protocol';

const legacyProfile = JSON.parse(readFileSync(path.resolve(__dirname, '../../fixtures/profile.demo.json'), 'utf8'));
const legacyState = () => ({ ...legacyEmptyState(), schemaVersion: 1, profiles: [structuredClone(legacyProfile)], activeProfileVersionId: legacyProfile.profileVersionId });
const policy = { fillPolicy: 'confirm' as const, confirmedAt: null, sensitive: false, decisionField: false, applicableDomains: [] as string[] };
const custom = () => ({ id: 'custom-relocation', label: '是否接受异地', aliases: ['是否愿意调剂'], ...policy, type: 'boolean' as const, value: false });
const v2Profile = () => profileFileImportSchema.parse(legacyProfile);

describe('V2 档案与统一授权元数据', () => {
  it('保留所有标准事实、ID、快照来源；不伪造逐项确认', () => {
    const original = structuredClone(legacyProfile);
    const migrated = v2Profile();
    expect(migrated).toEqual({ ...original, schemaVersion: 2, data: { ...original.data, customFields: [], fieldAuthorizations: [] } });
    expect(legacyProfile).toEqual(original);
    expect(profileFileSchema.parse(migrated)).toEqual(migrated);
    expect(profileFileImportSchema.parse(migrated)).toEqual(migrated);
  });
  it('支持各类自定义值，false/0/null 与日期精度不丢失', () => {
    const profile = v2Profile();
    profile.data.customFields = [
      custom(),
      { ...custom(), id: 'n', type: 'number', value: 0 },
      { ...custom(), id: 'd', type: 'date', value: { year: 2026 } },
      { ...custom(), id: 't', type: 'text', value: null },
      { ...custom(), id: 'c', type: 'choice', value: '否', choices: ['是', '否'] },
    ];
    profile.data.fieldAuthorizations = [{ ...policy, source: { section: 'education', recordId: profile.data.education[1]!.id, field: 'school' } }];
    expect(profileFileImportSchema.parse(JSON.parse(JSON.stringify(profile)))).toEqual(profile);
    expect(fieldAuthorizationSchema.parse(policy)).toEqual(policy);
  });
  it.each([
    (p: ReturnType<typeof v2Profile>) => { p.data.customFields = [{ ...custom(), value: 'false' } as never]; },
    (p: ReturnType<typeof v2Profile>) => { p.data.customFields = [custom(), custom()]; },
    (p: ReturnType<typeof v2Profile>) => { p.data.customFields = [{ ...custom(), applicableDomains: ['https://example.com'] }]; },
    (p: ReturnType<typeof v2Profile>) => { p.data.customFields = [{ ...custom(), applicableDomains: ['*.example.com'] }]; },
    (p: ReturnType<typeof v2Profile>) => { p.data.customFields = [{ ...custom(), applicableDomains: ['JOBS.EXAMPLE.COM', 'jobs.example.com'] }]; },
    (p: ReturnType<typeof v2Profile>) => { p.data.customFields = [{ ...custom(), type: 'date', value: { year: 2026, day: 2 } }]; },
    (p: ReturnType<typeof v2Profile>) => { p.data.customFields = [{ ...custom(), type: 'choice', value: '未知', choices: ['是', '否'] }]; },
    (p: ReturnType<typeof v2Profile>) => { p.data.customFields = Array.from({ length: MAX_CUSTOM_FIELDS + 1 }, (_, index) => ({ ...custom(), id: `c${index}` })); },
  ])('拒绝类型错配、重复 ID、非法域名、错误日期/选项及超量字段 %#', (invalidate) => {
    const profile = v2Profile();
    invalidate(profile);
    expect(profileFileImportSchema.safeParse(profile).success).toBe(false);
  });
  it('标准字段使用同一份授权结构，并拒绝未知字段、缺失经历及重复配置', () => {
    const profile = v2Profile();
    const auth = { ...policy, source: { section: 'personal' as const, field: 'fullName' } };
    profile.data.fieldAuthorizations = [auth];
    expect(profileDataSchema.safeParse(profile.data).success).toBe(true);
    profile.data.fieldAuthorizations = [auth, auth];
    expect(profileDataSchema.safeParse(profile.data).success).toBe(false);
    profile.data.fieldAuthorizations = [{ ...auth, source: { section: 'personal', field: 'madeUp' } }];
    expect(profileDataSchema.safeParse(profile.data).success).toBe(false);
    profile.data.fieldAuthorizations = [{ ...auth, source: { section: 'education', recordId: 'deleted', field: 'school' } }];
    expect(profileDataSchema.safeParse(profile.data).success).toBe(false);
  });
  it('修改事实后清除旧确认，正式保存再授信非敏感 auto；原快照和传入草稿不变', () => {
    const profile = v2Profile();
    const confirmed = '2026-11-18T00:00:00.000Z';
    profile.data.fieldAuthorizations = [{ ...policy, fillPolicy: 'auto', source: { section: 'personal', field: 'fullName' }, confirmedAt: confirmed }];
    profile.data.customFields = [{ ...custom(), confirmedAt: confirmed }];
    const state = { ...createEmptyState(), profiles: [profile], activeProfileVersionId: profile.profileVersionId };
    const draft = structuredClone(profile.data);
    draft.personal.fullName = '修改后的虚构姓名';
    draft.customFields[0]!.value = true;
    const saved = saveProfileVersion(state, profile.profileId, profile.name, draft);
    const next = saved.state.profiles[1]!;
    expect(next.data.fieldAuthorizations.find((item) => item.source.field === 'fullName')!.confirmedAt).not.toBeNull();
    expect(next.data.customFields[0]!.confirmedAt).toBeNull();
    expect(profile.data.fieldAuthorizations[0]!.confirmedAt).toBe(confirmed);
    expect(draft.fieldAuthorizations[0]!.confirmedAt).toBe(confirmed);
    const unchanged = saveProfileVersion(state, profile.profileId, profile.name, profile.data).state.profiles[1]!;
    expect(unchanged.data.fieldAuthorizations.find((item) => item.source.field === 'fullName')!.confirmedAt).toBe(confirmed);
    expect(unchanged.data.customFields[0]!.confirmedAt).toBe(confirmed);
    const stale = structuredClone(profile.data);
    stale.fieldAuthorizations[0]!.confirmedAt = '2026-11-17T00:00:00.000Z';
    stale.customFields[0]!.label = '另一个问题';
    const changed = saveProfileVersion(state, profile.profileId, profile.name, stale).state.profiles[1]!;
    expect(changed.data.fieldAuthorizations.find((item) => item.source.field === 'fullName')!.confirmedAt).not.toBeNull();
    expect(changed.data.customFields[0]!.confirmedAt).toBeNull();
  });
  it('V2 缺失集合不能自动当 V1 补齐；V1 附带新字段不能静默丢弃', () => {
    expect(profileFileImportSchema.safeParse({ ...legacyProfile, schemaVersion: 2 }).success).toBe(false);
    expect(profileFileImportSchema.safeParse({ ...legacyProfile, data: { ...legacyProfile.data, customFields: [custom()] } }).success).toBe(false);
  });
});

describe('文件、消息和旧库共用版本入口', () => {
  it('独立管理档案、全库和备份格式，档案保留 V2、库与备份升级 V3', () => {
    const old = legacyState();
    const oldBackup = { kind: 'applygo-backup', schemaVersion: 1, exportedAt: '2026-11-18T00:00:00.000Z', state: old };
    const state = appStateImportSchema.parse(old);
    const backup = backupFileImportSchema.parse(oldBackup);
    expect(state).toMatchObject({ ...old, schemaVersion: 5, profiles: [v2Profile()] });
    expect(backup.state).toEqual(state);
    expect(backup.schemaVersion).toBe(5);
    expect(appStateSchema.parse(state)).toEqual(state);
    expect(backupFileSchema.parse(backup)).toEqual(backup);
    expect(parseImportText(JSON.stringify(legacyProfile), 'applygo-profile')).toEqual({ ok: true, value: v2Profile() });
    expect(parseImportText(JSON.stringify(oldBackup), 'applygo-backup')).toEqual({ ok: true, value: backup });
    const message = uiMessageSchema.parse({ type: 'IMPORT_PROFILE', payload: { file: legacyProfile, expectedRevision: 0 } });
    expect(message.type === 'IMPORT_PROFILE' && message.payload.file).toEqual(v2Profile());
    const restore = uiMessageSchema.parse({ type: 'IMPORT_BACKUP', payload: { file: oldBackup, expectedRevision: 0 } });
    expect(restore.type === 'IMPORT_BACKUP' && restore.payload.file).toEqual(backup);
  });
  it('历史快照、投递引用与规则按原样保留', () => {
    const raw = legacyState();
    const second = { ...structuredClone(legacyProfile), profileVersionId: 'historical-v2' };
    raw.profiles.push(second);
    const records = JSON.parse(readFileSync(path.resolve(__dirname, '../../fixtures/applications.demo.json'), 'utf8')).records;
    const source = { ...raw, applications: records, activeProfileVersionId: second.profileVersionId };
    const migrated = appStateImportSchema.parse(source);
    expect(migrated.profiles.map((profile) => profile.profileVersionId)).toEqual([legacyProfile.profileVersionId, 'historical-v2']);
    expect(migrated.activeProfileVersionId).toBe('historical-v2');
    expect(migrated.applications).toEqual(records);
    expect(migrated.mappings).toEqual(source.mappings);
    expect(source.profiles[0].schemaVersion).toBe(1);
  });
  it('重复导入旧文件仍幂等，不因新增集合制造版本冲突', () => {
    const state = appStateImportSchema.parse(legacyState());
    const result = importProfile(state, legacyProfile, 'reject');
    expect(result.outcome.kind).toBe('idempotent');
    expect(result.state.profiles).toHaveLength(1);
  });
  it.each([0, -1, 3, 99, '1', null, undefined])('未知版本 %s 拒绝而不是猜测', (version) => {
    expect(profileFileImportSchema.safeParse({ ...legacyProfile, schemaVersion: version }).success).toBe(false);
    expect(appStateImportSchema.safeParse({ ...legacyState(), schemaVersion: version }).success).toBe(false);
  });
  it('完整备份超过 2 MiB 时仍可解析，但普通档案仍受 2 MiB 限制', () => {
    const profile = v2Profile();
    profile.data.customFields = Array.from({ length: 100 }, (_, index) => ({ ...custom(), id: `text${index}`, type: 'text' as const, value: 'x'.repeat(9000) }));
    const state = { ...createEmptyState(), profiles: Array.from({ length: 3 }, (_, index) => ({ ...profile, profileVersionId: `large-v${index}` })) };
    const raw = JSON.stringify({ kind: 'applygo-backup', schemaVersion: 5, exportedAt: '2026-11-18T00:00:00.000Z', state });
    expect(new TextEncoder().encode(raw).length).toBeGreaterThan(2 * 1024 * 1024);
    expect(parseImportText(raw, 'applygo-backup').ok).toBe(true);
    expect(parseImportText(raw, 'applygo-profile').ok).toBe(false);
  });
  it('备份中的嵌套未知版本也拒绝；不迁移不一致的格式组合', () => {
    const old = legacyState();
    expect(backupFileImportSchema.safeParse({ kind: 'applygo-backup', schemaVersion: 1, exportedAt: '2026-11-18T00:00:00.000Z', state: { ...old, schemaVersion: 99 } }).success).toBe(false);
    expect(appStateImportSchema.safeParse({ ...old, profiles: [{ ...legacyProfile, schemaVersion: 99 }] }).success).toBe(false);
    expect(appStateImportSchema.safeParse({ ...old, schemaVersion: 2 }).success).toBe(false);
  });
});

function installStorage(raw?: unknown) {
  const data: Record<string, unknown> = raw === undefined ? {} : { 'applykit.state.v1': structuredClone(raw) };
  const store = { data, calls: 0, failNext: false };
  vi.stubGlobal('chrome', { storage: { local: {
    get: async (key: string) => ({ [key]: structuredClone(data[key]) }),
    set: async (items: Record<string, unknown>) => { store.calls++; if (store.failNext) { store.failNext = false; throw new Error('quota'); } Object.assign(data, structuredClone(items)); },
    setAccessLevel: async () => undefined,
  } } });
  return store;
}

describe('加密迁移及恢复失败保护', () => {
  const passphrase = 'fictional-test-vault-pass';
  beforeEach(() => { vi.resetModules(); });
  afterEach(async () => { (await import('../../src/background/storage')).__resetForTests(); });
  it('旧明文默认可用，主动开启后同键写密文，重启需解锁', async () => {
    const old = legacyState(); const store = installStorage(old);
    const storage = await import('../../src/background/storage');
    expect((await storage.getState()).profiles).toHaveLength(1);
    expect((await storage.vaultStatus()).enabled).toBe(false);
    expect(store.calls).toBe(0);
    expect(store.data[storage.STATE_KEY]).toEqual(old);
    await storage.setupVault(passphrase);
    const state = structuredClone(await storage.getState());
    expect(state.schemaVersion).toBe(5);
    const disk = structuredClone(store.data[storage.STATE_KEY]);
    expect((disk as { kind: string }).kind).toBe('applygo-vault');
    expect(JSON.stringify(disk)).not.toContain(legacyProfile.data.personal.fullName);
    storage.__resetForTests();
    await expect(storage.getState()).rejects.toThrow(/锁定/);
    await storage.unlockStoredVault(passphrase);
    expect(await storage.getState()).toEqual(state);
    expect(store.calls).toBe(1);
  });
  it('开启失败保持原 V1 blob，继续使用原明文资料', async () => {
    const old = legacyState(); const store = installStorage(old); store.failNext = true;
    const storage = await import('../../src/background/storage');
    await expect(storage.setupVault(passphrase)).rejects.toThrow(/旧资料未改变/);
    expect(store.data[storage.STATE_KEY]).toEqual(old);
    expect((await storage.getState()).profiles).toHaveLength(1);
    expect((await storage.vaultStatus()).enabled).toBe(false);
    await storage.setupVault(passphrase);
    expect((await storage.getState()).profiles).toHaveLength(1);
  });
  it('回调异常或校验失败不污染缓存，也不改密文', async () => {
    const store = installStorage(legacyState());
    const storage = await import('../../src/background/storage'); await storage.setupVault(passphrase);
    const disk = structuredClone(store.data[storage.STATE_KEY]);
    const before = structuredClone(await storage.getState());
    await expect(storage.mutate({ requestId: 'bad' }, ({ state }) => { state.profiles[0]!.data.personal.fullName = ''; return { state, data: null }; })).rejects.toThrow(/校验失败/);
    await expect(storage.mutate({ requestId: 'throws' }, ({ state }) => { state.profiles.length = 0; throw new Error('abort'); })).rejects.toThrow('abort');
    expect(await storage.getState()).toEqual(before);
    expect(store.calls).toBe(1);
    expect(store.data[storage.STATE_KEY]).toEqual(disk);
  });
  it('后续加密保存和恢复写入失败仍保持最后一次成功的数据', async () => {
    const old = legacyState(); const store = installStorage(old);
    const storage = await import('../../src/background/storage'); await storage.setupVault(passphrase);
    const before = structuredClone(await storage.getState()); const disk = structuredClone(store.data[storage.STATE_KEY]);
    store.failNext = true;
    await expect(storage.mutate({ requestId: 'quota' }, ({ state }) => ({ state: { ...state, settings: { timezone: 'UTC' } }, data: null }))).rejects.toThrow(/写入/);
    expect(await storage.getState()).toEqual(before);
    expect(store.data[storage.STATE_KEY]).toEqual(disk);
    store.failNext = true;
    await expect(storage.replaceState(old, 'restore-failed', 0)).rejects.toThrow(/写入失败/);
    expect(await storage.getState()).toEqual(before);
    expect(store.data[storage.STATE_KEY]).toEqual(disk);
  });
  it('恢复与普通写入串行，过期 revision 在队列内拒绝', async () => {
    const store = installStorage(legacyState()); const storage = await import('../../src/background/storage'); await storage.setupVault(passphrase);
    let release!: () => void; let entered!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const inside = new Promise<void>((resolve) => { entered = resolve; });
    const writing = storage.mutate({ requestId: 'editing', expectedRevision: 0 }, async ({ state }) => { entered(); await gate; return { state: { ...state, settings: { timezone: 'Asia/Tokyo' } }, data: null }; });
    await inside;
    const rejection = expect(storage.replaceState(legacyState(), 'stale', 0)).rejects.toThrow(/重新载入/);
    release(); await writing; await rejection;
    expect((await storage.getState()).settings.timezone).toBe('Asia/Tokyo'); expect(store.calls).toBe(2);
    const restored = await storage.replaceState(legacyState(), 'restore-ok', 1);
    expect(restored.revision).toBe(2); expect(restored.schemaVersion).toBe(5);
    await storage.replaceState(legacyState(), 'restore-ok', 1); expect(store.calls).toBe(3);
  });
  it('未知版本不能通过设置口令覆盖；保持原数据等待恢复', async () => {
    const future = { ...legacyState(), schemaVersion: 99 }; const store = installStorage(future);
    const storage = await import('../../src/background/storage');
    await expect(storage.setupVault(passphrase)).rejects.toThrow(/99/);
    await expect(storage.getState()).rejects.toThrow();
    expect(store.calls).toBe(0); expect(store.data[storage.STATE_KEY]).toEqual(future);
  });
});
