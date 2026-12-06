import { test, expect } from '@playwright/test';
import { buildSync } from 'esbuild';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers';

const fixture = JSON.parse(readFileSync(path.join(ROOT, 'fixtures/feishu-formily-arrays.json'), 'utf8'));
const bundle = buildSync({ stdin: { resolveDir: ROOT, contents: `
 import {scanPage} from './src/content/scanner';
 import {feishuAdapter} from './src/content/adapters/feishu';
 import {fillDatePicker} from './src/content/controls/date-picker';
 import {withWaitGuard,ActionWaitError} from './src/content/action-wait';
 export async function run(){
   const scan=scanPage({document,adapter:feishuAdapter,adapterFallbackReason:null});
   const entry=[...scan.entries.values()].find(e=>e.descriptor.datePart?.edge==='end');
   if(!entry)throw Error('missing end entry');
   const deadline=Date.now()+10000;
   try{return await withWaitGuard(()=>Date.now()>=deadline?'TIMEOUT':null,()=>fillDatePicker(entry,'2023-06',false));}
   catch(e){if(e instanceof ActionWaitError)return {ok:false,reasonCode:e.reasonCode};throw e;}
 }` }, bundle: true, format: 'iife', globalName: 'DateTimingHarness', write: false }).outputFiles[0]!.text;

for (const mode of ['clamped', 'existing', 'stuck'] as const) {
  test(`Formily年月按真实状态推进：${mode}`, async ({ page }) => {
    await page.setContent(`<meta name="applygo-feishu-fixture" content="true"><div class="resumeEditForm-wrapper">${fixture.sections.find((s: {section:string}) => s.section === 'projects').html}</div>`);
    await page.evaluate(mode => {
      document.querySelectorAll('.ud-formily-item[data-form-field-id]').forEach(e => {
        if(e.getAttribute('data-form-field-id')!=='start_end_time')e.remove();
      });
      const inputs = [...document.querySelectorAll<HTMLInputElement>('input')];
      inputs[0]!.value='2023-03';
      if(mode==='existing')inputs[1]!.value='2022-07';
      let year=2026;
      const close=()=>document.querySelector('.throne-biz-date-range-picker-panel')?.remove();
      const render=()=>{
        close();
        const panel=document.createElement('div');panel.className='throne-biz-date-range-picker-panel';
        panel.innerHTML=`<button class="ud__picker-panel-header-icon"><i data-icon="LeftBoldOutlined"></i></button><span class="ud__picker-panel-header-btn">${year}年</span>${Array.from({length:12},(_,i)=>`<button class="ud__picker-month-panel-cell">${String(i+1).padStart(2,'0')}月</button>`).join('')}`;
        panel.querySelector('.ud__picker-panel-header-icon')!.addEventListener('click',()=>{if(mode!=='stuck'){year--;render();}});
        panel.querySelectorAll('.ud__picker-month-panel-cell').forEach((e,i)=>e.addEventListener('click',()=>{inputs[1]!.value=`${year}-${String(i+1).padStart(2,'0')}`;close();}));
        document.body.append(panel);
      };
      inputs[1]!.closest('.throne-biz-date-range-picker-input')!.addEventListener('click',render);
      document.body.addEventListener('mousedown',e=>{if(e.target===document.body)close();});
      // Deterministic timer clamp: no browser flags or installed profile changes.
      if(mode==='clamped'){
        const timeout=window.setTimeout.bind(window);
        window.setTimeout=((fn:TimerHandler,ms?:number,...args:unknown[])=>timeout(fn,Math.max(1000,ms??0),...args)) as typeof window.setTimeout;
        window.requestAnimationFrame=()=>1;window.cancelAnimationFrame=()=>{};
      }
    }, mode);
    await page.addScriptTag({ content: bundle });
    const result = await page.evaluate(() => (window as unknown as {DateTimingHarness:{run():Promise<{ok:boolean;reasonCode:string}>}}).DateTimingHarness.run());
    if(mode==='clamped'){
      expect(result).toMatchObject({ok:true});
      await expect(page.locator('input').nth(1)).toHaveValue('2023-06');
    }else{
      expect(result.ok).toBe(false);
      expect(result.reasonCode).toBe(mode==='existing'?'EXISTING_VALUE':'AMBIGUOUS_OPTION');
      await expect(page.locator('input').nth(1)).toHaveValue(mode==='existing'?'2022-07':'');
    }
    await expect(page.locator('input').first()).toHaveValue('2023-03');
  });
}
