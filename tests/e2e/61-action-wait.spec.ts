import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {launchExtension,appUrl,getState,importDemoProfile,DEMO_ORIGIN,findDemoTab,runFill,callBackground} from './helpers';
for(const scenario of ['paused','stop','equal-error','equal-clear'])test(`动作等待及同值核验 ${scenario}`,async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-wait-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);
  const state=await getState(app),version=state.activeProfileVersionId!,profile=state.profiles.find(p=>p.profileVersionId===version)!;
  const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');
  await site.setContent(`<style>input{height:30px}</style><main><section><h2>个人信息</h2><div class="form-item form-item--phoenix"><label class="form-item__text" for="name">姓名</label><input id="name">${scenario==='equal-error'?'<span class="form-item__error">不支持输入特殊字符</span>':''}</div><div class="form-item form-item--phoenix"><label class="form-item__text" for="email">邮箱</label><input id="email"></div></section><section><h2>自我介绍</h2><label for="intro">自我介绍</label><textarea id="intro"></textarea></section></main>`);
  if(scenario.startsWith('equal'))await site.locator('#name').fill(profile.data.personal.fullName);
  await site.evaluate((mode)=>{
   (window as any).nameWrites=0;document.querySelector('#name')!.addEventListener('input',()=>{(window as any).nameWrites++;});
   if(mode==='equal-clear')document.querySelector('#email')!.addEventListener('input',()=>{(document.querySelector('#name') as HTMLInputElement).value='';});
  },scenario);
  const tab=await findDemoTab(app,'edge-cases.html');await runFill(app,tab.tabId,version,'scan');
  if(scenario==='paused'||scenario==='stop')await f.worker.evaluate(async(tabId)=>{
   await chrome.scripting.executeScript({target:{tabId},func:()=>{
    // Model a background page whose long cleanup timer is suspended.
    const originalTimeout=window.setTimeout.bind(window);
    window.setTimeout=((fn:TimerHandler,ms?:number,...args:any[])=>originalTimeout(fn,ms===2500?60000:ms,...args)) as typeof window.setTimeout;
    (window as any).heldFrames=[];
    window.requestAnimationFrame=(fn)=>{(window as any).heldFrames.push(fn);return 17;};
    window.cancelAnimationFrame=()=>undefined;
   }});
  },tab.tabId);
  const pending=runFill(app,tab.tabId,version);
  if(scenario==='stop'){
   await expect.poll(()=>site.locator('#name').inputValue()).toBe(profile.data.personal.fullName);
   const active=await callBackground<string>(app,'GET_TARGET_RUN',{tabId:tab.tabId});
   await callBackground(app,'CANCEL_RUN',{runId:active});
  }
  const {snapshot}=await pending;const name=snapshot.report.fields.find(f=>f.label==='姓名')!;
  if(scenario==='stop'){
   await f.worker.evaluate(async(tabId)=>{await chrome.scripting.executeScript({target:{tabId},func:()=>{for(const fn of (window as any).heldFrames)fn(100);}});},tab.tabId);
   await expect(site.locator('#email')).toHaveValue('');
   expect(snapshot.report.phase).toBe('cancelled');
  }else if(scenario.startsWith('equal')){
   expect(name.reasonCode).toBe('VALIDATION_FAILED');
   expect(await site.evaluate(()=>(window as any).nameWrites)).toBe(0);
   if(scenario==='equal-clear')await expect(site.locator('#name')).toHaveValue('');
  }else{
   expect(snapshot.report.phase).toBe('completed');expect(name.outcome).toBe('filled');
   await expect(site.locator('#email')).toHaveValue(profile.data.personal.email!);
   expect((name as unknown as {elapsedMs:number}).elapsedMs).toBeLessThan(3000);
   expect(await site.locator('#applygo-toast').count()).toBe(0);
  }
 }finally{await f.context.close();}
});
