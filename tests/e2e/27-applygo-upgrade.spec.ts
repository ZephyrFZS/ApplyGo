import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { appUrl, getState, launchExtension } from './helpers';
const legacyPass = 'legacy-brand-test-pass';
test('简投品牌升级：旧版真实格式密文重启后仍可解锁，保存后新标识可再次解锁', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'applygo-upgrade-'));
  let fixture = await launchExtension(dir, false);
  try {
    const old = JSON.parse(readFileSync('tests/fixtures/legacy/applyflow-local.json', 'utf8'));
    await fixture.worker.evaluate(async (old) => chrome.storage.local.set({ 'applykit.state.v1': old }), old);
    await fixture.context.close(); fixture = await launchExtension(dir, false);
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId));
    await expect(page).toHaveTitle('简投 ApplyGo · 工作台');
    await page.locator('#vault-passphrase').fill(legacyPass); await page.locator('#btn-unlock-vault').click();
    await expect(page.locator('#btn-new-profile')).toBeVisible();
    expect((await getState(page)).profiles[0]!.kind).toBe('applygo-profile');
    await page.getByRole('button', { name: '编辑', exact: true }).click(); await page.getByLabel('姓名', { exact: true }).fill('旧资料升级验收用户');
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    expect(await fixture.worker.evaluate(async () => ((await chrome.storage.local.get('applykit.state.v1'))['applykit.state.v1'] as { kind: string }).kind)).toBe('applygo-vault');
    await page.locator('#btn-lock-vault').click(); await page.locator('#vault-passphrase').fill(legacyPass); await page.locator('#btn-unlock-vault').click();
    await expect(page.locator('#btn-new-profile')).toBeVisible(); expect((await getState(page)).profiles.at(-1)!.data.personal.fullName).toBe('旧资料升级验收用户');
  } finally { await fixture.context.close(); }
});
test('旧加密备份从界面恢复为新品牌档案，用户无需转换文件', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-backup-upgrade-')), false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await page.locator('#tab-settings').click(); await page.locator('#tab-backup').click();
    await page.locator('#backup-file').setInputFiles('tests/fixtures/legacy/applyflow-backup.json'); await page.locator('#restore-backup-passphrase').fill(legacyPass); await page.locator('#btn-check-backup').click();
    await page.locator('#btn-restore-backup').click(); await page.locator('#dialog-confirm').click(); await expect(page.locator('#action-dialog')).toHaveCount(0); await page.locator('#tab-profiles').click();
    await expect(page.getByText('当前用于填写', { exact: true })).toBeVisible(); expect((await getState(page)).profiles[0]!.kind).toBe('applygo-profile');
  } finally { await fixture.context.close(); }
});
