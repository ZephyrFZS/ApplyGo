import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { ProfileFile, FieldRef } from '../../src/shared/types';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, importDemoProfile, launchExtension, runFill } from './helpers';

const state = (page: Page) => callBackground<{ revision: number; activeProfileVersionId: string; profiles: ProfileFile[]; mappings: Array<{ recordSelector: { profileId: string; recordId: string } }> }>(page, 'GET_STATE');
async function addField(app: Page, type: 'text' | 'number' | 'boolean' | 'date' | 'choice', label: string, answer: string, alias = '') {
  await app.locator('#btn-add-custom-field').click();
  const card = app.locator('.custom-field-editor').last();
  await card.getByLabel('问题名称', { exact: true }).fill(label);
  await card.getByLabel('问题名称', { exact: true }).blur();
  await card.getByLabel('答案类型', { exact: true }).selectOption(type);
  if (alias) { await card.getByLabel('别名（每行一项）').fill(alias); await card.getByLabel('别名（每行一项）').blur(); }
  if (type === 'date') {
    await card.locator('input[placeholder="年"]').fill('2026');
    await card.locator('input[placeholder="月"]').fill('11');
    await card.locator('input[placeholder="月"]').blur();
  } else if (type === 'choice') {
    await card.getByLabel('可选答案（每行一项）').fill('线上\n线下');
    await card.getByLabel('可选答案（每行一项）').blur();
    await card.getByLabel('答案', { exact: true }).selectOption(answer);
  } else if (type === 'boolean') await card.getByLabel('答案', { exact: true }).selectOption(answer);
  else { await card.getByLabel('答案', { exact: true }).fill(answer); await card.getByLabel('答案', { exact: true }).blur(); }
  await card.getByLabel('填写策略', { exact: true }).selectOption('auto');
}
async function reviewCustom(app: Page) {
  for (const card of await app.locator('.custom-field-editor').all()) await card.getByLabel('我已核对这个问题及答案').check();
}
async function save(app: Page) {
  await app.locator('#btn-save-profile').click();
  await expect(app.locator('#view-profiles')).toBeVisible();
}
async function editCurrent(app: Page, id: string) {
  await app.goto(appUrl(id));
  await app.getByRole('button', { name: '编辑', exact: true }).last().click();
  await expect(app.locator('#btn-save-profile')).toBeVisible();
}

test('无需 JSON，从空白建档到五种自定义答案填写、重复执行和浏览器重启', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'applygo-manual-ui-'));
  const first = await launchExtension(dir);
  let saved!: ProfileFile;
  try {
    const app = await first.context.newPage(); await app.goto(appUrl(first.extensionId));
    await app.locator('#btn-new-profile').click();
    await app.locator('#btn-save-profile').click();
    await expect(app.locator('#editor-errors')).toContainText('姓名不能为空');
    expect((await state(app)).profiles).toHaveLength(0);
    await app.getByLabel('姓名', { exact: true }).fill('虚构手动用户');
    await app.getByLabel('姓名', { exact: true }).blur();
    await addField(app, 'text', '展示名称', '本地虚构称呼', '备用称呼');
    await addField(app, 'number', '任务次数', '0', '执行次数');
    await addField(app, 'boolean', '是否参加活动', 'false');
    await addField(app, 'date', '活动日期', '');
    await addField(app, 'choice', '活动类型', '线上');
    await reviewCustom(app);
    await app.locator('#review-standard-facts').check();
    await save(app);
    const after = await state(app); saved = after.profiles.at(-1)!;
    expect(after.profiles).toHaveLength(1);
    expect(saved.source.type).toBe('manual');
    expect(saved.data.customFields.every((field) => field.confirmedAt !== null)).toBe(true);
    expect(saved.data.customFields[1]!.value).toBe(0);
    expect(saved.data.customFields[2]!.value).toBe(false);
    const page = await first.context.newPage(); await page.goto(`${DEMO_ORIGIN}/custom-fields.html`);
    const tab = await findDemoTab(app, 'custom-fields.html');
    const { snapshot } = await runFill(app, tab.tabId, after.activeProfileVersionId);
    await expect(page.locator('#name')).toHaveValue('虚构手动用户');
    await expect(page.locator('#alias')).toHaveValue('本地虚构称呼');
    await expect(page.locator('#count')).toHaveValue('0');
    await expect(page.locator('#bool')).toHaveValue('no');
    await expect(page.locator('#choice')).toHaveValue('online');
    await expect(page.locator('#date')).toHaveValue('');
    expect(snapshot.report.fields.find((field) => field.label === '活动日期')?.reasonCode).toBe('PRECISION_MISMATCH');
    const received = await page.evaluate(() => (window as unknown as { __customReceived: () => Record<string, string> }).__customReceived());
    expect(received).toMatchObject({ alias: '本地虚构称呼', count: '0', bool: 'no', choice: 'online' });
    const second = await runFill(app, tab.tabId, after.activeProfileVersionId);
    expect(second.snapshot.report.fields.find((field) => field.label === '执行次数')?.outcome).toBe('unchanged');
  } finally { await first.context.close(); }
  const reopened = await launchExtension(dir);
  try {
    const app = await reopened.context.newPage(); await app.goto(appUrl(reopened.extensionId));
    const after = await state(app);
    expect(after.profiles.at(-1)).toEqual(saved);
    await editCurrent(app, reopened.extensionId);
    expect(await app.locator('.custom-field-editor').count()).toBe(5);
    await expect(app.locator('.custom-field-editor').nth(1).getByLabel('答案', { exact: true })).toHaveValue('0');
  } finally { await reopened.context.close(); }
});

test('自定义字段手动映射、改答案后失效、重新核对、删除后清理规则', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-custom-mapping-')));
  try {
    const app = await fixture.context.newPage(); await app.goto(appUrl(fixture.extensionId));
    await importDemoProfile(app);
    await editCurrent(app, fixture.extensionId);
    await addField(app, 'text', '展示名称', '第一个虚构答案', '备用称呼');
    await reviewCustom(app); await save(app);
    const first = await state(app); const field = first.profiles.at(-1)!.data.customFields[0]!;
    const page = await fixture.context.newPage(); await page.goto(`${DEMO_ORIGIN}/custom-fields.html`);
    const tab = await findDemoTab(app, 'custom-fields.html');
    const { run } = await runFill(app, tab.tabId, first.activeProfileVersionId);
    await app.goto(appUrl(fixture.extensionId, `review/${run.runId}`));
    const row = app.locator('.field-row').filter({ has: app.locator('.field-head', { hasText: '映射测试入口' }) });
    await row.locator('.source-select').selectOption(JSON.stringify({ section: 'customFields', recordId: field.id, field: 'value' }));
    await row.locator('.remember-box').check();
    await row.getByRole('button', { name: '应用到此字段' }).click();
    await expect(page.locator('#mapping')).toHaveValue('第一个虚构答案');
    await expect.poll(async () => (await state(app)).mappings.length).toBe(1);
    expect((await state(app)).mappings[0]!.recordSelector.recordId).toBe(field.id);
    await editCurrent(app, fixture.extensionId);
    await app.locator('.custom-field-editor').getByLabel('答案', { exact: true }).fill('修改后的虚构答案');
    await app.locator('.custom-field-editor').getByLabel('答案', { exact: true }).blur();
    await save(app);
    const changed = await state(app);
    // Formal save re-grants non-sensitive auto custom answers; no separate review step needed.
    expect(changed.profiles.at(-1)!.data.customFields[0]!.confirmedAt).not.toBeNull();
    await page.reload();
    await runFill(app, tab.tabId, changed.activeProfileVersionId);
    await expect(page.locator('#mapping')).toHaveValue('修改后的虚构答案');
    await editCurrent(app, fixture.extensionId);
    await app.getByRole('button', { name: '删除此字段' }).click(); await save(app);
    const deleted = await state(app);
    expect(deleted.profiles.at(-1)!.data.customFields).toHaveLength(0);
    expect(deleted.profiles.some((profile) => profile.data.customFields.length > 0)).toBe(true);
    expect(deleted.mappings).toHaveLength(0);
  } finally { await fixture.context.close(); }
});

test('事实已核对也不能绕过 confirm、敏感、域名和 manual 策略', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-custom-policies-')));
  try {
    const app = await fixture.context.newPage(); await app.goto(appUrl(fixture.extensionId));
    const data = createProfileDraft(); data.personal.fullName = '虚构策略用户';
    const policy = { fillPolicy: 'auto' as const, confirmedAt: null, sensitive: false, decisionField: false, applicableDomains: [] as string[] };
    data.customFields = [
      { ...policy, id: 'confirm', label: '待确认答案', aliases: [], type: 'text', value: '虚构答案', fillPolicy: 'confirm' },
      { ...policy, id: 'sensitive', label: '敏感答案', aliases: [], type: 'text', value: '虚构答案', sensitive: true },
      { ...policy, id: 'domain', label: '异站答案', aliases: [], type: 'text', value: '虚构答案', applicableDomains: ['other.example.com'] },
      { ...policy, id: 'manual', label: '仅手动答案', aliases: [], type: 'text', value: '虚构答案', fillPolicy: 'manual' },
    ];
    const created = await callBackground<{ profileVersionId: string }>(app, 'CREATE_PROFILE', { name: '虚构策略档案', data, expectedRevision: 0 });
    const sources: FieldRef[] = data.customFields.map((field) => ({ section: 'customFields', recordId: field.id, field: 'value' }));
    const confirmed = await callBackground<{ profileVersionId: string }>(app, 'CONFIRM_PROFILE_FACTS', { profileVersionId: created.profileVersionId, sources, expectedRevision: (await state(app)).revision });
    const page = await fixture.context.newPage(); await page.goto(`${DEMO_ORIGIN}/custom-fields.html`);
    const tab = await findDemoTab(app, 'custom-fields.html');
    const { run, snapshot } = await runFill(app, tab.tabId, confirmed.profileVersionId);
    for (const field of data.customFields) {
      await expect(page.locator(`#${field.id}`)).toHaveValue('');
      const target = snapshot.report.fields.find((item) => item.label === field.label)!;
      expect(target.outcome).toBe('pending');
      const result = await callBackground<{ verified: boolean }>(app, 'RETRY_FIELD', { runId: run.runId, fieldId: target.fieldId, source: { section: 'customFields', recordId: field.id, field: 'value' }, remember: true, overwriteExisting: true });
      expect(result.verified).toBe(false);
    }
    expect((await state(app)).mappings).toHaveLength(0);
  } finally { await fixture.context.close(); }
});
