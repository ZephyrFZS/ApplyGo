import { test, expect, type Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, launchExtension, runFill, type ExtensionFixture } from './helpers';
const endpoint='https://ai.fixture.test/v1/chat/completions',key='fictional-private-ai-key';
const html='<!doctype html><meta charset="utf-8"><title>通用语义表单</title><section><h2>基础信息</h2><label for="contact">联系手机</label><input id="contact" type="tel"><label for="extra">备用通讯方式</label><input id="extra"></section><script>window.model={};document.getElementById("contact").addEventListener("input",e=>{window.model.phone=e.target.value;});</script>';
async function setup(reviewed=true,delayed=false){
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-ai-semantic-')));
 const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));const data=createProfileDraft();data.personal.fullName='虚构AI验收';data.personal.phone='00000000000';
 if(reviewed)await callBackground(app,'CREATE_PROFILE',{name:'虚构AI档案',data,reviewedSources:[{section:'personal',field:'phone'}],expectedRevision:(await getState(app)).revision});
 else {
  // Formal creation grants non-sensitive facts. Import is the actual unreviewed-source path.
  await callBackground(app,'IMPORT_PROFILE',{file:{kind:'applygo-profile',schemaVersion:2,profileId:'ai-unreviewed-profile',profileVersionId:'ai-unreviewed-v1',name:'未核对AI导入资料',createdAt:new Date().toISOString(),source:{type:'manual',status:'user-reviewed',note:null},data},reviewedSources:[],onConflict:'reject',expectedRevision:(await getState(app)).revision});
  expect((await getState(app)).profiles.at(-1)!.data.fieldAuthorizations.find(p=>p.source.section==='personal'&&p.source.field==='phone')?.confirmedAt).toBeNull();
 }
 const page=await f.context.newPage();await page.route('**/ai-semantic.html',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:html}));await page.goto(`${DEMO_ORIGIN}/ai-semantic.html`);
 await f.worker.evaluate(({endpoint,delayed})=>{
  const scope=self as any,realFetch=globalThis.fetch;scope.mockAiCalls=0;
  globalThis.fetch=async(input:any,init?:RequestInit)=>{
   if(String(input)!==endpoint)return realFetch(input,init);
   scope.mockAiCalls++;const request=JSON.parse(String(init?.body)),targets=JSON.parse(request.messages[1].content).targets;scope.lastMockPayload=request;
   const body={choices:[{message:{content:JSON.stringify({suggestions:targets.map((target:any)=>({targetId:target.targetId,status:target.label==='联系手机'?'suggested':'no_match',source:target.label==='联系手机'?{section:'personal',field:'phone'}:null,pageGroupId:target.pageGroupId,explanation:'模拟接口语义结果'}))})},finish_reason:'stop'}],usage:{prompt_tokens:420,completion_tokens:90}};
   if(delayed)await new Promise<void>((resolve,reject)=>{scope.releaseMockAi=resolve;init?.signal?.addEventListener('abort',()=>reject(new DOMException('abort','AbortError')),{once:true});});
   return new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}});
  };
 },{endpoint,delayed});
 return{f,app,page};
}
async function configure(app:Page){await callBackground(app,'AI_CONFIGURE',{enabled:true,endpoint,model:'fixture-model',apiKey:key});}
async function scan(app:Page,f:ExtensionFixture){const tab=await findDemoTab(app,'ai-semantic.html');const run=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'scan');await app.goto(appUrl(f.extensionId,`review/${run.run.runId}`));return{...run,tab};}
async function preview(app:Page){const card=app.locator('#ai-review');if(await card.evaluate(node=>node instanceof HTMLDetailsElement&&!node.open))await card.locator(':scope > summary').click();await app.locator('#btn-ai-preview').click();await expect(app.locator('#action-dialog')).toBeVisible();await expect(app.locator('#ai-payload-preview')).not.toHaveValue(/00000000000|虚构AI验收|fictional-private-ai-key/);}
async function analyze(app:Page){await preview(app);await app.locator('#dialog-confirm').click();await expect(app.locator('#action-dialog')).toHaveCount(0);await expect(app.locator('.ai-suggestion')).toHaveCount(2);}

test('默认关闭；设置只申请所选服务，预览不调用；采用并验证后缓存离线复用',async()=>{
 const {f,app,page}=await setup();try{
  expect(await callBackground(app,'AI_STATUS')).toMatchObject({enabled:false,hasKey:false});await app.goto(appUrl(f.extensionId,'settings'));await app.locator('#ai-endpoint').fill(endpoint);await app.locator('#ai-model').fill('fixture-model');await app.locator('#ai-key').fill(key);await app.locator('#btn-ai-configure').click();await expect(app.locator('#ai-status')).toContainText('AI服务已配置，仅本次会话有效');await expect(app.locator('#ai-key')).toHaveValue('');expect(await f.worker.evaluate(()=>(self as any).mockAiCalls)).toBe(0);
  const first=await scan(app,f);await preview(app);expect(await f.worker.evaluate(()=>(self as any).mockAiCalls)).toBe(0);const payload=JSON.parse(await app.locator('#ai-payload-preview').inputValue());expect(JSON.parse(payload.messages[1].content).targets[0].observation.inputType).toBe('tel');await app.locator('#dialog-confirm').click();await expect(app.locator('.ai-suggestion')).toHaveCount(2);await expect(page.locator('#contact')).toHaveValue('');
  const row=app.locator('.ai-suggestion').filter({hasText:'联系手机'});await expect(row.locator('[data-ai-value-preview]')).toBeVisible();await expect(row.locator('[data-ai-value-preview]')).toContainText('00000000000');await row.getByLabel('验证成功后记住对应关系').check();await row.locator('[data-action="ai-apply"]').click();await expect(page.locator('#contact')).toHaveValue('00000000000');expect(await page.evaluate(()=>(window as any).model.phone)).toBe('00000000000');await expect.poll(async()=>(await callBackground<any>(app,'AI_STATUS')).cacheEntries).toBe(1);
  expect(JSON.stringify(await getState(app))).not.toContain(key);const report=(await callBackground<any>(app,'GET_RUN',{runId:first.run.runId})).report;expect(report.modelCalls).toBe(1);expect(report.modelUsage).toEqual({knownInputTokens:420,knownOutputTokens:90,unreportedRequests:0});
  await callBackground(app,'AI_CLEAR');await page.reload();const cached=await runFill(app,first.tab.tabId,(await getState(app)).activeProfileVersionId!,'fill');await expect(page.locator('#contact')).toHaveValue('00000000000');expect(cached.snapshot.report.modelCalls).toBe(0);expect(cached.snapshot.notes.join(' ')).toContain('已验证对应关系');expect(await f.worker.evaluate(()=>(self as any).mockAiCalls)).toBe(1);
  const repeat=await runFill(app,first.tab.tabId,(await getState(app)).activeProfileVersionId!,'fill');expect(repeat.snapshot.report.fields.find(field=>field.label==='联系手机')?.outcome).toBe('unchanged');
  await callBackground(app,'AI_CLEAR_CACHE');await page.reload();const reset=await runFill(app,first.tab.tabId,(await getState(app)).activeProfileVersionId!,'scan');expect(reset.run.planned).toBe(0);await expect(page.locator('#contact')).toHaveValue('');
 }finally{await f.context.close();}
});
test('AI接受不能代替事实核对，未验证不缓存',async()=>{
 const {f,app,page}=await setup(false);try{await configure(app);const round=await scan(app,f);await analyze(app);await app.locator('.ai-suggestion').filter({hasText:'联系手机'}).locator('[data-action="ai-apply"]').click();await expect.poll(async()=>(await callBackground<any>(app,'GET_RUN',{runId:round.run.runId})).report.fields.find((field:any)=>field.label==='联系手机')?.authorizationReason).toBe('UNCONFIRMED');await expect(page.locator('#contact')).toHaveValue('');expect(await callBackground(app,'AI_STATUS')).toMatchObject({cacheEntries:0});}finally{await f.context.close();}
});
test('模型请求期间页面改变，丢弃返回结果，不写入',async()=>{
 const {f,app,page}=await setup(true,true);try{await configure(app);await scan(app,f);await preview(app);await app.locator('#dialog-confirm').click();await expect.poll(()=>f.worker.evaluate(()=>(self as any).mockAiCalls)).toBe(1);await page.locator('label[for="contact"]').evaluate(node=>{node.textContent='证明人联系电话';});await f.worker.evaluate(()=>(self as any).releaseMockAi());await expect(app.locator('#dialog-error')).toContainText('重新扫描');await expect(page.locator('#contact')).toHaveValue('');expect(await callBackground(app,'AI_STATUS')).toMatchObject({cacheEntries:0});}finally{await f.context.close();}
});
test('界面可取消请求；没有自动重试或宣称取消不计费',async()=>{
 const {f,app,page}=await setup(true,true);try{await configure(app);await scan(app,f);await preview(app);await app.locator('#dialog-confirm').click();await expect.poll(()=>f.worker.evaluate(()=>(self as any).mockAiCalls)).toBe(1);await app.locator('#btn-ai-cancel').click();await expect(app.locator('#dialog-error')).toContainText('可能仍会计费');await expect(app.locator('#dialog-confirm')).toBeDisabled();expect(await f.worker.evaluate(()=>(self as any).mockAiCalls)).toBe(1);await expect(page.locator('#contact')).toHaveValue('');}finally{await f.context.close();}
});

test('国产服务预设带入地址和模型，切换清空密钥且不请求模型',async()=>{
 const {f,app}=await setup();try{
  await app.goto(appUrl(f.extensionId,'settings'));
  await app.locator('#ai-provider').selectOption('qwen');
  await expect(app.locator('#ai-endpoint')).toHaveValue('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions');
  await expect(app.locator('#ai-model')).toHaveValue('qwen-plus');
  await expect(app.locator('#ai-provider-hint')).toContainText('业务空间');
  await app.locator('#ai-key').fill(key);
  await app.locator('#ai-provider').selectOption('deepseek');
  await expect(app.locator('#ai-endpoint')).toHaveValue('https://api.deepseek.com/chat/completions');
  await expect(app.locator('#ai-model')).toHaveValue('deepseek-flash');
  await expect(app.locator('#ai-key')).toHaveValue('');
  await app.locator('#ai-provider').selectOption('custom');
  await expect(app.locator('#ai-endpoint')).toHaveValue('');
  expect(await f.worker.evaluate(()=>(self as any).mockAiCalls)).toBe(0);
  expect(await callBackground(app,'AI_STATUS')).toMatchObject({enabled:false,hasKey:false});
 }finally{await f.context.close();}
});

test('记住密钥跨浏览器重启恢复；保护锁定暂停，解锁恢复；主动删除后不再恢复',async()=>{
 const directory=mkdtempSync(path.join(tmpdir(),'applygo-ai-remember-'));
 let f=await launchExtension(directory,false);
 try{
  let app=await f.context.newPage();await app.goto(appUrl(f.extensionId,'settings'));
  await app.locator('#ai-endpoint').fill(endpoint);await app.locator('#ai-model').fill('fixture-model');await app.locator('#ai-key').fill(key);await app.locator('#ai-remember').check();await app.locator('#btn-ai-configure').click();
  await expect(app.locator('#ai-status')).toContainText('配置已记住');
  expect(JSON.stringify(await getState(app))).not.toContain(key);
  await f.context.close();f=await launchExtension(directory,false);
  app=await f.context.newPage();await app.goto(appUrl(f.extensionId,'settings'));
  await expect(app.locator('#ai-status')).toContainText('配置已记住');await expect(app.locator('#ai-remember')).toBeChecked();await expect(app.locator('#ai-key')).toHaveValue('');
  expect(await callBackground(app,'AI_STATUS')).toMatchObject({enabled:true,remembered:true,hasKey:true});
  const pass='fictional-ai-remember-vault';await callBackground(app,'SETUP_VAULT',{passphrase:pass,confirmation:pass});
  expect(await f.worker.evaluate(async()=>JSON.stringify(await chrome.storage.local.get(null)))).not.toContain(key);
  await callBackground(app,'LOCK_VAULT');await expect(callBackground(app,'AI_STATUS')).rejects.toThrow();
  await callBackground(app,'UNLOCK_VAULT',{passphrase:pass});expect(await callBackground(app,'AI_STATUS')).toMatchObject({enabled:true,remembered:true,hasKey:true});
  await callBackground(app,'AI_CLEAR');await f.worker.evaluate(()=>chrome.storage.session.clear());expect(await callBackground(app,'AI_STATUS')).toMatchObject({enabled:false,remembered:false,hasKey:false});
 }finally{await f.context.close();}
});

test('没有AI候选时直接显示原因，不允许无效分析',async()=>{
 const {f,app,page}=await setup();try{
  await configure(app);await page.evaluate(()=>{document.body.innerHTML='<section><h2>基本信息</h2><label>姓名<input id="name"></label></section>';});
  await scan(app,f);const card=app.locator('#ai-review');await card.locator(':scope > summary').click();
  await expect(app.locator('#btn-ai-preview')).toBeDisabled();await expect(card).toContainText('剩余问题请按待办提示');
  expect(await f.worker.evaluate(()=>(self as any).mockAiCalls)).toBe(0);
 }finally{await f.context.close();}
});
test('建议来源缺资料时常显提示并禁用填写，不发出网页写入',async()=>{
 const {f,app,page}=await setup();try{
  await configure(app);await f.worker.evaluate(()=>{
   globalThis.fetch=async(_input:any,init:any)=>{
    const targets=JSON.parse(JSON.parse(init.body).messages[1].content).targets;
    return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({suggestions:targets.map((t:any)=>({targetId:t.targetId,status:'suggested',source:{section:'personal',field:'email'},pageGroupId:t.pageGroupId,explanation:'模拟缺资料建议'}))})},finish_reason:'stop'}]}),{status:200});
   };
  });
  await scan(app,f);await analyze(app);const row=app.locator('.ai-suggestion').filter({hasText:'联系手机'});
  await expect(row.locator('[data-ai-value-preview]')).toBeVisible();await expect(row.locator('[data-ai-value-preview]')).toContainText('履历暂缺此项内容');await expect(row.locator('[data-action="ai-apply"]')).toBeDisabled();await expect(page.locator('#contact')).toHaveValue('');
 }finally{await f.context.close();}
});
