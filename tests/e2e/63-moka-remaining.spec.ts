import {test,expect} from '@playwright/test';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {launchExtension,appUrl,importDemoProfile,getState,DEMO_ORIGIN,findDemoTab,runFill,callBackground,ROOT,PROFILE_FIXTURE} from './helpers';

for(const mode of ['birth-month','nested-custom','spaced-years','label-only','pending-reply','scroll-footer','idle-placeholder','portal-custom'] as const){
 test('Moka现场差异 '+mode,async()=>{
  const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'moka-remaining-')),false);
  try{
   const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
   const profile=JSON.parse(readFileSync(PROFILE_FIXTURE,'utf8'));profile.data.personal.workExperience='1年';
   profile.data.education[0].school='示例海外理工大学（虚构）';profile.data.education[0].major='信息系统';
   const file=path.join(mkdtempSync(path.join(tmpdir(),'moka-profile-')),'profile.json');writeFileSync(file,JSON.stringify(profile));await importDemoProfile(app,file);
   const site=await f.context.newPage();let script=readFileSync(path.join(ROOT,'demo/moka-style.js'),'utf8');
   if(mode==='birth-month')script=script.replace('() => renderDays(box, input, year, index + 1)',`() => {input.value=year+'-'+String(index+1).padStart(2,'0')+' (24岁)';input.placeholder='';panel.remove()}`);
   if(mode==='label-only')script=script.replace("input.addEventListener('click', () => {","input.parentElement.addEventListener('click', (e) => {if(e.target!==input.parentElement)return;");
   if(mode==='pending-reply')script=script.replace("const options = JSON.parse(box.dataset.demoSelect || '[]');","const options = ['在校生'];");
   if(mode==='scroll-footer')script='window.__fullNameTrace=[];'+script.replace("firstButton.addEventListener('click', () => {","menu.style.maxHeight='120px';menu.style.overflowY='auto';const spacer=document.createElement('div');spacer.style.height='600px';menu.append(spacer);firstButton.addEventListener('click', () => {const br=firstButton.getBoundingClientRect(),mr=menu.getBoundingClientRect();window.__fullNameTrace.push({name:input.name,stage:'entry-click',top:br.top,bottom:br.bottom,menuTop:mr.top,menuBottom:mr.bottom,scroll:menu.scrollTop});const cy=(br.top+br.bottom)/2;if(cy<mr.top||cy>mr.bottom)return;window.__fullNameTrace.push({name:input.name,stage:'custom-created'});");
   if(mode==='nested-custom'||mode==='label-only'||mode==='scroll-footer')script=script.replace('box.append(menu);','input.parentElement.append(menu);');
   // 实站学校下拉常挂到 body portal；本地复现 getSelectPopup。
   if(mode==='portal-custom')script=script.replace('box.append(menu);','document.body.append(menu);');
   await site.route('**/moka-style.js',r=>r.fulfill({contentType:'application/javascript',body:script}));await site.goto(DEMO_ORIGIN+'/moka-style.html');
   await site.evaluate(mode=>{
    const educationModes=new Set(['nested-custom','label-only','scroll-footer','idle-placeholder','portal-custom']);
    for(const b of document.querySelectorAll('[class*="apply-block-"]'))if(!b.classList.contains(educationModes.has(mode)?'apply-block-education':'apply-block-basic'))b.remove();
    for(const row of document.querySelectorAll('.apply-field-row'))if(!row.querySelector(mode==='birth-month'?'[name=birth]':(mode==='spaced-years'||mode==='pending-reply')?'[name=work-experience]':'input[name="education-school-1"],input[name="education-major-1"]'))row.remove();
    for(const b of document.querySelectorAll('[class*="blockTitle"] button'))b.remove();
    // 实站 idle：学校 placeholder=请选择，label 带独立 class token `select`。
    if(mode==='idle-placeholder'||mode==='portal-custom'){
     const school=document.querySelector<HTMLInputElement>('input[name="education-school-1"]');
     if(school){
      school.placeholder='请选择';
      school.closest('label')?.classList.add('select');
     }
    }
   },mode);
   const tab=await findDemoTab(app,'moka-style.html');
   if(mode==='pending-reply'){const {run,snapshot}=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'scan');const field=snapshot.report.fields[0]!;const reply=await callBackground<any>(app,'RETRY_FIELD',{runId:run.runId,fieldId:field.fieldId,source:field.source,remember:false,overwriteExisting:false});expect(reply.outcome).toMatchObject({outcome:'pending',reasonCode:'AMBIGUOUS_OPTION'});return}
   const {snapshot}=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'fill');
   const fields=snapshot.report.fields;
   expect(fields.every(f=>f.outcome==='filled'),JSON.stringify({fields,trace:await site.evaluate(()=>(window as any).__fullNameTrace)})).toBe(true);
   if(mode==='birth-month'){
    await expect(site.locator('[name=birth]')).toHaveValue('2002-04 (24岁)');expect(snapshot.descriptors[0]?.datePrecision).toBe('month');
   }else if(mode==='spaced-years'){
    await expect(site.locator('[name=work-experience]').locator('..').locator('[data-select-display]')).toHaveText('1 年');
   }else{
    expect(fields).toHaveLength(2);
    if(mode==='scroll-footer'){const trace=await site.evaluate(()=>(window as any).__fullNameTrace);expect(trace.filter((e:any)=>e.stage==='entry-click')).toHaveLength(2);expect(trace.filter((e:any)=>e.stage==='custom-created')).toHaveLength(2);}
    await expect(site.locator('[name=education-school-1]').locator('..').locator('[data-select-display]')).toHaveText('示例海外理工大学（虚构）');
    await expect(site.locator('[name=education-major-1]').locator('..').locator('[data-select-display]')).toHaveText('信息系统');
   }
  }finally{await f.context.close()}
 });
}
