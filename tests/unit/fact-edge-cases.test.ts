import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createProfileDraft} from '../../src/shared/profile-draft';
import {readFieldValue,factSignature} from '../../src/shared/field-catalog';
import {employmentCompany,englishLanguage,englishLanguageCandidates,factResolutionNotes,derivationVersionFor,recentCompany} from '../../src/shared/fact-resolution';
import {validateResumeAi,buildResumeAi} from '../../src/shared/resume/ai';
import {createProfile,confirmProfileFacts} from '../../src/background/profiles';
import {createEmptyState} from '../../src/background/migrations';
import {planRun} from '../../src/background/planner';
import {fieldDescriptorSchema,scanResultSchema} from '../../src/shared/protocol';
import {normalizeLabel} from '../../src/shared/normalize';
import type {WorkExperienceRecord,FieldRef} from '../../src/shared/types';
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-20T04:00:00Z'));});afterEach(()=>vi.useRealTimers());
const personal=(field:string):FieldRef=>({section:'personal',field});
const work=(id:string,company:string,start:number,end:number|null):WorkExperienceRecord=>({id,company,department:null,title:null,city:null,startDate:{year:start},endDate:end==null?null:{year:end},description:null});
it.each(['项目经历','二、项目经历','(2) 项目经历'])('identity company under %s cannot create a phantom employment record',heading=>{
 const source=heading+'\n项目名称：客户系统\n项目客户公司\n为该客户提供产品方案。';
 const result=validateResumeAi({entries:[{section:'workExperiences',record:'wrong-work',field:'company',value:'项目客户公司',quote:'项目客户公司'},{section:'workExperiences',record:'wrong-work',field:'title',value:'产品方案',quote:'为该客户提供产品方案。'}]},source);
 expect(result.entries).toEqual([]);expect(buildResumeAi(result.entries).data.workExperiences).toEqual([]);expect(result.warnings.join('')).toContain('不属于');
});
it('same company in both project and work sections uses the actual work anchor, never project duties',()=>{
 const text='项目经历\n项目名称：客户项目\n公司：同一公司\n项目客户的职责。\n工作经历\n公司：同一公司\n本人的正式工作职责。';
 const result=validateResumeAi({entries:[{section:'workExperiences',record:'work',field:'company',value:'同一公司',quote:'同一公司'},{section:'workExperiences',record:'work',field:'description',value:'本人的正式工作职责。',quote:'本人的正式工作职责。'},{section:'projects',record:'project',field:'name',value:'客户项目',quote:'客户项目'}]},text);
 expect(buildResumeAi(result.entries).data.workExperiences?.[0]).toMatchObject({company:'同一公司',description:'本人的正式工作职责。'});expect(buildResumeAi(result.entries).data.projects).toHaveLength(1);
});
it('future English results are excluded even if explicitly chosen; existing completed exam is preserved',()=>{
 const d=createProfileDraft();d.languages=[{id:'past',language:'英语',certificate:'CET-6',score:'500',examDate:{year:2024}},{id:'future',language:'英语',certificate:'CET-6',score:'650',examDate:{year:2099}}];
 expect(readFieldValue(d,personal('cet6Score'))).toEqual({kind:'text',value:'500'});expect(englishLanguageCandidates(d).map(r=>r.id)).toEqual(['past']);
 d.personal.englishLanguageRecordId='future';expect(englishLanguage(d)).toBeNull();expect(readFieldValue(d,personal('englishScore'))).toEqual({kind:'missing'});expect(factResolutionNotes(d).join('')).toContain('日期在未来');expect(d.languages[1]!.score).toBe('650');expect(readFieldValue(d,{section:'languages',recordId:'future',field:'score'})).toEqual({kind:'missing'});expect(readFieldValue(d,{section:'languages',recordId:'future',field:'certificate'})).toEqual({kind:'missing'});
 d.personal.englishLanguageRecordId='past';expect(englishLanguage(d)?.id).toBe('past');
});
it('future-only records cannot provide any English level or score; today and unknown date retain stated facts',()=>{
 const d=createProfileDraft();d.languages=[{id:'future',language:'英语',certificate:'IELTS',score:'8',examDate:{year:2099}}];expect(readFieldValue(d,personal('ieltsScore'))).toEqual({kind:'missing'});
 d.languages[0]!.examDate={year:2026,month:11,day:20};expect(readFieldValue(d,personal('ieltsScore'))).toEqual({kind:'text',value:'8'});
 d.languages[0]!.examDate=null;expect(readFieldValue(d,personal('ieltsScore'))).toEqual({kind:'text',value:'8'});
});
it('company remains certain across repeated employment spells, dates missing, and record reordering',()=>{
 const d=createProfileDraft();const records=[work('older','同一公司',2020,2022),work('newer','同一公司',2023,2025)];d.workExperiences=records;
 expect(recentCompany(d)).toBe('同一公司');const signature=factSignature(d,personal('recentCompany'));d.workExperiences=[...records].reverse();expect(recentCompany(d)).toBe('同一公司');expect(factSignature(d,personal('recentCompany'))).toBe(signature);
 d.workExperiences[0]!.endDate=null;expect(recentCompany(d)).toBe('同一公司');expect(factResolutionNotes(d).join('')).not.toContain('最近正式公司无法唯一判断');
});
it('repeated top company can outrank a different older company without choosing an arbitrary role',()=>{
 const records=[work('a1','甲公司',2020,2025),work('a2','甲公司',2020,2025),work('b','乙公司',2020,2023)];expect(employmentCompany(records)).toEqual({company:'甲公司',recordIds:['a1','a2']});
 expect(employmentCompany([work('a','甲公司',2020,null),work('b','乙公司',2020,null)])).toBeNull();
});
it('only affected company and English approvals renew; unchanged education rule stays usable',()=>{
 const d=createProfileDraft();d.personal.fullName='虚构边界用户';d.languages=[{id:'past',language:'英语',certificate:'CET-6',score:'500',examDate:{year:2024}},{id:'future',language:'英语',certificate:'CET-6',score:'650',examDate:{year:2099}}];d.education=[{id:'edu',school:'虚构大学',department:null,degreeLevel:'bachelor',enrollmentStatus:'graduated',major:null,startDate:{year:2017},endDate:{year:2021},gpa:null,gpaScale:null,description:null}];
 const made=createProfile(createEmptyState(),'边界规则',d,undefined,[personal('englishScore'),personal('highestDegree')]);const profile=made.state.profiles.at(-1)!;profile.data.fieldAuthorizations.find(p=>p.source.field==='englishScore')!.derivationVersion=1;
 const descriptors=['英语成绩','最高学历'].map((label,index)=>fieldDescriptorSchema.parse({fieldId:'field-'+index,section:'personal',sectionInstanceId:'personal',recordInstanceId:null,label,normalizedLabel:normalizeLabel(label),nameHint:null,placeholderHint:null,controlKind:'text',required:false,disabled:false,readOnly:false,visible:true,empty:true,maxLength:null,options:[],semanticFingerprint:'field-'+index,datePart:null,datePrecision:null,datePresentValue:null,degreeHint:null,recordIdentityHint:null,unsupportedReason:null,sensitive:false}));
 const scan=scanResultSchema.parse({origin:'https://jobs.fixture.test',routeKey:'/apply',pageTitle:'边界',descriptors,recordInstances:[],addActions:[],adapterBindings:[],orderFallbackSections:[],jobCandidate:null,adapterId:'generic',adapterVersion:1,truncated:false,truncationReason:null,formFingerprint:'facts'});
 const result=planRun({scan,profile,rules:[]});expect(result.results.find(r=>r.fieldId==='field-0')).toMatchObject({authorizationReason:'UNCONFIRMED'});expect(result.actions.some(a=>a.fieldId==='field-1')).toBe(true);
 const confirmed=confirmProfileFacts(made.state,profile.profileVersionId,[personal('englishScore')]).state.profiles.at(-1)!;expect(confirmed.data.fieldAuthorizations.find(p=>p.source.field==='englishScore')?.derivationVersion).toBe(derivationVersionFor(personal('englishScore')));expect(planRun({scan,profile:confirmed,rules:[]}).actions).toHaveLength(2);
});

it('explicit client labels are not employer evidence even when section headings are absent',()=>{
 const result=validateResumeAi({entries:[{section:'workExperiences',record:'work',field:'company',value:'虚构科技公司',quote:'客户公司：虚构科技公司'}]},'客户公司：虚构科技公司\n交付客户管理平台。');expect(buildResumeAi(result.entries).data.workExperiences).toEqual([]);
});

it.each(['Project Experience\nProject: Client platform\nClient Company: Demo Client Ltd','Client Company: Demo Client Ltd'])('English project/client labels cannot become employer evidence: %s',source=>{
 const result=validateResumeAi({entries:[{section:'workExperiences',record:'work',field:'company',value:'Demo Client Ltd',quote:'Client Company: Demo Client Ltd'}]},source);expect(buildResumeAi(result.entries).data.workExperiences).toEqual([]);
});
