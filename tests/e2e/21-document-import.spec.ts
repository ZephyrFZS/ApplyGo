import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { ProfileFile } from '../../src/shared/types';
import { appUrl, callBackground, getState, launchExtension, ROOT, TEST_PASSPHRASE } from './helpers';
const file = (name: string) => path.join(ROOT, 'tests/fixtures/documents', name);
async function parse(page: Page, name: string, continueToEditor=true) {
  await page.locator('#resume-document-file').setInputFiles(file(name));
  if(continueToEditor&&['resume.docx','resume.pdf','resume-cjk.pdf','resume-layout.docx','resume-spaced.pdf'].includes(name))await page.locator('#btn-continue-resume').click();
}

test('选择 DOCX 后直接填写履历，允许修改、保存及放弃，不覆盖原档案', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-docx-')));
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await parse(page, 'resume.docx');
    await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('虚构文档用户');
    await expect(page.locator('.resume-import-summary')).toContainText('已自动填入');
    expect((await getState(page)).profiles).toHaveLength(0);
    await page.getByLabel('姓名', { exact: true }).fill('校正后的虚构用户');
    await expect(page.locator('#resume-source-reference')).toHaveValue(/项目名称：虚构导入工具/);
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    const state = await callBackground<{ profiles: ProfileFile[] }>(page, 'GET_STATE');
    expect(state.profiles).toHaveLength(1); const profile = state.profiles[0]!;
    expect(profile.data.personal.fullName).toBe('校正后的虚构用户');
    expect(profile.source).toMatchObject({ type: 'import', note: expect.stringContaining('DOCX：resume.docx') });
    expect(profile.data.education[0]).toMatchObject({ school: '虚构测试大学', startDate: { year: 2024, month: 9 }, endDate: { year: 2026, month: 10 } });
    expect(profile.data.education[0]!.endDate).not.toHaveProperty('day'); expect(profile.data.projects).toHaveLength(1);
    expect(profile.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt).not.toBeNull();
    expect(profile.data.fieldAuthorizations.filter((policy) => policy.sensitive || policy.fillPolicy === 'confirm').every((policy) => policy.confirmedAt === null)).toBe(true);
    await expect(page.locator('#resume-source-reference')).toHaveCount(0);
    await parse(page, 'resume.docx'); await expect(page.locator('#btn-discard-resume')).toBeVisible();
    await page.locator('#btn-discard-resume').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    await expect(page.locator('#resume-source-reference')).toHaveCount(0);
    expect((await getState(page)).profiles).toEqual(state.profiles);
  } finally { await fixture.context.close(); }
});

test('PDF 通过正式本地 worker 提取，文件及文本不上传，未确认不保存', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-pdf-')));
  try {
    const remote: string[] = []; const errors: string[] = [];
    fixture.context.on('request', (request) => { if (/^https?:/.test(request.url())) remote.push(request.url()); });
    const page = await fixture.context.newPage(); page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(appUrl(fixture.extensionId)); await parse(page, 'resume.pdf');
    await expect(page.locator('#resume-source-reference')).toHaveValue(/Name: Fictional PDF User/);
    expect((await getState(page)).profiles).toHaveLength(0);
    await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('Fictional PDF User');
    await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('pdf@example.com');
    expect(remote).toEqual([]); expect(errors).toEqual([]);
    const stored = await fixture.worker.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
    expect(stored).not.toContain('Fictional PDF User'); expect(stored).not.toContain('pdf@example.com');
  } finally { await fixture.context.close(); }
});

test('旧 DOC、空白扫描、加密及损坏文件明确提示，不破坏已有状态', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-doc-errors-')));
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId));
    const before = await getState(page);
    for (const [name, message] of [['legacy.doc', '旧版 DOC'], ['fake.docx', '扩展名'], ['oversized-xml.docx', '过大'], ['encrypted.docx', '加密 DOCX'], ['scan.pdf', 'OCR'], ['encrypted.pdf', '加密 PDF'], ['broken.pdf', 'PDF 结构']] as const) {
      await parse(page, name); await expect(page.locator('#resume-import-status'), name).toContainText(message);
      await expect(page.locator('#resume-source-reference')).toHaveCount(0);
      expect((await getState(page)).revision).toBe(before.revision); expect((await getState(page)).profiles).toHaveLength(0);
    }
    await page.locator('#resume-document-file').setInputFiles({ name: 'too-big.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
    await expect(page.locator('#resume-import-status')).toContainText('10 MiB');
  } finally { await fixture.context.close(); }
});

test('锁定取消尚未完成的文件读取，重新解锁后原文和候选不能复活', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-doc-lock-')));
  try {
    const errors: string[] = []; const page = await fixture.context.newPage(); page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(appUrl(fixture.extensionId));
    // Delay the browser File API to expose the real asynchronous lock boundary, without production flags.
    await page.evaluate(() => {
      const original = File.prototype.arrayBuffer;
      const holder = window as unknown as { __readEntered: boolean; __releaseRead: () => void };
      const gate = new Promise<void>((resolve) => { holder.__releaseRead = resolve; });
      File.prototype.arrayBuffer = async function () { holder.__readEntered = true; await gate; return original.call(this); };
    });
    await parse(page, 'resume.pdf',false);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __readEntered: boolean }).__readEntered)).toBe(true);
    await callBackground(page, 'LOCK_VAULT'); await expect(page.locator('#vault-passphrase')).toBeVisible();
    await page.evaluate(() => (window as unknown as { __releaseRead: () => void }).__releaseRead());
    await page.locator('#vault-passphrase').fill(TEST_PASSPHRASE); await page.locator('#btn-unlock-vault').click();
    await expect(page.locator('#btn-new-profile')).toBeVisible();
    await expect(page.locator('#resume-source-reference')).toHaveCount(0); await expect(page.locator('.resume-import-summary')).toHaveCount(0);
    expect((await getState(page)).profiles).toHaveLength(0); expect(errors).toEqual([]);
  } finally { await fixture.context.close(); }
});

test('中文 CID 字体 PDF 使用扩展内 CMap，教育候选不补日', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-cjk-pdf-')));
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await parse(page, 'resume-cjk.pdf');
    await expect(page.locator('#resume-source-reference')).toHaveValue(/姓名：虚构PDF用户/);
    await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('虚构PDF用户');
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    const profile = (await callBackground<{ profiles: ProfileFile[] }>(page, 'GET_STATE')).profiles[0]!;
    expect(profile.data.education[0]!.endDate).toEqual({ year: 2026, month: 10 });
    expect(profile.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt).not.toBeNull();
    expect(profile.data.fieldAuthorizations.filter((policy) => policy.sensitive || policy.fillPolicy === 'confirm').every((policy) => policy.confirmedAt === null)).toBe(true);
  } finally { await fixture.context.close(); }
});

test('无标签 Word 简历直接填入联系方式、教育、实习及项目，原文只留在草稿', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-layout-')));
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await parse(page, 'resume-layout.docx');
    await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('张三');
    await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('layout@example.com');
    await expect(page.getByLabel('学校', { exact: true })).toHaveValue('虚构大学');
    expect((await getState(page)).profiles).toHaveLength(0);
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    const profile = (await callBackground<{ profiles: ProfileFile[] }>(page, 'GET_STATE')).profiles[0]!;
    expect(profile.data.education[0]).toMatchObject({ degreeLevel: 'master', major: '计算机科学', endDate: { year: 2026, month: 10 } });
    expect(profile.data.internships[0]).toMatchObject({ company: '示例科技有限公司', title: '产品经理实习生', description: '• 完成用户访谈与需求整理。' });
    expect(profile.data.projects[0]).toMatchObject({ name: '简历导入工具', role: '产品经理' });
    expect(profile.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt).not.toBeNull();
    expect(profile.data.fieldAuthorizations.filter((policy) => policy.sensitive || policy.fillPolicy === 'confirm').every((policy) => policy.confirmedAt === null)).toBe(true);
    expect(JSON.stringify(profile)).not.toContain('原文');
    await expect(page.locator('#resume-source-reference')).toHaveCount(0);
  } finally { await fixture.context.close(); }
});

test('实际排版脱敏 PDF：空格标题与跨行岗位映射为两段教育、一段工作、一段实习和项目', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-spaced-pdf-')));
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId)); await parse(page, 'resume-spaced.pdf');
    await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('张三');
    await expect(page.getByLabel('手机号', { exact: true })).toHaveValue('+86 139 1234 5678');
    await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('layout-spaced@example.com');
    await expect(page.locator('.resume-import-summary')).toContainText('教育 2 条，工作 1 条，实习 1 条，项目 1 条');
    expect((await getState(page)).profiles).toHaveLength(0);
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    const data = (await callBackground<{ profiles: ProfileFile[] }>(page, 'GET_STATE')).profiles[0]!.data;
    expect(data.education).toHaveLength(2);
    expect(data.education[0]).toMatchObject({ school: '示例海外大学', major: '计算机科学与技术（信息技术）', endDate: { year: 2026, month: 10 } });
    expect(data.workExperiences![0]).toMatchObject({ company: '示例资讯', title: '产品经理（社区用户、关注增长与创作者方向）', endDate: { year: 2024, month: 8 } });
    expect(data.internships[0]).toMatchObject({ company: '示例网络股份有限公司', title: '产品助理（实习）' });
    expect(data.projects[0]!.name).toBe('ABC 样本核验看板');
    expect(data.projects[0]!.description).not.toContain('产品设计：');
    expect(data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt).not.toBeNull();
    expect(data.fieldAuthorizations.filter((policy) => policy.sensitive || policy.fillPolicy === 'confirm').every((policy) => policy.confirmedAt === null)).toBe(true);
  } finally { await fixture.context.close(); }
});
