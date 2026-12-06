import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { profileFileImportSchema } from '../../src/shared/schemas';
import { synchronizeStandardPolicies } from '../../src/shared/profile-draft';
import { planRun } from '../../src/background/planner';
import { normalizeLabel } from '../../src/shared/normalize';
import type { FieldDescriptor, ProfileFile } from '../../src/shared/types';
import type { ScanResult } from '../../src/shared/protocol';

function setup(fields=['language','proficiency','listeningSpeaking','readingWriting'], slots=1) {
  const profile=profileFileImportSchema.parse(JSON.parse(readFileSync('fixtures/profile.demo.json','utf8'))) as ProfileFile;
  profile.data.languages=Array.from({length:4},(_,i)=>({id:`exam-${i}`,primary:i===1,language:'英语',certificate:['CET-4','IELTS','CET-6','TOEFL'][i]!,score:String(i+6),examDate:{year:2024,month:i+1},proficiency:'熟练',listeningSpeaking:'熟练',readingWriting:'熟练'}));
  synchronizeStandardPolicies(profile.data);
  profile.data.fieldAuthorizations.forEach(p=>{p.confirmedAt=profile.createdAt;if(p.source.section==='languages')p.fillPolicy='auto';});
  const labels:Record<string,string>={language:'语言类型',proficiency:'掌握程度',listeningSpeaking:'听说',readingWriting:'读写',certificate:'证书',score:'分数',examDate:'考试时间',unknown:'其他语言问题'};
  const descriptors:FieldDescriptor[]=Array.from({length:slots},(_,i)=>fields.map(field=>({fieldId:`${i}-${field}`,section:'languages' as const,sectionInstanceId:'lang',recordInstanceId:`lang-${i}`,label:labels[field]!,normalizedLabel:normalizeLabel(labels[field]!),nameHint:null,placeholderHint:null,controlKind:'text' as const,required:false,disabled:false,readOnly:false,visible:true,empty:true,maxLength:null,options:[],semanticFingerprint:`${i}-${field}`,datePart:null,datePrecision:null,datePresentValue:null,degreeHint:null,recordIdentityHint:null,unsupportedReason:null,sensitive:false}))).flat();
  const scan:ScanResult={origin:'http://127.0.0.1:4173',routeKey:'/language.html',pageTitle:'虚构',descriptors,recordInstances:Array.from({length:slots},(_,i)=>({section:'languages',sectionInstanceId:'lang',recordInstanceId:`lang-${i}`,degreeHint:null,identityHint:null,order:i})),addActions:[{section:'languages',sectionInstanceId:'lang',label:'添加'}],adapterBindings:descriptors.filter(d=>!d.fieldId.endsWith('unknown')).map(d=>({fieldId:d.fieldId,section:'languages',field:d.fieldId.slice(2)})),orderFallbackSections:['languages'],jobCandidate:null,adapterId:'moka',truncated:false,truncationReason:null,formFingerprint:'language-test'};
  return {profile,scan,run:()=>planRun({profile,scan,rules:[]})};
}

describe('语言记录按网页实际语义规划，不改来源资料',()=>{
 it('四考试相同能力只用一张卡，仍指向明确原记录',()=>{const f=setup();const before=structuredClone(f.profile);const p=f.run();expect(p.addRequests).toEqual([]);expect(p.actions).toHaveLength(4);expect(p.actions.every(a=>a.source.recordId==='exam-1')).toBe(true);expect(f.profile).toEqual(before);});
 it('询问证书或分数时保留四条独立记录',()=>{for(const fields of [['language','certificate'],['language','score'],['language','examDate']]){const f=setup(fields);expect(f.run().addRequests[0]?.count).toBe(3);}});
 it('不同语种分别保留一张',()=>{const f=setup();f.profile.data.languages[3]!.language='日语';expect(f.run().addRequests[0]?.count).toBe(1);});
 it('同语种能力冲突不自动创建多张或猜选',()=>{const f=setup();f.profile.data.languages[2]!.proficiency='基础';const p=f.run();expect(p.actions).toHaveLength(0);expect(p.addRequests).toHaveLength(0);expect(p.results.every(r=>r.reasonCode==='AMBIGUOUS_RECORD')).toBe(true);});
 it('未知字段不猜成仅能力卡',()=>{const f=setup(['language','unknown']);expect(f.run().addRequests[0]?.count).toBe(3);});
 it('默认记录未授权时不借用其他证书的授权',()=>{const f=setup();f.profile.data.fieldAuthorizations.filter(p=>p.source.recordId==='exam-1').forEach(p=>p.fillPolicy='manual');expect(f.run().actions).toHaveLength(0);expect(f.run().addRequests).toHaveLength(0);});
 it('人工明确选择原始非默认考试仍保留该来源',()=>{const f=setup();const p=planRun({profile:f.profile,scan:f.scan,rules:[],userRecordBindings:new Map([['lang-0','exam-3']])});expect(p.actions.every(a=>a.source.recordId==='exam-3')).toBe(true);expect(p.actions).toHaveLength(4);expect(p.addRequests).toHaveLength(0);});
 it('空分区先仅新增一张以发现真实字段',()=>{const f=setup([],0);expect(f.run().addRequests[0]?.count).toBe(1);});
 it('多张旧卡不改写成四次能力、不自动删除旧卡',()=>{const f=setup(undefined,4);const p=f.run();expect(p.actions).toHaveLength(4);expect(p.addRequests).toHaveLength(0);expect(p.results.filter(r=>r.reasonCode==='SOURCE_MISSING')).toHaveLength(12);});
});
