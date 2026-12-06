import {test,expect} from '@playwright/test';import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {createFullCoverageProfiles} from '../../fixtures/full-coverage';
import {launchExtension,appUrl,callBackground,getState,findDemoTab,DEMO_ORIGIN,runFill} from './helpers';
for(const mode of ['fill','duplicate','disabled','existing','feature-off','missing-menu']as const)test(`按钮式考试下拉 ${mode}`,async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-exam-')),false);
 try{
 const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await app.locator('#profile-file').setInputFiles({name:'fictional.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createFullCoverageProfiles().baseline))});
 await app.getByRole('button',{name:'校验并导入',exact:true}).click();await app.locator('#import-review-standard').check();for(const c of await app.locator('.import-additional-review').all())await c.check();await app.locator('#btn-confirm-import').click();
 if(mode!=='feature-off')await callBackground(app,'SET_DROPDOWN_FEATURE',{enabled:true});
 const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');
 await site.setContent(`<style>input{height:28px}li{padding:10px}span[role=button]{display:inline-block;width:160px;padding:10px}</style><nav><div class="el-dropdown"><span role="button" aria-haspopup="list" aria-controls="nav-menu">求职攻略</span></div></nav><h2>语言能力</h2><div class="info_box"><div class="subtitle">外语考试/等级*</div><div class="input_box"><div class="el-dropdown"><span id="exam" role="button" aria-haspopup="list" aria-controls="exam-menu">${mode==='existing'?'TOEFL':'请选择'}</span></div><div class="el-input"><input id="score" placeholder="请填写分数"></div></div></div>
 <ul id="${mode==='missing-menu'?'unrelated-menu':'exam-menu'}" class="el-dropdown-menu" style="display:none"><li class="el-dropdown-menu__item">CET-4</li><li class="el-dropdown-menu__item ${mode==='disabled'?'is-disabled':''}">IELTS</li>${mode==='duplicate'?'<li class="el-dropdown-menu__item">IELTS</li>':''}</ul>
 <script>const b=document.querySelector('#exam'),m=document.querySelector('ul');b.onclick=()=>m.style.display=m.style.display==='none'?'block':'none';for(const n of m.querySelectorAll('li'))n.onclick=()=>{if(n.classList.contains('is-disabled'))return;b.textContent=n.textContent;m.style.display='none'};</script>`);
 const tab=await findDemoTab(app,'edge-cases.html');const scan=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'scan');
 expect(scan.snapshot.descriptors).toHaveLength(mode==='feature-off'?1:2);
 const score=scan.snapshot.descriptors.find(d=>d.label==='语言考试分数');expect(score?.controlKind).toBe('unsupported');expect(score?.unsupportedReason).toContain('避免串用');
 if(mode==='feature-off'){expect(scan.snapshot.descriptors.some(d=>d.label==='语言证书')).toBe(false);await expect(site.locator('#exam')).toHaveText('请选择');return;}
 const exam=scan.snapshot.report.fields.find(d=>d.label==='语言证书');expect(exam?.source).toEqual({section:'languages',recordId:'full-language-2',field:'certificate'});
 const done=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'fill');const out=done.snapshot.report.fields.find(d=>d.label==='语言证书');
 if(mode==='fill'){expect(out?.outcome).toBe('filled');await expect(site.locator('#exam')).toHaveText('IELTS');}
 else if(mode==='existing'){expect(out?.outcome).toBe('preserved');await expect(site.locator('#exam')).toHaveText('TOEFL');}
 else {expect(out?.outcome).not.toBe('filled');await expect(site.locator('#exam')).toHaveText('请选择');}
 await expect(site.locator('#score')).toHaveValue('');
 }finally{await f.context.close()}
});
