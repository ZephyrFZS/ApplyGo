import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createFullCoverageProfiles} from '../../fixtures/full-coverage';
import {launchExtension,appUrl,callBackground,getState,findDemoTab,DEMO_ORIGIN,runFill} from './helpers';

for(const scenario of ['all','subset','different','missing','duplicate','disabled-group','rollback','scalar','extra-late','disabled-fieldset'] as const)test(`原生多选列表 ${scenario}`,async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-native-multi-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));const file=createFullCoverageProfiles().baseline!;
  await app.locator('#profile-file').setInputFiles({name:'fictional.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(file))});
  await app.getByRole('button',{name:'校验并导入',exact:true}).click();await app.locator('#import-review-standard').check();
  for(const c of await app.locator('.import-additional-review').all())await c.check();await app.locator('#btn-confirm-import').click();
  const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');
  const label=scenario==='scalar'?'所在地':'期望工作城市';
  const options=`<option value="hz" ${scenario==='subset'?'selected':''}>杭州</option><option value="sh">上海</option>${scenario==='missing'?'':scenario==='disabled-group'?'<optgroup disabled label="不可选"><option value="bj">北京</option></optgroup>':'<option value="bj">北京</option>'}${scenario==='duplicate'?'<option value="hz2">杭州</option>':''}<option value="sz" ${scenario==='different'?'selected':''}>深圳</option>`;
  await site.setContent(`<style>select{width:350px;height:150px}</style><h2>${scenario==='scalar'?'基本信息':'求职意向'}</h2><label for="cities">${label}</label><select id="cities" multiple>${options}</select>`);
  if(scenario==='disabled-fieldset')await site.locator('select').evaluate(s=>{const box=document.createElement('fieldset');box.disabled=true;s.before(box);box.append(s)});
  if(scenario==='rollback')await site.evaluate(()=>document.querySelector('select')!.addEventListener('change',()=>setTimeout(()=>{for(const o of document.querySelector('select')!.options)o.selected=false;},50)));
  if(scenario==='extra-late')await site.evaluate(()=>document.querySelector('select')!.addEventListener('change',()=>setTimeout(()=>{document.querySelector<HTMLOptionElement>('option[value=sz]')!.selected=true;},100)));
  const tab=await findDemoTab(app,'edge-cases.html');const {snapshot}=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!);
  const field=snapshot.report.fields.find(x=>x.label===label)!;expect(field).toBeTruthy();
  const selected=()=>site.locator('select').evaluate(s=>Array.from((s as HTMLSelectElement).selectedOptions).map(o=>o.textContent));
  if(scenario==='all'||scenario==='subset'){expect(field.outcome).toBe('filled');expect(await selected()).toEqual(['杭州','上海','北京']);}
  else if(scenario==='different'){expect(field.outcome).toBe('preserved');expect(await selected()).toEqual(['深圳']);}
  else if(scenario==='extra-late'){expect(field.outcome).not.toBe('filled');expect(await selected()).toContain('深圳');}
  else{expect(field.outcome).not.toBe('filled');expect(await selected()).toEqual([]);}
  if(scenario==='scalar')expect(field.reasonCode).toBe('REQUIRES_USER_ACTION');
 }finally{await f.context.close();}
});
