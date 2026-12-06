import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {launchExtension,appUrl,importDemoProfile,getState,DEMO_ORIGIN,findDemoTab,runFill,callBackground} from './helpers';

const row=(title:string,control:string)=>`<div class="info_box"><div class="subtitle">${title}</div><div class="input_box">${control}</div></div>`;
const text=(id:string)=>`<input id="${id}">`;
function card(suffix:string){return `<div class="experience_box"><div class="experience_title"><span>当前教育经历</span><div>请提供你当前在读的教育信息，如属于已毕业状态，则提供你最高学历的教育信息。</div></div><div class="info_list">
${row('学历*',`<div class="el-select"><div class="el-input"><input class="el-input__inner" id="degree${suffix}" readonly placeholder="请选择学历"></div></div>`)}
${row('学校名称*',`<div class="select"><input class="inp el-input__inner" maxlength="100" id="school${suffix}" placeholder="请输入学校名称"></div>`)}
${row('专业*',`<div class="select"><input class="inp el-input__inner" maxlength="100" id="major${suffix}" placeholder="请输入专业"></div>`)}
${row('起止时间*',text('start'+suffix)+text('end'+suffix))}
<div class="education_more">${row('导师',text('tutor'+suffix))}${row('论文',`<textarea id="paper${suffix}"></textarea>`)}</div></div></div>`;}

for(const multiple of [false,true])test(`字段标题与教育记录边界，multiple=${multiple}`,async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-field-row-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);
  await callBackground(app,'SET_DROPDOWN_FEATURE',{enabled:true});
  const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');
  await site.setContent(`<!doctype html><style>input,textarea{height:30px;width:200px}li{height:30px}</style><ul>
<li><div class="send_title"><span>基础信息</span></div><div class="send_content"><div class="info_list">
<div class="info_box"><div class="subtitle">手机号码*</div><div class="phone-tip">如您是中国大陆籍，建议您使用+86的中国手机号码注册简历</div><div>${text('phone')}</div></div>
<div class="info_box"><div class="subtitle">邮箱*</div><div class="email-tip">建议填写常用的QQ邮箱</div><div>${text('email')}</div></div>
</div></div></li><li><div class="send_title"><span>教育经历</span></div><div class="send_content">${card('-a')}${multiple?card('-b'):''}</div></li></ul>
<div id="popup" class="el-select-dropdown" style="display:none"><li class="el-select-dropdown__item">本科</li></div>
<script>window.received={};document.querySelectorAll('input:not([readonly])').forEach(n=>n.oninput=()=>window.received[n.id]=n.value);
for(const n of document.querySelectorAll('input[readonly]'))n.onclick=()=>{document.getElementById('popup').style.display='block';window.current=n;};
document.querySelector('li.el-select-dropdown__item').onclick=e=>{window.current.value='本科';e.target.classList.add('selected');document.getElementById('popup').style.display='none';};</script>`);
  const tab=await findDemoTab(app,'edge-cases.html');
  const {run,snapshot}=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'scan');
  expect(snapshot.descriptors.some(d=>d.label==='手机号码*')).toBe(true);
  expect(snapshot.descriptors.some(d=>d.label==='邮箱*')).toBe(true);
  expect(snapshot.descriptors.some(d=>d.label.includes('建议填写'))).toBe(false);
  const education=snapshot.descriptors.filter(d=>d.section==='education');
  expect(education).toHaveLength(multiple?14:7);
  const first=education.slice(0,7),second=education.slice(7);
  expect(new Set(first.map(d=>d.recordInstanceId)).size).toBe(1);
  expect(first[0]!.recordInstanceId).not.toBeNull();
  if(multiple)expect(second[0]!.recordInstanceId).not.toBe(first[0]!.recordInstanceId);
  await callBackground(app,'BIND_RECORD',{runId:run.runId,recordInstanceId:first[0]!.recordInstanceId,recordId:'edu-demo-bachelor',remember:false});
  await expect(site.locator('#degree-a')).toHaveValue('本科');
  await expect(site.locator('#school-a')).toHaveValue('示例工程学院');
  await expect(site.locator('#major-a')).toHaveValue('计算机科学与技术');
  expect(await site.evaluate(()=>(window as any).received['school-a'])).toBe('示例工程学院');
  if(multiple)await expect(site.locator('#school-b')).toHaveValue('');
  await expect(site.locator('#phone')).toHaveValue('');await expect(site.locator('#email')).toHaveValue('');
 }finally{await f.context.close();}
});
