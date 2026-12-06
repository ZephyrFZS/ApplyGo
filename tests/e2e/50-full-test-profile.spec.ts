import {test,expect} from '@playwright/test';import {mkdtempSync,writeFileSync,mkdirSync,readFileSync} from 'node:fs';import path from 'node:path';import {tmpdir} from 'node:os';
import {launchExtension,appUrl,getState,callBackground,DEMO_ORIGIN,findDemoTab,runFill} from './helpers';
const manifest=JSON.parse(readFileSync('public/manifest.json','utf8')) as {version:string};
import {readFieldValue} from '../../src/shared/field-catalog';
import type {FieldRef} from '../../src/shared/types';
import {createProfileDraft} from '../../src/shared/profile-draft';
import type {RunSnapshot} from '../../src/background/coordinator';
test('独立完整测试履历可经真实导入保留数据且不改原资料，本地全字段页可扫描并记录范围',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-full-profile-')),false);
 try{const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));const data=createProfileDraft();data.personal.fullName='既有资料（隔离测试）';await callBackground(app,'CREATE_PROFILE',{name:'既有履历',data,expectedRevision:0});const original=structuredClone((await getState(app)).profiles[0]!);
 await app.goto(appUrl(f.extensionId,'profiles?json=1'));await app.locator('#profile-file').setInputFiles('outputs/ApplyGo-full-test-profiles/profile.baseline.json');await app.getByRole('button',{name:'校验并导入',exact:true}).click();await app.locator('#import-review-standard').check();for(const check of await app.locator('.import-additional-review').all())await check.check();await app.locator('#btn-confirm-import').click();await expect.poll(async()=>(await getState(app)).profiles.length).toBe(2);
 const state=await getState(app);expect(state.profiles.find(p=>p.profileId===original.profileId)).toEqual(original);const imported=state.profiles.find(p=>p.profileId==='profile-full-test-baseline')!;expect(imported.source.status).toBe('fictional');expect(imported.data.customFields).toHaveLength(5);expect(imported.data.education[0]!.scoreType).toBe('wam');expect(imported.data.fieldAuthorizations.filter(p=>p.sensitive||p.decisionField).every(p=>p.fillPolicy!=='auto')).toBe(true);
 const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/full-profile.html');const slots=await site.locator('[data-source]').count();const tab=await findDemoTab(app,'full-profile.html');const run=await runFill(app,tab.tabId,imported.profileVersionId,'scan');const snap=await callBackground<RunSnapshot>(app,'GET_RUN',{runId:run.run.runId});expect(snap.diagnosticContext?.truncated).toBe(false);expect(snap.descriptors.length).toBe(slots);expect(await site.locator('button[type=submit],input[type=submit]').count()).toBe(0);await expect(site.locator('input').first()).toHaveValue('');
 // A catalog/scan baseline is not a passing write/readback result.
 const result={version:manifest.version,profile:imported.profileVersionId,catalogFields:160,formSlots:slots,discovered:snap.descriptors.length,truncated:snap.diagnosticContext?.truncated,planned:snap.planned,summary:snap.summary,reasonCounts:Object.fromEntries([...new Set(snap.report.fields.map(f=>f.reasonCode))].map(reason=>[reason,snap.report.fields.filter(f=>f.reasonCode===reason).length])),authorizationCounts:Object.fromEntries([...new Set(snap.report.fields.map(f=>f.authorizationReason).filter(Boolean))].map(reason=>[reason,snap.report.fields.filter(f=>f.authorizationReason===reason).length])),mismatches:snap.report.fields.filter(f=>f.reasonCode==='NO_MATCH'||f.reasonCode==='AMBIGUOUS_FIELD'||f.reasonCode==='AMBIGUOUS_RECORD').map(f=>({label:f.label,section:f.section,reason:f.reasonCode})),writeReadbackTested:false,realSiteTested:false};mkdirSync('outputs/ApplyGo-full-test-profiles',{recursive:true});writeFileSync('outputs/ApplyGo-full-test-profiles/local-scan-validation.json',JSON.stringify(result,null,2)+'\n');
 // Test-only expectations are never consumed by production scanning/matching.
 const expected=await site.locator('[data-source]').evaluateAll(nodes=>nodes.map(node=>({source:JSON.parse(node.getAttribute('data-source')!),label:node.querySelector('label')!.textContent!,id:node.querySelector('input,select,textarea')!.id})));
 const rows=snap.descriptors.map((d,index)=>{const slot=expected[index]!;expect(d.label).toBe(slot.label);const report=snap.report.fields.find(f=>f.fieldId===d.fieldId)!;const match=d.matchEvidence;const chosen=report.source??(match?.kind==='matched'?match.source:null);return {slotId:slot.id,label:slot.label,expectedSource:slot.source as FieldRef,expectedValueKind:readFieldValue(imported.data,slot.source).kind,actualSection:d.section,recordInstanceId:d.recordInstanceId,chosenSource:chosen,sourceCorrect:chosen?chosen.section===slot.source.section&&chosen.field===slot.source.field&&(chosen.recordId??null)===(slot.source.recordId??null):null,reason:report.reasonCode,authorizationReason:report.authorizationReason??null,detail:report.detail??null,match};});
 writeFileSync('outputs/ApplyGo-full-test-profiles/local-field-baseline.json',JSON.stringify({version:manifest.version,scope:'local synthetic scan only',writeReadbackTested:false,realSiteTested:false,rows},null,2)+'\n');
 expect(rows.filter(row=>row.sourceCorrect===false),'任何已选择来源都必须对应预期字段及经历').toEqual([]);
 const recordGroups=new Map<string,Set<string>>();const instanceOwners=new Map<string,Set<string>>();
 for(const row of rows){
  expect(row.actualSection,row.slotId).toBe(row.expectedSource.section==='customFields'?'unknown':row.expectedSource.section);
  if(!row.expectedSource.recordId||row.expectedSource.section==='customFields')continue;
  expect(row.recordInstanceId,row.slotId).toBeTruthy();
  const key=row.expectedSource.section+'.'+row.expectedSource.recordId;
  const groups=recordGroups.get(key)??new Set<string>();groups.add(row.recordInstanceId!);recordGroups.set(key,groups);
  const owners=instanceOwners.get(row.recordInstanceId!)??new Set<string>();owners.add(key);instanceOwners.set(row.recordInstanceId!,owners);
 }
 expect([...recordGroups.values()].every(group=>group.size===1),'一条经历不得碎成多个组').toBe(true);
 expect([...instanceOwners.values()].every(group=>group.size===1),'不同经历不得合并进同一个组').toBe(true);

 // Fictional source remains blocked on real origins; no external page is opened.
 expect(imported.source).toMatchObject({type:'demo',status:'fictional'});
 }finally{await f.context.close()}
});
