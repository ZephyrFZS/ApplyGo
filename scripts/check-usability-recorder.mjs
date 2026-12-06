import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');const kit=path.join(root,'outputs/ApplyGo-usability-kit');
const browser=await chromium.launch({channel:'chromium'});
try{
 const page=await browser.newPage();const requests=[];page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
 await page.goto(pathToFileURL(path.join(kit,'session-record.html')).href);assert.equal(await page.locator('article').count(),6);
 assert.equal(await page.locator('#consent').isChecked(),false);page.once('dialog',d=>d.accept());await page.locator('#json').click();
 assert.equal(await page.locator('small').first().textContent(),'未开始');
 await page.locator('#participant').fill('LOCAL_SMOKE_ONLY');await page.locator('#consent').check();
 const task=page.locator('article').first();await task.getByRole('button',{name:'开始计时',exact:true}).click();await task.getByRole('button',{name:'停止计时',exact:true}).click();
 await task.locator('select').selectOption('assisted');await task.locator('textarea').fill('=1+1');
 const download=page.waitForEvent('download');await page.locator('#json').click();const json=JSON.parse(await readFile(await(await download).path(),'utf8'));
 assert.equal(json.tasks[0].outcome,'assisted');assert.ok(json.tasks[0].startedAt);assert.equal(json.tasks[1].outcome,'not-run');
 const csvDownload=page.waitForEvent('download');await page.locator('#csv').click();const csv=await readFile(await(await csvDownload).path(),'utf8');assert.ok(csv.includes("'=1+1"));
 assert.deepEqual(requests,[]);const original=JSON.parse(await readFile(path.join(kit,'responses.json'),'utf8'));assert.equal(original.realParticipantCount,0);assert.deepEqual(original.sessions,[]);
 await writeFile(path.join(kit,'recorder-smoke.json'),JSON.stringify({passed:true,purpose:'offline recorder UI/export check only; no real participant and no saved response session',realParticipants:0,checks:['six untouched tasks','consent gate','manual timer','unrun tasks stay unrun','local JSON and CSV exports','CSV formula text escaped','no HTTP requests','responses.json remains empty']},null,2)+'\n');
 console.log('PASS: offline recorder checks; real participants remain 0.');
}finally{await browser.close()}
