import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { appUrl, getState, launchExtension } from './helpers';

test('Word 学历全称、职责和现在日期正确导入，自动草稿与正式保存保留结果', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-parser-fixes-')), false);
  try {
    const page = await fixture.context.newPage(); await page.goto(appUrl(fixture.extensionId));
    await page.locator('#resume-document-file').setInputFiles('tests/fixtures/documents/resume-parser-fixes.docx');
    await page.locator('#btn-continue-resume').click({timeout:60000});
    await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('解析验收用户');
    await expect(page.locator('#draft-save-status')).toContainText('已自动保存');
    const draft = (await getState(page)).editorDraft!;
    expect(draft.data.education).toHaveLength(2);
    expect(draft.data.education.map((item) => item.degreeLevel)).toEqual(['master', 'master']);
    expect(draft.data.projects[0]).toMatchObject({ name: '校园服务平台', role: null, endDate: { present: true }, description: '负责开发用户登录与权限模块\n实现单点登录并覆盖三类用户' });
    await page.reload(); await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('解析验收用户');
    await page.locator('#btn-save-profile').click(); await expect(page.locator('#view-profiles')).toBeVisible();
    const state = await getState(page); expect(state.editorDraft).toBeUndefined();
    expect(state.profiles[0]!.data.education).toEqual(draft.data.education);
    expect(state.profiles[0]!.data.projects).toEqual(draft.data.projects);
    expect(state.profiles[0]!.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt).not.toBeNull();
    expect(state.profiles[0]!.data.fieldAuthorizations.filter((policy) => policy.sensitive || policy.fillPolicy === 'confirm').every((policy) => policy.confirmedAt === null)).toBe(true);
  } finally { await fixture.context.close(); }
});
