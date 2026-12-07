import { expect, it } from 'vitest';
import { buildRunDiagnostic } from '../../src/shared/run-diagnostic';
import type { RunSnapshot } from '../../src/background/coordinator';
import { sectionFromHeading } from '../../src/content/sections';
import { createProfileDraft, synchronizeStandardPolicies } from '../../src/shared/profile-draft';
import { getCatalogField, readFieldValue } from '../../src/shared/field-catalog';
import { projectValue } from '../../src/shared/projection';
import { fieldDescriptorSchema, scanResultSchema } from '../../src/shared/protocol';
import { planRun } from '../../src/background/planner';
import { createProfile } from '../../src/background/profiles';
import { createEmptyState } from '../../src/background/migrations';

const field = fieldDescriptorSchema.parse({
 fieldId:'field-0',section:'preferences',sectionInstanceId:'s',recordInstanceId:null,label:'开发语言',normalizedLabel:'开发语言',nameHint:null,placeholderHint:null,
 controlKind:'textarea',required:false,disabled:false,readOnly:false,visible:true,empty:true,maxLength:null,options:[],semanticFingerprint:'f',datePart:null,datePrecision:null,datePresentValue:null,degreeHint:null,recordIdentityHint:null,unsupportedReason:null,sensitive:false,
 evidence:{labelSource:'label-for',sectionSource:'field-label',sectionHeading:null,componentId:null,formItemRoot:'none'},
});
function snapshot(): RunSnapshot {
 return {
  report:{id:'private-run',profileVersionId:'private-version',applicationId:null,origin:'https://example.test',routeKey:'/resume?token=SECRET',phase:'planned',startedAt:'2026-11-19T00:00:00Z',finishedAt:null,modelCalls:0,
   fields:[{fieldId:'field-0',section:'preferences',source:{section:'preferences',field:'developmentLanguages',recordId:'PRIVATE_RECORD'},outcome:'pending',reasonCode:'REQUIRES_USER_ACTION',authorizationReason:'UNCONFIRMED',label:'private page label',elapsedMs:0}]},
  planned:0,summary:{pending:1},jobCandidate:null,notes:['SECRET'],excessEmptyRecordInstanceIds:[],needsRescan:false,
  diagnosticContext:{adapterId:'generic',adapterVersion:1,truncated:false,truncationReason:null},
  descriptors:[{...field,options:0,evidence:field.evidence!,matchEvidence:{kind:'matched',source:{section:'preferences',field:'developmentLanguages',recordId:'PRIVATE_RECORD'},score:90,reasons:['section-alias']}}],
 };
}
it('exports only allowlisted diagnostic data; optional text removal includes headings',()=>{
 const input=snapshot();input.descriptors[0]!.evidence!.sectionHeading='private heading';
 Object.assign(input,{apiKey:'SECRET',profile:{fullName:'SECRET'}});
 const value=buildRunDiagnostic(input,'0.12.1',false),text=JSON.stringify(value);
 expect(text).not.toMatch(/SECRET|private|PRIVATE_RECORD|https:|token=/);
 expect(value.fields[0]!.nextStep).toBe('review-profile-fact');
 expect(value.fields[0]!.matching?.candidates[0]?.source).toEqual({section:'preferences',field:'developmentLanguages'});
 expect(buildRunDiagnostic(input,'0.12.1').fields[0]!.label).toBe('private page label');
});
it('restored historical reports explicitly have no scan or matching evidence',()=>{
 const input=snapshot();input.descriptors=[];input.diagnosticContext=null;input.needsRescan=true;
 const value=buildRunDiagnostic(input,'0.12.1');expect(value.evidenceAvailable).toBe(false);expect(value.scan).toBeNull();expect(value.fields[0]!.matching).toBeNull();expect(value.fields[0]!.evidence).toBeNull();
});
it('programming and mixed headings do not become foreign language records',()=>{
 for(const heading of ['开发语言','编程语言','外语与开发语言'])expect(sectionFromHeading(heading)).toBeNull();
 expect(sectionFromHeading('意向信息')).toBe('preferences');expect(sectionFromHeading('语言能力')).toBe('languages');expect(sectionFromHeading('外语语种')).toBe('languages');
});
it('whole programming list never becomes a single dropdown selection; textarea retains all',()=>{
 const data=createProfileDraft();data.preferences.developmentLanguages=['TypeScript','Python'];
 const ref={section:'preferences' as const,field:'developmentLanguages'},value=readFieldValue(data,ref),catalog=getCatalogField(ref.section,ref.field)!;
 expect(value).toEqual({kind:'stringList',value:['TypeScript','Python']});
 expect(projectValue(value,field,catalog)).toEqual({ok:true,value:'TypeScript、Python'});
 expect(projectValue(value,{...field,controlKind:'combobox'},catalog)).toMatchObject({ok:false,reasonCode:'REQUIRES_USER_ACTION'});
 expect(projectValue(value,{...field,controlKind:'text'},catalog)).toMatchObject({ok:false,reasonCode:'REQUIRES_USER_ACTION'});
});
it('actual planner captures rule evidence and preserves fact authorization',()=>{
 const data=createProfileDraft();data.personal.fullName='虚构用户';data.preferences.developmentLanguages=['TypeScript','Python'];
 const created=createProfile(createEmptyState(),'虚构档案',data);const profile=created.state.profiles[0]!;
 synchronizeStandardPolicies(profile.data);
 const scan=scanResultSchema.parse({routeKey:'/resume',origin:'https://example.test',pageTitle:'fixture',descriptors:[field],recordInstances:[],addActions:[],adapterBindings:[],orderFallbackSections:[],jobCandidate:null,adapterId:'generic',adapterVersion:1,truncated:false,truncationReason:null,formFingerprint:'fixture'});
 // 正式创建会 grant 非敏感 auto 事实；匹配证据仍需保留。
 const planned=planRun({scan,profile,rules:[]});
 expect(planned.actions[0]?.value).toBe('TypeScript、Python');
 expect(planned.matchEvidence['field-0']).toMatchObject({kind:'matched',source:{section:'preferences',field:'developmentLanguages'},reasons:['section-alias']});
 const policy=profile.data.fieldAuthorizations.find(entry=>entry.source.section==='preferences'&&entry.source.field==='developmentLanguages')!;
 policy.confirmedAt=null;
 const blocked=planRun({scan,profile,rules:[]});
 expect(blocked.actions).toEqual([]);
 expect(blocked.results[0]?.authorizationReason).toBe('UNCONFIRMED');
});

it('session cache preserves only diagnosis through worker loss, remains bounded, rejects malformed cache',async()=>{
 const { vi }=await import('vitest');
 const saved:Record<string,unknown>={};
 vi.stubGlobal('chrome',{storage:{session:{set:async(values:Record<string,unknown>)=>Object.assign(saved,structuredClone(values)),get:async(key:string|null)=>key?{[key]:saved[key]}:structuredClone(saved),remove:async(keys:string[])=>{for(const key of keys)delete saved[key];}}}});
 try{
  const {saveRunEvidence,loadRunEvidence}=await import('../../src/background/run-evidence');
  const live=snapshot();await saveRunEvidence('run-safe',live);
  const text=JSON.stringify(saved);expect(text).not.toContain('PRIVATE_RECORD');expect(text).not.toContain('private-version');expect(text).not.toContain('token=SECRET');
  const withReason=snapshot();
  withReason.descriptors[0]!.unsupportedReason='这是页面自定义的控件，扩展无法安全操作';
  withReason.descriptors[0]!.evidence={labelSource:'nearby',sectionSource:'none',sectionHeading:null,componentId:null,formItemRoot:'ud-formily-item'};
  withReason.descriptors[0]!.controlKind='unsupported';
  await saveRunEvidence('run-reason',withReason);
  const reasonArchived=await loadRunEvidence('run-reason');
  expect(reasonArchived?.descriptors[0]?.unsupportedReason).toBe('这是页面自定义的控件，扩展无法安全操作');
  expect(reasonArchived?.descriptors[0]?.evidence?.formItemRoot).toBe('ud-formily-item');
  const archived=await loadRunEvidence('run-safe');expect(archived?.descriptors[0]?.matchEvidence?.kind).toBe('matched');
  const restored=snapshot();restored.descriptors=[];restored.diagnosticContext=null;restored.archivedEvidence=archived;restored.needsRescan=true;
  const report=buildRunDiagnostic(restored,'0.12.3',false);expect(report.evidenceAvailable).toBe(true);expect(report.needsRescan).toBe(true);expect(report.fields[0]?.control?.kind).toBe('textarea');expect(JSON.stringify(report)).not.toContain('private page label');
  const reasonReport=buildRunDiagnostic({...withReason,descriptors:[],diagnosticContext:null,archivedEvidence:reasonArchived,needsRescan:true},'0.16.19',false);
  expect(reasonReport.fields[0]?.control?.unsupportedReason).toBe('这是页面自定义的控件，扩展无法安全操作');
  expect(reasonReport.fields[0]?.control?.formItemRoot).toBe('ud-formily-item');
  for(let index=0;index<12;index++)await saveRunEvidence(`bound-${index}`,live);
  expect(Object.keys(saved)).toHaveLength(10);expect(await loadRunEvidence('bound-11')).toBeDefined();
  saved['applygo.run-evidence.bad']={capturedAt:1,evidence:{profile:{secret:'SECRET'}}};expect(await loadRunEvidence('bad')).toBeUndefined();
 }finally{vi.unstubAllGlobals();}
});

it('semantic evidence uses a null rule score and survives safe session evidence export',async()=>{
 const {saveRunEvidence,loadRunEvidence}=await import('../../src/background/run-evidence');
 const {vi}=await import('vitest');const saved:Record<string,unknown>={};
 vi.stubGlobal('chrome',{storage:{session:{get:async(key:string|null)=>key?{[key]:saved[key]}:{...saved},set:async(data:Record<string,unknown>)=>Object.assign(saved,data),remove:async(keys:string[])=>{for(const key of keys)delete saved[key];}}}});
 try{
  const live=snapshot();live.descriptors[0]!.matchEvidence={kind:'matched',source:{section:'preferences',field:'developmentLanguages',recordId:'PRIVATE_RECORD'},score:null,reasons:['ai-semantic']};
  await saveRunEvidence('semantic-safe',live);const archived=await loadRunEvidence('semantic-safe');expect(archived?.descriptors[0]?.matchEvidence).toMatchObject({kind:'matched',score:null,reasons:['ai-semantic']});
  const output=buildRunDiagnostic({...live,descriptors:[],diagnosticContext:null,archivedEvidence:archived},'0.16.113',false);
  expect(output.fields[0]?.matching?.candidates[0]?.score).toBeNull();expect(JSON.stringify(output)).not.toMatch(/PRIVATE_RECORD|SECRET|private page label/);
 }finally{vi.unstubAllGlobals();}
});
