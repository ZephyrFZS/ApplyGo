import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { profileFileImportSchema } from '../../src/shared/schemas';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, launchExtension, PROFILE_FIXTURE, runFill } from './helpers';

for(const layout of ['explicit-label','wrapped-label'] as const)test(`AG046 ${layout}: unknown name stays blank, manual source works, scoped name still fills`,async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'applygo-generic-label-')),f=await launchExtension(dir);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));const fixture=profileFileImportSchema.parse(JSON.parse(readFileSync(PROFILE_FIXTURE,'utf8')));
  const publication=fixture.data.publications![0]!;
  await callBackground(app,'CREATE_PROFILE',{name:'虚构泛标签验收',data:fixture.data,reviewedSources:[{section:'publications',recordId:publication.id,field:'name'}],expectedRevision:(await getState(app)).revision});
  const page=await f.context.newPage();let scoped=false;
  const control=layout==='explicit-label'?'<label for="title">名称</label><input id="title">':'<label><span>名称</span><input id="title"></label>';
  await page.route('**/generic-label.html',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8"><main>${scoped?'<section><h2>论文成果</h2>':''}${control}${scoped?'</section>':''}</main>`}));
  await page.goto(`${DEMO_ORIGIN}/generic-label.html`);const {tabId}=await findDemoTab(app,'generic-label.html');const profile=(await getState(app)).activeProfileVersionId!;
  await f.worker.evaluate(()=>{(self as any).genericModelCalls=0;globalThis.fetch=async()=>{(self as any).genericModelCalls++;throw new Error('No model in this test');};});
  const unknown=await runFill(app,tabId,profile);const target=unknown.snapshot.report.fields.find(field=>field.label==='名称')!;
  expect(target).toMatchObject({reasonCode:'AMBIGUOUS_FIELD',source:null});await expect(page.locator('#title')).toHaveValue('');
  const manual=await callBackground<any>(app,'RETRY_FIELD',{runId:unknown.run.runId,fieldId:target.fieldId,source:{section:'publications',recordId:publication.id,field:'name'},remember:false,overwriteExisting:false});
  expect(manual.verified).toBe(true);await expect(page.locator('#title')).toHaveValue(publication.name);
  scoped=true;await page.reload();const known=await runFill(app,tabId,profile);
  expect(known.snapshot.report.fields.find(field=>field.label==='名称')).toMatchObject({section:'publications',source:{section:'publications',field:'name'}});
  await expect(page.locator('#title')).toHaveValue(publication.name);expect(await f.worker.evaluate(()=>(self as any).genericModelCalls)).toBe(0);
 }finally{await f.context.close();rmSync(dir,{recursive:true,force:true});}
});
