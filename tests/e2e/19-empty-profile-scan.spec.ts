import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, launchExtension, runFill } from './helpers';

test('仅姓名档案扫描经历表单：缺失资料不误报歧义，扫描不写入或新增', async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-empty-scan-')));
  try {
    const app = await fixture.context.newPage(); await app.goto(appUrl(fixture.extensionId));
    const data = createProfileDraft(); data.personal.fullName = '空档案虚构扫描用户';
    await callBackground(app, 'CREATE_PROFILE', { name: '仅姓名未核对', data, expectedRevision: (await getState(app)).revision });
    const page = await fixture.context.newPage(); await page.goto(`${DEMO_ORIGIN}/experience.html`);
    const before = await page.locator('input,textarea,select').count();
    const tab = await findDemoTab(app, 'experience.html');
    const { run, snapshot } = await runFill(app, tab.tabId, (await getState(app)).activeProfileVersionId!, 'scan');
    expect(run.planned).toBe(0);
    expect(snapshot.report.fields.some((field) => field.reasonCode === 'AMBIGUOUS_RECORD')).toBe(false);
    expect(snapshot.report.fields.some((field) => field.reasonCode === 'SOURCE_MISSING')).toBe(true);
    expect(snapshot.notes.join(' ')).toContain('档案中补充并核对');
    expect(snapshot.notes.join(' ')).not.toContain('请手动指定');
    expect(await page.locator('input,textarea,select').count()).toBe(before);
    await expect(page.locator('#project-name-2')).toHaveCount(0);
    const values = await page.locator('input[type="text"],textarea').evaluateAll((nodes) => nodes.map((node) => (node as HTMLInputElement).value));
    expect(values.every((value) => value === '')).toBe(true);
    await app.goto(appUrl(fixture.extensionId, `review/${run.runId}`));
    await expect(app.locator('#view-review')).toContainText('档案中补充并核对');
    await expect(app.locator('#view-review')).not.toContainText('无法确定这一组网页字段对应哪一条经历');
  } finally { await fixture.context.close(); }
});
