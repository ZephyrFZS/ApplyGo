import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createProfileDraft } from '../../src/shared/profile-draft';
import type { ProfileFile } from '../../src/shared/types';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, launchExtension, runFill, waitForRun, TEST_PASSPHRASE } from './helpers';

const source = { section: 'customFields', recordId: 'once', field: 'value' };
async function prepare(app: Page, page: Page) {
  const state = await getState(app); const tab = await findDemoTab(app, 'custom-fields.html');
  const { run, snapshot } = await runFill(app, tab.tabId, state.activeProfileVersionId!);
  const field = snapshot.report.fields.find((item) => item.label === '待确认答案')!;
  return { runId: run.runId, fieldId: field.fieldId, source, overwriteExisting: true };
}
async function seed(app: Page) {
  const data = createProfileDraft(); data.personal.fullName = '单次确认虚构用户';
  data.customFields = [{ id: 'once', label: '待确认答案', aliases: [], type: 'text', value: '仅这一次的虚构答案', fillPolicy: 'confirm', confirmedAt: null, sensitive: false, decisionField: false, applicableDomains: [] }];
  const created = await callBackground<{ profileVersionId: string }>(app, 'CREATE_PROFILE', { name: '单次确认虚构档案', data, expectedRevision: 0 });
  await callBackground(app, 'CONFIRM_PROFILE_FACTS', { profileVersionId: created.profileVersionId, sources: [source], expectedRevision: (await getState(app)).revision });
}

test('拒绝单次授权不写入、不改长期策略，人工完成可撤回且不冒充已核验', async () => {
  const fixture=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-refusal-closure-')));
  try {
    const app=await fixture.context.newPage();await app.goto(appUrl(fixture.extensionId));await seed(app);
    const page=await fixture.context.newPage();await page.goto(DEMO_ORIGIN+'/custom-fields.html');
    await page.setContent('<label for="confirm">待确认答案</label><input id="confirm"><label for="manual">独特人工问题</label><input id="manual">');
    const input=await prepare(app,page);
    const preview=await callBackground<{previewId:string}>(app,'PREVIEW_CONFIRMATION',input);
    await expect(callBackground(app,'EXECUTE_CONFIRMATION',{previewId:preview.previewId,approved:false})).rejects.toThrow(/BAD_MESSAGE/);
    await callBackground(app,'CANCEL_CONFIRMATION',{previewId:preview.previewId});
    await expect(callBackground(app,'EXECUTE_CONFIRMATION',{previewId:preview.previewId,approved:true})).rejects.toThrow(/CONFIRMATION_EXPIRED/);
    await expect(page.locator('#confirm')).toHaveValue('');
    await app.goto(appUrl(fixture.extensionId,`review/${input.runId}`));
    const row=app.locator('.field-row').filter({has:app.locator('.field-label',{hasText:'待确认答案'})});
    await row.locator('[data-action=confirm-once]').click();
    await row.getByRole('button',{name:'取消本次确认',exact:true}).click();
    await expect(row.locator('.confirmation-preview')).toBeEmpty();
    await expect(page.locator('#confirm')).toHaveValue('');
    expect((await getState(app)).profiles.at(-1)!.data.customFields[0]!.fillPolicy).toBe('confirm');
    await page.locator('#manual').fill('用户在网页手工处理的虚构答案');
    const manual=app.locator('.field-row').filter({has:app.locator('.field-label',{hasText:'独特人工问题'})});
    const mark=manual.locator('[data-action=mark-page-done]');
    if(!await mark.isVisible())await manual.locator('.field-secondary > summary').click();
    await mark.click();await app.getByRole('button',{name:/^已处理/}).click();
    await expect(manual).toContainText('扩展未验证本次手动操作');
    await app.reload();await expect(manual).toContainText('扩展未验证本次手动操作');
    await manual.getByRole('button',{name:'移回待办',exact:true}).click();
    await expect(page.locator('#manual')).toHaveValue('用户在网页手工处理的虚构答案');
    await expect(page.locator('#confirm')).toHaveValue('');
  }finally{await fixture.context.close();}
});

test('真实界面预览后仅执行一次，长期 confirm 策略不改变', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-once-ui-')));
  try {
    const app = await fixture.context.newPage(); await app.goto(appUrl(fixture.extensionId)); await seed(app);
    const page = await fixture.context.newPage(); await page.goto(`${DEMO_ORIGIN}/custom-fields.html`);
    const input = await prepare(app, page); await expect(page.locator('#confirm')).toHaveValue('');
    await app.goto(appUrl(fixture.extensionId, `review/${input.runId}`));
    const row = app.locator('.field-row').filter({ has: app.locator('.field-label', { hasText: '待确认答案' }) });
    await row.locator('[data-action=confirm-once]').click();
    await expect(row.locator('.confirmation-preview')).toContainText('仅这一次的虚构答案');
    await expect(row.locator('.confirmation-preview')).toContainText('http://127.0.0.1:4173');
    await expect(page.locator('#confirm')).toHaveValue('');
    await row.locator('.confirmation-preview').getByRole('button', { name: '确认并填写此项' }).click();
    await expect(page.locator('#confirm')).toHaveValue('仅这一次的虚构答案');
    const state = await callBackground<{ profiles: ProfileFile[] }>(app, 'GET_STATE');
    expect(state.profiles.at(-1)!.data.customFields[0]!.fillPolicy).toBe('confirm');
    await waitForRun(app,input.runId);
    await page.reload(); await prepare(app, page); await expect(page.locator('#confirm')).toHaveValue('');
  } finally { await fixture.context.close(); }
});

test('一次性预览防重复执行，并拒绝节点、值、路由、档案和锁定后的失效上下文', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-once-boundary-')));
  try {
    const app = await fixture.context.newPage(); await app.goto(appUrl(fixture.extensionId)); await seed(app);
    const page = await fixture.context.newPage(); await page.goto(`${DEMO_ORIGIN}/custom-fields.html`);
    const preview = async () => callBackground<{ previewId: string }>(app, 'PREVIEW_CONFIRMATION', await prepare(app, page));
    const first = await preview();
    await callBackground(app, 'EXECUTE_CONFIRMATION', { previewId: first.previewId, approved: true });
    await expect(callBackground(app, 'EXECUTE_CONFIRMATION', { previewId: first.previewId, approved: true })).rejects.toThrow(/CONFIRMATION_EXPIRED/);
    await page.reload(); const edited = await preview();
    await page.locator('#confirm').fill('用户之后输入的虚构内容');
    await expect(callBackground(app, 'EXECUTE_CONFIRMATION', { previewId: edited.previewId, approved: true })).rejects.toThrow(/STALE_PAGE/);
    await expect(page.locator('#confirm')).toHaveValue('用户之后输入的虚构内容');
    await page.reload(); const replaced = await preview();
    await page.evaluate(() => { const node = document.getElementById('confirm')!; node.replaceWith(node.cloneNode(true)); });
    await expect(callBackground(app, 'EXECUTE_CONFIRMATION', { previewId: replaced.previewId, approved: true })).rejects.toThrow();
    await expect(page.locator('#confirm')).toHaveValue('');
    await page.reload(); const routed = await preview();
    await page.evaluate(() => { location.hash = '/changed'; });
    await expect(callBackground(app, 'EXECUTE_CONFIRMATION', { previewId: routed.previewId, approved: true })).rejects.toThrow(/STALE_PAGE/);
    await page.goto(`${DEMO_ORIGIN}/custom-fields.html`); const changed = await preview();
    const state = await callBackground<{ revision: number; profiles: ProfileFile[] }>(app, 'GET_STATE');
    const profile = state.profiles.at(-1)!;
    await callBackground(app, 'SAVE_PROFILE', { profileId: profile.profileId, name: profile.name, data: { ...profile.data, selfIntroduction: '真实修改履历以验证旧确认失效' }, expectedRevision: state.revision });
    await expect(callBackground(app, 'EXECUTE_CONFIRMATION', { previewId: changed.previewId, approved: true })).rejects.toThrow(/STALE_PROFILE/);
    await page.reload(); const locked = await preview();
    await callBackground(app, 'LOCK_VAULT');
    await callBackground(app, 'UNLOCK_VAULT', { passphrase: TEST_PASSPHRASE });
    await expect(callBackground(app, 'EXECUTE_CONFIRMATION', { previewId: locked.previewId, approved: true })).rejects.toThrow(/CONFIRMATION_EXPIRED/);
  } finally { await fixture.context.close(); }
});

test('预览过期后不得执行，长期 manual 不会因确认入口被绕过', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-once-expiry-')));
  try {
    const app = await fixture.context.newPage(); await app.goto(appUrl(fixture.extensionId)); await seed(app);
    const page = await fixture.context.newPage(); await page.goto(`${DEMO_ORIGIN}/custom-fields.html`);
    const input = await prepare(app, page); const preview = await callBackground<{ previewId: string }>(app, 'PREVIEW_CONFIRMATION', input);
    await fixture.worker.evaluate(() => { const original = Date.now; (globalThis as unknown as { __now: () => number }).__now = original; Date.now = () => original() + 61_000; });
    await expect(callBackground(app, 'EXECUTE_CONFIRMATION', { previewId: preview.previewId, approved: true })).rejects.toThrow(/CONFIRMATION_EXPIRED/);
    await fixture.worker.evaluate(() => { Date.now = (globalThis as unknown as { __now: () => number }).__now; });
    const state = await callBackground<{ revision: number; profiles: ProfileFile[] }>(app, 'GET_STATE');
    const profile = state.profiles.at(-1)!; profile.data.customFields[0]!.fillPolicy = 'manual';
    await callBackground(app, 'SAVE_PROFILE', { profileId: profile.profileId, name: profile.name, data: { ...profile.data, selfIntroduction: '真实修改履历以验证旧确认失效' }, expectedRevision: state.revision });
    await page.reload();
    await expect(callBackground(app, 'PREVIEW_CONFIRMATION', await prepare(app, page))).rejects.toThrow(/CONFIRMATION_FORBIDDEN/);
    await expect(page.locator('#confirm')).toHaveValue('');
  } finally { await fixture.context.close(); }
});
