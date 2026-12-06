import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { ZipWriter, Uint8ArrayWriter, TextReader } from '@zip.js/zip.js';
import { launchExtension, appUrl, getState } from './helpers';

test('待补记录和冲突证据刷新保留，可打开写入流程，正式保存不清除待补，移除后可结束草稿', async () => {
  test.setTimeout(120_000);
  const lines = [
    '姓名：虚构待补用户',
    '教育经历',
    '学校：待补学院',
    '学历：本科',
    '学历：硕士',
    '工作经历',
    '公司：示例雇主',
    '负责产品上线。',
    '业务背景',
    '服务客户示例科技有限公司',
    '建设客户后台。',
  ];
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  await zip.add('[Content_Types].xml', new TextReader('<Types/>'));
  await zip.add(
    'word/document.xml',
    new TextReader(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        lines.map((t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('') +
        '</w:body></w:document>',
    ),
  );
  const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-pending-import-')), false);
  try {
    const app = await f.context.newPage();
    await app.goto(appUrl(f.extensionId));
    await app.locator('#resume-document-file').setInputFiles({
      name: 'fictional-pending.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from(await zip.close()),
    });
    await expect(app.locator('#resume-partial-records')).toContainText('本科');
    await expect(app.locator('#resume-partial-records')).toContainText('硕士');
    await app.locator('#btn-continue-resume').click();
    await expect(app.locator('#draft-save-status')).toContainText('已自动保存');
    await app.reload();
    await expect(app.locator('#editor-pending-import')).toContainText('待补学院', { timeout: 20_000 });
    await expect(app.locator('#editor-pending-import')).toContainText('写入到教育经历');

    const before = await getState(app);
    expect(before.editorDrafts[0]!.importReview!.records).toHaveLength(1);
    expect(before.editorDrafts[0]!.data.education).toHaveLength(0);
    expect(before.editorDrafts[0]!.data.workExperiences).toHaveLength(1);
    expect(before.editorDrafts[0]!.data.workExperiences![0]!.description).toContain('建设客户后台');

    await app.locator('#btn-pending-adopt-0').click();
    await expect(app.locator('#editor-pending-import')).toContainText('步骤 1');
    await expect(app.locator('#pending-section-reassign')).toContainText('当前按「教育经历」处理');
    await expect(app.locator('#pending-conflict-degreeLevel')).toContainText('需你选定');
    await app.locator('#pending-conflict-degreeLevel input[value="硕士"]').check();
    await expect(app.locator('#pending-adopt-decision-lines')).toContainText('已选「硕士」');
    await expect(app.locator('#btn-pending-confirm-adopt')).toContainText('含学历');
    await app.locator('#btn-pending-confirm-adopt').click();
    await expect(app.locator('#editor-pending-import')).toContainText('已写入');
    await expect(app.locator('#editor-pending-import')).toContainText('撤销只收回本次写入');
    await app.locator('#btn-pending-undo-adopt').click();
    await expect(app.locator('#btn-pending-adopt-0')).toBeVisible();
    const afterUndo = await getState(app);
    expect(afterUndo.editorDrafts[0]!.data.education).toHaveLength(0);
    expect(afterUndo.editorDrafts[0]!.importReview!.records).toHaveLength(1);

    await app.locator('#btn-save-profile').click();
    await expect(app.locator('#view-profiles')).toBeVisible();
    const saved = await getState(app);
    expect(saved.profiles).toHaveLength(1);
    expect(saved.editorDrafts).toHaveLength(1);
    expect(saved.editorDrafts[0]!.profileId).toBe(saved.profiles[0]!.profileId);
    expect(saved.profiles[0]!.data.education).toHaveLength(0);
    expect(JSON.stringify(saved.profiles[0])).not.toContain('待补学院');

    await app.getByRole('button', { name: /继续编辑草稿 fictional-pending/ }).click();
    await expect(app.locator('#editor-pending-import')).toContainText('待补学院');
    app.once('dialog', (dialog) => dialog.accept());
    await app.getByRole('button', { name: '从列表移除（不写入）', exact: true }).click();
    await expect(app.locator('#editor-pending-import')).toHaveCount(0);
    await expect(app.locator('#draft-save-status')).toContainText('已自动保存');
    await app.reload();
    await expect(app.locator('#editor-pending-import')).toHaveCount(0);
    await app.locator('#btn-save-profile').click();
    await expect(app.locator('#view-profiles')).toBeVisible();
    const finished = await getState(app);
    expect(finished.editorDrafts).toHaveLength(0);
    expect(new Set(finished.profiles.map((profile) => profile.profileId)).size).toBe(1);
  } finally {
    await f.context.close();
  }
});
