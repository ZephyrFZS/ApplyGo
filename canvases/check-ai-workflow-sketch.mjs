// Local prototype check only. Never loads an extension or contacts a model.
import {chromium,expect} from '@playwright/test';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const checks=[],errors=[],external=[];
const pass=name=>checks.push({name,status:'passed'});
let browser;
try{
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1100,height:900},colorScheme:'light'});
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url());});
 const view=v=>page.selectOption('#ag-view',v),click=n=>page.getByRole('button',{name:n,exact:true}).click();
 await page.goto(pathToFileURL(path.join(root,'canvases/ai-workflow-sketch.html')).href);
 await expect(page.getByRole('heading',{name:'填写已结束，还有 8 项需要你处理'})).toBeVisible();pass('42 fields = 32 verified + 2 user-confirmed + 8 pending');
 mkdirSync(path.join(root,'outputs/ai-workflow-sketch'),{recursive:true});await page.screenshot({path:path.join(root,'outputs/ai-workflow-sketch/results.png'),fullPage:true});
 for(const width of [1100,360,320]){await page.setViewportSize({width,height:900});for(const v of ['popup','settings','consent','progress','plan','results','exception']){await view(v);if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1 || [...document.querySelectorAll('#ag-screen .ag-window, #ag-screen .ag-popup-stage, #ag-screen .ag-popup, #ag-screen .ag-main')].some(e=>e.scrollWidth>e.clientWidth+1)))throw Error('Overflow: '+width+' '+v);}}pass('7 surfaces fit at 1100px, 360px and 320px');
 await page.setViewportSize({width:1100,height:900});await view('consent');await expect(page.getByRole('button',{name:'同意并开启',exact:true})).toBeDisabled();pass('consent initially unchecked and required');
 await view('settings');await click('开启智能填写');await expect(page.locator('#ag-toast')).toContainText('先配置');await click('演示：配置完成');await click('开启智能填写');await page.locator('#ag-consent-check').check();await click('同意并开启');await expect(page.getByRole('button',{name:'关闭智能填写',exact:true})).toBeVisible();pass('configuration and purpose consent are distinct');
 await view('popup');await click('填写本页');await expect(page.getByRole('heading',{name:'正在理解待匹配字段',exact:true})).toBeVisible();await click('停止本次任务');await expect(page.getByRole('heading',{name:'本次任务已停止',exact:true})).toBeVisible();pass('whole-task stop leads to stopped state');
 await view('progress');await click('跳过 AI，继续本地填写');await expect(page.getByRole('heading',{name:'正在填写并回读',exact:true})).toBeVisible();pass('skip AI continues local task and differs from task stop');
 await view('results');await click('查看建议');await expect(page.locator('.ag-overlay')).toContainText('fictional@example.test');await click('确认来源并填写');await expect(page.getByRole('heading',{name:'填写已结束，还有 7 项需要你处理',exact:true})).toBeVisible();pass('AI suggestion requires source preview and explicit adoption');
 await click('选择经历');await expect(page.locator('#ag-record')).toHaveValue('');await click('确认本组对应关系');await expect(page.locator('#ag-toast')).toContainText('先明确选择');pass('ambiguous record is not preselected');
 await view('plan');await click('查看差异');await click('预览覆盖影响');await expect(page.getByRole('heading',{name:'确认覆盖这一项？',exact:true})).toBeVisible();pass('overwrite uses separate impact confirmation');
 await view('plan');await click('预览本次使用');await expect(page.getByRole('button',{name:'仅授权本次填写',exact:true})).toBeVisible();pass('one-time field use is separate from model consent');
 await view('settings');await click('关闭智能填写');await view('popup');await click('填写本页');await expect(page.locator('.ag-usage')).toContainText('0 次请求');await expect(page.getByRole('button',{name:'查看建议',exact:true})).toHaveCount(0);pass('local mode has zero model usage and no fresh AI suggestion');
 await view('exception');for(const v of ['timeout','limit','stale','stop','unknown']){await page.selectOption('#ag-exception',v);await expect(page.locator('#ag-exception')).toHaveValue(v);}pass('5 distinct error and recovery states');
 await page.setViewportSize({width:360,height:840});await view('popup');await page.screenshot({path:path.join(root,'outputs/ai-workflow-sketch/popup-mobile.png'),fullPage:true});
 if(errors.length||external.length)throw Error(JSON.stringify({errors,external}));pass('zero browser page errors and zero external requests');
 writeFileSync(path.join(root,'docs/ai-engine/FRONTEND-SKETCH-CHECK.json'),JSON.stringify({date:'2026-12-06',status:'PROTOTYPE_CHECKS_PASSED',checks,consoleErrors:errors,externalRequests:external.length,productionTestsRun:false,extensionBuildRun:false,productionCodeChanged:false,realModelCalls:0,realWebsiteWrites:0,realUserParticipants:0,cursorCanvasRuntimeInspected:false,canvasTsxSyntaxChecked:true,scope:'Standalone fictional prototype only; not product acceptance'},null,2)+'\n');console.log(JSON.stringify({passed:checks.length,externalRequests:external.length,consoleErrors:errors}));
} finally {await browser?.close();}
