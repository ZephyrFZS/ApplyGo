import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {test,expect} from '@playwright/test';import type {RunSnapshot} from '../../src/background/coordinator';
import {launchExtension,appUrl,importDemoProfile,getState,DEMO_ORIGIN,findDemoTab,runFill,callBackground,waitForRun} from './helpers';

test('扫描计数完整，保留/略过可撤销，比较预览不写入且规则仅验证后保存',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-result-v3-')),false);
 try{const app=await f.context.newPage();await app.setViewportSize({width:1360,height:900});await app.goto(appUrl(f.extensionId));await importDemoProfile(app);
 const page=await f.context.newPage();await page.route('**/result-v3.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><section><h2>基本信息</h2><label for="name">姓名</label><input id="name" value="网页原姓名"><label for="email">邮箱</label><input id="email"><label for="unknown">独特的未知问题</label><input id="unknown"></section>'}));await page.goto(DEMO_ORIGIN+'/result-v3.html');
 const tab=await findDemoTab(app,'result-v3.html');const state=await getState(app);let scan=await runFill(app,tab.tabId,state.activeProfileVersionId!,'scan');
 await app.goto(appUrl(f.extensionId,'review/'+scan.run.runId));const name=app.locator('.field-row').filter({has:app.locator('.field-label',{hasText:/^姓名$/})});const unknown=app.locator('.field-row').filter({has:app.locator('.field-label',{hasText:'独特的未知问题'})});
 await expect(app.getByRole('button',{name:'需处理 3',exact:true})).toBeVisible();await expect(app.getByRole('button',{name:'全部 3',exact:true})).toBeVisible();await expect(app.locator('#review-phase')).toContainText('尚未填写');await expect(app.locator('.review-context')).toContainText('本轮履历');expect(await app.evaluate(()=>scrollY)).toBe(0);
 await expect(callBackground(app,'SET_FIELD_REVIEW_DECISION',{runId:scan.run.runId,fieldId:scan.snapshot.report.fields.find(f=>f.outcome==='ready')!.fieldId,decision:'skip'})).rejects.toThrow(/NOT_TODO/);
 const next=await callBackground<{runId:string}>(app,'FILL_FROM_RUN',{runId:scan.run.runId});await waitForRun(app,next.runId);scan.run.runId=next.runId;await app.goto(appUrl(f.extensionId,'review/'+next.runId));
 await name.getByRole('button',{name:'确认保留网页内容',exact:true}).click();await app.locator('#dialog-confirm').click();await expect(app.getByRole('button',{name:'已处理 2',exact:true})).toBeVisible();await app.getByRole('button',{name:'已处理 2',exact:true}).click();await expect(name).toContainText('你已确认');await expect(page.locator('#name')).toHaveValue('网页原姓名');
 await name.getByRole('button',{name:'移回待办'}).click();await app.getByRole('button',{name:'需处理 2',exact:true}).click();
 await unknown.locator('.field-secondary > summary').click();await unknown.getByRole('button',{name:'本次不填',exact:true}).click();await app.locator('#dialog-confirm').click();await app.reload();await expect(app.getByRole('button',{name:'已处理 2',exact:true})).toBeVisible();
 const snap=await callBackground<RunSnapshot>(app,'GET_RUN',{runId:scan.run.runId});expect(snap.report.fields.find(f=>f.label==='独特的未知问题')?.outcome).toBe('pending');expect(snap.report.fields.find(f=>f.label==='独特的未知问题')?.reviewDecision).toBe('skip');
 await name.locator('.mapping-panel > summary').click();await name.locator('.remember-box').check();await name.getByRole('button',{name:'比较网页与履历内容'}).click();await expect(page.locator('#name')).toHaveValue('网页原姓名');
 const disclosure=name.locator('.confirmation-preview details');await disclosure.locator('summary').click();await expect(disclosure).toContainText('网页原姓名');await expect(disclosure).toContainText('林示例');
 expect((await getState(app)).mappings).toHaveLength(0);await name.getByRole('button',{name:'确认替换网页内容'}).click();await expect(page.locator('#name')).toHaveValue('林示例');await expect.poll(async()=>(await getState(app)).mappings.length).toBe(1);
 await app.getByRole('button',{name:'已处理 3',exact:true}).click();await expect(name).toContainText('已核验');await app.screenshot({path:'outputs/results-v3-implemented.png',fullPage:true});
 await app.setViewportSize({width:390,height:844});expect(await app.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }finally{await f.context.close()}
});

test('执行结束不误报整页填完，经历卡去重且取消预览可恢复，诊断与记录均降级',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-results-layout-')),false);
 try{const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);const page=await f.context.newPage();await page.goto(DEMO_ORIGIN+'/edge-cases.html');const tab=await findDemoTab(app,'edge-cases.html');const run=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'fill');await app.goto(appUrl(f.extensionId,'review/'+run.run.runId));
 await expect(app.locator('#review-phase')).toContainText('仍有待处理');await expect(app.locator('#view-review')).not.toContainText('本页已填完');expect(await app.locator('.review-tools').getAttribute('open')).toBeNull();
 await expect(app.locator('.record-binding')).toHaveCount(1);await expect(app.locator('.field-row').filter({has:app.locator('.field-label',{hasText:/^项目名称$/})})).toHaveCount(0);
 const binding=app.locator('.record-binding');await binding.locator('select').selectOption({index:1});await binding.getByRole('button',{name:/预览这/}).click();await app.locator('#dialog-cancel').click();await expect(binding.getByRole('button',{name:/预览这/})).toBeEnabled();
 expect(await app.locator('.review-tools').getAttribute('open')).toBeNull();expect(await app.locator('.application-secondary').getAttribute('open')).toBeNull();
 const date=app.locator('.field-row').filter({has:app.locator('.field-label',{hasText:'毕业时间'})});await expect(date.getByRole('button',{name:'补充完整日期'})).toBeVisible();
 await app.evaluate(()=>scrollTo(0,0));await app.screenshot({path:'outputs/results-v3-todos.png',fullPage:true});
 await binding.getByRole('button',{name:/预览这/}).click();await app.locator('#dialog-confirm').click();await expect.poll(async()=>{const report=await callBackground<RunSnapshot>(app,'GET_RUN',{runId:run.run.runId});return report.report.fields.filter(f=>f.reasonCode==='AMBIGUOUS_RECORD').length;}).toBe(0);await expect(page.locator('#proj-b-role')).toHaveValue('独立开发');
 }finally{await f.context.close()}
});
