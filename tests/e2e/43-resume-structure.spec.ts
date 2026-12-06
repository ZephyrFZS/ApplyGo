import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';import path from 'node:path';import {tmpdir} from 'node:os';
import {ZipWriter,Uint8ArrayWriter,TextReader} from '@zip.js/zip.js';
import {launchExtension,appUrl,getState} from './helpers';
test('分行Word按记录组装，缺学历保留预览，未知分区不串入实习，草稿刷新不丢失',async()=>{
 const lines=['姓名：虚构结构用户','教育背景','示例大学（QS:19）','硕 士','信息技术（计算机科学）','2025.05–2026.10','待补大学（未知学历）','软件工程','2021–2024','工作经历','示例资讯｜事业部 · 产品组','浙江 杭州','产品经理（中后台）','2021.06–2024.08','负责正式工作交付。','实习经历','公司：示例实习公司','职位：产品助理','负责实习交付。','硕士毕业设计项目','核验看板｜IT 毕业设计（HD） 2026.06–2026.08','负责独立项目交付。','在校任职与荣誉','学生会办公室副主任','综合素质','组织与协调能力'];
 const zip=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});await zip.add('[Content_Types].xml',new TextReader('<Types/>'));await zip.add('word/document.xml',new TextReader('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+lines.map(t=>`<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('')+'</w:body></w:document>'));
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-structure-')),false);try{
 const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await app.locator('#resume-document-file').setInputFiles({name:'fictional-structure.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:Buffer.from(await zip.close())});
 await expect(app.locator('#resume-partial-records')).toContainText('待补大学');await expect(app.locator('#resume-partial-records')).toContainText('缺少明确学历');await expect(app.locator('#resume-unresolved-sections')).toContainText('学生会办公室副主任');expect((await getState(app)).editorDrafts).toHaveLength(0);
 await app.locator('#btn-continue-resume').click();await expect(app.locator('#draft-save-status')).toContainText('已自动保存');await app.reload();await expect(app.getByLabel('学校',{exact:true})).toHaveValue('示例大学');
 await expect(app.locator('#editor-unresolved-segments')).toContainText('在校任职与荣誉');
 await app.locator('#editor-unresolved-segments summary',{hasText:'归入…'}).first().click();
 app.once('dialog',(dialog)=>dialog.accept());
 await app.locator('#editor-unresolved-segments button',{hasText:'项目经历'}).first().click();
 await expect(app.locator('#editor-pending-import')).toContainText('已归入「项目经历」待补');
 await app.getByRole('button',{name:'返回待补列表',exact:true}).click();
 await expect(app.locator('#editor-pending-import')).toContainText('写入到项目经历');
 await expect(app.locator('#editor-pending-import')).toContainText('学生会');
 await expect(app.locator('#draft-save-status')).toContainText('已自动保存');
 const state=await getState(app),data=state.editorDrafts[0]!.data;expect(data.education[0]).toMatchObject({major:'信息技术（计算机科学）',degreeLevel:'master',startDate:{year:2025,month:5},endDate:{year:2026,month:10}});expect(data.education).toHaveLength(1);expect(data.workExperiences![0]).toMatchObject({company:'示例资讯',city:'杭州',title:'产品经理（中后台）',description:'负责正式工作交付。'});expect(data.internships[0]!.description).toBe('负责实习交付。');expect(data.projects[0]!.description).not.toContain('学生会');expect(state.editorDrafts[0]!.importReview!.records.some((record)=>record.section==='projects'&&(record.sourceText?.includes('学生会')||record.label.includes('学生会')||Object.values(record.fields).some((value)=>value.includes('学生会'))))).toBe(true);expect(state.profiles).toHaveLength(0);
 await app.locator('#btn-save-profile').click();await expect(app.locator('#view-profiles')).toBeVisible();const saved=(await getState(app)).profiles[0]!.data;expect(saved.education).toHaveLength(1);expect(saved.projects).toHaveLength(1);expect(saved.fieldAuthorizations.find(p=>p.source.field==='fullName')!.confirmedAt).not.toBeNull();expect(saved.fieldAuthorizations.filter(p=>p.sensitive||p.fillPolicy==='confirm').every(p=>p.confirmedAt===null)).toBe(true);
 }finally{await f.context.close();}
});
