import { profileFileImportSchema } from '../../src/shared/schemas';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { ProfileFile } from '../../src/shared/types';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, importDemoProfile, launchExtension, PROFILE_FIXTURE, runFill } from './helpers';

test('切换当前档案后，旧报告的字段选择器仍显示本轮使用的档案版本', async () => {
  const { context, extensionId } = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-profile-context-')));
  try {
    const app = await context.newPage();
    await app.goto(appUrl(extensionId));
    await importDemoProfile(app);
    const original = (await getState(app)).activeProfileVersionId!;
    const page = await context.newPage();
    await page.goto(`${DEMO_ORIGIN}/basic.html`);
    const tab = await findDemoTab(app, 'basic.html');
    const { run } = await runFill(app, tab.tabId, original, 'scan');
    const profile = profileFileImportSchema.parse(JSON.parse(readFileSync(PROFILE_FIXTURE, 'utf8'))) as ProfileFile;
    profile.data.education[0]!.school = '新版本学校（虚构）';
    const state = await getState(app);
    await callBackground(app, 'SAVE_PROFILE', { profileId: profile.profileId, name: '新版本（虚构）', data: profile.data, expectedRevision: state.revision });
    expect((await getState(app)).activeProfileVersionId).not.toBe(original);
    await app.goto(appUrl(extensionId, `review/${run.runId}`));
    await expect(app.locator('.source-select').first()).toBeVisible();
    const choices = await app.locator('.source-select').first().locator('option').allTextContents();
    expect(choices.some((text) => text.includes('示例理工大学'))).toBe(true);
    expect(choices.some((text) => text.includes('新版本学校'))).toBe(false);
  } finally { await context.close(); }
});
