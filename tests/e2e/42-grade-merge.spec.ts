import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {ZipWriter,Uint8ArrayWriter,TextReader} from '@zip.js/zip.js';
import {appUrl,callBackground,getState,launchExtension} from './helpers';
const lines=['姓名：虚构成绩用户','求职意向：产品经理｜3年经验｜随时到岗','教育经历','学校：虚构成绩大学','学历：硕士','专业：原文专业','WAM 76','专业技能','具备SQL分析、需求梳理和交互设计能力。'];
async function doc(){const zip=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});await zip.add('[Content_Types].xml',new TextReader('<Types/>'));await zip.add('word/document.xml',new TextReader('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+lines.map(t=>`<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('')+'</w:body></w:document>'));return Buffer.from(await zip.close());}
test('WAM本地导入可编辑保存；AI补全不丢技能意向、错误GPA被拦截、手工冲突可选择',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-grade-merge-')),false);try{
 const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
 await app.locator('#resume-document-file').setInputFiles({name:'fictional-grade.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:await doc()});await app.locator('#btn-continue-resume').click();
 await expect(app.getByLabel('成绩类型',{exact:true})).toHaveValue('wam');await expect(app.getByLabel('学业成绩',{exact:true})).toHaveValue('76');await expect(app.getByLabel('成绩满分（仅填原文明确值）',{exact:true})).toHaveValue('');
 await app.getByLabel('专业',{exact:true}).fill('本人修改专业');
 const endpoint='https://ai.fixture.test/v1/chat/completions';await callBackground(app,'AI_CONFIGURE',{enabled:true,endpoint,model:'fixture-model',apiKey:'fictional-grade-key'});
 await f.worker.evaluate(endpoint=>{const original=fetch;const scope=self as any;scope.gradeCalls=0;globalThis.fetch=async(input:any,init?:RequestInit)=>{if(String(input)!==endpoint)return original(input,init);scope.gradeCalls++;scope.gradeRequest=JSON.parse(String(init?.body));const entry=(field:string,value:string,quote:string)=>({section:'education',record:'edu-1',field,value,quote});return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({entries:[entry('school','虚构成绩大学','学校：虚构成绩大学'),entry('degreeLevel','硕士','学历：硕士'),entry('major','原文专业','专业：原文专业'),entry('gpa','76','WAM 76'),entry('scoreType','WAM','WAM 76'),entry('score','76','WAM 76')]})},finish_reason:'stop'}],usage:{prompt_tokens:200,completion_tokens:100}}));};},endpoint);
 await app.locator('#btn-editor-ai').click();await app.locator('#dialog-confirm').click();await expect(app.locator('#action-dialog-title')).toHaveText('核对AI整理结果');await expect(app.locator('#action-dialog')).toContainText('学业成绩类型或数值与原文不一致');
 await app.locator('#dialog-confirm').click();await expect(app.locator('#action-dialog-title')).toHaveText('选择如何合并不同内容');await expect(app.locator('#action-dialog')).toContainText('本人修改专业');await expect(app.locator('#action-dialog')).toContainText('原文专业');await expect(app.locator('#action-dialog select').first()).toHaveValue('existing');await app.locator('#dialog-confirm').click();
 // Reopening also verifies that the independent draft was saved, retaining the original.
 await expect(app.locator('#draft-save-status')).toContainText('已自动保存');await app.reload();await expect(app.getByLabel('专业',{exact:true})).toHaveValue('本人修改专业');
 await expect(app.getByLabel('学业成绩',{exact:true})).toHaveValue('76');await expect(app.getByLabel('意向岗位（逗号分隔）',{exact:true})).toHaveValue('产品经理');await expect(app.getByLabel('到岗说明',{exact:true})).toHaveValue('随时到岗');await expect(app.getByLabel('答案',{exact:true})).toHaveValue(/SQL分析/);
 const state=await getState(app);expect(state.editorDrafts).toHaveLength(2);expect(state.profiles).toHaveLength(0);expect(await f.worker.evaluate(()=>(self as any).gradeCalls)).toBe(1);expect(await f.worker.evaluate(()=>(self as any).gradeRequest.messages[0].content)).toContain('never convert WAM to GPA');
 await app.locator('#btn-save-profile').click();await expect(app.locator('#view-profiles')).toBeVisible();const saved=(await getState(app)).profiles[0]!.data;expect(saved.education[0]).toMatchObject({scoreType:'wam',score:'76',gpa:null,major:'本人修改专业'});expect(saved.customFields).toHaveLength(1);expect(saved.fieldAuthorizations.find(p=>p.source.field==='fullName')!.confirmedAt).not.toBeNull();expect(saved.fieldAuthorizations.filter(p=>p.sensitive||p.fillPolicy==='confirm').every(p=>p.confirmedAt===null)).toBe(true);
 }finally{await f.context.close();}
});
