import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {appUrl,callBackground,getState,launchExtension,ROOT} from './helpers';
const endpoint='https://ai.fixture.test/v1/chat/completions';
async function setup(){
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-ai-import-')));
 const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
 await callBackground(app,'AI_CONFIGURE',{enabled:true,endpoint,model:'fixture-model',apiKey:'fictional-import-key'});
 await f.worker.evaluate(endpoint=>{
  const scope=self as any,original=fetch;scope.aiImportCalls=0;scope.aiHttpStatus=200;
  globalThis.fetch=async(input:any,init?:RequestInit)=>{
   if(String(input)!==endpoint)return original(input,init);scope.aiImportCalls++;scope.aiImportRequest=JSON.parse(String(init?.body));
   if(scope.aiHttpStatus!==200)return new Response('sensitive body must never surface',{status:scope.aiHttpStatus});
   const isResume=scope.aiImportRequest.messages[0].content.includes('Extract only explicit resume facts');
   const content=isResume?{entries:[{section:'personal',record:null,field:'fullName',value:'虚构文档用户',quote:'姓名：虚构文档用户'},{section:'personal',record:null,field:'email',value:'document@example.com',quote:'邮箱：document@example.com'},{section:'projects',record:'project-1',field:'name',value:'虚构导入工具',quote:'项目名称：虚构导入工具'},{section:'personal',record:null,field:'phone',value:'99999999999',quote:'编造的电话'}]}:{ok:true};
   return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(content)},finish_reason:'stop'}],usage:{prompt_tokens:100,completion_tokens:50}}));
  };
 },endpoint);return{f,app};
}
test('测试配置明确区分401密钥和402余额；确认前不请求，不自动重试',async()=>{
 const{f,app}=await setup();try{
  await app.goto(appUrl(f.extensionId,'settings'));
  for(const status of [401,402,200]){
   await f.worker.evaluate(status=>{(self as any).aiHttpStatus=status;},status);
   const before=await f.worker.evaluate(()=>(self as any).aiImportCalls);
   await app.locator('#btn-ai-test').click();await expect(app.locator('#action-dialog')).toBeVisible();expect(await f.worker.evaluate(()=>(self as any).aiImportCalls)).toBe(before);
   await expect(app.locator('#action-dialog')).toContainText('固定测试文本');await app.locator('#dialog-confirm').click();
   if(status!==200){await expect(app.locator('#dialog-error')).toContainText(status===401?'密钥认证失败':'API账户余额不足');await expect(app.locator('#dialog-error')).not.toContainText('sensitive body');await expect(app.locator('#dialog-confirm')).toBeDisabled();await app.locator('#dialog-cancel').click();}
   else await expect(app.locator('#action-dialog')).toHaveCount(0);
   expect(await f.worker.evaluate(()=>(self as any).aiImportCalls)).toBe(before+1);
  }
  expect((await getState(app)).profiles).toHaveLength(0);
 }finally{await f.context.close();}
});
test('AI导入先确认原文，逐项选择有依据候选，生成未核对草稿而非正式履历',async()=>{
 const{f,app}=await setup();try{
  await app.locator('#resume-document-file').setInputFiles(path.join(ROOT,'tests/fixtures/documents/resume.docx'));
  await app.locator('#btn-import-ai').click();await expect(app.locator('#resume-ai-source')).toHaveValue(/姓名：虚构文档用户/);expect(await f.worker.evaluate(()=>(self as any).aiImportCalls)).toBe(0);
  await expect(app.locator('#action-dialog')).toContainText('完整提取原文');await app.locator('#dialog-confirm').click();
  await expect(app.locator('#action-dialog-title')).toHaveText('核对AI整理结果');await expect(app.locator('.resume-ai-candidate')).toHaveCount(3);
  await app.getByLabel('采用候选2',{exact:true}).uncheck();await app.locator('#dialog-confirm').click();await app.locator('#btn-continue-resume').click();
  await expect(app.getByLabel('姓名',{exact:true})).toHaveValue('虚构文档用户');await expect(app.getByLabel('邮箱',{exact:true})).toHaveValue('document@example.com');
  await expect(app.locator('.resume-import-summary')).toContainText('AI整理');expect((await getState(app)).profiles).toHaveLength(0);
  const snapshot=await getState(app);expect(snapshot.editorDrafts.length).toBeLessThanOrEqual(1);
  expect(await f.worker.evaluate(()=>(self as any).aiImportCalls)).toBe(1);
  const payload=await f.worker.evaluate(()=>JSON.stringify((self as any).aiImportRequest));expect(payload).toContain('姓名：虚构文档用户');expect(payload).not.toContain('fictional-import-key');
  await app.locator('#btn-save-profile').click();await expect(app.locator('#view-profiles')).toBeVisible();const state=await getState(app);expect(state.profiles).toHaveLength(1);expect(state.profiles[0]!.data.fieldAuthorizations.find(policy=>policy.source.field==='fullName')!.confirmedAt).not.toBeNull();expect(state.profiles[0]!.data.fieldAuthorizations.filter(policy=>policy.sensitive||policy.fillPolicy==='confirm').every(policy=>policy.confirmedAt===null)).toBe(true);
 }finally{await f.context.close();}
});
test('取消发送继续本地导入，不调用模型',async()=>{
 const{f,app}=await setup();try{
  await app.locator('#resume-document-file').setInputFiles(path.join(ROOT,'tests/fixtures/documents/resume.docx'));
  await app.locator('#btn-import-ai').click();await expect(app.locator('#resume-ai-source')).toBeVisible();await app.locator('#dialog-cancel').click();await app.locator('#btn-continue-resume').click();
  await expect(app.getByLabel('姓名',{exact:true})).toHaveValue('虚构文档用户');expect(await f.worker.evaluate(()=>(self as any).aiImportCalls)).toBe(0);
  expect((await getState(app)).profiles).toHaveLength(0);
 }finally{await f.context.close();}
});
