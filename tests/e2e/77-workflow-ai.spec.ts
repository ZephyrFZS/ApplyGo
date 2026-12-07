import { test, expect } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, launchExtension, runFill, waitForRun } from './helpers';
const endpoint='https://ai.fixture.test/v1/chat/completions';
async function setup(delayed=false){
 const directory=mkdtempSync(path.join(tmpdir(),'applygo-workflow-ai-')),f=await launchExtension(directory);
 const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
 const data=createProfileDraft();data.personal.fullName='虚构授权验收';data.personal.phone='00000000000';
 await callBackground(app,'CREATE_PROFILE',{name:'独立虚构授权验收',data,reviewedSources:[{section:'personal',field:'phone'}],expectedRevision:(await getState(app)).revision});
 const page=await f.context.newPage();await page.route('**/workflow-ai.html',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8"><section><h2>基础信息</h2><label for="name">姓名</label><input id="name"><label for="contact">联系手机</label><input type="tel" id="contact"><label for="extra">备用通讯方式</label><input id="extra"></section>'}));await page.goto(`${DEMO_ORIGIN}/workflow-ai.html`);
 await f.worker.evaluate(({endpoint,delayed})=>{
  const scope=self as any;scope.workflowAiCalls=0;scope.workflowPayloads=[];scope.workflowAborted=false;
  chrome.permissions.contains=(async()=>true) as typeof chrome.permissions.contains;
  globalThis.fetch=async(input:any,init?:RequestInit)=>{
   if(String(input)!==endpoint)throw new Error('No external network allowed');scope.workflowAiCalls++;
   const request=JSON.parse(String(init?.body));scope.workflowPayloads.push(request);const targets=JSON.parse(request.messages[1].content).targets;
   if(delayed)await new Promise<void>((resolve,reject)=>{scope.releaseWorkflowAi=resolve;init?.signal?.addEventListener('abort',()=>{scope.workflowAborted=true;reject(new DOMException('abort','AbortError'));},{once:true});});
   return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({suggestions:targets.map((target:any)=>({targetId:target.targetId,status:target.label==='联系手机'?'suggested':'no_match',source:target.label==='联系手机'?{section:'personal',field:'phone'}:null,pageGroupId:target.pageGroupId,explanation:'隔离模拟建议'}))})},finish_reason:'stop'}],usage:{prompt_tokens:30,completion_tokens:4}}),{headers:{'content-type':'application/json'}});
  };
 },{endpoint,delayed});
 await callBackground(app,'AI_CONFIGURE',{enabled:true,remember:true,endpoint,model:'fixture-model',apiKey:'fictional-workflow-api-key'});
 await callBackground(app,'AI_WORKFLOW_LIMITS_SET',{expectedRevision:0,limits:{maxRequests:2,batchSize:1,timeoutMs:5_000,totalMs:15_000}});
 const {tabId}=await findDemoTab(app,'workflow-ai.html');const payload={targetTabId:tabId,profileVersionId:(await getState(app)).activeProfileVersionId!,applicationId:null,mode:'fill'};
 const grant=async()=>{const p=await callBackground<any>(app,'AI_WORKFLOW_CONSENT_PREPARE');await callBackground(app,'AI_WORKFLOW_CONSENT_GRANT',{previewId:p.previewId,accepted:true});};
 return{f,app,page,payload,grant,close:async()=>{await f.context.close();rmSync(directory,{recursive:true,force:true});}};
}
test('explicit unchecked consent enables front-loaded batches, visible usage and manual suggestion adoption; revoke keeps Key',async()=>{
 const {f,app,page,payload,close}=await setup();try{
  expect(await callBackground(app,'AI_WORKFLOW_STATUS')).toMatchObject({active:false});
  await app.goto(appUrl(f.extensionId,'settings'));await app.locator('#btn-ai-workflow-enable').click();
  await expect(app.locator('#dialog-confirm')).toBeDisabled();await expect(app.locator('#ai-workflow-agree')).not.toBeChecked();
  expect(await f.worker.evaluate(()=>(self as any).workflowAiCalls)).toBe(0);
  await app.locator('#ai-workflow-agree').check();await app.locator('#dialog-confirm').click();await expect(app.locator('#ai-workflow-status')).toContainText('已开启');
  await runFill(app,payload.targetTabId,payload.profileVersionId,'scan');expect(await f.worker.evaluate(()=>(self as any).workflowAiCalls)).toBe(0);await expect(page.locator('#name')).toHaveValue('');
  const filled=await runFill(app,payload.targetTabId,payload.profileVersionId);expect(filled.snapshot.report.phase).toBe('completed');
  expect(filled.snapshot.report.modelCalls).toBe(2);expect((await callBackground<any>(app,'GET_RUN',{runId:filled.run.runId})).report.modelUsage).toEqual({knownInputTokens:60,knownOutputTokens:8,unreportedRequests:0});
  await expect(page.locator('#name')).toHaveValue('虚构授权验收');await expect(page.locator('#contact')).toHaveValue('');
  const bodies=await f.worker.evaluate(()=>JSON.stringify((self as any).workflowPayloads));expect(bodies).not.toContain('00000000000');expect(bodies).not.toContain('虚构授权验收');
  await app.goto(appUrl(f.extensionId,`review/${filled.run.runId}`));await expect(app.locator('#workflow-model-usage')).toContainText('2次请求');
  await app.locator('.ai-suggestion').filter({hasText:'联系手机'}).locator('[data-action="ai-apply"]').click();await expect(page.locator('#contact')).toHaveValue('00000000000');
  expect((await waitForRun(app,filled.run.runId)).report.phase).toBe('completed');
  await app.goto(appUrl(f.extensionId,'settings'));await app.locator('#btn-ai-workflow-revoke').click();await expect(app.locator('#ai-workflow-status')).toContainText('未开启');
  expect(await callBackground(app,'AI_STATUS')).toMatchObject({enabled:true,hasKey:true});await page.reload();
  const local=await runFill(app,payload.targetTabId,payload.profileVersionId);expect(local.run.runId).not.toBe(filled.run.runId);expect(local.snapshot.report.modelCalls).toBe(0);expect(await f.worker.evaluate(()=>(self as any).workflowAiCalls)).toBe(2);
 }finally{await close();}
});
test('revoking a pending request aborts it, retains local fill, and prevents another batch',async()=>{
 const {f,app,page,payload,grant,close}=await setup(true);try{
  await grant();await app.goto(appUrl(f.extensionId,'settings'));const run=await callBackground<any>(app,'PREPARE_RUN',payload);
  await expect.poll(()=>f.worker.evaluate(()=>(self as any).workflowAiCalls)).toBe(1);await app.locator('#btn-ai-workflow-revoke').click();
  const result=await waitForRun(app,run.runId);expect(result.report.phase).toBe('completed');expect(result.report.modelCalls).toBe(1);expect((await callBackground<any>(app,'GET_RUN',{runId:run.runId})).report.modelUsage?.unreportedRequests).toBe(1);
  expect(await f.worker.evaluate(()=>(self as any).workflowAborted)).toBe(true);expect(await f.worker.evaluate(()=>(self as any).workflowAiCalls)).toBe(1);
  await expect(page.locator('#name')).toHaveValue('虚构授权验收');await expect(page.locator('#contact')).toHaveValue('');
 }finally{await close();}
});
test('stopping the entire task never falls through to local writes after the model aborts',async()=>{
 const {f,app,page,payload,grant,close}=await setup(true);try{
  await grant();const run=await callBackground<any>(app,'PREPARE_RUN',payload);await expect.poll(()=>f.worker.evaluate(()=>(self as any).workflowAiCalls)).toBe(1);
  await callBackground(app,'CANCEL_RUN',{runId:run.runId});const result=await waitForRun(app,run.runId);expect(result.report.phase).toBe('cancelled');
  await expect.poll(()=>f.worker.evaluate(()=>(self as any).workflowAborted)).toBe(true);await expect(page.locator('#name')).toHaveValue('');expect(await f.worker.evaluate(()=>(self as any).workflowAiCalls)).toBe(1);
 }finally{await close();}
});
test('changed field identity discards the response and interrupts before any local or AI write',async()=>{
 const {f,app,page,payload,grant,close}=await setup(true);try{
  await grant();const run=await callBackground<any>(app,'PREPARE_RUN',payload);await expect.poll(()=>f.worker.evaluate(()=>(self as any).workflowAiCalls)).toBe(1);
  await page.locator('label[for="contact"]').evaluate(node=>{node.textContent='证明人联系电话';});await f.worker.evaluate(()=>(self as any).releaseWorkflowAi());
  const result=await waitForRun(app,run.runId);expect(result.report.phase).toBe('interrupted');await expect(page.locator('#name')).toHaveValue('');await expect(page.locator('#contact')).toHaveValue('');expect(await f.worker.evaluate(()=>(self as any).workflowAiCalls)).toBe(1);
 }finally{await close();}
});
