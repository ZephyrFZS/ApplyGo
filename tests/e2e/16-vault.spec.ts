import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { appUrl, callBackground, getState, importDemoProfile, launchExtension, TEST_PASSPHRASE } from './helpers';

async function unlock(page: Page, configured: boolean) {
  await page.locator('#vault-passphrase').fill(TEST_PASSPHRASE);
  if (!configured) await page.locator('#vault-passphrase-confirm').fill(TEST_PASSPHRASE);
  await page.locator('#btn-unlock-vault').click();
  await expect(page.locator('#btn-new-profile')).toBeVisible();
}

test('未解锁不开放资料；跨窗口锁定清理草稿，错误口令不改密文，重启需解锁', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'applygo-vault-ui-'));
  const fixture = await launchExtension(dir, false);
  try {
    const app = await fixture.context.newPage(); await app.goto(appUrl(fixture.extensionId));
    await expect(app.locator('#btn-new-profile')).toBeVisible();
    await app.locator('#tab-settings').click();
    await app.locator('#local-protection-toggle').check();
    await app.locator('#protection-passphrase').fill(TEST_PASSPHRASE);
    await app.locator('#protection-passphrase-confirm').fill('different-password');
    await app.locator('#btn-enable-protection').click();
    await expect(app.locator('#protection-error')).toContainText('两次口令不一致');
    await app.locator('#protection-passphrase').fill(TEST_PASSPHRASE);
    await app.locator('#protection-passphrase-confirm').fill(TEST_PASSPHRASE);
    await app.locator('#btn-enable-protection').click();
    await expect(app.locator('#btn-lock-vault')).toBeVisible();
    await app.locator('#tab-profiles').click(); await importDemoProfile(app);
    const editor = await fixture.context.newPage(); await editor.goto(appUrl(fixture.extensionId));
    await editor.getByRole('button', { name: '编辑', exact: true }).first().click();
    await editor.getByLabel('姓名', { exact: true }).fill('锁定时必须清理的虚构草稿');
    const before = await fixture.worker.evaluate(async () => (await chrome.storage.local.get('applykit.state.v1'))['applykit.state.v1']);
    expect(JSON.stringify(before)).not.toContain('林示例');
    await app.locator('#btn-lock-vault').click();
    await expect(editor.locator('#vault-gate')).toBeVisible();
    expect(await editor.locator('#view-editor input').count()).toBe(0);
    await expect(callBackground(app, 'GET_STATE')).rejects.toThrow(/VAULT_LOCKED/);
    await app.locator('#vault-passphrase').fill('wrong-test-password');
    await app.locator('#btn-unlock-vault').click();
    await expect(app.locator('#vault-error')).toContainText('口令错误');
    expect(await fixture.worker.evaluate(async () => (await chrome.storage.local.get('applykit.state.v1'))['applykit.state.v1'])).toEqual(before);
    await unlock(app, true);
    await expect(editor.locator('#btn-new-profile')).toBeVisible();
    expect((await getState(app)).profiles).toHaveLength(1);
  } finally { await fixture.context.close(); }
  const restarted = await launchExtension(dir, false);
  try {
    const page = await restarted.context.newPage(); await page.goto(appUrl(restarted.extensionId));
    await expect(page.locator('#vault-passphrase')).toBeVisible();
    await expect(callBackground(page, 'GET_STATE')).rejects.toThrow(/VAULT_LOCKED/);
    await unlock(page, true); expect((await getState(page)).profiles).toHaveLength(1);
  } finally { await restarted.context.close(); }
});

test('加密备份使用独立口令，错误口令不能预览，正确恢复后仍无明文落盘', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-encrypted-backup-')));
  const backupPass = 'independent-fictional-backup-pass';
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await importDemoProfile(page);
    await page.goto(appUrl(fixture.extensionId, 'backup'));
    await page.locator('#backup-passphrase').fill(backupPass); await page.locator('#backup-passphrase-confirm').fill(backupPass);
    const download = page.waitForEvent('download'); await page.locator('#btn-export-backup').click();
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'applygo-backup-file-')), 'backup.json'); await (await download).saveAs(file);
    const text = readFileSync(file, 'utf8'); expect(JSON.parse(text).kind).toBe('applygo-vault'); expect(text).not.toContain('林示例');
    const before = await getState(page);
    await page.locator('#backup-file').setInputFiles(file); await page.locator('#restore-backup-passphrase').fill(TEST_PASSPHRASE);
    await page.locator('#btn-check-backup').click(); await expect(page.locator('.preview .error')).toContainText('口令错误');
    expect((await getState(page)).revision).toBe(before.revision);
    expect(await page.locator('#btn-restore-backup').count()).toBe(0);
    await page.locator('#restore-backup-passphrase').fill(backupPass); await page.locator('#btn-check-backup').click();
    await page.locator('#btn-restore-backup').click(); await page.locator('#dialog-confirm').click(); await expect(page.locator('#action-dialog')).toHaveCount(0);
    await expect.poll(async () => (await getState(page)).revision).toBe(before.revision + 1);
    const stored = await fixture.worker.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
    expect(stored).not.toContain('lin@example.com'); expect(stored).not.toContain(TEST_PASSPHRASE); expect(stored).not.toContain(backupPass);
  } finally { await fixture.context.close(); }
});

test('空闲超时不靠轮询续期，后台重启也必须重新解锁', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-vault-idle-')));
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await importDemoProfile(page);
    await fixture.worker.evaluate(() => {
      const holder = globalThis as unknown as { __originalNow?: () => number };
      holder.__originalNow = Date.now; const original = Date.now; Date.now = () => original() + 16 * 60_000;
    });
    expect((await callBackground<{ unlocked: boolean }>(page, 'GET_VAULT_STATUS')).unlocked).toBe(false);
    await expect(page.locator('#vault-gate')).toBeVisible();
    await fixture.worker.evaluate(() => { Date.now = (globalThis as unknown as { __originalNow: () => number }).__originalNow; });
    await unlock(page, true);
    const cdp = await fixture.context.newCDPSession(page);
    const targets = await cdp.send('Target.getTargets');
    const worker = targets.targetInfos.find((target) => target.type === 'service_worker' && target.url.includes(fixture.extensionId));
    expect(worker).toBeTruthy();
    await cdp.send('Target.closeTarget', { targetId: worker!.targetId });
    await expect(page.locator('#vault-gate')).toBeVisible({ timeout: 15000 });
    await expect(callBackground(page, 'GET_STATE')).rejects.toThrow(/VAULT_LOCKED/);
    await unlock(page, true); expect((await getState(page)).profiles).toHaveLength(1);
  } finally { await fixture.context.close(); }
});
