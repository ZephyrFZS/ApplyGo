import { legacyEmptyState } from '../legacy-state';
import { synchronizeStandardPolicies } from '../../src/shared/profile-draft';
import { decryptVault } from '../../src/shared/applygo/vault-format';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { BackupFile, ProfileFile } from '../../src/shared/types';
import { createEmptyState } from '../../src/background/migrations';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, launchExtension, PROFILE_FIXTURE, runFill, TEST_PASSPHRASE } from './helpers';

const legacyProfile = JSON.parse(readFileSync(PROFILE_FIXTURE, 'utf8'));
const policy = { fillPolicy: 'confirm' as const, confirmedAt: null, sensitive: false, decisionField: false, applicableDomains: [] as string[] };

test('旧库重启无损读取，保存 V2，自定义 false/0 与授权经备份恢复后保留', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'applygo-v2-'));
  const old = { ...legacyEmptyState(), schemaVersion: 1, profiles: [legacyProfile], activeProfileVersionId: legacyProfile.profileVersionId };
  const seed = await launchExtension(path.join(dir, 'legacy-browser'));
  try {
    const app = await seed.context.newPage();
    await app.goto(appUrl(seed.extensionId));
    await getState(app);
    await seed.worker.evaluate(async (state) => { await chrome.storage.local.set({ 'applykit.state.v1': state }); }, old);
  } finally { await seed.context.close(); }

  const reopened = await launchExtension(path.join(dir, 'legacy-browser'));
  let backup!: BackupFile;
  try {
    const app = await reopened.context.newPage();
    await app.goto(appUrl(reopened.extensionId));
    const profiles = await callBackground<{ revision: number; profiles: ProfileFile[] }>(app, 'GET_STATE');
    expect(profiles.profiles[0]!.schemaVersion).toBe(2);
    expect(profiles.profiles[0]!.data.fieldAuthorizations.length).toBeGreaterThan(0);
    expect(profiles.profiles[0]!.data.fieldAuthorizations.every((item) => item.confirmedAt === null)).toBe(true);
    expect(profiles.profiles[0]!.data.personal).toEqual(legacyProfile.data.personal);
    const raw = await reopened.worker.evaluate(async () => (await chrome.storage.local.get('applykit.state.v1'))['applykit.state.v1']);
    expect((raw as { kind: string }).kind).toBe('applygo-vault');
    expect(JSON.stringify(raw)).not.toContain(legacyProfile.data.personal.fullName);
    const data = profiles.profiles[0]!.data;
    data.customFields = [
      { ...policy, id: 'accept', label: '是否接受异地', aliases: [], type: 'boolean', value: false },
      { ...policy, id: 'count', label: '次数', aliases: [], type: 'number', value: 0 },
    ];
    data.fieldAuthorizations = [{ ...policy, fillPolicy: 'manual', source: { section: 'personal', field: 'fullName' } }];
    await callBackground(app, 'SAVE_PROFILE', { profileId: legacyProfile.profileId, name: 'V2 虚构资料', data, expectedRevision: profiles.revision });
    const state = await getState(app);
    const page = await reopened.context.newPage();
    await page.goto(`${DEMO_ORIGIN}/basic.html`);
    const tab = await findDemoTab(app, 'basic.html');
    const { snapshot } = await runFill(app, tab.tabId, state.activeProfileVersionId!);
    expect(snapshot.report.fields.find((field) => field.label === '姓名')).toMatchObject({ outcome: 'pending', reasonCode: 'REQUIRES_USER_ACTION' });
    await expect(page.locator('#fullname')).toHaveValue('');
    const encrypted = await callBackground<unknown>(app, 'EXPORT_BACKUP', { passphrase: TEST_PASSPHRASE, confirmation: TEST_PASSPHRASE });
    backup = JSON.parse(await decryptVault(encrypted, TEST_PASSPHRASE, 'backup')) as BackupFile;
    expect(backup.schemaVersion).toBe(5);
    expect(backup.state.schemaVersion).toBe(5);
    expect(backup.state.profiles.every((profile) => profile.schemaVersion === 2)).toBe(true);
    expect(backup.state.profiles).toHaveLength(2);
    synchronizeStandardPolicies(data);
    expect(backup.state.profiles[1]!.data).toEqual(data);
  } finally { await reopened.context.close(); }

  const target = await launchExtension(path.join(dir, 'new-browser'));
  try {
    const page = await target.context.newPage();
    await page.goto(appUrl(target.extensionId, 'backup'));
    const backupPath = path.join(dir, 'backup-v2.json');
    writeFileSync(backupPath, JSON.stringify(backup));
    await page.locator('#backup-file').setInputFiles(backupPath);
    await page.locator('#btn-check-backup').click();
    await page.locator('#btn-restore-backup').click(); await page.locator('#dialog-confirm').click(); await expect(page.locator('#action-dialog')).toHaveCount(0);
    await expect.poll(async () => (await getState(page)).profiles.length).toBe(2);
    const restored = await callBackground<{ profiles: ProfileFile[] }>(page, 'GET_STATE');
    expect(restored.profiles).toEqual(backup.state.profiles);
    await page.reload();
    expect((await callBackground<{ profiles: ProfileFile[] }>(page, 'GET_STATE')).profiles).toEqual(backup.state.profiles);
  } finally { await target.context.close(); }
});

test('后台拒绝未知嵌套版本和损坏 V2，不改变已有状态', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-v2-invalid-')));
  try {
    const page = await fixture.context.newPage();
    await page.goto(appUrl(fixture.extensionId));
    await callBackground(page, 'IMPORT_PROFILE', { file: legacyProfile, expectedRevision: 0 });
    const before = await callBackground<unknown>(page, 'GET_STATE');
    const state = await getState(page);
    const backup = { kind: 'applygo-backup', schemaVersion: 2, exportedAt: '2026-11-18T00:00:00.000Z', state: { ...createEmptyState(), schemaVersion: 99 } };
    await expect(callBackground(page, 'IMPORT_BACKUP', { file: backup, expectedRevision: state.revision })).rejects.toThrow(/BAD_MESSAGE/);
    await expect(callBackground(page, 'IMPORT_PROFILE', { file: { ...legacyProfile, schemaVersion: 2 }, expectedRevision: state.revision })).rejects.toThrow(/BAD_MESSAGE/);
    expect(await callBackground<unknown>(page, 'GET_STATE')).toEqual(before);
  } finally { await fixture.context.close(); }
});
