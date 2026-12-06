import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { appStateImportSchema, backupFileImportSchema, parseImportText, profileFileImportSchema } from '../../src/shared/schemas';
import { decryptVault, encryptWithSession, unlockVault } from '../../src/shared/applygo/vault-format';
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/legacy/${name}.json`, import.meta.url), 'utf8'));
const pass = 'legacy-brand-test-pass';
afterEach(() => vi.unstubAllGlobals());
it('旧履历识别为 ApplyGo，原始事实和来源文字不改写', () => {
  const old = fixture('applykit-profile'); old.source.note = '原文件名 ApplyFlow；用户自填 ApplyKit';
  const raw = JSON.stringify(old); const parsed = parseImportText(raw, 'applygo-profile');
  expect(parsed.ok).toBe(true); const profile = profileFileImportSchema.parse(old);
  expect(profile.kind).toBe('applygo-profile'); expect(profile.data.personal).toEqual(old.data.personal); expect(profile.source.note).toBe(old.source.note);
  expect(JSON.stringify(old)).toBe(raw);
});
it('真正由 0.8.0 生成的备份可解密并归一化嵌套旧档案', async () => {
  const text = await decryptVault(fixture('applyflow-backup'), pass, 'backup'); const parsed = backupFileImportSchema.parse(JSON.parse(text));
  expect(parsed.kind).toBe('applygo-backup'); expect(parsed.state.profiles[0]!.kind).toBe('applygo-profile');
  expect(parsed.state.profiles[0]!.data.personal.fullName).toBe('林示例');
});
it('旧本地密文按原 AAD 验证，后续写入使用新标识并可再次解密', async () => {
  const envelope = fixture('applyflow-local'); const opened = await unlockVault(envelope, pass, 'local');
  const state = appStateImportSchema.parse(JSON.parse(opened.plaintext)); expect(state.profiles[0]!.kind).toBe('applygo-profile');
  const next = await encryptWithSession(JSON.stringify(state), opened.session); expect(next.kind).toBe('applygo-vault');
  expect(JSON.parse(await decryptVault(next, pass, 'local'))).toEqual(state);
  await expect(decryptVault({ ...envelope, kind: 'applygo-vault' }, pass, 'local')).rejects.toThrow('口令错误');
});
it('存储启动识别旧密文而非空库，解锁后无损写入新标识', async () => {
  vi.resetModules(); const data: Record<string, unknown> = { 'applykit.state.v1': fixture('applyflow-local') };
  vi.stubGlobal('chrome', { storage: { local: { get: async (key: string) => ({ [key]: structuredClone(data[key]) }), set: async (values: Record<string, unknown>) => Object.assign(data, structuredClone(values)), setAccessLevel: async () => undefined } } });
  const storage = await import('../../src/background/storage');
  try {
    expect(await storage.vaultStatus()).toMatchObject({ enabled: true, unlocked: false });
    await storage.unlockStoredVault(pass); expect((await storage.getState()).profiles[0]!.kind).toBe('applygo-profile');
    await storage.mutate({ requestId: 'brand-upgrade' }, ({ state }) => ({ state, data: null }));
    expect((data[storage.STATE_KEY] as { kind: string }).kind).toBe('applygo-vault');
  } finally { storage.__resetForTests(); }
});
