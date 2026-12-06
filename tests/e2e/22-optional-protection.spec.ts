import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { appUrl, callBackground, getState, importDemoProfile, launchExtension, ROOT, TEST_PASSPHRASE } from './helpers';

test('默认关闭，PDF 建档无需设置口令，闲置和浏览器重启后仍直接使用', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'applygo-protection-off-'));
  const fixture = await launchExtension(dir, false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId));
    await expect(page.locator('#btn-new-profile')).toBeVisible();
    await expect(page.locator('#btn-lock-vault')).toBeHidden();
    await expect(page.locator('#vault-passphrase')).toHaveCount(0);
    await page.locator('#tab-settings').click(); await expect(page.locator('#local-protection-toggle')).not.toBeChecked();
    await page.locator('#tab-profiles').click();
    await expect(page.locator('#view-profiles')).toBeVisible();
    await page.locator('#resume-document-file').setInputFiles(path.join(ROOT, 'tests/fixtures/documents/resume-spaced.pdf'));
    await page.locator('#btn-continue-resume').click({timeout:60000});
    await expect(page.locator('.resume-import-summary')).toContainText('教育 2 条，工作 1 条，实习 1 条，项目 1 条');
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    expect((await getState(page)).profiles).toHaveLength(1);
    const disk = await fixture.worker.evaluate(async () => (await chrome.storage.local.get('applykit.state.v1'))['applykit.state.v1'] as { schemaVersion?: number; kind?: string; profiles?: unknown[] });
    expect(disk.schemaVersion).toBe(5); expect(disk.kind).toBeUndefined();
    await fixture.worker.evaluate(() => { const now = Date.now; Date.now = () => now() + 20 * 60_000; });
    expect(await callBackground(page, 'GET_VAULT_STATUS')).toMatchObject({ enabled: false, unlocked: true });
  } finally { await fixture.context.close(); }
  const reopened = await launchExtension(dir, false);
  try {
    const page = await reopened.context.newPage(); await page.goto(appUrl(reopened.extensionId));
    await expect(page.locator('#btn-new-profile')).toBeVisible();
    await expect(page.locator('#vault-passphrase')).toHaveCount(0);
    expect((await getState(page)).profiles).toHaveLength(1);
    expect(await callBackground(page, 'GET_VAULT_STATUS')).toMatchObject({ enabled: false, unlocked: true });
  } finally { await reopened.context.close(); }
});

test('已有密文需先解锁才能关闭，设置开关关闭后保留全部档案及核对策略', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-protection-switch-')));
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await importDemoProfile(page);
    const before = await getState(page);
    await page.locator('#btn-lock-vault').click(); await expect(page.locator('#vault-passphrase')).toBeVisible();
    await expect(callBackground(page, 'DISABLE_VAULT')).rejects.toThrow(/VAULT_LOCKED/);
    await page.locator('#vault-passphrase').fill(TEST_PASSPHRASE); await page.locator('#btn-unlock-vault').click();
    await expect(page.locator('#btn-new-profile')).toBeVisible();
    await page.locator('#tab-settings').click(); await expect(page.locator('#local-protection-toggle')).toBeChecked();
    await page.locator('#local-protection-toggle').uncheck();
    await expect.poll(async () => (await callBackground<{ enabled: boolean }>(page, 'GET_VAULT_STATUS')).enabled).toBe(false);
    await expect(page.locator('#btn-lock-vault')).toBeHidden();
    expect((await getState(page)).profiles).toEqual(before.profiles);
    expect((await getState(page)).revision).toBe(before.revision);
    const disk = await fixture.worker.evaluate(async () => (await chrome.storage.local.get('applykit.state.v1'))['applykit.state.v1'] as { schemaVersion?: number; kind?: string; profiles?: unknown[] });
    expect(disk.schemaVersion).toBe(5); expect(disk.profiles).toEqual(before.profiles);
    await page.reload(); await expect(page.locator('#local-protection-toggle')).not.toBeChecked();
    await page.locator('#local-protection-toggle').check(); await page.getByRole('button', { name: '取消开启', exact: true }).click();
    expect(await callBackground(page, 'GET_VAULT_STATUS')).toMatchObject({ enabled: false, unlocked: true });
    expect((await getState(page)).profiles).toEqual(before.profiles);
  } finally { await fixture.context.close(); }
});
