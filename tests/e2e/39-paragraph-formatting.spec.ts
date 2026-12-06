import {test,expect} from '@playwright/test';
import {mkdtempSync,mkdirSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {ZipWriter,Uint8ArrayWriter,TextReader} from '@zip.js/zip.js';
import {appUrl,callBackground,getState,launchExtension,ROOT} from './helpers';
const wrapped='负责社区用户关系与创作者相关产品，\n围绕内容供给、关系建立和持续回访\n推进业务，保留增长4990万→8710万。';
const joined=wrapped.replace(/\n/g,'');
async function doc(){const zip=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});await zip.add('[Content_Types].xml',new TextReader('<Types/>'));await zip.add('word/document.xml',new TextReader('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+['姓名：虚构段落用户','工作经历','公司：虚构公司','职位：产品经理',...wrapped.split('\n')].map(line=>'<w:p><w:r><w:t>'+line+'</w:t></w:r></w:p>').join('')+'</w:body></w:document>'));return Buffer.from(await zip.close());}
test('普通和AI导入均整理职责段落，原文和AI行号不变，不增加模型请求',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-paragraph-import-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await app.locator('#resume-document-file').setInputFiles({name:'fictional-wrap.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:await doc()});await app.locator('#btn-continue-resume').click();
  await expect(app.locator('#draft-save-status')).toContainText('已自动保存');expect((await getState(app)).editorDrafts[0]!.data.workExperiences?.[0]?.description).toBe(joined);await expect(app.locator('#resume-source-reference')).toHaveValue(new RegExp(wrapped));
  const endpoint='https://ai.fixture.test/v1/chat/completions';await callBackground(app,'AI_CONFIGURE',{enabled:true,endpoint,model:'fixture-model',apiKey:'fictional-paragraph-key'});
  await f.worker.evaluate(endpoint=>{const original=fetch,scope=self as any;scope.paragraphCalls=0;globalThis.fetch=async(input:any,init?:RequestInit)=>{if(String(input)!==endpoint)return original(input,init);scope.paragraphCalls++;scope.paragraphRequest=JSON.parse(String(init?.body));return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({entries:[{section:'personal',record:null,field:'fullName',value:'虚构段落用户',quote:'姓名：虚构段落用户'},{section:'workExperiences',record:'a',field:'company',value:'虚构公司',quote:'虚构公司'},{section:'workExperiences',record:'a',field:'description',sourceSpans:[{startLine:5,endLine:7}]}]})},finish_reason:'stop'}]}));};},endpoint);
  await app.locator('#btn-editor-ai').click();await app.locator('#dialog-confirm').click();await expect(app.locator('#action-dialog-title')).toHaveText('核对AI整理结果');const row=app.locator('.resume-ai-candidate').filter({hasText:'工作职责'});await row.locator('summary').first().click();await expect(row.locator('.resume-formatted-text')).toHaveText(joined);
  await app.locator('#dialog-confirm').click();await expect.poll(async()=>(await getState(app)).editorDrafts.length).toBe(2);await expect(app.locator('#draft-save-status')).toContainText('已自动保存');const data=(await getState(app)).editorDrafts;expect(data).toHaveLength(2);expect(data.every(d=>d.data.workExperiences?.[0]?.description===joined)).toBe(true);await expect(app.locator('#resume-source-reference')).toHaveValue(new RegExp(wrapped));
  expect(await f.worker.evaluate(()=>(self as any).paragraphCalls)).toBe(1);const source=await f.worker.evaluate(()=>JSON.parse((self as any).paragraphRequest.messages[1].content).lines);expect(source[4]).toEqual({line:5,text:wrapped.split('\n')[0]});
 }finally{await f.context.close();}
});
test('已有草稿段落整理先预览，可取消，确认只改变长文本且原文仍保留',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-paragraph-preview-')),false);
 try{
  const app=await f.context.newPage();const requests:string[]=[];f.context.on('request',request=>{if(/^https?:/.test(request.url()))requests.push(request.url());});await app.goto(appUrl(f.extensionId));await app.locator('#btn-new-profile').click();await app.getByLabel('姓名',{exact:true}).fill('手工内容');await app.getByLabel('内容',{exact:true}).fill(wrapped+'\n（1）独立分项：指标23%→27%。');
  await app.locator('#btn-format-resume').click();await expect(app.locator('#action-dialog-title')).toHaveText('预览段落整理');await expect(app.getByLabel('自我介绍整理前',{exact:true})).toHaveValue(wrapped+'\n（1）独立分项：指标23%→27%。');await expect(app.getByLabel('自我介绍整理后',{exact:true})).toHaveValue(joined+'\n（1）独立分项：指标23%→27%。');
  const output=path.resolve(ROOT,'../../outputs/validation');mkdirSync(output,{recursive:true});await app.locator('#action-dialog').screenshot({path:path.join(output,'ApplyGo-0.15.2-paragraph-preview.png')});
  await app.locator('#dialog-cancel').click();await expect(app.getByLabel('内容',{exact:true})).toHaveValue(wrapped+'\n（1）独立分项：指标23%→27%。');await app.locator('#btn-format-resume').click();await app.locator('#dialog-confirm').click();await expect(app.getByLabel('内容',{exact:true})).toHaveValue(joined+'\n（1）独立分项：指标23%→27%。');await expect(app.getByLabel('姓名',{exact:true})).toHaveValue('手工内容');await expect(app.locator('#draft-save-status')).toContainText('已自动保存');expect((await getState(app)).profiles).toHaveLength(0);expect(requests).toEqual([]);
 }finally{await f.context.close();}
});
