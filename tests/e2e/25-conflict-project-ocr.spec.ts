import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { appUrl, getState, launchExtension } from './helpers';
async function readyDraft(page: Page, name: string) {
  await page.locator('#btn-new-profile').click(); await page.getByLabel('姓名', { exact: true }).fill(name);
  await expect(page.locator('#draft-save-status')).toContainText('已自动保存');
}

test('另一页面删除草稿后，本页可明确放弃并重新新建', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-conflict-discard-')), false);
  try {
    const a = await fixture.context.newPage(); await a.goto(appUrl(fixture.extensionId)); await readyDraft(a, '甲页草稿');
    const b = await fixture.context.newPage(); await b.goto(appUrl(fixture.extensionId)); await b.locator('#btn-delete-saved-draft').click(); await expect(b.locator('#saved-draft-banner')).toHaveCount(0);
    await a.getByLabel('姓名', { exact: true }).fill('甲页后续输入'); await expect(a.locator('#draft-conflict-panel')).toBeVisible();
    await a.locator('#draft-recover-discard').click(); await expect(a.locator('#view-profiles')).toBeVisible();
    await expect(a.locator('#btn-new-profile')).toBeEnabled(); expect((await getState(a)).editorDraft).toBeUndefined();
    await readyDraft(a, '新建成功'); expect((await getState(a)).editorDraft!.data.personal.fullName).toBe('新建成功');
  } finally { await fixture.context.close(); }
});

test('另一页面删除后，可显式保留本页为新草稿，不复活旧 ID', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-conflict-copy-')), false);
  try {
    const a = await fixture.context.newPage(); await a.goto(appUrl(fixture.extensionId)); await readyDraft(a, '甲页原草稿'); const oldId = (await getState(a)).editorDraft!.id;
    const b = await fixture.context.newPage(); await b.goto(appUrl(fixture.extensionId)); await b.locator('#btn-delete-saved-draft').click(); await expect(b.locator('#saved-draft-banner')).toHaveCount(0);
    await a.getByLabel('姓名', { exact: true }).fill('甲页要保留的输入'); await expect(a.locator('#draft-conflict-panel')).toBeVisible();
    await a.locator('#draft-recover-copy').click(); await expect(a.locator('#draft-save-status')).toContainText('已自动保存');
    const state = await getState(a); expect(state.editorDraft!.id).not.toBe(oldId); expect(state.editorDraft!.data.personal.fullName).toBe('甲页要保留的输入');
    await a.reload(); await expect(a.getByLabel('姓名', { exact: true })).toHaveValue('甲页要保留的输入');
    await a.locator('#btn-save-profile').click(); await expect(a.locator('#view-profiles')).toBeVisible(); expect((await getState(a)).profiles).toHaveLength(1);
  } finally { await fixture.context.close(); }
});

test('另一草稿占用时，本页可另存独立档案，另一草稿完整保留', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-conflict-other-')), false);
  try {
    const a = await fixture.context.newPage(); await a.goto(appUrl(fixture.extensionId)); await readyDraft(a, '甲页原草稿');
    const b = await fixture.context.newPage(); await b.goto(appUrl(fixture.extensionId)); await b.locator('#btn-delete-saved-draft').click(); await expect(b.locator('#saved-draft-banner')).toHaveCount(0); await readyDraft(b, '乙页草稿'); const held = (await getState(b)).editorDraft;
    await a.getByLabel('姓名', { exact: true }).fill('甲页要独立保留'); await expect(a.locator('#draft-conflict-panel')).toBeVisible();
    await a.locator('#draft-recover-copy').click(); await expect(a.locator('#draft-save-status')).toContainText('已自动保存'); expect((await getState(a)).editorDrafts).toHaveLength(2);
    await a.locator('#btn-save-profile').click(); await expect(a.locator('#view-profiles')).toBeVisible();
    const state = await getState(a); expect(state.editorDraft).toEqual(held); expect(state.profiles[0]!.data.personal.fullName).toBe('甲页要独立保留');
  } finally { await fixture.context.close(); }
});

test('版本冲突可放弃本页并加载服务器最新草稿', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-conflict-load-')), false);
  try {
    const a = await fixture.context.newPage(); await a.goto(appUrl(fixture.extensionId)); await readyDraft(a, '旧草稿');
    const b = await fixture.context.newPage(); await b.goto(appUrl(fixture.extensionId)); await b.locator('#btn-resume-draft').click(); await b.getByLabel('姓名', { exact: true }).fill('服务器新草稿'); await expect(b.locator('#draft-save-status')).toContainText('已自动保存');
    await a.getByLabel('姓名', { exact: true }).fill('旧页冲突修改'); await expect(a.locator('#draft-conflict-panel')).toBeVisible();
    await a.locator('#draft-recover-load').click(); await expect(a.getByLabel('姓名', { exact: true })).toHaveValue('服务器新草稿'); await expect(a.locator('#draft-conflict-panel')).toHaveCount(0);
  } finally { await fixture.context.close(); }
});

function footerPdf(jpeg: Buffer): Buffer {
  const content = Buffer.from('q 700 0 0 900 0 50 cm /Im0 Do Q\nBT /F1 12 Tf 30 20 Td (Scanned document exported by office scanner) Tj ET');
  const objects = [Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'), Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'), Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 700 950] /Resources << /Font << /F1 6 0 R >> /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'), Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 1400 /Height 1800 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, Buffer.from('\nendstream')]), Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from('\nendstream')]), Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')];
  const chunks = [Buffer.from('%PDF-1.7\n')]; const offsets: number[] = [];
  for (const [i, obj] of objects.entries()) { offsets.push(Buffer.concat(chunks).length); chunks.push(Buffer.from(`${i+1} 0 obj\n`), obj, Buffer.from('\nendobj\n')); }
  const xref = Buffer.concat(chunks).length; chunks.push(Buffer.from(`xref\n0 7\n0000000000 65535 f \n${offsets.map((n) => String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)); return Buffer.concat(chunks);
}

test('扫描正文带可提取文字页脚时自动 OCR，不再只导入页脚', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-footer-ocr-')), false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await page.locator('#btn-new-profile').waitFor();
    const jpeg = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1400; c.height = 1800; const x = c.getContext('2d')!; x.fillStyle='white';x.fillRect(0,0,1400,1800);x.fillStyle='black';x.font='42px Arial'; ['Name: Fictional User','Email: review@example.com','Education','School: Review University','Degree: Master','Start date: 2024-09','End date: 2026-10'].forEach((t,i)=>x.fillText(t,80,120+i*125));return Array.from(Uint8Array.from(atob(c.toDataURL('image/jpeg').split(',')[1]!),v=>v.charCodeAt(0))); }));
    await page.locator('#resume-document-file').setInputFiles({ name:'footer-scan.pdf', mimeType:'application/pdf', buffer:footerPdf(jpeg) });
    await page.locator('#btn-continue-resume').click({timeout:60000});
    await expect(page.getByLabel('姓名',{exact:true})).toHaveValue('Fictional User',{timeout:60000}); await expect(page.getByLabel('学校',{exact:true})).toHaveValue('Review University'); await expect(page.locator('.resume-import-summary')).toContainText('OCR');
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible(); expect((await getState(page)).profiles[0]!.data.education[0]!.endDate).toEqual({year:2026,month:10});
  } finally { await fixture.context.close(); }
});
