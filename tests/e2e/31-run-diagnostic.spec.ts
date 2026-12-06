import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProfileDraft } from '../../src/shared/profile-draft';
import type { RunSnapshot } from '../../src/background/coordinator';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, launchExtension, runFill } from './helpers';

// Synthetic structure reproduces a mixed language section; it is not a Tencent DOM capture.
const html=`<!doctype html><html><head><meta charset="utf-8"><title>诊断合成样本</title></head><body>
<section><h2>语言能力</h2><div><label for="foreign">外语考试/等级</label><input id="foreign"></div><div><label for="programming">开发语言</label><textarea id="programming"></textarea></div></section>
<section><div>意向信息</div><label for="role">意向岗位</label><textarea id="role"></textarea></section>
<section><h2>基本信息</h2><label for="email">邮箱</label><input id="email" disabled value="private@example.test"></section>
</body></html>`;

test('真实扫描链路区分编程与外语，诊断可预览及去标签导出，重启后不伪造证据', async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'applygo-diagnostic-'));
 let fixture=await launchExtension(dir);
 let closed=false;
 try{
  const app=await fixture.context.newPage();await app.goto(appUrl(fixture.extensionId));
  const data=createProfileDraft();data.personal.fullName='虚构诊断用户';data.preferences.developmentLanguages=['TypeScript','Python'];data.preferences.targetRoles=['产品经理'];
  await callBackground(app,'IMPORT_PROFILE',{file:{kind:'applygo-profile',schemaVersion:2,profileId:'unreviewed-test',profileVersionId:'unreviewed-test-v1',name:'诊断虚构资料',createdAt:new Date().toISOString(),source:{type:'manual',status:'user-reviewed',note:null},data},reviewedSources:[],expectedRevision:(await getState(app)).revision,onConflict:'reject'});
  const page=await fixture.context.newPage();await page.route('**/diagnostic-fixture.html',route=>route.fulfill({contentType:'text/html',body:html}));await page.goto(`${DEMO_ORIGIN}/diagnostic-fixture.html`);
  const tab=await findDemoTab(app,'diagnostic-fixture.html');const {run}=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'scan');
  const snapshot=await callBackground<RunSnapshot>(app,'GET_RUN',{runId:run.runId});
  expect(snapshot.descriptors.map(field=>field.label)).toContain('开发语言');
  const programming=snapshot.descriptors.find(field=>field.label==='开发语言')!;
  expect(programming.section).toBe('preferences');expect(programming.recordInstanceId).toBeNull();expect(programming.evidence?.sectionSource).toBe('field-label');
  expect(programming.matchEvidence).toMatchObject({kind:'matched',source:{section:'preferences',field:'developmentLanguages'}});
  expect(snapshot.descriptors.find(field=>field.label==='外语考试/等级')?.section).toBe('languages');
  expect(snapshot.descriptors.find(field=>field.label==='意向岗位')?.section).toBe('preferences');
  expect(snapshot.report.fields.find(field=>field.label==='开发语言')?.authorizationReason).toBe('UNCONFIRMED');
  await expect(page.locator('#programming')).toHaveValue('');await expect(page.locator('#email')).toHaveValue('private@example.test');
  await app.goto(appUrl(fixture.extensionId,`review/${run.runId}`));
  await app.locator('.review-tools > summary').click();await app.locator('#btn-run-diagnostic').click();const preview=app.locator('#diagnostic-preview');await expect(preview).toHaveValue(/"labelSource": "label-for"/);
  await expect(preview).not.toHaveValue(/private@example.test|虚构诊断用户|TypeScript|Python/);
  await app.locator('#diagnostic-include-labels').uncheck();await expect(preview).not.toHaveValue(/开发语言|外语考试|意向信息/);
  const [download]=await Promise.all([app.waitForEvent('download'),app.locator('#dialog-confirm').click()]);const exported=JSON.parse(await readFile((await download.path())!,'utf8'));
  expect(exported.kind).toBe('applygo-run-diagnostic');expect(exported.adapter.id).toBe('generic');expect(exported.fields).toHaveLength(snapshot.report.fields.length);expect(exported.scan.truncated).toBe(false);
  expect(exported.fields.find((field:{fieldId:string})=>field.fieldId===programming.fieldId).nextStep).toBe('review-profile-fact');
  await expect(app.locator('#action-dialog')).toHaveCount(0);
  await fixture.context.close();closed=true;
  fixture=await launchExtension(dir);closed=false;const restored=await fixture.context.newPage();await restored.goto(appUrl(fixture.extensionId,`review/${run.runId}`));
  await restored.locator('.review-tools > summary').click();await restored.locator('#btn-run-diagnostic').click();const history=JSON.parse(await restored.locator('#diagnostic-preview').inputValue());
  expect(history.evidenceAvailable).toBe(false);expect(history.needsRescan).toBe(true);expect(history.scan).toBeNull();expect(history.fields.every((field:{matching:unknown})=>field.matching===null)).toBe(true);
 }finally{if(!closed)await fixture.context.close();}
});
