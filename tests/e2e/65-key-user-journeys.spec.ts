import {test,expect,type Page} from '@playwright/test';
import {mkdtempSync,mkdirSync,readFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ZipWriter,Uint8ArrayWriter,TextReader} from '@zip.js/zip.js';
import {launchExtension,appUrl,getState,callBackground} from './helpers';
import {createProfileDraft} from '../../src/shared/profile-draft';
import {createFullCoverageProfiles} from '../../fixtures/full-coverage';
const evidence=path.resolve('docs/applygo/evidence/journeys-0.16.82');
const pass='fictional-journey-backup-pass';
async function shot(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:path.join(evidence,`${name}.png`)});}
async function draft(app:Page,data:ReturnType<typeof createProfileDraft>,extra:Record<string,unknown>={}){
 const state=await getState(app);
 await callBackground(app,'SAVE_EDITOR_DRAFT',{id:'journey-draft',name:'虚构流程草稿',data,sessionId:state.sessionId,profileId:null,baseVersionId:null,expectedDraftRevision:null,...extra});
}
async function docx(lines:string[]){
 const zip=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});await zip.add('[Content_Types].xml',new TextReader('<Types/>'));
 await zip.add('word/document.xml',new TextReader('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+lines.map(text=>`<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`).join('')+'</w:body></w:document>'));
 return {name:'fictional-journey.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:Buffer.from(await zip.close())};
}
test('导入→修改→离开→恢复→正式保存，不提前改变填写来源',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(os.tmpdir(),'applygo-journey-import-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
  expect(await app.evaluate(()=>chrome.runtime.getManifest().version)).toBe('0.16.82');
  await app.locator('#resume-document-file').setInputFiles(await docx(['姓名：虚构流程用户','邮箱：journey@example.test','教育经历','示例流程大学  本科  软件工程  2020-09 - 2024-06','工作经历','示例流程公司  产品经理  2024-07 - 2025-08','负责虚构产品需求分析。']));
  await app.locator('#btn-continue-resume').click();await expect(app.locator('#view-editor')).toBeVisible();
  await expect(app.locator('[data-path="personal.fullName"]')).toHaveValue('虚构流程用户');
  await app.locator('[data-path="personal.currentCity"] .region-province').selectOption('浙江');await app.locator('[data-path="personal.currentCity"] .region-city').selectOption('杭州市');await expect(app.locator('#draft-save-status')).toContainText('已自动保存');
  expect((await getState(app)).profiles).toHaveLength(0);
  await app.locator('#tab-profiles').click();await expect(app.locator('#btn-resume-draft')).toBeVisible();
  await app.reload();await app.locator('#btn-resume-draft').click();await expect(app.locator('[data-path="personal.currentCity"] .region-city')).toHaveValue('杭州市');
  await expect(app.locator('#btn-save-profile')).toContainText('设为当前履历');await app.locator('#btn-save-profile').click();
  await expect(app.locator('#active-profile-card')).toContainText('当前用于填写');
  const state=await getState(app);expect(state.profiles).toHaveLength(1);expect(state.activeProfileVersionId).toBe(state.profiles[0]!.profileVersionId);
  expect(state.profiles[0]!.data.personal.currentCity).toBe('浙江杭州市');await shot(app,'01-import-save');
 }finally{await f.context.close();}
});
test('待补写入→手改→部分撤销，只收回安全字段，刷新后保留双方结果',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(os.tmpdir(),'applygo-journey-undo-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
  const data=createProfileDraft();data.personal.fullName='虚构撤销用户';
  data.education=[{...createFullCoverageProfiles().baseline!.data.education[0]!,id:'edu-journey',school:'原学校（虚构）',major:null,description:null}];
  await draft(app,data,{importReview:{records:[{section:'education',label:'虚构补充',fields:{专业:'软件工程',描述:'虚构待补描述'},sourceBlockIds:['journey-1'],issues:['待补资料'],sourceText:'专业：软件工程\n描述：虚构待补描述'}],unresolvedBlocks:[]}});
  await app.goto(appUrl(f.extensionId,'editor/journey-draft'));
  await app.locator('#btn-pending-adopt-0').click();await app.locator('input[name="pending-adopt-target"][value="edu-journey"]').check();
  await app.locator('#btn-pending-confirm-adopt').click();await expect(app.locator('[data-path="education.0.major"]')).toHaveValue('软件工程');
  await app.locator('[data-path="education.0.major"]').fill('用户后来改的专业');
  await app.locator('[data-path="education.0.school"]').fill('用户后来改的学校');
  await app.locator('#btn-pending-undo-adopt').click();await expect(app.locator('#dialog-confirm')).toHaveText('撤回1项，保留1项修改');
  await shot(app,'02-partial-undo-preview');await app.locator('#dialog-confirm').click();
  await expect(app.locator('[data-path="education.0.major"]')).toHaveValue('用户后来改的专业');
  await expect(app.locator('[data-path="education.0.school"]')).toHaveValue('用户后来改的学校');
  await expect(app.locator('[data-path="education.0.description"] textarea')).toHaveValue('');
  await expect(app.locator('#draft-save-status')).toContainText('已自动保存');await app.reload();
  const saved=(await getState(app)).editorDrafts[0]!;expect(saved.data.education[0]!.major).toBe('用户后来改的专业');
  expect(saved.importReview!.records[0]!.fields.描述).toBe('虚构待补描述');expect(saved.importReview!.records[0]!.fields).not.toHaveProperty('专业');
 }finally{await f.context.close();}
});
test('补题复用既有草稿→返回不保存正式版→再保存重扫→单次确认才写入',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(os.tmpdir(),'applygo-journey-question-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
  const data=createProfileDraft();data.personal.fullName='虚构补题用户';data.personal.currentCity='原城市';
  const created=await callBackground<{profileVersionId:string}>(app,'CREATE_PROFILE',{name:'虚构补题履历',data,activate:true,expectedRevision:(await getState(app)).revision});
  const profile=(await getState(app)).profiles[0]!;const edited=structuredClone(profile.data);edited.personal.currentCity='草稿新增城市';
  await draft(app,edited,{profileId:profile.profileId,baseVersionId:profile.profileVersionId,sourceVersionId:profile.profileVersionId});
  const form=await f.context.newPage();await form.goto('http://127.0.0.1:4173/custom-fields.html');
  await form.evaluate(()=>{document.body.innerHTML='<form><label for="journey-question">持股比例（%）补充</label><input id="journey-question" type="text"></form>';});
  const tab=(await callBackground<Array<{tabId:number;url:string}>>(app,'LIST_TARGET_TABS')).find(tab=>tab.url.endsWith('/custom-fields.html'))!;
  const run=await callBackground<{runId:string}>(app,'PREPARE_RUN',{targetTabId:tab.tabId,profileVersionId:created.profileVersionId,mode:'scan',applicationId:null});
  await app.goto(appUrl(f.extensionId,`review/${run.runId}`));await app.getByRole('button',{name:'添加为问卷题目',exact:true}).click();
  await expect(app.locator('#action-dialog')).toContainText('已有未完成草稿');await app.locator('#dialog-confirm').click();
  await expect(app.locator('[data-path="personal.currentCity"] .region-city')).toHaveValue('草稿新增城市');
  // Hold the save acknowledgement to prove return cannot finish before persistence.
  await app.evaluate(()=>{
    let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
    (window as unknown as {releaseJourneySave:()=>void}).releaseJourneySave=release;
    const original=chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage=((message:{type:string})=>message.type==='SAVE_EDITOR_DRAFT'?gate.then(()=>original(message)):original(message)) as typeof chrome.runtime.sendMessage;
  });
  await app.locator('[data-path="customFields.0.value"]').fill('仅供隔离测试的答案');
  await expect(app.locator('[data-path="customFields.0.value"]')).toHaveValue('仅供隔离测试的答案');
  const editorUrl=app.url();await app.locator('#btn-return-review').click();
  await expect(app.locator('#view-editor')).toBeVisible();expect(app.url()).toContain('#editor/');
  await app.evaluate(()=>(window as unknown as {releaseJourneySave:()=>void}).releaseJourneySave());
  await app.waitForURL(/#review\//);await expect(app.locator('#view-review')).toBeVisible();
  await expect(app.locator('#view-review')).toContainText('重新扫描');
  let state=await getState(app);expect(state.profiles).toHaveLength(1);expect(state.profiles[0]!.data.personal.currentCity).toBe('原城市');
  expect(state.editorDrafts[0]!.data.customFields[0]!.value).toBe('仅供隔离测试的答案');await expect(form.locator('#journey-question')).toHaveValue('');
  await app.goto(editorUrl);await app.locator('[data-fact-review="custom"]').check();await app.locator('#btn-save-profile').click();
  await expect(app.locator('#view-review')).toBeVisible();await expect(app.locator('[data-action="confirm-once"]')).toBeVisible();
  await expect(form.locator('#journey-question')).toHaveValue('');
  await app.locator('[data-action="confirm-once"]').click();await expect(app.locator('.confirmation-preview')).toContainText('仅确认这一次填写');
  await shot(app,'03-question-confirmation');await app.getByRole('button',{name:'确认并填写此项',exact:true}).click();
  await expect(form.locator('#journey-question')).toHaveValue('仅供隔离测试的答案');
  state=await getState(app);expect(state.profiles).toHaveLength(2);expect(state.profiles[1]!.data.personal.currentCity).toBe('草稿新增城市');
 }finally{await f.context.close();}
});
test('页面导出草稿包与含草稿整库备份→另一隔离浏览器恢复，错误口令不改资料',async()=>{
 const a=await launchExtension(mkdtempSync(path.join(os.tmpdir(),'applygo-journey-export-')),false);
 const b=await launchExtension(mkdtempSync(path.join(os.tmpdir(),'applygo-journey-restore-')),false);
 try{
  const app=await a.context.newPage();await app.goto(appUrl(a.extensionId));
  const data=createProfileDraft();data.personal.fullName='虚构换机用户';
  await callBackground(app,'CREATE_PROFILE',{name:'虚构正式履历',data,activate:true,expectedRevision:(await getState(app)).revision});
  const dataDraft=structuredClone(data);dataDraft.personal.currentCity='草稿中的城市';await draft(app,dataDraft);
  await app.reload();await app.locator('#btn-home-export-drafts').click();
  await expect(app.locator('#drafts-package-passphrase')).toBeFocused();
  await app.locator('#drafts-package-passphrase').fill(pass);await app.locator('#drafts-package-passphrase-confirm').fill(pass);
  const draftDownload=app.waitForEvent('download');await app.locator('#btn-export-drafts-package').click();const packPath=(await (await draftDownload).path())!;
  expect(readFileSync(packPath,'utf8')).not.toContain('草稿中的城市');
  await app.locator('#backup-include-drafts').check();await app.locator('#backup-passphrase').fill(pass);await app.locator('#backup-passphrase-confirm').fill(pass);
  const backupDownload=app.waitForEvent('download');await app.locator('#btn-export-backup').click();const backupPath=(await (await backupDownload).path())!;
  const restore=await b.context.newPage();await restore.goto(appUrl(b.extensionId,'backup'));
  await restore.locator('#drafts-package-file').setInputFiles(packPath);await restore.locator('#drafts-package-restore-passphrase').fill('wrong-fictional-pass');await restore.locator('#btn-check-drafts-package').click();
  await expect(restore.locator('#drafts-package-preview .error')).toBeVisible();expect((await getState(restore)).editorDrafts).toHaveLength(0);
  await restore.locator('#drafts-package-restore-passphrase').fill(pass);await restore.locator('#btn-check-drafts-package').click();
  await expect(restore.locator('#btn-import-drafts-package')).toBeEnabled();await restore.locator('#btn-import-drafts-package').click();await restore.locator('#dialog-confirm').click();
  await expect(restore.locator('#drafts-package-card')).toContainText('新增1份');
  expect((await getState(restore)).profiles).toHaveLength(0);expect((await getState(restore)).editorDrafts[0]!.data.personal.currentCity).toBe('草稿中的城市');
  await restore.locator('#backup-file').setInputFiles(backupPath);await restore.locator('#restore-backup-passphrase').fill(pass);await restore.locator('#btn-check-backup').click();
  await restore.locator('#btn-restore-backup').click();await expect(restore.locator('#action-dialog')).toContainText('本备份包含 1 份草稿');await shot(restore,'04-backup-restore-preview');
  await restore.locator('#dialog-confirm').click();await expect(restore.locator('#backup-preview')).toBeEmpty();
  const recovered=await getState(restore);expect(recovered.profiles).toHaveLength(1);expect(recovered.profiles[0]!.data.personal.fullName).toBe('虚构换机用户');
  expect(recovered.editorDrafts).toHaveLength(1);expect(recovered.editorDrafts[0]!.data.personal.currentCity).toBe('草稿中的城市');
 }finally{await a.context.close();await b.context.close();}
});
