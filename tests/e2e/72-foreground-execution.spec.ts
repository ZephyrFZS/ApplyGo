import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {createFullCoverageProfiles} from '../../fixtures/full-coverage';
import {launchExtension,appUrl,callBackground,getState,findDemoTab,DEMO_ORIGIN,waitForRun} from './helpers';

// Models the observed distinction: an inactive application tab cannot finish
// opening its interactive popup. The test does not assert browser timer internals.
const html=`<style>input{width:350px;height:32px}.el-cascader__suggestion-item{padding:10px}</style><h2>基本信息</h2><label for="city">当前所处地</label><div class="el-cascader"><div class="el-input"><input id="city" class="el-input__inner"></div></div><div class="el-cascader__dropdown" style="display:none"><ul class="el-cascader__suggestion-list"></ul></div><script>
const input=document.querySelector('input'),popup=document.querySelector('.el-cascader__dropdown'),list=popup.querySelector('ul');let formal='';
function close(){popup.style.display='none';input.setAttribute('aria-expanded','false');input.value=formal}
input.onclick=async()=>{if(!await window.__applicationTabIsActive())return;input.setAttribute('aria-expanded','true');popup.style.display='block'};
input.oninput=async()=>{if(!await window.__applicationTabIsActive())return;list.innerHTML='';const li=document.createElement('li');li.className='el-cascader__suggestion-item';li.textContent='中国大陆 / 浙江省 / 杭州市';li.onclick=()=>{formal=li.textContent;close()};list.append(li)};
input.onkeydown=e=>{if(e.key==='Escape')close()};document.body.addEventListener('mouseup',e=>{if(e.target===document.body)close()});</script>`;
for(const mode of ['scan','retry','fill']as const)test(`工作台执行前台边界 ${mode}`,async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-foreground-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));const profile=createFullCoverageProfiles().baseline!;
  await app.locator('#profile-file').setInputFiles({name:'fictional.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(profile))});
  await app.getByRole('button',{name:'校验并导入',exact:true}).click();await app.locator('#import-review-standard').check();for(const c of await app.locator('.import-additional-review').all())await c.check();await app.locator('#btn-confirm-import').click();await callBackground(app,'SET_DROPDOWN_FEATURE',{enabled:true});
  const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');await site.setContent(html);const target=await findDemoTab(app,'edge-cases.html');
  await site.exposeFunction('__applicationTabIsActive',()=>f.worker.evaluate(async id=>(await chrome.tabs.get(id)).active,target.tabId));
  await app.evaluate(async()=>{const current=await chrome.tabs.getCurrent();await chrome.tabs.update(current!.id!,{active:true})});
  const active=()=>app.evaluate(async id=>(await chrome.tabs.get(id)).active,target.tabId);expect(await active()).toBe(false);
  const p=await callBackground<{runId:string}>(app,'PREPARE_RUN',{targetTabId:target.tabId,profileVersionId:(await getState(app)).activeProfileVersionId,mode:'scan'});
  const scan=await callBackground<any>(app,'GET_RUN',{runId:p.runId});const field=scan.report.fields.find((x:any)=>x.label==='当前所处地');
  if(mode==='scan'){expect(await active()).toBe(false);await expect(site.locator('input')).toHaveValue('');return;}
  if(mode==='retry'){
   const result=await callBackground<any>(app,'RETRY_FIELD',{runId:p.runId,fieldId:field.fieldId,source:field.source,remember:false,overwriteExisting:false});expect(result.verified).toBe(true);
  }else{
   const started=await callBackground<{runId:string}>(app,'FILL_FROM_RUN',{runId:p.runId});const done=await waitForRun(app,started.runId);expect(done.report.fields.find(x=>x.label==='当前所处地')?.outcome).toBe('filled');
  }
  expect(await active()).toBe(true);await expect(site.locator('input')).toHaveValue('中国大陆 / 浙江省 / 杭州市');
 }finally{await f.context.close();}
});
