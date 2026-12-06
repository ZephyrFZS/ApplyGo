import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createFullCoverageProfiles} from '../../fixtures/full-coverage';
import {launchExtension,appUrl,getState,DEMO_ORIGIN,findDemoTab,runFill} from './helpers';
const row=(label:string,control:string)=>`<div class="form-item form-item--phoenix"><div class="form-item__title"><label class="form-item__text">${label}</label></div><div class="form-item__control">${control}</div></div>`;
for(const scenario of ['old-missing','editor','existing','manual'])test(`独立学位 ${scenario}`,async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-academic-degree-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
  const profile=createFullCoverageProfiles().baseline!;
  // One in-progress master record: a degree must never be derived from its level or future end date.
  profile.data.education=[profile.data.education[0]!];
  profile.data.fieldAuthorizations=[];
  if(['existing','manual'].includes(scenario))profile.data.education[0]!.academicDegree='MBA';
  if(scenario==='manual')profile.data.fieldAuthorizations.push({source:{section:'education',recordId:profile.data.education[0]!.id,field:'academicDegree'},fillPolicy:'manual',sensitive:false,decisionField:false,confirmedAt:null,applicableDomains:[]});
  await app.locator('#profile-file').setInputFiles({name:'fictional.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(profile))});
  await app.getByRole('button',{name:'校验并导入',exact:true}).click();await app.locator('#import-review-standard').check();
  for(const check of await app.locator('.import-additional-review').all())await check.check();
  await app.locator('#btn-confirm-import').click();await expect.poll(async()=>(await getState(app)).activeProfileVersionId).not.toBeNull();
  if(scenario==='editor'){
   await app.getByRole('button',{name:'编辑',exact:true}).last().click();
   await expect(app.locator('[data-path="education.0.academicDegree"]')).toHaveValue('');
   await app.locator('[data-path="education.0.academicDegree"]').fill('MBA');
   await app.locator('#review-standard-facts').check();await app.locator('#btn-save-profile').click();
   await expect(app.locator('#view-profiles')).toBeVisible();
   const state=await getState(app);expect(state.profiles.find(p=>p.profileVersionId===state.activeProfileVersionId)?.data.education[0]?.academicDegree).toBe('MBA');
  }
  const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');
  await site.setContent(`<meta name="applygo-beisen-fixture" content="true"><style>input{height:30px}.phoenix-select{min-height:35px}.phoenix-selectList__listItem{padding:10px}</style><section class="beisen-section"><h2 class="beisen-section-heading">个人信息</h2>${row('邮箱','<input class="phoenix-input__input">')}</section><section class="beisen-section"><h2 class="beisen-section-heading">教育经历</h2><div class="beisen-record">${row('学校名称','<input class="phoenix-input__input">')}${row('学历','<input class="phoenix-input__input" value="硕士研究生">')}${row('学位',`<div id="degree-root" class="phoenix-select"><input id="degree" class="phoenix-select__input" value="${scenario==='existing'?'学士':''}">${scenario==='existing'?'<span class="phoenix-select__tipEle">学士</span>':''}</div>`)}</div></section><script>const root=document.getElementById('degree-root'),input=document.getElementById('degree');window.picks=0;root.onclick=()=>{const layer=document.createElement('div');layer.className='common-unmodeled-layer';layer.innerHTML='<div class="phoenix-selectList"><div class="phoenix-selectList__listItem">学士</div><div class="phoenix-selectList__listItem">硕士</div><div class="phoenix-selectList__listItem">MBA</div></div>';document.body.append(layer);for(const item of layer.querySelectorAll('.phoenix-selectList__listItem'))item.onclick=()=>{window.picks++;input.value=item.textContent;input.dataset.selectedValue=item.textContent;layer.remove();};};document.body.onmousedown=e=>{if(e.target===document.body)document.querySelectorAll('.common-unmodeled-layer').forEach(n=>n.remove());};</script>`);
  const tab=await findDemoTab(app,'edge-cases.html');const {snapshot}=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!);
  const degree=snapshot.report.fields.find(f=>f.label==='学位')!;
  expect(snapshot.descriptors.find(d=>d.label==='学位')?.section).toBe('education');
  if(scenario!=='old-missing')expect(degree.source?.field).toBe('academicDegree');
  if(scenario==='old-missing'){
   expect(degree.reasonCode).toBe('SOURCE_MISSING');await expect(site.locator('#degree')).toHaveValue('');
  }else if(scenario==='manual'){
   expect(degree.outcome).not.toBe('filled');await expect(site.locator('#degree')).toHaveValue('');expect(await site.evaluate(()=>(window as any).picks)).toBe(0);
  }else if(scenario==='existing'){
   expect(degree.reasonCode).toBe('EXISTING_VALUE');await expect(site.locator('#degree')).toHaveValue('学士');expect(await site.evaluate(()=>(window as any).picks)).toBe(0);
  }else{
   expect(degree.outcome).toBe('filled');await expect(site.locator('#degree')).toHaveValue('MBA');
  }
 }finally{await f.context.close();}
});
