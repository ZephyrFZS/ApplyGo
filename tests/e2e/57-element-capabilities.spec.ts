import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createFullCoverageProfiles} from '../../fixtures/full-coverage';
import {launchExtension,appUrl,getState,DEMO_ORIGIN,findDemoTab,runFill,callBackground} from './helpers';

const row=(label:string,content:string)=>`<div class="info_box"><div class="subtitle">${label}</div><div class="input_box">${content}</div></div>`;
const multi=(id:string)=>`<div class="el-select" id="${id}-root"><div class="el-select__tags"><input class="el-select__input" value="搜索残留"></div><div class="el-input"><input id="${id}" class="el-input__inner" readonly placeholder="请选择"></div></div>`;
const dates=(id:string)=>row('起止时间*',`<div class="el-date-editor el-input el-date-editor--date"><input id="${id}-start" type="text" class="el-input__inner" placeholder="选择日期"></div> - <div class="el-date-editor el-input el-date-editor--date"><input id="${id}-end" type="text" class="el-input__inner" placeholder="选择日期"></div>`);
function fixture(scenario:string){return `<!doctype html><style>input{width:200px;height:28px}.el-select__tags{min-height:20px}.el-select-dropdown__item{height:24px}.selected{font-weight:bold}</style>
<section><h2>意向信息</h2>${row('期望工作城市*',multi('cities'))}${row('开发语言*',multi('languages'))}</section>
<section><h2>教育经历</h2><div class="info_list">${dates('education')}${row('成绩排名','<div class="el-select" id="ranking-root"><div class="el-input"><input id="ranking" class="el-input__inner" readonly></div></div>')}</div></section>
${scenario==='normal'?`<section><h2>实习经历</h2><div class="info_list">${dates('intern')}</div></section><section><h2>项目经历</h2><div class="info_list">${dates('project')}</div></section>`:''}
<script>
window.multiPicks=[];window.received={};
for(const input of document.querySelectorAll('.el-date-editor input'))input.onchange=()=>{if(/^\\d{4}-\\d{2}-\\d{2}$/.test(input.value))window.received[input.id]=input.value;};
for(const id of ['cities','languages']){
 const root=document.getElementById(id+'-root'),input=document.getElementById(id),tags=root.querySelector('.el-select__tags');
 const popup=document.createElement('div');popup.className='el-select-dropdown el-popper is-multiple';popup.style.display='none';document.body.append(popup);
 let chosen=id==='cities'&&${JSON.stringify(scenario)}==='existing'?['深圳']:[];
 function render(){tags.querySelectorAll('.el-select__tags-text').forEach(n=>n.remove());for(const value of chosen){const tag=document.createElement('span');tag.className='el-select__tags-text';tag.textContent=value;tags.append(tag);}}
 const names=id==='cities'?(${JSON.stringify(scenario)}==='missing'?['上海','北京']:['杭州','上海','北京']):['Python','SQL','C++'];
 if(id==='cities'&&${JSON.stringify(scenario)}==='duplicate')names.unshift('杭州');
 for(const name of names){const option=document.createElement('li');option.className='el-select-dropdown__item';option.textContent=name;popup.append(option);option.onclick=()=>{window.multiPicks.push(id+':'+name);chosen=chosen.includes(name)?chosen.filter(v=>v!==name):[...chosen,name];option.classList.toggle('selected');render();};}
 root.onclick=e=>{
  if(e.target!==root&&e.target!==input)return;
  if(popup.style.display==='none'){
   window.multiOpened=true;
   if(id==='cities'&&${JSON.stringify(scenario)}==='stop')setTimeout(()=>popup.style.display='block',700);
   else popup.style.display='block';
  }else{
   popup.style.display='none';
   if(id==='cities'&&${JSON.stringify(scenario)}==='rollback')setTimeout(()=>{chosen=[];render();},100);
  }
 };render();
}
const rank=document.getElementById('ranking'),rankRoot=document.getElementById('ranking-root');
const menu=document.createElement('div');menu.className='el-select-dropdown';menu.style.display='none';document.body.append(menu);
for(const name of ['前5%','前10%','前20%','其他']){const option=document.createElement('li');option.className='el-select-dropdown__item';option.textContent=name;menu.append(option);option.onclick=()=>{rank.value=name;option.classList.add('selected');menu.style.display='none';};}
rankRoot.onclick=()=>{menu.style.display=menu.style.display==='none'?'block':'none';};
</script>`;}

for(const scenario of ['normal','missing','duplicate','existing','rollback','stop','off','precision'])test(`Element集合与日期 ${scenario}`,async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-capabilities-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
  const profile=createFullCoverageProfiles().baseline!;
  if(scenario==='precision')profile.data.education[0]!.endDate={year:2027,month:6};
  await app.locator('#profile-file').setInputFiles({name:'fictional.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(profile))});
  await app.getByRole('button',{name:'校验并导入',exact:true}).click();await app.locator('#import-review-standard').check();
  for(const check of await app.locator('.import-additional-review').all())await check.check();
  await app.locator('#btn-confirm-import').click();await expect.poll(async()=>(await getState(app)).activeProfileVersionId).not.toBeNull();
  if(scenario!=='off')await callBackground(app,'SET_DROPDOWN_FEATURE',{enabled:true});
  const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');await site.setContent(fixture(scenario));
  const tab=await findDemoTab(app,'edge-cases.html');
  const pending=runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!);
  if(scenario==='stop'){
   await expect.poll(()=>site.evaluate(()=>(window as any).multiOpened)).toBe(true);
   await callBackground(app,'SET_DROPDOWN_FEATURE',{enabled:false});
  }
  const {run,snapshot}=await pending;
  const city=snapshot.report.fields.find(field=>field.label==='期望工作城市*')!;
  const languages=snapshot.report.fields.find(field=>field.label==='开发语言*')!;
  const selected=()=>site.locator('#cities-root .el-select__tags-text').allTextContents();
  if(scenario==='off'){
   expect(city.outcome).not.toBe('filled');expect(await selected()).toEqual([]);return;
  }
  expect(snapshot.descriptors.filter(d=>d.label==='开发语言*')).toHaveLength(1);
  expect(city.source).toMatchObject({section:'preferences',field:'preferredCities'});
  if(['normal','precision'].includes(scenario)){
   expect(city.outcome).toBe('filled');expect((await selected()).sort()).toEqual(['上海','北京','杭州']);
  }else if(['missing','duplicate'].includes(scenario)){
   expect(city.reasonCode).toBe('AMBIGUOUS_OPTION');expect((await selected()).sort()).toEqual(['上海','北京']);
   // Resume a partial set without toggling off the already selected choices.
   const picks=await site.evaluate(()=>(window as any).multiPicks.filter((s:string)=>s.startsWith('cities:')).length);
   await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!);
   expect(await site.evaluate(()=>(window as any).multiPicks.filter((s:string)=>s.startsWith('cities:')).length)).toBe(picks);
  }else if(scenario==='existing'){
   expect(city.outcome).toBe('preserved');expect(await selected()).toEqual(['深圳']);
  }else if(scenario==='rollback'){
   expect(city.reasonCode).toBe('VALIDATION_FAILED');expect(await selected()).toEqual([]);
  }else if(scenario==='stop'){
   expect(city.reasonCode).toBe('USER_CANCELLED');expect(await selected()).toEqual([]);
   return;
  }
  expect(languages.outcome).toBe('filled');
  expect((await site.locator('#languages-root .el-select__tags-text').allTextContents()).sort()).toEqual(['Python','SQL']);
  await expect(site.locator('#ranking')).toHaveValue('前10%');
  await expect(site.locator('#education-start')).toHaveValue('2025-09-01');
  if(scenario==='precision'){
   await expect(site.locator('#education-end')).toHaveValue('');
   expect(snapshot.report.fields.some(field=>field.reasonCode==='PRECISION_MISMATCH')).toBe(true);
  }else await expect(site.locator('#education-end')).toHaveValue('2027-06-30');
  if(scenario==='normal'){
   for(const [section,prefix,record] of [['internships','intern',profile.data.internships[0]],['projects','project',profile.data.projects[0]]] as const){
    const descriptor=snapshot.descriptors.find(d=>d.section===section)!;
    await callBackground(app,'BIND_RECORD',{runId:run.runId,recordInstanceId:descriptor.recordInstanceId,recordId:record!.id,remember:false});
    expect(await site.locator('#'+prefix+'-start').inputValue()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await site.locator('#'+prefix+'-end').inputValue()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
   }
  }
 }finally{await f.context.close();}
});
