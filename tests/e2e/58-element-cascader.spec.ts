import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createFullCoverageProfiles} from '../../fixtures/full-coverage';
import {launchExtension,appUrl,getState,DEMO_ORIGIN,findDemoTab,runFill,callBackground} from './helpers';

// Element UI structure captured from the live three-column and search popups, not a domain fixture.
function fixture(scenario:string){return `<!doctype html><style>input{width:400px;height:32px}.el-cascader__suggestion-item{padding:12px}</style>
<section><h2>基本信息</h2><div class="info_box"><div class="subtitle">当前所处地</div><div class="el-cascader"><div class="el-input"><input id="location" class="el-input__inner" placeholder="请选择当前所处地"></div></div></div></section>
<div class="el-popper el-cascader__dropdown" style="display:none"><div class="el-cascader-panel"><div class="el-cascader-menu"><ul><li class="el-cascader-node" aria-haspopup="true">中国大陆</li></ul></div></div><ul class="el-cascader__suggestion-list"></ul></div>
<script>
const scenario=${JSON.stringify(scenario)},input=document.getElementById('location'),popup=document.querySelector('.el-cascader__dropdown'),list=document.querySelector('.el-cascader__suggestion-list');
let formal=scenario==='existing'?'中国大陆 / 广东省 / 深圳市':'';input.value=formal;window.picks=0;
if(scenario==='already-open'||scenario==='open-draft'){popup.style.display='block';input.setAttribute('aria-expanded','true');}
if(scenario==='open-draft')input.value='中国大陆 / 浙江省 / 杭州市';
function close(){popup.style.display='none';input.setAttribute('aria-expanded','false');input.value=formal;}
input.onclick=()=>{popup.style.display='block';input.setAttribute('aria-expanded','true');};
input.onkeydown=e=>{if(e.key==='Escape')close();};
input.oninput=()=>{window.searchStarted=true;list.innerHTML='';setTimeout(()=>{
 const names=scenario==='missing'?[]:scenario==='duplicate'?['中国大陆 / 浙江省 / 杭州市','其他地区 / 杭州市']:['中国大陆 / 浙江省 / 杭州市'];
 for(const name of names){const li=document.createElement('li');li.className='el-cascader__suggestion-item';li.textContent=name;list.append(li);li.onclick=()=>{window.picks++;if(scenario!=='draft')formal=name;close();if(scenario==='rollback')setTimeout(()=>{formal='';input.value='';},100);};}
},scenario==='stop'?700:150);};
document.body.addEventListener('mouseup',e=>{if(e.target===document.body)close();});
</script>`;}
for(const scenario of ['normal','duplicate','missing','existing','draft','rollback','stop','off','already-open','open-draft'])test(`Element级联搜索 ${scenario}`,async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-cascader-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
  const profile=createFullCoverageProfiles().baseline!;
  await app.locator('#profile-file').setInputFiles({name:'fictional.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(profile))});
  await app.getByRole('button',{name:'校验并导入',exact:true}).click();await app.locator('#import-review-standard').check();
  for(const check of await app.locator('.import-additional-review').all())await check.check();
  await app.locator('#btn-confirm-import').click();await expect.poll(async()=>(await getState(app)).activeProfileVersionId).not.toBeNull();
  if(scenario!=='off')await callBackground(app,'SET_DROPDOWN_FEATURE',{enabled:true});
  const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');await site.setContent(fixture(scenario));
  const tab=await findDemoTab(app,'edge-cases.html');
  const pending=runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!);
  if(scenario==='stop'){
   await expect.poll(()=>site.evaluate(()=>(window as any).searchStarted)).toBe(true);
   await callBackground(app,'SET_DROPDOWN_FEATURE',{enabled:false});
  }
  const {snapshot}=await pending;
  const field=snapshot.report.fields.find(field=>field.label==='当前所处地')!;
  if(scenario==='normal'||scenario==='already-open'){
   expect(field.outcome).toBe('filled');await expect(site.locator('#location')).toHaveValue('中国大陆 / 浙江省 / 杭州市');
   await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!);
   expect(await site.evaluate(()=>(window as any).picks)).toBe(1);
  }else if(scenario==='open-draft'){
   expect(field.outcome).toBe('preserved');expect(await site.evaluate(()=>(window as any).picks)).toBe(0);
  }else if(scenario==='existing'){
   expect(field.outcome).toBe('preserved');await expect(site.locator('#location')).toHaveValue('中国大陆 / 广东省 / 深圳市');
  }else if(scenario==='duplicate'||scenario==='missing'){
   expect(field.reasonCode).toBe('AMBIGUOUS_OPTION');await expect(site.locator('#location')).toHaveValue('');
  }else if(scenario==='draft'||scenario==='rollback'){
   expect(field.reasonCode).toBe('VALIDATION_FAILED');await expect(site.locator('#location')).toHaveValue('');
  }else if(scenario==='stop')expect(field.reasonCode).toBe('USER_CANCELLED');
  else expect(field.outcome).not.toBe('filled');
  if(['duplicate','missing','existing','stop','off'].includes(scenario))expect(await site.evaluate(()=>(window as any).picks)).toBe(0);
 }finally{await f.context.close();}
});
