import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { appUrl, callBackground, getState, launchExtension } from './helpers';

test('放弃草稿失败后明确提示，后续输入继续保存，随后可正常放弃', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-discard-failure-')), false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await page.locator('#btn-new-profile').click();
    await page.getByLabel('姓名', { exact: true }).fill('草稿失败测试用户'); await expect(page.locator('#draft-save-status')).toContainText('已自动保存');
    await page.evaluate(() => {
      const original = chrome.runtime.sendMessage.bind(chrome.runtime); let fail = true;
      chrome.runtime.sendMessage = ((message: { type: string; requestId: string }) => {
        if (message.type === 'DELETE_EDITOR_DRAFT' && fail) { fail = false; return Promise.resolve({ ok: false, requestId: message.requestId, error: { code: 'QUOTA_EXCEEDED', message: '模拟存储写入失败' } }); }
        return original(message);
      }) as typeof chrome.runtime.sendMessage;
    });
    await page.locator('#btn-discard-draft').click(); await expect(page.locator('#draft-save-status')).toContainText('放弃失败');
    await page.getByLabel('姓名', { exact: true }).fill('失败后继续修改'); await expect(page.locator('#draft-save-status')).toContainText('已自动保存');
    expect((await getState(page)).editorDraft!.data.personal.fullName).toBe('失败后继续修改');
    await page.locator('#btn-discard-draft').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    expect((await getState(page)).editorDraft).toBeUndefined();
  } finally { await fixture.context.close(); }
});

test('历史版本可派生新版本，并发更新仍拒绝覆盖且可另存独立档案', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-history-fix-')), false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId));
    const old = createProfileDraft(); old.personal.fullName = '历史版本测试用户';
    await callBackground(page, 'CREATE_PROFILE', { name: '虚构产品履历', data: old, expectedRevision: 0 });
    const first = (await getState(page)).profiles[0]!;
    const newer = structuredClone(old); newer.personal.email = 'new@example.com';
    await callBackground(page, 'SAVE_PROFILE', { profileId: first.profileId, name: '虚构产品履历', data: newer, expectedRevision: 1 });
    await page.reload(); await page.locator('.profile-history > summary').click(); await page.getByRole('button', { name: '基于此版本编辑', exact: true }).click();
    await expect(page.locator('.history-context')).toContainText('历史资料');
    await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('');
    await page.getByLabel('姓名', { exact: true }).fill('从历史派生的用户');
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    let state = await getState(page); expect(state.profiles).toHaveLength(3);
    expect(state.profiles[1]!.data.personal.email).toBe('new@example.com'); expect(state.profiles[2]!.data.personal.fullName).toBe('从历史派生的用户');
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    const external = structuredClone(newer); external.personal.fullName = '其他页面的新资料';
    await callBackground(page, 'SAVE_PROFILE', { profileId: first.profileId, name: '其他页面更新', data: external, expectedRevision: state.revision });
    await page.getByLabel('姓名', { exact: true }).fill('本页尚未保存的修改'); await page.locator('#btn-save-profile').click();
    await expect(page.locator('#view-editor')).toBeVisible(); await expect(page.locator('#toast-host')).toContainText(/数据已被其他页面修改|原档案已更新/);
    expect((await getState(page)).profiles).toHaveLength(4);
    await page.locator('#btn-copy-draft').click(); await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    state = await getState(page); expect(state.profiles).toHaveLength(5); expect(new Set(state.profiles.map((item) => item.profileId)).size).toBe(2);
    expect(state.profiles[3]!.data.personal.fullName).toBe('其他页面的新资料');
    expect(state.profiles[4]!.data.personal.fullName).toBe('本页尚未保存的修改');
  } finally { await fixture.context.close(); }
});

test('新版工作台导航、窄屏无横向溢出及弹窗基本操作保持可用', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-ui-refresh-')), false);
  try {
    const page = await fixture.context.newPage(); await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto(appUrl(fixture.extensionId));
    await expect(page.locator('#profile-library')).toBeVisible();
    await expect(page.locator('#tab-profiles')).toHaveAttribute('aria-current', 'page');
    await page.locator('#tab-settings').click(); await expect(page.locator('#workspace-title')).toHaveText('工作空间设置');
    await page.locator('#tab-profiles').click(); await page.locator('#btn-new-profile').click();
    await expect(page.locator('.editor-outline')).toBeVisible(); await page.getByLabel('姓名', { exact: true }).fill('界面测试用户');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator('.editor-outline')).toBeHidden();
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    const popup = await fixture.context.newPage(); await popup.goto(`chrome-extension://${fixture.extensionId}/popup.html`);
    await expect(popup.locator('#btn-scan')).toBeVisible(); await expect(popup.locator('#link-profiles')).toBeVisible();
  } finally { await fixture.context.close(); }
});
