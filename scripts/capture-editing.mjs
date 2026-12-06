import { chromium } from '@playwright/test';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'), output=process.env.APPLYGO_VALIDATION_DIR;
if(!output)throw Error('APPLYGO_VALIDATION_DIR required');await mkdir(output,{recursive:true});
const dir=await mkdtemp(path.join(tmpdir(),'applygo-editing-visual-'));
const context=await chromium.launchPersistentContext(dir,{channel:'chromium',viewport:{width:1440,height:1000},args:[`--disable-extensions-except=${path.join(root,'dist')}`,`--load-extension=${path.join(root,'dist')}`,'--no-first-run']});
try{
 const worker=context.serviceWorkers()[0]??await context.waitForEvent('serviceworker');const id=new URL(worker.url()).host;const chromeVersion=await worker.evaluate(()=>chrome.runtime.getManifest().version);const page=await context.newPage();await page.goto(`chrome-extension://${id}/app.html#profiles`);await page.locator('#btn-new-profile').waitFor();
 const call=async(type,payload={})=>{const r=await page.evaluate(async([type,payload])=>chrome.runtime.sendMessage({protocolVersion:1,requestId:crypto.randomUUID(),type,payload}),[type,payload]);if(!r.ok)throw Error(JSON.stringify(r.error));return r.data;};
 const file=JSON.parse(await readFile(path.join(root,'fixtures/profile.demo.json'),'utf8'));await call('IMPORT_PROFILE',{file,expectedRevision:0,reviewedSources:[],onConflict:'reject'});
 let state=await call('GET_STATE');const profile=state.profiles[0];
 await call('CREATE_PROFILE',{name:'产品经理校招版 · 虚构演示',data:profile.data,sourceVersionId:profile.profileVersionId,expectedRevision:state.revision,activate:false});
 state=await call('GET_STATE');
 for(const [id,name]of [['visual-product','产品经理校招版 · 待完善'],['visual-general','通用履历 · 待补教育信息']])await call('SAVE_EDITOR_DRAFT',{sessionId:state.sessionId,id,name,data:profile.data,profileId:null,baseVersionId:null,expectedDraftRevision:null,fictional:true});
 await page.reload();await page.locator('[data-draft-id="visual-product"]').waitFor();await page.screenshot({path:path.join(output,'draft-library.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});if(!await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))throw Error('Draft library mobile overflow');await page.screenshot({path:path.join(output,'draft-library-mobile.png'),fullPage:true});
 await page.setViewportSize({width:1440,height:1000});await page.locator('[data-draft-id="visual-product"] button').first().click();await page.locator('#view-editor').waitFor({state:'visible'});await page.getByLabel('姓名',{exact:true}).fill('');await page.locator('#btn-save-profile').click();await page.getByLabel('姓名',{exact:true}).waitFor();await page.screenshot({path:path.join(output,'editor-inline-error.png')});
 await page.locator('#editor-errors').screenshot({path:path.join(output,'editor-error-summary.png')});await page.setViewportSize({width:390,height:844});await page.getByLabel('姓名',{exact:true}).scrollIntoViewIfNeeded();if(!await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))throw Error('Editor mobile overflow');await page.screenshot({path:path.join(output,'editor-mobile-error.png')});
 const popup=await context.newPage();await popup.setViewportSize({width:420,height:900});await popup.goto(`chrome-extension://${id}/popup.html`);await popup.locator('#popup-profile-select option').nth(2).waitFor({state:'attached'});await popup.screenshot({path:path.join(output,'popup-profile-selector.png'),fullPage:true});
 await writeFile(path.join(output,'editing-visual.json'),JSON.stringify({version:chromeVersion,fixtures:'fictional',desktop:true,mobile390:true,overflow:false,drafts:2,inlineError:true,popupSelector:true},null,2)+'\n');console.log('PASS: B-batch desktop/mobile drafts, editor errors, and popup selector captured.');
}finally{await context.close();await rm(dir,{recursive:true,force:true});}
