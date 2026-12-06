import {test,expect} from '@playwright/test';
import {mkdtempSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {appUrl,callBackground,getState,launchExtension,ROOT} from './helpers';
const fixture=(name:string)=>path.join(ROOT,'tests/fixtures/documents',name);
const output=path.resolve(ROOT,'../../outputs/validation');
test('PDF先预览不跳转；明确继续才建草稿，核对选框和保存状态清晰',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-flow-pdf-')),false);
 try{
  const app=await f.context.newPage();await app.setViewportSize({width:1440,height:1000});await app.goto(appUrl(f.extensionId));
  await app.locator('#resume-document-file').setInputFiles(fixture('resume-spaced.pdf'));
  await expect(app.locator('#resume-import-preview')).toBeVisible();expect(new URL(app.url()).hash).toBe('#profiles');
  expect((await getState(app)).editorDrafts).toHaveLength(0);expect((await getState(app)).profiles).toHaveLength(0);
  mkdirSync(output,{recursive:true});await app.locator('#resume-document-import').screenshot({path:path.join(output,'ApplyGo-0.15.0-import-preview.png')});
  await app.locator('#btn-continue-resume').click();await expect(app.locator('#view-editor')).toBeVisible();await expect(app.locator('#btn-editor-ai')).toBeEnabled();
  await expect(app.locator('#derived-review-options')).not.toHaveAttribute('open');
  const rows=app.locator('#editor-review-options > .check-row');await expect(rows).toHaveCount(1);
  for(const width of [1440,390]){
   await app.setViewportSize({width,height:1000});const geometry=await rows.first().evaluate(row=>{const c=row.querySelector('input')!.getBoundingClientRect(),t=row.querySelector('span')!.getBoundingClientRect();return{checkWidth:c.width,gap:t.left-c.right,top:Math.abs(t.top-c.top),overflow:document.documentElement.scrollWidth>innerWidth};});
   expect(geometry.checkWidth).toBeLessThanOrEqual(20);expect(geometry.gap).toBeGreaterThanOrEqual(6);expect(geometry.gap).toBeLessThanOrEqual(16);expect(geometry.top).toBeLessThan(10);expect(geometry.overflow).toBe(false);
  }
  await app.setViewportSize({width:1440,height:1000});await app.locator('#derived-review-options > summary').click();await app.locator('#editor-review-options').screenshot({path:path.join(output,'ApplyGo-0.15.0-review-options.png')});
  // Formal save grants non-sensitive auto facts; sensitive/confirm policies stay unconfirmed.
  await app.locator('#btn-save-profile').click();await expect(app.locator('#view-profiles')).toBeVisible();const state=await getState(app);expect(state.profiles).toHaveLength(1);expect(state.profiles[0]!.data.fieldAuthorizations.find(p=>p.source.field==='fullName')!.confirmedAt).not.toBeNull();expect(state.profiles[0]!.data.fieldAuthorizations.filter(p=>p.sensitive||p.fillPolicy==='confirm').every(p=>p.confirmedAt===null)).toBe(true);
 }finally{await f.context.close();}
});
test('未预选AI的编辑草稿仍可AI整理，原修改保留为独立草稿，取消不改变内容',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-flow-ai-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await app.locator('#resume-document-file').setInputFiles(fixture('resume.docx'));await app.locator('#btn-continue-resume').click();
  await app.getByLabel('姓名',{exact:true}).fill('手工校正内容');await expect(app.locator('#draft-save-status')).toContainText('已自动保存');
  const original=(await getState(app)).editorDrafts[0]!;
  const endpoint='https://ai.fixture.test/v1/chat/completions';await callBackground(app,'AI_CONFIGURE',{enabled:true,endpoint,model:'fixture-model',apiKey:'fictional-interaction-key'});
  await f.worker.evaluate(endpoint=>{const original=fetch;globalThis.fetch=async(input:any,init?:RequestInit)=>String(input)===endpoint?new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({entries:[{section:'personal',record:null,field:'fullName',value:'虚构文档用户',quote:'姓名：虚构文档用户'}]})},finish_reason:'stop'}]})):original(input,init);},endpoint);
  await app.locator('#btn-editor-ai').click();await expect(app.locator('#resume-ai-source')).toBeVisible();await app.locator('#dialog-cancel').click();await expect(app.getByLabel('姓名',{exact:true})).toHaveValue('手工校正内容');expect((await getState(app)).editorDrafts).toHaveLength(1);
  await app.locator('#btn-editor-ai').click();await app.locator('#dialog-confirm').click();await expect(app.locator('#action-dialog-title')).toHaveText('核对AI整理结果');await app.locator('#dialog-confirm').click();
  await expect(app.getByLabel('姓名',{exact:true})).toHaveValue('虚构文档用户');await expect(app.locator('#draft-save-status')).toContainText('已自动保存');const state=await getState(app);expect(state.editorDrafts).toHaveLength(2);expect(state.editorDrafts.find(d=>d.id===original.id)?.data.personal.fullName).toBe('手工校正内容');expect(state.profiles).toHaveLength(0);
 }finally{await f.context.close();}
});
test('刷新后的草稿可重新附加原文，不覆盖内容；无需丢掉草稿来配置AI',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-flow-reference-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await app.locator('#btn-new-profile').click();await app.getByLabel('姓名',{exact:true}).fill('已填写内容');await expect(app.locator('#draft-save-status')).toContainText('已自动保存');await app.reload();
  await expect(app.locator('#btn-editor-ai')).toBeDisabled();await app.locator('#editor-resume-file').setInputFiles(fixture('resume.docx'));await expect(app.locator('#btn-editor-ai')).toBeEnabled();await expect(app.getByLabel('姓名',{exact:true})).toHaveValue('已填写内容');
  await expect(app.locator('#resume-source-reference')).toHaveValue(/虚构文档用户/);expect((await getState(app)).profiles).toHaveLength(0);
  const opened=f.context.waitForEvent('page');await app.locator('#editor-import-tools').getByRole('link',{name:'在新页配置AI（草稿保留）'}).click();const settings=await opened;await expect(settings.locator('#ai-settings')).toBeVisible();await expect(app.getByLabel('姓名',{exact:true})).toHaveValue('已填写内容');expect((await getState(app)).editorDrafts[0]?.data.personal.fullName).toBe('已填写内容');
 }finally{await f.context.close();}
});
