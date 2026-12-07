import { expect, test } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, launchExtension, waitForRun } from './helpers';

async function setup(protectedStorage = true) {
  const directory = mkdtempSync(path.join(tmpdir(), 'applygo-local-workflow-'));
  const f = await launchExtension(directory, protectedStorage);
  const app = await f.context.newPage(); await app.goto(appUrl(f.extensionId));
  const data = createProfileDraft(); data.personal.fullName = '虚构工作流验收';
  await callBackground(app, 'CREATE_PROFILE', { name: '独立虚构工作流', data, reviewedSources: [{section:'personal',field:'fullName'}], expectedRevision:(await getState(app)).revision });
  const page = await f.context.newPage();
  await page.route('**/workflow.html', r => r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><section><h2>基本信息</h2><label for="name">姓名</label><input id="name"><label><input id="declaration" type="checkbox">本人声明资料真实</label></section>'}));
  await page.goto(`${DEMO_ORIGIN}/workflow.html`);
  const {tabId} = await findDemoTab(app, 'workflow.html');
  const payload = {targetTabId:tabId,profileVersionId:(await getState(app)).activeProfileVersionId!,mode:'fill',applicationId:null};
  await f.worker.evaluate(() => {
    const s = self as any; s.workflowNetworkCalls=0; s.workflowWrites=0;
    globalThis.fetch = async () => {s.workflowNetworkCalls++; throw new Error('No model request allowed in local workflow');};
    const send=chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = (async (id:number, message:any, options:any) => {
      if(message.type==='EXECUTE_PLAN'||(message.type==='ADD_RECORDS'&&message.payload.requests.length))s.workflowWrites++;
      return send(id,message,options);
    }) as typeof chrome.tabs.sendMessage;
  });
  const close = async () => { await f.context.close(); rmSync(directory, { recursive: true, force: true }); };
  return {f,app,page,payload,close};
}
async function holdActivation(f:Awaited<ReturnType<typeof setup>>['f'],tabId:number) {
  await f.worker.evaluate(tabId => {
    const s=self as any, get=chrome.tabs.get.bind(chrome.tabs), update=chrome.tabs.update.bind(chrome.tabs);
    const gate=new Promise<void>(resolve=>{s.releaseWorkflowPreparation=resolve;});
    chrome.tabs.get=(async(id:number)=>{const tab=await get(id);return id===tabId?{...tab,active:false}:tab;}) as typeof chrome.tabs.get;
    chrome.tabs.update=(async(id:number,properties:any)=>{if(id===tabId&&properties.active)await gate;const result=await update(id,properties);s.activationReleased=true;return result;}) as typeof chrome.tabs.update;
  },tabId);
}

test('preparation returns a real runId, is stoppable from the result page, and never writes after cancellation',async()=>{
 const {f,app,page,payload,close}=await setup();try{
  await holdActivation(f,payload.targetTabId);
  const run=await callBackground<any>(app,'PREPARE_RUN',payload);
  expect(run.phase).toBe('scanning');expect(run.scan.fieldCount).toBeGreaterThan(0);
  const pending=await callBackground<any>(app,'GET_RUN',{runId:run.runId});expect(pending.workflow).toMatchObject({mode:'local',stage:'validating'});expect(pending.report.modelCalls).toBe(0);
  await app.goto(appUrl(f.extensionId,`review/${run.runId}`));await expect(app.locator('#review-workflow')).toContainText('检查填写来源');
  await app.locator('#btn-stop-review-run').click();
  await expect.poll(async()=>(await callBackground<any>(app,'GET_RUN',{runId:run.runId})).report.phase).toBe('cancelled');
  await f.worker.evaluate(()=>(self as any).releaseWorkflowPreparation());await expect.poll(()=>f.worker.evaluate(()=>(self as any).activationReleased)).toBe(true);
  expect(await f.worker.evaluate(()=>(self as any).workflowWrites)).toBe(0);await expect(page.locator('#name')).toHaveValue('');await expect(page.locator('#declaration')).not.toBeChecked();
  const stopped=await callBackground<any>(app,'GET_RUN',{runId:run.runId});expect(stopped.workflow.stage).toBe('cancelled');expect(stopped.report.finishedAt).not.toBeNull();
 }finally{await close();}
});

test('simultaneous starts for the same tab reuse one task and one dispatch',async()=>{
 const {f,app,page,payload,close}=await setup();try{
  await holdActivation(f,payload.targetTabId);
  const outputs=await app.evaluate(async payload=>Promise.all([1,2].map(()=>chrome.runtime.sendMessage({protocolVersion:1,requestId:crypto.randomUUID(),type:'PREPARE_RUN',payload}))),payload);
  expect(outputs.every(x=>x.ok)).toBe(true);expect(outputs[0].data.runId).toBe(outputs[1].data.runId);expect(outputs.some(x=>x.data.reused)).toBe(true);
  await f.worker.evaluate(()=>(self as any).releaseWorkflowPreparation());
  const end=await waitForRun(app,outputs[0].data.runId);expect(end.report.phase).toBe('completed');await expect(page.locator('#name')).toHaveValue('虚构工作流验收');expect(await f.worker.evaluate(()=>(self as any).workflowWrites)).toBe(1);
 }finally{await close();}
});

for(const configured of [false,true])test(`local path is independent with ${configured?'existing manual AI settings':'no API Key'}; scan is read-only`,async()=>{
 const {f,app,page,payload,close}=await setup(configured);try{
  if(configured){await f.worker.evaluate(()=>{chrome.permissions.contains=(async()=>true) as typeof chrome.permissions.contains;});await callBackground(app,'AI_CONFIGURE',{enabled:true,endpoint:'https://ai.fixture.test/v1/chat/completions',model:'fixture-model',apiKey:'fictional-workflow-key'});}
  const scan=await callBackground<any>(app,'PREPARE_RUN',{...payload,mode:'scan'});expect(scan.phase).toBe('planned');await expect(page.locator('#name')).toHaveValue('');expect(await f.worker.evaluate(()=>(self as any).workflowWrites)).toBe(0);
  const run=await callBackground<any>(app,'FILL_FROM_RUN',{runId:scan.runId});const end=await waitForRun(app,run.runId);expect(end.report.phase).toBe('completed');expect(end.report.modelCalls).toBe(0);await expect(page.locator('#name')).toHaveValue('虚构工作流验收');await expect(page.locator('#declaration')).not.toBeChecked();expect(await f.worker.evaluate(()=>(self as any).workflowNetworkCalls)).toBe(0);
 }finally{await close();}
});

test('preparation failure reaches an interrupted terminal report rather than hanging',async()=>{
 const {f,app,page,payload,close}=await setup();try{
  await holdActivation(f,payload.targetTabId);await f.worker.evaluate(()=>{chrome.tabs.update=(async()=>{throw new Error('fixture activation unavailable');}) as typeof chrome.tabs.update;});
  const run=await callBackground<any>(app,'PREPARE_RUN',payload);const end=await waitForRun(app,run.runId);expect(end.report.phase).toBe('interrupted');expect(end.report.finishedAt).not.toBeNull();await expect(page.locator('#name')).toHaveValue('');expect(await f.worker.evaluate(()=>(self as any).workflowWrites)).toBe(0);
 }finally{await close();}
});
