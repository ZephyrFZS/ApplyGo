import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { ProfileFile } from '../../src/shared/types';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, importDemoProfile, launchExtension, runFill } from './helpers';

const view = (page: Page) => callBackground<{ revision: number; activeProfileVersionId: string; profiles: ProfileFile[] }>(page, 'GET_STATE');
const row = (page: Page, field: string, recordId = '') => page.locator(`.standard-policy-row[data-field="${field}"][data-record-id="${recordId}"]`);
async function openGroup(page: Page, section: string) {
  if (!await page.locator('#advanced-fill-settings').evaluate((node) => (node as HTMLDetailsElement).open)) await page.locator('#advanced-fill-settings > summary').click();
  await page.locator(`#standard-policies-editor details[data-section="${section}"] > summary`).click();
}
async function edit(page: Page, id: string) {
  await page.goto(appUrl(id)); await page.getByRole('button', { name: '编辑', exact: true }).last().click();
  await page.locator('#btn-save-profile').waitFor();
}
async function save(page: Page) {
  await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
}

test('通过界面设置标准策略和网站限制，保存不代替事实核对，敏感下限不可降低', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-standard-policy-')));
  try {
    const app = await fixture.context.newPage(); await app.goto(appUrl(fixture.extensionId));
    await expect(app).toHaveTitle('简投 ApplyGo · 工作台');
    await app.locator('#btn-new-profile').click();
    for (const [label, value] of [['姓名', '策略测试虚构用户'], ['邮箱', 'policy@example.com'], ['手机号', '00000000000'], ['到岗说明', '随时到岗']] as const) {
      const field = app.getByLabel(label, { exact: true }); await field.fill(value); await field.blur();
    }
    await openGroup(app, 'personal'); await openGroup(app, 'preferences');
    await row(app, 'fullName').getByLabel('填写策略', { exact: true }).selectOption('manual');
    await row(app, 'email').getByLabel('适用网站', { exact: false }).fill('elsewhere.example.com');
    await row(app, 'phone').getByLabel('填写策略', { exact: true }).selectOption('confirm');
    for (const field of ['identityNumber', 'availabilityText']) {
      await expect(row(app, field).locator('option[value="auto"]')).toBeDisabled();
      await expect(row(app, field).getByLabel('填写策略', { exact: true })).toHaveValue('confirm');
    }
    await save(app);
    const unreviewed = (await view(app)).profiles.at(-1)!;
    expect(unreviewed.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt).toBeNull();
    expect(unreviewed.data.fieldAuthorizations.find((policy) => policy.source.field === 'phone')!.confirmedAt).toBeNull();
    expect(unreviewed.data.fieldAuthorizations.find((policy) => policy.source.field === 'email')!.confirmedAt).not.toBeNull();
    const target = await fixture.context.newPage(); await target.goto(`${DEMO_ORIGIN}/basic.html`);
    const tab = await findDemoTab(app, 'basic.html');
    const planned = await runFill(app, tab.tabId, (await view(app)).activeProfileVersionId, 'scan');
    expect(planned.run.planned).toBe(0);
    await expect(target.locator('#fullname')).toHaveValue(''); await expect(target.locator('#email')).toHaveValue('');
    await edit(app, fixture.extensionId);
    await app.locator('#review-standard-facts').check();
    await openGroup(app, 'personal');
    await row(app, 'phone').getByLabel('包含敏感资料', { exact: true }).check();
    await expect(app.locator('#review-standard-facts')).toBeChecked();
    await expect(row(app, 'phone').locator('option[value="auto"]')).toBeDisabled();
    await save(app);
    const reviewed = (await view(app)).profiles.at(-1)!;
    expect(reviewed.data.fieldAuthorizations.find((policy) => policy.source.field === 'email')!.confirmedAt).not.toBeNull();
    const blocked = await runFill(app, tab.tabId, (await view(app)).activeProfileVersionId, 'scan');
    expect(blocked.run.planned).toBe(0);
    for (const id of ['fullname', 'email', 'phone', 'availability']) await expect(target.locator(`#${id}`)).toHaveValue('');
    await edit(app, fixture.extensionId); await openGroup(app, 'personal');
    await row(app, 'fullName').getByLabel('填写策略', { exact: true }).selectOption('auto');
    await row(app, 'email').getByLabel('适用网站', { exact: false }).fill('https://join.qq.com/path');
    await expect(row(app, 'email').getByRole('alert')).toContainText('仅填写域名');
    const before = (await view(app)).profiles.length;
    await app.locator('#btn-save-profile').click(); await expect(app.locator('#editor-errors')).toContainText('适用网站');
    expect((await view(app)).profiles).toHaveLength(before);
    await row(app, 'email').getByLabel('适用网站', { exact: false }).fill('127.0.0.1');
    await save(app);
    const latest = (await view(app)).profiles.at(-1)!;
    expect(latest.data.fieldAuthorizations.find((policy) => policy.source.field === 'email')!.confirmedAt).not.toBeNull();
    await runFill(app, tab.tabId, latest.profileVersionId);
    await expect(target.locator('#fullname')).toHaveValue('策略测试虚构用户');
    await expect(target.locator('#email')).toHaveValue('policy@example.com');
    await expect(target.locator('#phone')).toHaveValue(''); await expect(target.locator('#availability')).toHaveValue('');
  } finally { await fixture.context.close(); }
});

test('多段经历的授权绑定稳定 ID，策略经保存和浏览器重启后保留', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'applygo-record-policy-'));
  const fixture = await launchExtension(dir); let recordId = '';
  try {
    const app = await fixture.context.newPage(); await app.goto(appUrl(fixture.extensionId)); await importDemoProfile(app);
    const base = (await view(app)).profiles.at(-1)!; recordId = base.data.education[1]!.id;
    await edit(app, fixture.extensionId); await openGroup(app, 'education');
    const school = row(app, 'school', recordId);
    await school.getByLabel('填写策略', { exact: true }).selectOption('manual');
    await school.getByLabel('适用网站', { exact: false }).fill('JOIN.QQ.COM');
    await save(app);
    const latest = (await view(app)).profiles.at(-1)!;
    const policy = latest.data.fieldAuthorizations.find((item) => item.source.recordId === recordId && item.source.field === 'school')!;
    expect(policy).toMatchObject({ fillPolicy: 'manual', applicableDomains: ['join.qq.com'] });
    expect(policy.confirmedAt).not.toBeNull();
    expect(latest.data.education).toEqual(base.data.education);
  } finally { await fixture.context.close(); }
  const reopened = await launchExtension(dir);
  try {
    const app = await reopened.context.newPage(); await app.goto(appUrl(reopened.extensionId));
    await edit(app, reopened.extensionId); await openGroup(app, 'education');
    await expect(row(app, 'school', recordId).getByLabel('填写策略', { exact: true })).toHaveValue('manual');
    await expect(row(app, 'school', recordId).getByLabel('适用网站', { exact: false })).toHaveValue('join.qq.com');
  } finally { await reopened.context.close(); }
});
