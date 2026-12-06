import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createFullCoverageProfiles} from '../../fixtures/full-coverage';
import {launchExtension,appUrl,getState,DEMO_ORIGIN,findDemoTab,runFill,importDemoProfile} from './helpers';
const row=(label:string,content:string)=>`<div class="form-item form-item--phoenix"><div class="form-item__title"><label class="form-item__text">${label}</label></div><div class="form-item__control">${content}</div></div>`;
function fixture(scenario:string){return `<meta name="applygo-beisen-fixture" content="true"><style>.phoenix-select{min-height:32px;width:350px}input{height:30px}.phoenix-selectList__listItem{padding:10px}</style>
<div><section class="beisen-section"><h2 class="beisen-section-heading">个人信息</h2>
${row('姓名','<div class="phoenix-input"><input id="name" class="phoenix-input__input"></div><span id="error" class="form-item__error" style="display:none">不支持输入特殊字符</span>')}
${row('工作年限','<div id="years" class="phoenix-select"><input id="year-input" class="phoenix-select__input"></div>')}
${row('邮箱','<input id="email" class="phoenix-input__input">'+(scenario==='adjacent'?'<span class="form-item__error">其他字段错误</span>':''))}
</section><section class="beisen-section"><h2 class="beisen-section-heading">求职意向</h2>
${row('期望工作城市',`<div id="cities" class="phoenix-select phoenix-select--multi ${scenario==='disabled'?'phoenix-select--disabled':''}">${(scenario==='different'?['深圳市']:['杭州市','上海市','北京市']).map(v=>`<span class="phoenix-select__tag">${v}</span>`).join('')}${scenario==='input-full'?'<input class="phoenix-select__input">':''}</div>`)}
</section></div>
<script>
window.cityClicks=0;document.getElementById('cities').onclick=()=>window.cityClicks++;
const input=document.getElementById('name'),error=document.getElementById('error');
input.oninput=()=>{if(${JSON.stringify(scenario)}==='early')error.style.display='';if(${JSON.stringify(scenario)}==='late')setTimeout(()=>error.style.display='',180);};
const root=document.getElementById('years'),year=document.getElementById('year-input');
root.onclick=()=>{const layer=document.createElement('div');layer.className='common-unmodeled-layer';layer.innerHTML='<div class="phoenix-selectList"><div class="phoenix-selectList__listItem">1年</div><div class="phoenix-selectList__listItem">1-3年</div></div>';document.body.append(layer);for(const item of layer.querySelectorAll('.phoenix-selectList__listItem'))item.onclick=()=>{year.value=item.textContent;year.dataset.selectedValue=item.textContent;root.querySelectorAll('.phoenix-select__tipEle').forEach(n=>n.remove());const tag=document.createElement('span');tag.className='phoenix-select__tipEle';tag.textContent=item.textContent;root.append(tag);layer.remove();};};
document.body.onmousedown=e=>{if(e.target===document.body)document.querySelectorAll('.common-unmodeled-layer').forEach(n=>n.remove());};
</script>`;}
for(const scenario of ['full','input-full','different','disabled','early','late','hidden','adjacent'])test(`Phoenix状态及核验 ${scenario}`,async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-phoenix-state-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
  const profile=createFullCoverageProfiles().baseline!;
  await app.locator('#profile-file').setInputFiles({name:'fictional.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(profile))});
  await app.getByRole('button',{name:'校验并导入',exact:true}).click();await app.locator('#import-review-standard').check();
  for(const check of await app.locator('.import-additional-review').all())await check.check();
  await app.locator('#btn-confirm-import').click();await expect.poll(async()=>(await getState(app)).activeProfileVersionId).not.toBeNull();
  const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');await site.setContent(fixture(scenario));
  const tab=await findDemoTab(app,'edge-cases.html');const version=(await getState(app)).activeProfileVersionId!;
  const {snapshot}=await runFill(app,tab.tabId,version);
  const fields=snapshot.report.fields;
  const name=fields.find(f=>f.label==='姓名')!,city=fields.find(f=>f.label==='期望工作城市')!;
  expect(snapshot.descriptors.filter(d=>d.label==='期望工作城市')).toHaveLength(1);
  expect(snapshot.descriptors.find(d=>d.label==='期望工作城市')).toMatchObject({controlKind:'combobox',evidence:{componentId:'beisen-phoenix-area-multi'}});
  expect(fields.find(f=>f.label==='工作年限')?.outcome).toBe('filled');
  await expect(site.locator('#year-input')).toHaveValue('1年');
  if(['early','late'].includes(scenario)){
   expect(name).toMatchObject({reasonCode:'VALIDATION_FAILED',detail:{code:'page_validation'}});
  }else expect(name.outcome).toBe('filled');
  if(scenario==='different')expect(city.reasonCode).toBe('EXISTING_VALUE');
  else if(scenario==='disabled')expect(city.outcome).not.toBe('filled');
  else expect(city.reasonCode).toBe('VALUE_ALREADY_EQUAL');
  expect(await site.evaluate(()=>(window as any).cityClicks)).toBe(0);
  if(scenario==='full'){
   const again=await runFill(app,tab.tabId,version);
   expect(again.snapshot.report.fields.find(f=>f.label==='期望工作城市')?.reasonCode).toBe('VALUE_ALREADY_EQUAL');
   expect(await site.locator('#cities input').count()).toBe(0);
  }
 }finally{await f.context.close();}
});


test('Phoenix确认后移除input仍核验并可重扫',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-phoenix-remove-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
  await importDemoProfile(app);
  const version=(await getState(app)).activeProfileVersionId!;
  const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/beisen-style.html');
  await site.evaluate(()=>{
   for(const section of document.querySelectorAll('.beisen-section')){
    if(section.querySelector('.beisen-section-heading')?.textContent!=='求职意向'){section.remove();continue;}
    for(const item of section.querySelectorAll('.form-item'))if(!['期望工作城市','到岗时间'].includes(item.querySelector('.form-item__text')?.textContent??''))item.remove();
   }
   const root=document.querySelector('.phoenix-select--multi')!;
   new MutationObserver(()=>{if(root.querySelectorAll('.phoenix-select__tipEle').length===2)root.querySelector('input')?.remove();}).observe(root,{childList:true,subtree:true});
  });
  const tab=await findDemoTab(app,'beisen-style.html');
  const first=await runFill(app,tab.tabId,version);
  expect(first.snapshot.report.fields.find(f=>f.label==='期望工作城市')?.outcome).toBe('filled');
  expect(await site.locator('.phoenix-select--multi input').count()).toBe(0);
  const second=await runFill(app,tab.tabId,version);
  expect(second.snapshot.report.fields.find(f=>f.label==='期望工作城市')?.reasonCode).toBe('VALUE_ALREADY_EQUAL');
 }finally{await f.context.close();}
});
