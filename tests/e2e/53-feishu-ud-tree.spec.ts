import {test,expect} from '@playwright/test';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {feishuUdTreePage} from '../../fixtures/feishu-ud-tree-page';
import {launchExtension,appUrl,importDemoProfile,getState,DEMO_ORIGIN,findDemoTab,runFill,PROFILE_FIXTURE} from './helpers';

for(const scenario of ['normal','existing','duplicate','missing','rollback','subset','municipality'] as const){
 test('UD城市树 '+scenario+'：只认可正式单选/多选，不把搜索词或旧弹层当成功',async()=>{
  const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-ud-tree-')),false);
  try{
   const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));const profile=JSON.parse(readFileSync(PROFILE_FIXTURE,'utf8'));profile.data.preferences.preferredCities=['杭州','上海','北京'];const file=path.join(mkdtempSync(path.join(tmpdir(),'ud-profile-')),'profile.json');writeFileSync(file,JSON.stringify(profile));await importDemoProfile(app,file);
   const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');await site.setContent(feishuUdTreePage({[scenario]:true}));
   const tab=await findDemoTab(app,'edge-cases.html');const {snapshot}=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'fill');
   expect(snapshot.descriptors).toHaveLength(2);
   const city=snapshot.report.fields.find(f=>f.label==='所在地点')!,cities=snapshot.report.fields.find(f=>f.label==='期望工作地点')!;
   const result=await site.evaluate(()=>({committed:(window as any).udCommitted,clicks:(window as any).udClicks}));
   expect(result.clicks).not.toContain('stale');
   if(scenario==='normal'||scenario==='subset'||scenario==='municipality'){
    expect(city).toMatchObject({outcome:'filled',source:{section:'personal',field:'currentCity'}});
    expect(cities).toMatchObject({outcome:'filled',source:{section:'preferences',field:'preferredCities'}});
    expect(result.committed.current_city).toEqual(['hz']);
    expect([...result.committed.preferred_city_list].sort()).toEqual(['bj','hz','sh']);
    expect(result.clicks).toHaveLength(scenario==='subset'?3:4); // no double toggle
    await site.locator('h2').click();await site.waitForTimeout(250);
    await expect(site.locator('#current_city')).toHaveValue('');await expect(site.locator('#preferred_city_list')).toHaveValue('');
    await expect(site.locator('[data-form-field-id=current_city] .ud__select__selector__selectItem')).toHaveText('杭州市');
    expect(await site.locator('[data-form-field-id=preferred_city_list] .ud__select__selector__tag').allTextContents()).toEqual(expect.arrayContaining(['上海市','杭州市','北京市']));
   }else if(scenario==='existing'){
    expect(city.outcome).toBe('preserved');expect(cities.outcome).toBe('preserved');expect(result.clicks).toEqual([]);
    expect(result.committed).toEqual({current_city:['nb'],preferred_city_list:['nb']});
   }else if(scenario==='duplicate'){
    expect(city.reasonCode).toBe('AMBIGUOUS_OPTION');expect(city.outcome).not.toBe('filled');
    expect(cities.outcome).not.toBe('filled');
   }else if(scenario==='missing'){
    expect(city.outcome).toBe('filled');expect(cities.reasonCode).toBe('AMBIGUOUS_OPTION');expect(cities.outcome).not.toBe('filled');
   }else{
    expect(city.reasonCode,JSON.stringify({fields:snapshot.report.fields,result})).toBe('VALIDATION_FAILED');expect(cities.reasonCode,JSON.stringify({fields:snapshot.report.fields,result})).toBe('VALIDATION_FAILED');
    expect(result.committed).toEqual({current_city:[],preferred_city_list:[]});
   }
  }finally{await f.context.close()}
 });
}
