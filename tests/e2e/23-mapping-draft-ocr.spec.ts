import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { appUrl, callBackground, getState, launchExtension, TEST_PASSPHRASE } from './helpers';
import { createProfileDraft } from '../../src/shared/profile-draft';
import type { EditorDraft } from '../../src/shared/types';
async function image(page: Page, format: 'png' | 'jpeg' = 'png'): Promise<Buffer> {
  return Buffer.from(await page.evaluate((format) => {
    const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 1400;
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = 'black'; ctx.font = '42px Arial, "PingFang SC", sans-serif';
    ['Name: Fictional User', 'Email: ocr@example.com', 'Phone: 13800000000', '教育背景', 'School: Demo University', 'Degree: Master', 'Start date: 2024-09', 'End date: 2026-10'].forEach((text, index) => ctx.fillText(text, 90, 120 + index * 125));
    return Array.from(Uint8Array.from(atob(canvas.toDataURL(`image/${format}`).split(',')[1]!), (char) => char.charCodeAt(0)));
  }, format));
}

test('本地 PNG OCR 无远程请求，识别后自动写入草稿，核对后才成为正式履历', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-ocr-')), false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId));
    const remote: string[] = []; const errors: string[] = [];
    fixture.context.on('request', (request) => { if (/^https?:/.test(request.url())) remote.push(request.url()); });
    page.on('pageerror', (error) => errors.push(error.message));
    const pixels = await image(page);
    await page.locator('#resume-document-file').setInputFiles({ name: 'fictional-resume.png', mimeType: 'image/png', buffer: pixels });
    await page.locator('#btn-continue-resume').click({timeout:60000});
    await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('Fictional User', { timeout: 60000 });
    await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('ocr@example.com');
    await expect(page.locator('#resume-source-reference')).toHaveValue(/教\s*育\s*背\s*景/);
    await expect(page.getByLabel('学校', { exact: true })).toHaveValue('Demo University');
    expect((await getState(page)).profiles).toHaveLength(0);
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    const state = await getState(page); expect(state.profiles).toHaveLength(1);
    expect(state.editorDraft).toBeUndefined();
    expect(state.profiles[0]!.data.education[0]!.endDate).toEqual({ year: 2026, month: 10 });
    expect(state.profiles[0]!.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt).not.toBeNull();
    expect(state.profiles[0]!.data.fieldAuthorizations.filter((policy) => policy.sensitive || policy.fillPolicy === 'confirm').every((policy) => policy.confirmedAt === null)).toBe(true);
    expect(remote).toEqual([]); expect(errors).toEqual([]);
  } finally { await fixture.context.close(); }
});

test('未完成字段自动保存，最后输入无需失焦；刷新和重启恢复，不恢复事实勾选', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'applygo-autodraft-'));
  const fixture = await launchExtension(dir, false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await page.locator('#btn-new-profile').click();
    await page.getByLabel('姓名', { exact: true }).fill('草稿测试用户');
    await expect(page.locator('#draft-save-status')).toContainText('已自动保存');
    await page.getByLabel('邮箱', { exact: true }).fill('draft@example.com');
    await page.reload(); await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('draft@example.com');
    const state = await getState(page); expect(state.profiles).toHaveLength(0); expect(state.editorDraft).toBeDefined();
    expect(JSON.stringify(state.editorDraft)).not.toContain('rawText');
    await expect(page.locator('#review-standard-facts')).not.toBeChecked();
    await page.getByRole('button', { name: '新增教育经历', exact: true }).click();
    await expect(page.locator('#draft-save-status')).toContainText('已自动保存');
  } finally { await fixture.context.close(); }
  const reopened = await launchExtension(dir, false);
  try {
    const page = await reopened.context.newPage(); await page.goto(appUrl(reopened.extensionId));
    await page.locator('#btn-resume-draft').click(); await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('草稿测试用户');
    await expect(page.getByLabel('学校', { exact: true })).toHaveValue('');
    await page.locator('#btn-discard-draft').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    expect((await getState(page)).editorDraft).toBeUndefined(); expect((await getState(page)).profiles).toHaveLength(0);
  } finally { await reopened.context.close(); }
});

test('开启保护时草稿随资料加密；锁定清理界面，解锁后恢复但不自动确认', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-secure-draft-')));
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await page.locator('#btn-new-profile').click();
    await page.getByLabel('姓名', { exact: true }).fill('加密草稿虚构用户'); await expect(page.locator('#draft-save-status')).toContainText('已自动保存');
    const raw = await fixture.worker.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null))); expect(raw).not.toContain('加密草稿虚构用户');
    await page.locator('#btn-lock-vault').click(); await expect(page.locator('#vault-passphrase')).toBeVisible();
    await expect(page.locator('#view-editor input')).toHaveCount(0);
    await page.locator('#vault-passphrase').fill(TEST_PASSPHRASE); await page.locator('#btn-unlock-vault').click();
    await page.locator('#btn-resume-draft').click(); await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('加密草稿虚构用户');
    await expect(page.locator('#review-standard-facts')).not.toBeChecked();
  } finally { await fixture.context.close(); }
});

test('两个页面不能静默覆盖或复活已放弃的草稿', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-draft-cas-')), false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await page.locator('#btn-new-profile').click();
    await page.getByLabel('姓名', { exact: true }).fill('第一页面草稿'); await expect(page.locator('#draft-save-status')).toContainText('已自动保存');
    const saved = (await getState(page)).editorDraft as EditorDraft;
    const second = await fixture.context.newPage(); await second.goto(appUrl(fixture.extensionId));
    await second.locator('#btn-delete-saved-draft').click(); await expect(second.locator('#saved-draft-banner')).toHaveCount(0);
    await page.getByLabel('姓名', { exact: true }).fill('迟到修改'); await expect(page.locator('#draft-save-status')).toContainText('草稿未保存');
    expect((await getState(second)).editorDraft).toBeUndefined();
    const { revision, updatedAt: _, ...snapshot } = saved;
    await expect(callBackground(second, 'SAVE_EDITOR_DRAFT', { ...snapshot, sessionId: (await getState(second)).sessionId, expectedDraftRevision: revision })).rejects.toThrow(/草稿/);
  } finally { await fixture.context.close(); }
});

function scannedPdf(jpeg: Buffer): Buffer {
  const content = Buffer.from('q 800 0 0 700 0 0 cm /Im0 Do Q');
  const objects = [Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'), Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'), Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 700] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'), Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 1600 /Height 1400 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, Buffer.from('\nendstream')]), Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from('\nendstream')])];
  const chunks = [Buffer.from('%PDF-1.7\n')]; const offsets: number[] = [];
  for (const [index, value] of objects.entries()) { offsets.push(Buffer.concat(chunks).length); chunks.push(Buffer.from(`${index + 1} 0 obj\n`), value, Buffer.from('\nendobj\n')); }
  const xref = Buffer.concat(chunks).length;
  chunks.push(Buffer.from(`xref\n0 6\n0000000000 65535 f \n${offsets.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)); return Buffer.concat(chunks);
}

test('扫描 PDF 无文字层时自动渲染并 OCR，保留日期精度', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-scan-pdf-')), false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId));
    await page.locator('#resume-document-file').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: scannedPdf(await image(page, 'jpeg')) });
    await page.locator('#btn-continue-resume').click({timeout:60000});
    await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('Fictional User', { timeout: 60000 });
    await expect(page.getByLabel('学校', { exact: true })).toHaveValue('Demo University');
    await expect(page.locator('.resume-import-summary')).toContainText('OCR');
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    expect((await getState(page)).profiles[0]!.data.education[0]!.endDate).toEqual({ year: 2026, month: 10 });
  } finally { await fixture.context.close(); }
});

test('取消正在加载的 OCR 立即终止 worker，迟到结果不能创建草稿', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-ocr-cancel-')), false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.locator('#resume-document-file').setInputFiles({ name: 'cancel.png', mimeType: 'image/png', buffer: await image(page) });
    await expect.poll(() => page.workers().filter((worker) => worker.url().includes('/ocr/')).length).toBe(1);
    await page.getByRole('button', { name: '取消并清空', exact: true }).click();
    await expect.poll(() => page.workers().filter((worker) => worker.url().includes('/ocr/')).length).toBe(0);
    expect((await getState(page)).editorDraft).toBeUndefined(); expect((await getState(page)).profiles).toHaveLength(0);
    expect(errors).toEqual([]);
  } finally { await fixture.context.close(); }
});

test('Word 中的意向、技能、证书、获奖和语言自动映射并可保存', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-additional-')), false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId));
    const fixturePath = path.resolve('tests/fixtures/documents/resume-additional.docx');
    await page.locator('#resume-document-file').setInputFiles(fixturePath);
    await page.locator('#btn-continue-resume').click({timeout:60000});
    await expect(page.getByLabel('意向岗位（逗号分隔）', { exact: true })).toHaveValue(/产品经理.*产品运营/);
    await expect(page.locator('#custom-fields-editor').getByLabel('问题名称', { exact: true })).toHaveValue('专业技能');
    await expect(page.locator('#custom-fields-editor').getByLabel('答案', { exact: true })).toHaveValue(/SQL.*Figma/);
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    const data = (await getState(page)).profiles[0]!.data;
    expect(data.preferences).toMatchObject({ targetRoles: ['产品经理', '产品运营'], preferredCities: ['杭州', '上海'], availabilityText: '随时到岗' });
    expect(data.certificates![0]).toMatchObject({ name: '软件设计师', obtainedAt: { year: 2024, month: 6 } });
    expect(data.awards![0]).toMatchObject({ name: '优秀毕业生', date: { year: 2021 } });
    expect(data.languages[0]).toMatchObject({ language: '英语', certificate: 'IELTS', score: '7.0' });
    expect(data.customFields[0]!.confirmedAt).toBeNull();
  } finally { await fixture.context.close(); }
});


test('旧解锁会话的迟到草稿写入在重新解锁后仍被拒绝', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-stale-draft-')));
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId));
    const before = await getState(page);
    await callBackground(page, 'LOCK_VAULT');
    await callBackground(page, 'UNLOCK_VAULT', { passphrase: TEST_PASSPHRASE });
    await expect(callBackground(page, 'SAVE_EDITOR_DRAFT', { sessionId: before.sessionId, id: 'old-session-draft', expectedDraftRevision: null, name: '不得复活', data: createProfileDraft(), profileId: null, baseVersionId: null })).rejects.toThrow(/VAULT_LOCKED/);
    expect((await getState(page)).editorDraft).toBeUndefined();
  } finally { await fixture.context.close(); }
});

test('切换本地保护保留最后输入的草稿，恢复后使用新会话继续保存', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-draft-mode-')), false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await page.locator('#btn-new-profile').click();
    await page.getByLabel('姓名', { exact: true }).fill('切换保护草稿');
    await page.locator('#tab-settings').click(); await page.locator('#local-protection-toggle').check();
    await page.locator('#protection-passphrase').fill(TEST_PASSPHRASE); await page.locator('#protection-passphrase-confirm').fill(TEST_PASSPHRASE); await page.locator('#btn-enable-protection').click();
    await expect(page.locator('#btn-lock-vault')).toBeVisible(); await page.locator('#tab-profiles').click(); await page.locator('#btn-resume-draft').click();
    await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('切换保护草稿');
    await page.getByLabel('邮箱', { exact: true }).fill('mode-draft@example.com');
    await expect(page.locator('#draft-save-status')).toContainText('已自动保存');
    const raw = await fixture.worker.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null))); expect(raw).not.toContain('mode-draft@example.com');
    await page.locator('#tab-settings').click(); await page.locator('#local-protection-toggle').uncheck();
    await expect(page.locator('#btn-lock-vault')).toBeHidden(); await page.locator('#tab-profiles').click(); await page.locator('#btn-resume-draft').click();
    await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('mode-draft@example.com');
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    expect((await getState(page)).editorDraft).toBeUndefined(); expect((await getState(page)).profiles).toHaveLength(1);
  } finally { await fixture.context.close(); }
});
