import {test,expect} from '@playwright/test';import {mkdtempSync} from 'node:fs';import path from 'node:path';import {tmpdir} from 'node:os';
import {launchExtension,appUrl,importDemoProfile,DEMO_ORIGIN,findDemoTab,runFill,getState} from './helpers';
test('真实扫描诊断只进详情，弹窗提示与结果分组一致且可继续处理',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-user-feedback-')),false);
 try{const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');const tab=await findDemoTab(app,'edge-cases.html');const run=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'scan');expect(run.snapshot.notes.some(n=>n.includes('|dp='))).toBe(true);
 const popup=await f.context.newPage();await popup.addInitScript(({tabId,url})=>{const original=chrome.runtime.sendMessage.bind(chrome.runtime);chrome.runtime.sendMessage=((message:any,...args:any[])=>message.type==='GET_TARGET_TAB'?Promise.resolve({ok:true,data:{tabId,url,title:'虚构验收',injectable:true,message:null}}):original(message,...args)) as typeof chrome.runtime.sendMessage;},{tabId:tab.tabId,url:tab.url});await popup.goto(`chrome-extension://${f.extensionId}/popup.html`);
 await expect(popup.locator('#summary')).toContainText('尚未写入网页');await expect(popup.locator('#summary')).toContainText('选择对应资料');await expect(popup.locator('body')).not.toContainText('|dp=');await expect(popup.locator('body')).not.toContainText('履历还没准备好');
 // Explicitly scan again: neither prepare-run notes nor summary may leak fingerprints.
 await popup.locator('#btn-scan').click();await expect(popup.locator('#btn-scan')).toBeEnabled();await expect(popup.locator('#summary')).toContainText('尚未写入网页');await expect(popup.locator('#status-line')).not.toContainText('|dp=');
 await app.goto(appUrl(f.extensionId,'review/'+run.run.runId));await expect(app.locator('.review-tools')).not.toHaveAttribute('open');await expect(app.locator('.field-row').filter({has:app.locator('.field-label',{hasText:/^毕业时间$/})})).toContainText('履历中只有年月。请补充日期。');await expect(app.locator('.field-row').filter({has:app.locator('.field-label',{hasText:/^毕业时间$/})}).getByRole('button',{name:'补充完整日期'})).toBeVisible();
 await popup.screenshot({path:'outputs/user-feedback-popup.png',fullPage:true});
 }finally{await f.context.close()}
});
