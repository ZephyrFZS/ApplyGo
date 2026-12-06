import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {feishuUdYearPage} from '../../fixtures/feishu-ud-year-page';
import {launchExtension,appUrl,importDemoProfile,getState,DEMO_ORIGIN,findDemoTab,runFill} from './helpers';

for(const mode of ['normal','paged','rollback','disabled','existing'] as const){
 test('UD年份 '+mode+'：点击年份后关闭并回读，不补月份',async()=>{
  const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-ud-year-')),false);
  try{
   const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);
   const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');await site.setContent(feishuUdYearPage(mode));
   const tab=await findDemoTab(app,'edge-cases.html');const {snapshot}=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'fill');
   expect(snapshot.descriptors).toHaveLength(1);expect(snapshot.descriptors[0]).toMatchObject({datePrecision:'year',controlKind:'date-picker'});
   const field=snapshot.report.fields[0]!;
   if(mode==='normal'||mode==='paged'){
    expect(field,JSON.stringify(field)).toMatchObject({outcome:'filled'});await expect(site.locator('input')).toHaveValue('2025');expect(await site.evaluate(()=>(window as any).yearClicks)).toEqual([2025]);
   }else if(mode==='existing'){
    expect(field.outcome).toBe('preserved');await expect(site.locator('input')).toHaveValue('2024');
   }else{
    expect(field.outcome).not.toBe('filled');await expect(site.locator('input')).toHaveValue('');
    expect(field.reasonCode).toBe(mode==='rollback'?'VALIDATION_FAILED':'AMBIGUOUS_OPTION');
   }
  }finally{await f.context.close()}
 });
}
