import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { decryptVault } from '../../src/shared/applygo/vault-format';
import { appUrl, callBackground, getState, launchExtension, importDemoProfile, DEMO_ORIGIN, findDemoTab } from './helpers';
async function create(page: Page) {
  await page.locator('#btn-new-profile').click(); await page.getByLabel('姓名', { exact: true }).fill('生命周期验收用户'); await page.locator('#review-standard-facts').check();
  await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible(); return (await getState(page)).activeProfileVersionId!;
}
async function history(page: Page) { const details = page.locator('.profile-history').first(); if (await details.getAttribute('open') === null) await details.locator('summary').click(); }
async function deleteVersion(page: Page, id: string) { await history(page); await page.locator(`[data-version-id="${id}"] [data-action="delete-version"]`).click(); await expect(page.locator('#action-dialog')).toBeVisible(); }
async function confirm(page: Page) { await page.locator('#dialog-confirm').click(); await expect(page.locator('#action-dialog')).toHaveCount(0); }
async function deleteWhole(page: Page) { await page.locator('.profile-more > summary').first().click(); await page.locator('[data-action="delete-profile"]').first().click(); await expect(page.locator('#action-dialog')).toBeVisible(); }
async function openTrash(page: Page) { if (await page.locator('#profile-trash').getAttribute('open') === null) await page.locator('#profile-trash > summary').click(); }

test('保存并核对只产生一个版本，分组历史折叠，无变化不制造版本', async () => {
 const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-one-version-')), false);
 try { const page = await f.context.newPage(); await page.goto(appUrl(f.extensionId)); const id = await create(page);
  const state = await getState(page); expect(state.profiles).toHaveLength(1); expect(state.editorDraft).toBeUndefined(); expect(state.versionNumbers[id]).toBe(1);
  expect(state.profiles[0]!.data.fieldAuthorizations.find((p) => p.source.field === 'fullName')!.confirmedAt).not.toBeNull();
  await expect(page.locator('.profile-record')).toHaveCount(1); await expect(page.locator('.profile-history')).not.toHaveAttribute('open');
  await page.getByRole('button', { name: '编辑', exact: true }).click(); await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible(); expect((await getState(page)).profiles).toHaveLength(1);
 } finally { await f.context.close(); }
});

test('历史删除可撤销；当前版本明确替换；彻底删除后新版本不复用编号', async () => {
 const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-version-delete-')), false);
 try { const page = await f.context.newPage(); await page.goto(appUrl(f.extensionId)); const first = await create(page);
  await page.getByRole('button', { name: '编辑', exact: true }).click(); await page.getByLabel('姓名', { exact: true }).fill('第二版本姓名'); await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible(); const second = (await getState(page)).activeProfileVersionId!;
  await deleteVersion(page, first); await confirm(page); await expect.poll(async () => (await getState(page)).profiles.length).toBe(1);
  await page.locator('#btn-undo-profile-delete').click(); await expect.poll(async () => (await getState(page)).profiles.length).toBe(2);
  await deleteVersion(page, second); await page.locator('#delete-replacement').selectOption(first); await confirm(page);
  await expect.poll(async () => (await getState(page)).activeProfileVersionId).toBe(first); const held = (await getState(page)).trash[0]!;
  await openTrash(page); await page.locator(`[data-trash-id="${held.id}"] [data-action="purge-trash"]`).click(); await confirm(page);
  expect((await getState(page)).trash).toHaveLength(0);
  await page.getByRole('button', { name: '编辑', exact: true }).click(); await page.getByLabel('姓名', { exact: true }).fill('第三版本姓名'); await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
  const state = await getState(page); expect(state.versionNumbers[state.activeProfileVersionId!]).toBe(3); expect(state.versionNumbers[first]).toBe(1); expect(state.activeProfileVersionId).not.toBe(second);
 } finally { await f.context.close(); }
});

test('删除整份履历保留投递记录，永久删除移除正文，插件明确提示下一步', async () => {
 const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-related-delete-')), false);
 try { const page = await f.context.newPage(); await page.goto(appUrl(f.extensionId)); const id = await create(page);
  await page.locator('#tab-applications').click(); await page.locator('#app-company').fill('虚构公司'); await page.locator('#app-role').fill('产品经理'); await page.locator('#btn-save-application').click(); await page.locator('[data-app-id]').waitFor();
  const record = (await getState(page)).applications[0]; await page.locator('#tab-profiles').click(); await deleteWhole(page); await expect(page.locator('#action-dialog')).toContainText('1 条关联投递记录'); await confirm(page);
  await expect.poll(async () => (await getState(page)).profiles.length).toBe(0); const state = await getState(page); expect(state.applications[0]).toEqual(record); expect(state.activeProfileVersionId).toBeNull();
  await expect(callBackground(page, 'SET_ACTIVE_PROFILE', { profileVersionId: id, expectedRevision: state.revision })).rejects.toThrow('PROFILE_NOT_FOUND');
  await expect(callBackground(page, 'PREPARE_RUN', { targetTabId: 1, profileVersionId: id, mode: 'scan', applicationId: null })).rejects.toThrow('PROFILE_NOT_FOUND');
  await openTrash(page); await page.locator('[data-action="purge-trash"]').click(); await confirm(page);
  await expect.poll(async () => (await getState(page)).trash.length).toBe(0);
  const raw = await f.worker.evaluate(async () => (await chrome.storage.local.get('applykit.state.v1'))['applykit.state.v1']);
  expect(JSON.stringify(raw)).not.toContain('生命周期验收用户');
  await page.locator('#tab-applications').click(); await expect(page.locator('#view-applications')).toContainText('关联履历已删除'); expect((await getState(page)).applications[0]).toEqual(record);
  const popup = await f.context.newPage(); await popup.goto(`chrome-extension://${f.extensionId}/popup.html`); await expect(popup.locator('#status-line')).toContainText('还没有可用履历'); await expect(popup.locator('#btn-import-profile')).toBeVisible(); await expect(popup.locator('#btn-fill')).toBeEnabled(); await expect(popup.locator('#btn-fill')).toHaveText('去导入简历');
 } finally { await f.context.close(); }
});

test('回收站按批次恢复，不恢复此前单独删除版本，也不自动改变填写选择', async () => {
 const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-batch-restore-')), false);
 try { const page = await f.context.newPage(); await page.goto(appUrl(f.extensionId)); const id = await create(page); let state = await getState(page); const profile = state.profiles[0]!;
  for (const name of ['第二版', '第三版']) { await callBackground(page, 'SAVE_PROFILE', { profileId: profile.profileId, name, data: { ...profile.data, selfIntroduction: name }, expectedRevision: state.revision }); state = await getState(page); }
  await page.reload(); await deleteVersion(page, id); await confirm(page); await expect.poll(async () => (await getState(page)).trash.length).toBe(1);
  await deleteWhole(page); await confirm(page); await expect.poll(async () => (await getState(page)).trash.length).toBe(2); const group = (await getState(page)).trash.find((item) => item.kind === 'profile')!;
  const replay = await page.evaluate(async ({ requestId, profileId }) => chrome.runtime.sendMessage({ protocolVersion: 1, requestId, type: 'TRASH_PROFILE', payload: { target: { kind: 'profile', id: profileId }, replacementVersionId: null, expectedDraftRevision: null, expectedDrafts: {}, draftDisposition: 'detach', expectedRevision: 0 } }), { requestId: group.requestId!, profileId: profile.profileId });
  expect(replay.data.trashId).toBe(group.id); expect((await getState(page)).trash).toHaveLength(2);
  await openTrash(page); await page.locator(`[data-trash-id="${group.id}"] [data-action="restore-trash"]`).click(); await expect(page.locator('#restore-use-version')).not.toBeChecked(); await expect(page.locator('#restore-version')).toBeDisabled(); await page.locator('#restore-use-version').check(); await expect(page.locator('#restore-version')).toBeEnabled(); await page.locator('#restore-use-version').uncheck(); await confirm(page);
  await expect.poll(async () => (await getState(page)).profiles.length).toBe(2); state = await getState(page); expect(state.trash).toHaveLength(1); expect(state.activeProfileVersionId).toBeNull(); expect(state.profiles.map((p) => state.versionNumbers[p.profileVersionId])).toEqual([2, 3]);
 } finally { await f.context.close(); }
});

test('关联草稿显式保留为独立草稿，旧页面冲突，输入不会被删除或覆盖', async () => {
 const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-draft-delete-')), false);
 try { const a = await f.context.newPage(); await a.goto(appUrl(f.extensionId)); await create(a); await a.getByRole('button', { name: '编辑', exact: true }).click(); await a.getByLabel('姓名', { exact: true }).fill('需要保留的草稿'); await expect(a.locator('#draft-save-status')).toContainText('已自动保存'); const old = (await getState(a)).editorDraft!;
  const b = await f.context.newPage(); await b.goto(appUrl(f.extensionId)); await deleteWhole(b); await expect(b.locator('#delete-draft-choice')).toBeVisible(); await confirm(b); await expect.poll(async () => (await getState(b)).profiles.length).toBe(0);
  const held = (await getState(b)).editorDraft!; expect(held.id).not.toBe(old.id); expect(held.profileId).toBeNull(); expect(held.baseVersionId).toBeNull(); expect(held.data.personal.fullName).toBe('需要保留的草稿');
  await a.getByLabel('姓名', { exact: true }).fill('旧页面的后续输入'); await expect(a.locator('#draft-conflict-panel')).toBeVisible(); expect((await getState(b)).editorDraft!.id).toBe(held.id);
  await b.locator('#btn-resume-draft').click(); await expect(b.getByLabel('姓名', { exact: true })).toHaveValue('需要保留的草稿');
 } finally { await f.context.close(); }
});

test('投递状态对话框取消、Esc和关闭都不写入，确认才改变状态', async () => {
 const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-status-cancel-')), false);
 try { const page = await f.context.newPage(); await page.goto(appUrl(f.extensionId)); await page.locator('#tab-applications').click(); await page.locator('#app-company').fill('状态验收公司'); await page.locator('#app-role').fill('产品经理'); await page.locator('#btn-save-application').click(); await page.locator('[data-app-id]').waitFor();
  const before = (await getState(page)).applications[0];
  for (const action of ['button', 'escape', 'close']) { await page.getByLabel('更改状态', { exact: true }).selectOption('closed'); await expect(page.locator('#action-dialog')).toBeVisible(); if (action === 'button') await page.locator('#dialog-cancel').click(); else if (action === 'escape') await page.keyboard.press('Escape'); else await page.getByRole('button', { name: '关闭对话框', exact: true }).click(); await expect(page.locator('#action-dialog')).toHaveCount(0); expect((await getState(page)).applications[0]).toEqual(before); }
  await page.getByLabel('更改状态', { exact: true }).selectOption('closed'); await page.locator('#status-change-reason').fill('用户明确结束申请'); await confirm(page); await expect.poll(async () => (await getState(page)).applications[0]!.status).toBe('closed');
 } finally { await f.context.close(); }
});

test('完整加密备份包含回收站及编号，恢复后保持删除状态和投递选择', async () => {
 const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-trash-backup-')), false);
 try { const page = await f.context.newPage(); await page.goto(appUrl(f.extensionId)); const id = await create(page); await deleteWhole(page); await confirm(page); await expect.poll(async () => (await getState(page)).trash.length).toBe(1);
  const pass = 'separate-lifecycle-backup-pass'; const envelope = await callBackground(page, 'EXPORT_BACKUP', { passphrase: pass, confirmation: pass });
  const backup = JSON.parse(await decryptVault(envelope, pass, 'backup')); expect(backup.schemaVersion).toBe(5); expect(backup.state.profiles).toHaveLength(1); expect(backup.state.trash).toHaveLength(1); expect(backup.state.editorDraft).toBeUndefined(); expect(backup.state.versionNumbers[id]).toBe(1);
  await openTrash(page); await page.locator('#btn-empty-profile-trash').click(); await confirm(page); await expect.poll(async () => (await getState(page)).trash.length).toBe(0);
  const preview = await callBackground<{ previewId: string; revision: number }>(page, 'PREVIEW_BACKUP', { file: envelope, passphrase: pass }); await callBackground(page, 'RESTORE_BACKUP', { previewId: preview.previewId, expectedRevision: preview.revision });
  const restored = await getState(page); expect(restored.profiles).toHaveLength(0); expect(restored.trash).toHaveLength(1); expect(restored.versionNumbers[id]).toBe(1); expect(restored.activeProfileVersionId).toBeNull();
 } finally { await f.context.close(); }
});

test('扫描／填写准备期间拒绝删除；删除后旧计划和确认不能继续写入', async () => {
 const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-delete-run-')));
 try { const app = await f.context.newPage(); await app.goto(appUrl(f.extensionId)); await importDemoProfile(app); const state = await getState(app), profile = state.profiles[0]!;
  const target = await f.context.newPage(); await target.goto(`${DEMO_ORIGIN}/basic.html`); const tab = await findDemoTab(app, 'basic.html');
  await f.worker.evaluate(() => { const original = chrome.tabs.sendMessage.bind(chrome.tabs); (globalThis as unknown as { release?: () => void; waiting?: boolean }).waiting = false; chrome.tabs.sendMessage = ((tabId: number, message: { type: string }, options: unknown) => { if (message.type === 'EXECUTE_PLAN') return new Promise((resolve, reject) => { (globalThis as unknown as { waiting: boolean }).waiting = true; (globalThis as unknown as { release: () => void }).release = () => { original(tabId, message, options as chrome.tabs.MessageSendOptions).then(resolve, reject); }; }); return original(tabId, message, options as chrome.tabs.MessageSendOptions); }) as typeof chrome.tabs.sendMessage; });
  const work = callBackground<{ runId: string }>(app, 'PREPARE_RUN', { targetTabId: tab.tabId, profileVersionId: profile.profileVersionId, mode: 'fill', applicationId: null });
  await expect.poll(() => f.worker.evaluate(() => Boolean((globalThis as unknown as { waiting?: boolean }).waiting))).toBe(true);
  await expect(callBackground(app, 'SET_ACTIVE_PROFILE', { profileVersionId: profile.profileVersionId, expectedRevision: state.revision })).rejects.toThrow('RUN_ACTIVE');
  await expect(callBackground(app, 'TRASH_PROFILE', { target: { kind: 'profile', id: profile.profileId }, replacementVersionId: null, expectedDraftRevision: null, expectedDrafts: {}, draftDisposition: 'detach', expectedRevision: state.revision })).rejects.toThrow('RUN_ACTIVE');
  expect((await getState(app)).profiles).toHaveLength(1); await f.worker.evaluate(() => (globalThis as unknown as { release: () => void }).release()); const run = await work;
  await expect.poll(async () => (await callBackground<{ report: { finishedAt: string | null } }>(app, 'GET_RUN', { runId: run.runId })).report.finishedAt, { timeout: 15000 }).not.toBeNull();
  const scanned = await callBackground<{ runId: string }>(app, 'PREPARE_RUN', { targetTabId: tab.tabId, profileVersionId: profile.profileVersionId, mode: 'scan', applicationId: null });
  const fresh = await getState(app); await callBackground(app, 'TRASH_PROFILE', { target: { kind: 'profile', id: profile.profileId }, replacementVersionId: null, expectedDraftRevision: null, expectedDrafts: {}, draftDisposition: 'detach', expectedRevision: fresh.revision });
  await expect(callBackground(app, 'RETRY_FIELD', { runId: scanned.runId, fieldId: 'missing', source: { section: 'personal', field: 'fullName' }, overwriteExisting: false, remember: false })).rejects.toThrow(/RUN_NOT_FOUND/);
 } finally { await f.context.close(); }
});


test('回收站容量失败不自动永久删除，必须另行明确勾选确认', async () => {
 const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-capacity-fallback-')), false);
 try { const page = await f.context.newPage(); await page.goto(appUrl(f.extensionId)); await create(page);
  await page.evaluate(() => { const original = chrome.runtime.sendMessage.bind(chrome.runtime); let failed = false; chrome.runtime.sendMessage = ((message: { type: string; requestId: string }) => { if (message.type === 'TRASH_PROFILE' && !failed) { failed = true; return Promise.resolve({ ok: false, requestId: message.requestId, error: { code: 'QUOTA_SOFT_LIMIT', message: '容量不足，原资料保留' } }); } return original(message); }) as typeof chrome.runtime.sendMessage; });
  await deleteWhole(page); await page.locator('#dialog-confirm').click(); await expect(page.locator('#dialog-error')).toContainText('容量不足');
  expect((await getState(page)).profiles).toHaveLength(1); await expect(page.locator('#delete-permanent-fallback')).not.toBeChecked();
  await page.locator('#delete-permanent-fallback').check(); await expect(page.locator('#dialog-confirm')).toHaveText('确认彻底删除'); await page.locator('#delete-permanent-fallback').uncheck(); await expect(page.locator('#action-dialog .dialog-description')).toContainText('可以恢复'); await page.locator('#delete-permanent-fallback').check(); await confirm(page);
  await expect.poll(async () => (await getState(page)).profiles.length).toBe(0); expect((await getState(page)).trash).toHaveLength(0);
 } finally { await f.context.close(); }
});
