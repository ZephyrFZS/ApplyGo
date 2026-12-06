import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { appUrl, callBackground, getState, launchExtension, DEMO_ORIGIN, ROOT, importDemoProfile, findDemoTab } from './helpers';
import { createProfileDraft } from '../../src/shared/profile-draft';
const launch = () => launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-batch-b-')),false);
test('多草稿分别命名、刷新恢复，保存一份保留另一份，原文不持久化', async()=>{
 const f=await launch(); try {
  const p=await f.context.newPage(); await p.goto(appUrl(f.extensionId)); await p.locator('#btn-new-profile').click(); await p.getByLabel('姓名',{exact:true}).fill('第一份草稿'); await expect(p.locator('#draft-save-status')).toContainText('已自动保存'); const a=(await getState(p)).editorDraft!.id;
  await p.locator('#tab-profiles').click(); await expect(p.locator('#btn-new-profile')).toBeEnabled(); await p.locator('#btn-new-profile').click(); await p.getByLabel('姓名',{exact:true}).fill('第二份草稿'); await expect(p.locator('#draft-save-status')).toContainText('已自动保存'); const b=(await getState(p)).editorDraft!.id; expect(a).not.toBe(b);
  await p.locator('#tab-profiles').click(); await p.locator(`[data-draft-id="${a}"] button`).first().click(); await expect(p.locator('#view-editor')).toBeVisible(); await expect(p.getByLabel('姓名',{exact:true})).toHaveValue('第一份草稿'); await p.reload(); await expect(p.getByLabel('姓名',{exact:true})).toHaveValue('第一份草稿');
  await p.locator('#btn-save-profile').click(); await expect(p.locator('#view-profiles')).toBeVisible(); const state=await getState(p); expect(state.editorDrafts.map(d=>d.id)).toEqual([b]); expect(state.profiles).toHaveLength(1);
 }finally{await f.context.close();}
});
test('草稿落盘失败时拒绝切换，当前输入保留，其他草稿不受影响',async()=>{
 const f=await launch();try{
  const p=await f.context.newPage();await p.goto(appUrl(f.extensionId));await p.locator('#btn-new-profile').click();await p.getByLabel('姓名',{exact:true}).fill('保留输入');await expect(p.locator('#draft-save-status')).toContainText('已自动保存');await p.locator('#tab-profiles').click();
  await p.evaluate(()=>{const original=chrome.runtime.sendMessage.bind(chrome.runtime);chrome.runtime.sendMessage=((message: {type:string})=>message.type==='SAVE_EDITOR_DRAFT'?Promise.resolve({ok:false,error:{code:'QUOTA_EXCEEDED',message:'模拟容量失败'}}):original(message)) as typeof chrome.runtime.sendMessage;});
  await p.locator('#btn-new-profile').click();await expect(p.locator('#toast-host')).toContainText('未切换');expect((await getState(p)).editorDrafts).toHaveLength(1);
  await p.locator('#tab-editor').click();await expect(p.getByLabel('姓名',{exact:true})).toHaveValue('保留输入');
 }finally{await f.context.close();}
});
test('有草稿时 DOCX 导入追加独立草稿，刷新告知原文不可恢复',async()=>{
 const f=await launch();try{
  const p=await f.context.newPage();await p.goto(appUrl(f.extensionId));await p.locator('#btn-new-profile').click();await p.getByLabel('姓名',{exact:true}).fill('原草稿');await expect(p.locator('#draft-save-status')).toContainText('已自动保存');const first=(await getState(p)).editorDraft!;
  await p.locator('#tab-profiles').click();await expect(p.locator('#view-profiles')).toBeVisible();await p.locator('#resume-document-file').setInputFiles(path.join(ROOT,'tests/fixtures/documents/resume.docx'));
    await p.locator('#btn-continue-resume').click({timeout:60000});
  await expect(p.locator('#resume-source-reference')).toBeAttached();await expect(p.locator('#draft-save-status')).toContainText('已自动保存');expect((await getState(p)).editorDrafts).toHaveLength(2);expect((await getState(p)).editorDrafts.find(d=>d.id===first.id)?.data).toEqual(first.data);
  await p.reload();await expect(p.locator('#view-editor')).toContainText('原文件与提取原文仅在导入会话中保留');await expect(p.locator('#resume-source-reference')).toHaveCount(0);
 }finally{await f.context.close();}
});
test('字段错误有内联描述、摘要定位和焦点；修复后可以保存',async()=>{
 const f=await launch();try{
  const p=await f.context.newPage();await p.goto(appUrl(f.extensionId));await p.locator('#btn-new-profile').click();await p.locator('#btn-save-profile').click();const name=p.getByLabel('姓名',{exact:true});await expect(name).toHaveAttribute('aria-invalid','true');await expect(name).toBeFocused();await expect(name).toHaveAttribute('aria-describedby',/field-error/);
  await name.fill('虚构验收');await p.getByRole('button',{name:'新增教育经历',exact:true}).click();await p.locator('#btn-save-profile').click();await expect(p.getByLabel('学校',{exact:true})).toBeFocused();await p.getByLabel('学校',{exact:true}).fill('虚构大学');
  await p.locator('#btn-save-profile').click();await expect(p.locator('#view-profiles')).toBeVisible();expect((await getState(p)).profiles).toHaveLength(1);
 }finally{await f.context.close();}
});
test('经历删除显示名称可撤销；日期各部分可被读屏定位，高级设置默认收起',async()=>{
 const f=await launch();try{
  const p=await f.context.newPage();await p.goto(appUrl(f.extensionId));await p.locator('#btn-new-profile').click();await p.getByRole('button',{name:'新增教育经历',exact:true}).click();await expect(p.getByLabel('学校',{exact:true})).toBeFocused();await p.getByLabel('学校',{exact:true}).fill('可恢复学校');await expect(p.getByLabel('入学时间年',{exact:true})).toBeVisible();await expect(p.locator('#advanced-fill-settings')).not.toHaveAttribute('open','');
  await p.locator('.record').filter({has:p.getByLabel('学校',{exact:true})}).getByRole('button',{name:'删除',exact:true}).click();await expect(p.locator('#toast-host')).toContainText('可恢复学校');await p.getByRole('button',{name:'撤销删除',exact:true}).click();await expect(p.getByLabel('学校',{exact:true})).toHaveValue('可恢复学校');await p.getByLabel('入学时间月',{exact:true}).fill('13');await p.locator('#btn-save-profile').click();await expect(p.getByLabel('入学时间月',{exact:true})).toHaveAttribute('aria-invalid','true');
 }finally{await f.context.close();}
});
test('插件切换履历显示版本，旧计划失效，未核对资料说明可见',async()=>{
 const f=await launch();try{
  const p=await f.context.newPage();await p.goto(appUrl(f.extensionId));const data=createProfileDraft();data.personal.fullName='虚构甲';const a=await callBackground<{profileVersionId:string}>(p,'CREATE_PROFILE',{name:'甲履历',data,expectedRevision:(await getState(p)).revision});data.personal.fullName='虚构乙';const b=await callBackground<{profileVersionId:string}>(p,'CREATE_PROFILE',{name:'乙履历',data,expectedRevision:(await getState(p)).revision,activate:false});
  const site=await f.context.newPage();await site.goto(`${DEMO_ORIGIN}/basic.html`);const tab=await p.evaluate(async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0]!.id!);const scan=await callBackground<{runId:string}>(p,'PREPARE_RUN',{targetTabId:tab,profileVersionId:a.profileVersionId,mode:'scan',applicationId:null});
  const popup=await f.context.newPage();await popup.goto(`chrome-extension://${f.extensionId}/popup.html`);await expect(popup.locator('#popup-profile-select')).toHaveValue(a.profileVersionId);await expect(popup.locator('#popup-profile-select')).toContainText('甲履历 · V1');await popup.locator('#popup-profile-select').selectOption(b.profileVersionId);await expect(popup.locator('#popup-profile-select')).toHaveValue(b.profileVersionId);await expect(popup.locator('#summary')).toBeEmpty();await expect(popup.locator('#popup-profile-hint')).toContainText('核对');const old=await callBackground<{descriptors:unknown[];report:{fields:Array<{authorizationReason?:string}>}}>(p,'GET_RUN',{runId:scan.runId});expect(old.descriptors).toEqual([]);expect(old.report.fields.some(field=>field.authorizationReason==='UNCONFIRMED')).toBe(true);await expect(callBackground(p,'RETRY_FIELD',{runId:scan.runId,fieldId:'field-1',source:{section:'personal',field:'fullName'},remember:false,overwriteExisting:false})).rejects.toThrow(/RUN_NOT_FOUND/);
 }finally{await f.context.close();}
});

test('关闭再打开插件可重连真实任务，停止可用，结束后保留未提交提示',async()=>{
 const f=await launch();try{
  const p=await f.context.newPage();await p.goto(appUrl(f.extensionId));await importDemoProfile(p);const state=await getState(p);
  const site=await f.context.newPage();await site.goto(`${DEMO_ORIGIN}/basic.html`);const tab=await findDemoTab(p,'basic.html');
  await f.worker.evaluate(()=>{const original=chrome.tabs.sendMessage.bind(chrome.tabs);let delayed=false;chrome.tabs.sendMessage=((id:number,message:{type:string},options:unknown)=>{if(message.type==='EXECUTE_PLAN'&&!delayed){delayed=true;return new Promise((resolve,reject)=>{(globalThis as unknown as {waiting:boolean}).waiting=true;(globalThis as unknown as {release:()=>void}).release=()=>{original(id,message,options as chrome.tabs.MessageSendOptions).then(resolve,reject);};});}return original(id,message,options as chrome.tabs.MessageSendOptions);}) as typeof chrome.tabs.sendMessage;});
  const work=callBackground(p,'PREPARE_RUN',{targetTabId:tab.tabId,profileVersionId:state.activeProfileVersionId,mode:'fill',applicationId:null});void work.catch(()=>undefined);
  await expect.poll(()=>f.worker.evaluate(()=>Boolean((globalThis as unknown as {waiting?:boolean}).waiting))).toBe(true);
  const popup=await f.context.newPage();await popup.goto(`chrome-extension://${f.extensionId}/popup.html`);await expect(popup.locator('#status-line')).toContainText('正在填写');await expect(popup.locator('#btn-stop')).toBeEnabled();await expect(popup.locator('#popup-profile-select')).toBeDisabled();await popup.close();
  const reopened=await f.context.newPage();await reopened.goto(`chrome-extension://${f.extensionId}/popup.html`);await expect(reopened.locator('#btn-stop')).toBeEnabled();await expect(reopened.locator('#summary')).toContainText('本轮使用');
  await f.worker.evaluate(()=>(globalThis as unknown as {release:()=>void}).release());await work;await expect(reopened.locator('#status-line')).toContainText('尚未提交网站申请');await expect(reopened.locator('#popup-profile-select')).toBeEnabled();await expect(site.locator('#fullname')).toHaveValue('林示例');
 }finally{await f.context.close();}
});

test('未完成格式可保留为独立草稿并切换，正式保存仍阻止无效输入',async()=>{
 const f=await launch();try{
  const p=await f.context.newPage();await p.goto(appUrl(f.extensionId));await p.locator('#btn-new-profile').click();await p.getByLabel('姓名',{exact:true}).fill('未完成格式验收');await p.getByLabel('邮箱',{exact:true}).fill('unfinished@');await expect(p.locator('#draft-save-status')).toContainText('已自动保存');const id=(await getState(p)).editorDraft!.id;
  await p.locator('#tab-profiles').click();await expect(p.locator('#view-profiles')).toBeVisible();await p.locator('#btn-new-profile').click();await expect(p.getByLabel('姓名',{exact:true})).toHaveValue('');await expect(p.locator('#draft-save-status')).toContainText('已自动保存');expect((await getState(p)).editorDrafts).toHaveLength(2);
  await p.locator('#tab-profiles').click();await expect(p.locator('#view-profiles')).toBeVisible();await p.locator(`[data-draft-id="${id}"] button`).first().click();await expect(p.locator('#view-editor')).toBeVisible();await expect(p.getByLabel('邮箱',{exact:true})).toHaveValue('unfinished@');await p.locator('#btn-save-profile').click();await expect(p.getByLabel('邮箱',{exact:true})).toHaveAttribute('aria-invalid','true');expect((await getState(p)).profiles).toHaveLength(0);await expect(p.getByLabel('邮箱',{exact:true})).toHaveValue('unfinished@');
 }finally{await f.context.close();}
});
