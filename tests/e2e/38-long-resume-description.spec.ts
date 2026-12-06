import {test,expect} from '@playwright/test';
import {mkdtempSync,mkdirSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {ZipWriter,Uint8ArrayWriter,TextReader} from '@zip.js/zip.js';
import {appUrl,callBackground,getState,launchExtension,ROOT} from './helpers';
const intro='负责社区用户关系与创作者产品，建设发现、关注和持续消费链路。';
const bullets=Array.from({length:7},(_,i)=>`（${i+1}）职责成果${i+1}：`+`第${i+1}项保留具体行动、用户增长指标4990万到8710万、作者工具与审核流程。`.repeat(3));
const second='第二家公司职责：独立建设企业管理后台，服务另一组用户，不得并入第一家公司。';
const lines=['姓名：虚构长文用户','工作经历','公司：虚构公司甲','职位：产品经理',intro,...bullets,'公司：虚构公司乙','职位：高级产品经理',second];
async function document(){
 const zip=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});
 await zip.add('[Content_Types].xml',new TextReader('<Types/>'));
 await zip.add('word/document.xml',new TextReader('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+lines.map(line=>'<w:p><w:r><w:t>'+line+'</w:t></w:r></w:p>').join('')+'</w:body></w:document>'));
 return Buffer.from(await zip.close());
}
async function setup(omitBody:boolean){
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-long-description-')),false);const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
 const endpoint='https://ai.fixture.test/v1/chat/completions';await callBackground(app,'AI_CONFIGURE',{enabled:true,endpoint,model:'fixture-model',apiKey:'fictional-long-body-key'});
 await f.worker.evaluate(({endpoint,omitBody,intro,second})=>{
  const original=fetch,scope=self as any;scope.longCalls=0;
  globalThis.fetch=async(input:any,init?:RequestInit)=>{
   if(String(input)!==endpoint)return original(input,init);scope.longCalls++;scope.longRequest=JSON.parse(String(init?.body));
   const candidate=(record:string,field:string,value:string,quote=value)=>({section:'workExperiences',record,field,value,quote});
   const entries=[{section:'personal',record:null,field:'fullName',value:'虚构长文用户',quote:'姓名：虚构长文用户'},candidate('work-1','company','虚构公司甲'),candidate('work-1','title','产品经理'),omitBody?candidate('work-1','description',intro):{section:'workExperiences',record:'work-1',field:'description',sourceSpans:[{startLine:5,endLine:12}]},candidate('work-2','company','虚构公司乙'),candidate('work-2','description',second)];
   return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({entries})},finish_reason:'stop'}],usage:{prompt_tokens:800,completion_tokens:200}}));
  };
 },{endpoint,omitBody,intro,second});
 await app.locator('#resume-document-file').setInputFiles({name:'fictional-long-work.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:await document()});
 await app.locator('#btn-import-ai').click();await app.locator('#dialog-confirm').click();await expect(app.locator('#action-dialog-title')).toHaveText('核对AI整理结果');return{f,app};
}
test('AI职责行范围还原七段全文，长文可展开，两家公司不串段',async()=>{
 const{f,app}=await setup(false);try{
  await expect(app.locator('#resume-ai-unassigned-count')).toContainText('未发现较长经历原文遗漏');
  await expect(app.locator('.resume-ai-candidate').filter({hasText:'work-1 / 工作职责'}).locator('summary').first()).toContainText('展开完整内容');
  await app.locator('#dialog-confirm').click();await app.locator('#btn-continue-resume').click();await expect(app.locator('#draft-save-status')).toContainText('已自动保存');
  const data=(await getState(app)).editorDrafts[0]!.data;expect(data.workExperiences?.[0]?.description).toBe([intro,...bullets].join('\n'));expect(data.workExperiences?.[1]?.description).toBe(second);expect(data.workExperiences?.[0]?.description).not.toContain('第二家公司');
  const payload=await f.worker.evaluate(()=>JSON.parse((self as any).longRequest.messages[1].content));expect(payload.lines[4]).toEqual({line:5,text:intro});expect(await f.worker.evaluate(()=>(self as any).longCalls)).toBe(1);
 }finally{await f.context.close();}
});
test('模型只返回概述时显示七段遗漏，手动补入正确经历，不额外调用模型',async()=>{
 const{f,app}=await setup(true);try{
  await expect(app.locator('.resume-unassigned-block')).toHaveCount(7);await expect(app.locator('#resume-ai-unassigned-count')).toContainText('还有 7 段');expect(await app.locator('#action-dialog').evaluate(dialog=>dialog.scrollTop)).toBe(0);
  const output=path.resolve(ROOT,'../../outputs/validation');mkdirSync(output,{recursive:true});await app.locator('#action-dialog').screenshot({path:path.join(output,'ApplyGo-0.15.1-unassigned-work.png')});
  for(let i=0;i<7;i++){const row=app.locator('.resume-unassigned-block').first();await expect(row.locator('[data-action="append-resume-block"]')).toBeDisabled();await row.locator('select').selectOption(JSON.stringify(['workExperiences','work-1']));await row.locator('[data-action="append-resume-block"]').click();}
  await expect(app.locator('.resume-unassigned-block')).toHaveCount(0);await app.locator('#dialog-confirm').click();await app.locator('#btn-continue-resume').click();await expect(app.locator('#draft-save-status')).toContainText('已自动保存');
  const data=(await getState(app)).editorDrafts[0]!.data;expect(data.workExperiences?.[0]?.description).toBe([intro,...bullets].join('\n'));expect(data.workExperiences?.[1]?.description).toBe(second);expect(await f.worker.evaluate(()=>(self as any).longCalls)).toBe(1);expect((await getState(app)).profiles).toHaveLength(0);
 }finally{await f.context.close();}
});
