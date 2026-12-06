import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {launchExtension,appUrl,importDemoProfile,getState,DEMO_ORIGIN,findDemoTab,runFill,callBackground} from './helpers';

test('记录legend不遮住分区，多空槽不借默认经历猜填，明确绑定后只写本组并回读',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-record-boundary-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);
  const profile=(await getState(app)).activeProfileVersionId!;
  const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');
  await site.setContent(`<main><form>
   <section><h2>教育经历</h2>
    <fieldset><legend>任意学校甲</legend><label>学校<input id="school-a"></label><label>专业<input id="major-a"></label></fieldset>
    <fieldset><legend>任意学校乙</legend><label>学校<input id="school-b"></label><label>专业<input id="major-b"></label></fieldset>
   </section>
   <section><h2>工作经历</h2><fieldset><legend>教育科技项目公司</legend><label>公司名称<input id="company"></label><label>职位<input id="job"></label></fieldset></section>
   <section><h2>其他信息</h2><fieldset><legend>自定义区块</legend><label>姓名<input id="unknown"></label></fieldset></section>
  </form></main>`);
  const tab=await findDemoTab(app,'edge-cases.html');const {run,snapshot}=await runFill(app,tab.tabId,profile,'scan');
  expect(snapshot.descriptors).toHaveLength(7);
  const education=snapshot.descriptors.filter(d=>d.section==='education');expect(education).toHaveLength(4);
  expect(education[0]!.recordInstanceId).toBe(education[1]!.recordInstanceId);
  expect(education[2]!.recordInstanceId).toBe(education[3]!.recordInstanceId);
  expect(education[0]!.recordInstanceId).not.toBe(education[2]!.recordInstanceId);
  expect(snapshot.descriptors.filter(d=>d.section==='workExperiences')).toHaveLength(2);
  expect(snapshot.descriptors.find(d=>d.label==='姓名')!.section).toBe('unknown');
  for(const d of education)expect(snapshot.report.fields.find(r=>r.fieldId===d.fieldId)?.reasonCode).toBe('AMBIGUOUS_RECORD');
  const result=await callBackground<{filled:number}>(app,'BIND_RECORD',{runId:run.runId,recordInstanceId:education[0]!.recordInstanceId,recordId:'edu-demo-bachelor',remember:false});
  expect(result.filled).toBe(2);
  await expect(site.locator('#school-a')).toHaveValue('示例工程学院');await expect(site.locator('#major-a')).toHaveValue('计算机科学与技术');
  for(const id of ['school-b','major-b','company','job','unknown'])await expect(site.locator('#'+id)).toHaveValue('');
  const after=await callBackground<typeof snapshot>(app,'GET_RUN',{runId:run.runId});
  for(const d of education.slice(0,2))expect(after.report.fields.find(r=>r.fieldId===d.fieldId)).toMatchObject({outcome:'filled',source:{recordId:'edu-demo-bachelor'}});
 }finally{await f.context.close()}
});
