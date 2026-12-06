import {test,expect,chromium} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {launchExtension,appUrl,getState,callBackground} from './helpers';
import {createProfileDraft} from '../../src/shared/profile-draft';
const pass='fictional-ux-backup-pass';
async function seed(app:import('@playwright/test').Page){
 const state=await getState(app);const data=createProfileDraft();data.personal.fullName='虚构交互用户';
 await callBackground(app,'SAVE_EDITOR_DRAFT',{id:'ux-draft',sessionId:state.sessionId,name:'虚构交互草稿',data,profileId:null,baseVersionId:null,expectedDraftRevision:null});
 return data;
}
test('草稿删除的首页与编辑器入口都可取消，取消不丢内容',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(os.tmpdir(),'applygo-ux-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await seed(app);await app.reload();
  await app.locator('#btn-delete-saved-draft').click();await expect(app.locator('#action-dialog')).toContainText('无法从履历回收站恢复');
  await expect(app.locator('#dialog-cancel')).toBeFocused();await app.keyboard.press('Escape');
  expect((await getState(app)).editorDrafts).toHaveLength(1);
  await app.locator('#btn-resume-draft').click();await expect(app.locator('#draft-save-status')).toContainText('已自动保存');
  await app.locator('#btn-discard-draft').click();await app.locator('#dialog-cancel').click();
  expect((await getState(app)).editorDrafts[0]!.data.personal.fullName).toBe('虚构交互用户');
  await app.locator('#btn-discard-draft').click();await app.locator('#dialog-confirm').click();
  await expect(app.locator('#view-profiles')).toBeVisible();expect((await getState(app)).editorDrafts).toHaveLength(0);
 }finally{await f.context.close();}
});
test('特殊题干原样进入问卷，默认未关联不扩大到全部申请',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(os.tmpdir(),'applygo-ux-seed-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await seed(app);
  const label='持股比例（%）与%20、A+B&C/补充';
  await app.goto(appUrl(f.extensionId,`editor/ux-draft?seedCustomLabel=${encodeURIComponent(label)}&focus=custom-fields`));
  await expect(app.locator('[data-path="customFields.0.label"]')).toHaveValue(label);
  await expect(app.locator('#draft-save-status')).toContainText('已自动保存');
  const field=(await getState(app)).editorDrafts[0]!.data.customFields[0]!;
  expect(field.label).toBe(label);expect(field.scope).toEqual({kind:'unbound'});
  await expect(app.locator('#btn-save-profile')).toContainText('设为当前履历');
 }finally{await f.context.close();}
});
test('不同草稿内容默认另存、显示真实数量，备份按钮明确范围',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(os.tmpdir(),'applygo-ux-merge-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));const data=await seed(app);
  const pack=await callBackground(app,'EXPORT_DRAFTS_PACKAGE',{passphrase:pass,confirmation:pass});
  const current=(await getState(app)).editorDrafts[0]!;data.personal.fullName='本机后来修改';
  await callBackground(app,'SAVE_EDITOR_DRAFT',{id:current.id,sessionId:(await getState(app)).sessionId,name:current.name,data,profileId:null,baseVersionId:null,expectedDraftRevision:current.revision});
  await app.goto(appUrl(f.extensionId,'backup'));
  await expect(app.locator('#btn-export-backup')).toHaveText('备份资料');await app.locator('#backup-include-drafts').check();
  await expect(app.locator('#btn-export-backup')).toHaveText('备份资料与草稿');
  await app.locator('#drafts-package-file').setInputFiles({name:'fictional-pack.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(pack))});
  await app.locator('#drafts-package-restore-passphrase').fill(pass);await app.locator('#btn-check-drafts-package').click();
  await expect(app.locator('#drafts-merge-strategy')).toHaveValue('save-as-new');
  await expect(app.locator('#btn-import-drafts-package')).toContainText('1份另存副本');
  await app.locator('#btn-import-drafts-package').click();await app.locator('#dialog-confirm').click();
  await expect(app.locator('#drafts-package-card')).toContainText('另存1份');
  const drafts=(await getState(app)).editorDrafts;
  expect(drafts).toHaveLength(2);expect(drafts.find(d=>d.id==='ux-draft')!.data.personal.fullName).toBe('本机后来修改');
  expect(drafts.find(d=>d.id!=='ux-draft')!.data.personal.fullName).toBe('虚构交互用户');
 }finally{await f.context.close();}
});
test('兼容备份能由实际0.16.81旧包恢复，限定答案保持仅手动',async()=>{
 test.skip(!process.env.APPLYGO_UX_ROLLBACK,'需要已校验的0.16.81归档路径');
 const f=await launchExtension(mkdtempSync(path.join(os.tmpdir(),'applygo-ux-backup-')),false);
 let old:import('@playwright/test').BrowserContext|undefined;
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));const data=await seed(app);
  data.customFields=[{id:'scoped1',label:'A单位题',aliases:[],type:'text',value:'虚构A答案',fillPolicy:'auto',confirmedAt:null,applicableDomains:[],sensitive:false,decisionField:false,scope:{kind:'application',key:'a'.repeat(64),label:'A单位'}}];
  await callBackground(app,'CREATE_PROFILE',{name:'虚构兼容测试',data,activate:true,expectedRevision:(await getState(app)).revision});
  const complete=await callBackground(app,'EXPORT_BACKUP',{passphrase:pass,confirmation:pass,includeDrafts:true});
  const compatible=await callBackground(app,'EXPORT_BACKUP',{passphrase:pass,confirmation:pass,includeDrafts:true,legacyQuestions:true});
  expect((await getState(app)).profiles[0]!.data.customFields[0]!.scope).toBeDefined();
  const archive=path.resolve(process.env.APPLYGO_UX_ROLLBACK!,'extension');
  old=await chromium.launchPersistentContext(mkdtempSync(path.join(os.tmpdir(),'applygo-ux-old-')),{channel:'chromium',args:[`--disable-extensions-except=${archive}`,`--load-extension=${archive}`,'--no-first-run']});
  const worker=old.serviceWorkers()[0]??await old.waitForEvent('serviceworker');const id=new URL(worker.url()).host;
  const page=await old.newPage();await page.goto(appUrl(id));
  await expect(callBackground(page,'PREVIEW_BACKUP',{file:complete,passphrase:pass})).rejects.toThrow();
  const preview=await callBackground<{previewId:string;revision:number}>(page,'PREVIEW_BACKUP',{file:compatible,passphrase:pass});
  await callBackground(page,'RESTORE_BACKUP',{previewId:preview.previewId,expectedRevision:preview.revision});
  const answer=(await getState(page)).profiles[0]!.data.customFields[0]!;
  expect(answer.scope).toBeUndefined();expect(answer.fillPolicy).toBe('manual');expect(answer.value).toBe('虚构A答案');
 }finally{await old?.close();await f.context.close();}
});

test('保存失败时保留编辑页面，可在新页继续其他任务',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(os.tmpdir(),'applygo-ux-failed-save-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await seed(app);
  await app.goto(appUrl(f.extensionId,'editor/ux-draft'));await expect(app.locator('#draft-save-status')).toContainText('已自动保存');
  await app.evaluate(()=>{
    const original=chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage=((message: {type:string})=>message.type==='SAVE_EDITOR_DRAFT'?Promise.resolve({ok:false,error:{code:'TEST_STORAGE',message:'隔离测试存储失败'}}):original(message)) as typeof chrome.runtime.sendMessage;
  });
  await app.locator('[data-path="personal.fullName"]').fill('虚构未保存修改');
  await app.locator('#tab-profiles').click();await expect(app.locator('#draft-save-recovery')).toBeVisible();
  await expect(app.locator('#view-editor')).toBeVisible();await expect(app.locator('[data-path="personal.fullName"]')).toHaveValue('虚构未保存修改');
  const opened=f.context.waitForEvent('page');await app.getByRole('link',{name:'在新页打开我的履历'}).click();
  await (await opened).waitForLoadState();await expect(app.locator('[data-path="personal.fullName"]')).toHaveValue('虚构未保存修改');
 }finally{await f.context.close();}
});

test('从实际扫描结果补题后重扫，限定答案不能在另一申请自动或手动重试使用',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(os.tmpdir(),'applygo-ux-scope-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
  const data=createProfileDraft();data.personal.fullName='虚构范围用户';
  const profile=await callBackground<{profileVersionId:string}>(app,'CREATE_PROFILE',{name:'虚构范围履历',data,activate:true,expectedRevision:(await getState(app)).revision});
  const a=await f.context.newPage();await a.goto('http://127.0.0.1:4173/custom-fields.html');
  const form='<form><label for="ux-question">仅A测试题</label><input id="ux-question" type="text"></form>';
  await a.evaluate(html=>{document.body.innerHTML=html;},form);
  const tabs=await callBackground<Array<{tabId:number;url:string}>>(app,'LIST_TARGET_TABS');
  const tabA=tabs.find(t=>t.url.endsWith('/custom-fields.html'))!;
  const run=await callBackground<{runId:string}>(app,'PREPARE_RUN',{targetTabId:tabA.tabId,profileVersionId:profile.profileVersionId,mode:'scan',applicationId:null});
  await app.goto(appUrl(f.extensionId,`review/${run.runId}`));
  await app.getByRole('button',{name:'添加为问卷题目',exact:true}).click();
  await expect(app.locator('[data-path="customFields.0.label"]')).toHaveValue('仅A测试题');
  await expect(app.locator('.custom-field-editor')).toContainText('仅本页申请');
  await app.locator('[data-path="customFields.0.value"]').fill('仅A的虚构答案');
  await app.locator('[data-path="customFields.0.fillPolicy"]').selectOption('auto');
  await app.locator('#btn-save-profile').click();await expect(app.locator('#view-review')).toBeVisible();
  await expect(app.locator('#view-review')).toContainText('可自动填写');
  const sourceProfile=(await getState(app)).profiles.at(-1)!;const answer=sourceProfile.data.customFields[0]!;
  expect(answer.scope?.kind).toBe('application');
  const b=await f.context.newPage();await b.goto('http://127.0.0.1:4173/basic.html');await b.evaluate(html=>{document.body.innerHTML=html;},form);
  const nextTabs=await callBackground<Array<{tabId:number;url:string}>>(app,'LIST_TARGET_TABS');const tabB=nextTabs.find(t=>t.url.endsWith('/basic.html'))!;
  const next=await callBackground<{runId:string;planned:number}>(app,'PREPARE_RUN',{targetTabId:tabB.tabId,profileVersionId:sourceProfile.profileVersionId,mode:'scan',applicationId:null});
  expect(next.planned).toBe(0);
  const snapshot=await callBackground<{report:{fields:Array<{fieldId:string;label:string}>}}>(app,'GET_RUN',{runId:next.runId});
  const target=snapshot.report.fields.find(field=>field.label==='仅A测试题')!;
  const retry=await callBackground<{verified:boolean;outcome:{reasonCode:string}}>(app,'RETRY_FIELD',{runId:next.runId,fieldId:target.fieldId,source:{section:'customFields',recordId:answer.id,field:'value'},remember:false,overwriteExisting:false});
  expect(retry.verified).toBe(false);await expect(b.locator('#ux-question')).toHaveValue('');
  // Same normalized route, same live document, different query must not inherit the original scope.
  await a.evaluate(()=>history.pushState({},'', '/custom-fields.html?tenant=another'));
  const changed=await callBackground<{runId:string;planned:number}>(app,'PREPARE_RUN',{targetTabId:tabA.tabId,profileVersionId:sourceProfile.profileVersionId,mode:'scan',applicationId:null});
  expect(changed.planned).toBe(0);
  await app.goto(appUrl(f.extensionId,`review/${changed.runId}`));
  await app.getByRole('button',{name:'添加为问卷题目',exact:true}).click();
  await expect(app.locator('.custom-field-editor')).toHaveCount(2);
  await expect(app.locator('#draft-save-status')).toContainText('已自动保存');
  const answers=(await getState(app)).editorDrafts[0]!.data.customFields;
  expect(answers[0]!.value).toBe('仅A的虚构答案');expect(answers[1]!.value).toBeNull();
  expect(answers[1]!.scope).not.toEqual(answers[0]!.scope);
 }finally{await f.context.close();}
});
