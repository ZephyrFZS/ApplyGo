import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {launchExtension,appUrl,importDemoProfile,getState,DEMO_ORIGIN,findDemoTab,runFill} from './helpers';
for(const mode of ['scan','fill']as const)test(`相邻声明和独立区号保护 ${mode}`,async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-adjacent-')),false);
 try{
 const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);
 const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');
 await site.setContent(`<style>input{width:200px;height:25px}label{display:inline-block}div{margin:8px}</style><h2>基本信息</h2>
 <div class="info_box"><div class="subtitle">手机号码*</div><div class="tip">建议使用注册号码</div><div class="input_box"><div class="el-select"><div class="el-input"><input id="prefix" readonly value="+86"></div></div><div class="el-input"><input id="phone" placeholder="请填写您的手机号码"></div><div class="phoneTip">手机号未验证</div></div></div>
 <div>产品 应届毕业生</div><div class="bottom_box terms"><label><span><input id="privacy" type="checkbox" checked></span></label><div>我已阅读并同意 <a>招聘隐私政策</a>，承诺资料真实可信。</div></div>
 <div><label><input id="plain" type="checkbox"></label><span>是否接受出差</span></div>
 <div><label><input id="explicit" type="checkbox" aria-label="明确标签"></label><span>同意隐私政策</span></div>
 <div><input id="multi-a" type="checkbox"><input id="multi-b" type="checkbox"><span>同意错误归属</span></div>
 <div><label><input id="hidden" type="checkbox" aria-label="可见选择"></label><span hidden>同意隐藏协议</span></div>
 <script>window.clicks=0;document.querySelector('#privacy').onclick=()=>window.clicks++;window.prefixChanges=0;document.querySelector('#prefix').onchange=()=>window.prefixChanges++;</script>`);
 const tab=await findDemoTab(app,'edge-cases.html');const {snapshot}=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'scan');
 const privacy=snapshot.descriptors.find(d=>d.label.includes('我已阅读并同意'));expect(privacy?.controlKind).toBe('unsupported');expect(privacy?.unsupportedReason).toContain('自己确认');
 const prefix=snapshot.descriptors.find(d=>d.label==='手机国际区号');expect(prefix?.controlKind).toBe('unsupported');expect(prefix?.unsupportedReason).toContain('独立区号来源');
 expect(snapshot.descriptors.some(d=>d.label==='手机号码*')).toBe(true);
 expect(snapshot.descriptors.some(d=>d.label==='是否接受出差'&&d.controlKind==='checkbox')).toBe(true);
 expect(snapshot.descriptors.some(d=>d.label==='明确标签'&&d.controlKind==='checkbox')).toBe(true);
 expect(snapshot.descriptors.some(d=>d.label==='同意错误归属')).toBe(false);
 expect(snapshot.descriptors.some(d=>d.label.includes('隐藏协议'))).toBe(false);
 if(mode==='fill'){
 await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'fill');
 await expect(site.locator('#privacy')).toBeChecked();await expect(site.locator('#prefix')).toHaveValue('+86');
 expect(await site.evaluate(()=>({clicks:(window as any).clicks,changes:(window as any).prefixChanges}))).toEqual({clicks:0,changes:0});
 await expect(site.locator('#phone')).not.toHaveValue('');
 }
 }finally{await f.context.close()}
});
