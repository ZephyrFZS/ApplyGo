import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test,expect} from '@playwright/test';
import {launchExtension,appUrl,importDemoProfile,getState,callBackground,DEMO_ORIGIN,findDemoTab,runFill} from './helpers';

test('独立复制不激活，切换预览可取消；跟进日期往返可清除',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-p1-')),false);
 try {
 const page=await f.context.newPage();await page.goto(appUrl(f.extensionId));await importDemoProfile(page);
 const original=(await getState(page)).activeProfileVersionId;
 await page.locator('#active-profile-card').getByRole('button',{name:'复制为新履历',exact:true}).click();
 await page.getByLabel('新履历名称').fill('虚构增长方向');await page.locator('#dialog-cancel').click();expect((await getState(page)).editorDrafts).toHaveLength(0);
 await page.locator('#active-profile-card').getByRole('button',{name:'复制为新履历',exact:true}).click();await page.getByLabel('新履历名称').fill('虚构增长方向');await page.locator('#dialog-confirm').click();
 await expect(page.locator('#view-editor')).toBeVisible();await expect(page.locator('#save-profile-use')).not.toBeChecked();await page.locator('#btn-save-profile').click();await expect(page.locator('#view-profiles')).toBeVisible();
 expect((await getState(page)).activeProfileVersionId).toBe(original);
 await page.locator('#active-profile-card').getByRole('button',{name:'切换履历',exact:true}).click();await page.locator('#action-dialog').getByRole('button',{name:'虚构增长方向',exact:true}).click();
 await expect(page.locator('#action-dialog')).toContainText('不改已有网页');await page.locator('#dialog-cancel').click();expect((await getState(page)).activeProfileVersionId).toBe(original);
 await page.getByRole('button',{name:'设为当前填写履历',exact:true}).click();await page.locator('#dialog-confirm').click();await expect.poll(async()=>(await getState(page)).activeProfileVersionId).not.toBe(original);
 await page.locator('#tab-applications').click();await page.locator('#app-company').fill('虚构公司');await page.locator('#app-role').fill('产品经理');await page.locator('#app-follow-up').fill('2000-01-01');await page.locator('#btn-save-application').click();
 await expect.poll(async()=>(await getState(page)).applications.length).toBe(1);
 const state=await getState(page);const app=state.applications[0]!;expect(app.followUpDate).toBe('2000-01-01');
 await page.locator('#tab-profiles').click();await expect(page.locator('#home-follow-up')).toHaveCount(0);
 await callBackground(page,'CONFIRM_SUBMITTED',{recordId:app.id,successSeen:true,appliedAt:new Date().toISOString(),expectedRevision:(await getState(page)).revision});await page.reload();await expect(page.locator('#home-follow-up')).toContainText('虚构公司');
 await page.screenshot({path:'outputs/workbench-p1-implemented.png',fullPage:true});
 await page.locator('#home-follow-up button').click();await page.locator('#app-follow-up').fill('');await page.locator('#btn-save-application').click();await page.locator('#tab-profiles').click();await expect(page.locator('#home-follow-up')).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 } finally {await f.context.close()}
});

test('重复扫描归并，停止续办跨刷新保留且历史仍可访问',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-home-runs-')),false);
 try {const page=await f.context.newPage();await page.goto(appUrl(f.extensionId));await importDemoProfile(page);
 const demo=await f.context.newPage();await demo.goto(DEMO_ORIGIN+'/basic.html');const tab=await findDemoTab(page,'basic.html');const profile=(await getState(page)).activeProfileVersionId!;
 // 使用个人简历路径（无岗位query），同页两轮应归并。
 await demo.evaluate(()=>history.replaceState(null,'','/resume/edit'));
 const first=await runFill(page,tab.tabId,profile,'scan');await runFill(page,tab.tabId,profile,'scan');await page.reload();
 await expect(page.locator('#home-unfinished .record')).toHaveCount(1);
 await page.locator('#home-unfinished').getByRole('button',{name:'不再继续这次填写'}).click();await page.locator('#dialog-confirm').click();await expect(page.locator('#home-unfinished')).toHaveCount(0);await page.reload();await expect(page.locator('#home-unfinished')).toHaveCount(0);
 await expect(page.getByText('历史填写结果',{exact:true})).toBeVisible();expect((await getState(page)).recentRuns.length).toBeGreaterThanOrEqual(1);
 } finally {await f.context.close()}
});
