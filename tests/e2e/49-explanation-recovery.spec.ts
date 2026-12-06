import {test,expect} from '@playwright/test';import {mkdtempSync,readFileSync} from 'node:fs';import path from 'node:path';import {tmpdir} from 'node:os';
import {launchExtension,appUrl,importDemoProfile,DEMO_ORIGIN,findDemoTab,runFill,getState,callBackground} from './helpers';
import type {RunSnapshot} from '../../src/background/coordinator';
test('细因贯穿计划到结果并保留，扫描范围明确，取消/保存/关页失败均可恢复且不自动写入',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-batch-a-')),false);
 try{
 const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);
 const site=await f.context.newPage();const html=readFileSync('demo/edge-cases.html','utf8').replace('id="applicant-name"','maxlength="1" id="applicant-name"').replace('</main>','<section><h2>基础信息</h2><label for="readonly-mail">邮箱</label><input id="readonly-mail" readonly value="private@example.test"><label for="disabled-phone">手机号</label><input id="disabled-phone" disabled></section><section><h2>获奖经历</h2><button type="button">添加</button></section><iframe title="内嵌" srcdoc="<input>"></iframe></main>');
 await site.route('**/batch-a.html',r=>r.fulfill({contentType:'text/html',body:html}));await site.goto(DEMO_ORIGIN+'/batch-a.html');const tab=await findDemoTab(app,'batch-a.html');const before=await getState(app);const first=await runFill(app,tab.tabId,before.activeProfileVersionId!,'scan');
 let snapshot=await callBackground<RunSnapshot>(app,'GET_RUN',{runId:first.run.runId});expect(snapshot.report.fields.find(f=>f.label==='姓名')?.detail).toMatchObject({code:'text_length',length:3,limit:1});expect(snapshot.report.fields.find(f=>f.label==='毕业时间')?.detail).toMatchObject({code:'date_precision',required:'day',available:'month'});expect(snapshot.report.fields.find(f=>f.label==='邮箱')?.detail?.code).toBe('readonly');expect(snapshot.report.fields.find(f=>f.label==='手机号')?.detail?.code).toBe('disabled');expect(snapshot.coverageNotices).toContainEqual({code:'embedded_form'});expect(snapshot.coverageNotices).toContainEqual({code:'unexpanded_section',section:'awards'});
 await app.goto(appUrl(f.extensionId,'review/'+first.run.runId));await expect(app.locator('#review-coverage')).toContainText('未扫描其中内容');await expect(app.locator('#review-coverage')).toContainText('尚未展开');
 const row=(label:string)=>app.locator('.field-row').filter({has:app.locator('.field-label',{hasText:new RegExp('^'+label+'$')})});await expect(row('邮箱')).toContainText('只读');await expect(row('姓名')).toContainText('上限1');await expect(row('毕业时间')).toContainText('只有年月');
 await row('姓名').getByRole('button',{name:'调整这段内容'}).click();await app.getByLabel('姓名',{exact:true}).fill('临时草稿');await app.locator('#btn-return-review').click();expect((await getState(app)).profiles).toHaveLength(before.profiles.length);expect((await getState(app)).editorDrafts[0]?.data.personal?.fullName).toBe('临时草稿');
 await app.locator('#btn-rescan-review').click();await expect(app.locator('#rescan-required')).toHaveCount(0);await row('姓名').getByRole('button',{name:'调整这段内容'}).click();await expect(app.getByLabel('姓名',{exact:true})).toHaveValue('临时草稿');await app.getByLabel('姓名',{exact:true}).fill('甲');await app.locator('#btn-save-profile').click();await expect(app.locator('#view-review')).toBeVisible();await expect(app.locator('#review-phase')).toContainText('尚未填写');await expect(site.locator('#applicant-name')).toHaveValue('');expect((await getState(app)).profiles.at(-1)?.data.personal.fullName).toBe('甲');
 await row('毕业时间').getByRole('button',{name:'补充完整日期'}).click();await site.close();await app.locator('#btn-save-profile').click();await expect(app.locator('#rescan-required')).toBeVisible();expect((await getState(app)).profiles.at(-1)?.data.personal.fullName).toBe('甲');await app.locator('#btn-rescan-review').click();await expect(app.locator('#review-rescan-error')).toContainText('已保存的履历仍会保留');
 // Reports persist safe detail; private page values never enter reports.
 const stored=await getState(app);expect(JSON.stringify(stored.recentRuns)).toContain('date_precision');expect(JSON.stringify(stored.recentRuns)).not.toContain('private@example.test');
 }finally{await f.context.close()}
});

test('字段节点被替换后定位拒绝，不能谎报高亮到另一个字段',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-locate-a-')),false);try{
 const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/basic.html');const tab=await findDemoTab(app,'basic.html');const run=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'scan');const field=run.snapshot.report.fields.find(f=>f.label==='姓名')!;await site.evaluate(()=>{const el=document.querySelector('#fullname')!;el.replaceWith(el.cloneNode(true));});await expect(callBackground(app,'LOCATE_FIELD',{runId:run.run.runId,fieldId:field.fieldId})).rejects.toThrow(/STALE_PAGE/);
 }finally{await f.context.close()}
});


test('达到字段上限时提示扫描不完整，不能把截断当成整页已覆盖',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-scan-limit-a-')),false);try{
 const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);const site=await f.context.newPage();await site.route('**/many-a.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><section><h2>基本信息</h2>'+Array.from({length:301},(_,i)=>`<label for="f${i}">未知问题${i}</label><input id="f${i}">`).join('')+'</section>'}));await site.goto(DEMO_ORIGIN+'/many-a.html');const tab=await findDemoTab(app,'many-a.html');const run=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'scan');const snap=await callBackground<RunSnapshot>(app,'GET_RUN',{runId:run.run.runId});expect(snap.coverageNotices).toContainEqual({code:'scan_limit'});expect(snap.descriptors).toHaveLength(300);await app.goto(appUrl(f.extensionId,'review/'+run.run.runId));await expect(app.locator('#review-coverage')).toContainText('结果不包含全部字段');
 }finally{await f.context.close()}
});

test('实际写入后的网页校验细因被保存，原始网页提示不进入报告',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-verify-detail-a-')),false);try{
 const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/basic.html');await site.locator('#demo-async-invalid').check();const tab=await findDemoTab(app,'basic.html');const run=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'fill');const snap=await callBackground<RunSnapshot>(app,'GET_RUN',{runId:run.run.runId});const email=snap.report.fields.find(f=>f.label==='邮箱')!;expect(email).toMatchObject({outcome:'failed',reasonCode:'VALIDATION_FAILED',stage:'verify',detail:{code:'page_validation',stage:'verify'}});expect(JSON.stringify(snap.report)).not.toContain('这个邮箱域名未通过异步校验');await app.goto(appUrl(f.extensionId,'review/'+run.run.runId));await expect(app.locator(`[data-field-id="${email.fieldId}"]`)).toContainText('网页显示了校验提示');
 }finally{await f.context.close()}
});
