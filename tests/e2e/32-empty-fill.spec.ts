import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, launchExtension, runFill } from './helpers';

test('空计划不启动0/0；解释待核对；本人核对保存后真实填写姓名',async()=>{
 const fixture=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-empty-fill-')));
 try{
  const app=await fixture.context.newPage();await app.goto(appUrl(fixture.extensionId));
  const data=createProfileDraft();data.personal.fullName='虚构验收姓名';await callBackground(app,'IMPORT_PROFILE',{file:{kind:'applygo-profile',schemaVersion:2,profileId:'unreviewed-test',profileVersionId:'unreviewed-test-v1',name:'待核对虚构资料',createdAt:new Date().toISOString(),source:{type:'manual',status:'user-reviewed',note:null},data},reviewedSources:[],expectedRevision:(await getState(app)).revision,onConflict:'reject'});
  const page=await fixture.context.newPage();await page.route('**/empty-fill-fixture.html',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8"><title>空计划合成样本</title><section><h2>基本信息</h2><label for="name">姓名</label><input id="name"></section>'}));await page.goto(`${DEMO_ORIGIN}/empty-fill-fixture.html`);
  const tab=await findDemoTab(app,'empty-fill-fixture.html');const first=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'fill');
  expect(first.run.planned).toBe(0);expect(first.run.phase).toBe('completed');expect(first.snapshot.report.fields[0]?.reasonCode).toBe('REQUIRES_USER_ACTION');await expect(page.locator('#name')).toHaveValue('');await expect(page.locator('#applygo-toast')).toHaveCount(0);
  await app.goto(appUrl(fixture.extensionId,`review/${first.run.runId}`));await expect(app.locator('#empty-fill-reason')).toContainText('1 项资料待核对');
  await app.getByRole('button',{name:'查看并核对',exact:true}).click();await app.locator('#editor-review-options > details > summary').first().click();await app.locator('#review-standard-facts').check();await app.locator('#btn-save-profile').click();await expect(app.locator('#view-review')).toBeVisible();
  const current=(await getState(app)).activeProfileVersionId!;const next=await runFill(app,tab.tabId,current,'fill');expect(next.run.planned).toBe(1);expect(next.snapshot.summary.filled).toBe(1);await expect(page.locator('#name')).toHaveValue('虚构验收姓名');
  // A page without controls must explain zero discovery separately.
  await page.route('**/empty-fill-fixture.html',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8"><title>尚无表单</title><p>没有表单</p>'}));await page.reload();
  const empty=await runFill(app,tab.tabId,current,'fill');expect(empty.run.scan.fieldCount).toBe(0);expect(empty.run.phase).toBe('completed');await app.goto(appUrl(fixture.extensionId,`review/${empty.run.runId}`));await expect(app.locator('#empty-fill-reason')).toContainText('未识别到可填写字段');await expect(page.locator('#applygo-toast')).toHaveCount(0);
 }finally{await fixture.context.close();}
});
