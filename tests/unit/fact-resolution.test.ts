import {matchField} from '../../src/shared/matching';
import {normalizeLabel} from '../../src/shared/normalize';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createProfileDraft,reviewableStandardSources} from '../../src/shared/profile-draft';
import {readFieldValue,factSignature} from '../../src/shared/field-catalog';
import {recentCompany,latestEmployment,highestEducation,highestDegree,englishLanguage,factResolutionNotes,derivationVersionFor} from '../../src/shared/fact-resolution';
import {rangeIsValid,dateRangeStatus,dateBounds} from '../../src/shared/dates';
import {ReviewSelection} from '../../src/shared/review-selection';
import {profileDataSchema} from '../../src/shared/schemas';
import {importProfile,createProfile,confirmProfileFacts,saveProfileVersion} from '../../src/background/profiles';
import {createEmptyState} from '../../src/background/migrations';
import {planRun} from '../../src/background/planner';
import {fieldDescriptorSchema,scanResultSchema} from '../../src/shared/protocol';
import {validateResumeAi} from '../../src/shared/resume/ai';
import type {FieldRef,ProfileData,WorkExperienceRecord,EducationRecord,LanguageRecord} from '../../src/shared/types';
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-20T04:00:00Z'));});afterEach(()=>vi.useRealTimers());
const personal=(field:string):FieldRef=>({section:'personal',field});
function data(){const d=createProfileDraft();d.personal.fullName='虚构规则用户';return d;}
const work=(id:string,start:number,end:number|null,primary=false):WorkExperienceRecord=>({id,company:id,startDate:{year:start},endDate:end?{year:end}:null,department:null,title:null,city:null,description:null,primary});
const education=(id:string,degreeLevel:EducationRecord['degreeLevel'],status:EducationRecord['enrollmentStatus']):EducationRecord=>({id,school:id,degreeLevel,enrollmentStatus:status,department:null,major:null,startDate:{year:2020},endDate:status==='enrolled'?{year:2027}:{year:2024},gpa:null,gpaScale:null,description:null});
const language=(id:string,certificate:string,year:number,score='500'):LanguageRecord=>({id,language:'英语',certificate,score,examDate:{year}});
it('empty work history is unknown; only explicit declaration establishes none; conflicts are not fillable',()=>{
 const d=data();expect(readFieldValue(d,personal('noWorkExperience'))).toEqual({kind:'missing'});d.personal.noWorkExperience=true;expect(readFieldValue(d,personal('noWorkExperience'))).toEqual({kind:'boolean',value:true});d.workExperiences=[work('formal',2021,2024)];expect(readFieldValue(d,personal('noWorkExperience'))).toEqual({kind:'missing'});expect(factResolutionNotes(d).join('')).toContain('冲突');d.personal.noWorkExperience=null;expect(readFieldValue(d,personal('noWorkExperience'))).toEqual({kind:'boolean',value:false});
});
it('latest formal employer is chronological, independent of list order, defaults and later internship',()=>{
 const d=data(),older=work('old',2020,2022,true),newer=work('new',2023,2025);d.internships=[work('intern',2025,2026)];for(const records of [[older,newer],[newer,older]]){d.workExperiences=records;expect(recentCompany(d)).toBe('new');expect(readFieldValue(d,personal('recentInternshipCompany'))).toEqual({kind:'text',value:'intern'});}d.workExperiences=[];expect(recentCompany(d)).toBeNull();
});
it('current employment takes priority; parallel current roles stay unresolved, future roles are excluded',()=>{
 const current={...work('current',2023,null),endDate:{present:true} as const},older=work('past',2020,2025);expect(latestEmployment([older,current])?.id).toBe('current');expect(latestEmployment([current,{...current,id:'other',company:'other'}])).toBeNull();expect(latestEmployment([older,work('future',2028,2029)])?.id).toBe('past');
});
it('missing or overlapping date precision does not invent a latest employer; explicit value warns on conflict',()=>{
 const d=data();d.workExperiences=[work('unknown',2020,null),work('known',2021,2025)];expect(recentCompany(d)).toBeNull();d.workExperiences=[work('year',2020,2025),{...work('month',2021,2025),endDate:{year:2025,month:10}}];expect(recentCompany(d)).toBeNull();d.workExperiences=[work('new',2021,2025)];d.personal.recentCompany='指定公司';expect(recentCompany(d)).toBe('指定公司');expect(factResolutionNotes(d).join('')).toContain('与按时间判断');
});
it('obtained and enrolled degrees are separate, with no assumption from past graduation date alone',()=>{
 const d=data();d.education=[education('bachelor','bachelor','graduated'),education('master','master','enrolled')];expect(highestDegree(d)).toBe('master');expect(highestDegree(d,'obtained')).toBe('bachelor');expect(highestDegree(d,'enrolled')).toBe('master');d.education[0]!.enrollmentStatus=null;expect(highestDegree(d,'obtained')).toBeNull();
});
it('highest-degree details require unique or explicit same-level source; primary and order are ignored',()=>{
 const d=data(),a=education('a','master','enrolled'),b={...education('b','master','enrolled'),primary:true,endDate:{year:2028}};d.education=[a,b];expect(highestEducation(d)).toBeNull();expect(readFieldValue(d,{section:'education',recordId:'a',field:'isHighestDegree'})).toEqual({kind:'missing'});d.personal.highestEducationRecordId='a';expect(highestEducation(d)?.id).toBe('a');expect(readFieldValue(d,personal('highestEducationEndDate'))).toEqual({kind:'date',value:{year:2027}});expect(readFieldValue(d,{section:'education',recordId:'b',field:'isHighestDegree'})).toEqual({kind:'boolean',value:false});d.education.reverse();expect(highestEducation(d)?.id).toBe('a');d.education=[];expect(highestEducation(d)).toBeNull();
});
it('future study and impossible future obtained graduation do not become obtained degree',()=>{
 const d=data();d.education=[{...education('future','doctor','enrolled'),startDate:{year:2028}}, {...education('future-graduate','master','graduated'),endDate:{year:2028}}];expect(highestDegree(d,'obtained')).toBeNull();expect(highestDegree(d,'enrolled')).toBeNull();
});
it('student identity never silently supplies work experience or years',()=>{
 const d=data();d.education=[education('master','master','enrolled')];d.workExperiences=[work('formal',2020,2025)];expect(readFieldValue(d,personal('workExperience'))).toEqual({kind:'missing'});d.personal.employmentStatus='在校生';d.personal.workExperience='5年';expect(readFieldValue(d,personal('employmentStatus'))).toEqual({kind:'enum',value:'在校生',equivalents:['在校生','学生','在校']});expect(readFieldValue(d,personal('workExperience'))).toEqual({kind:'enum',value:'5年',equivalents:[]});
});
it('different English exams never rank by list order; exam-specific score and generic selected score remain paired',()=>{
 const d=data();d.languages=[{...language('four','CET-4',2020,'480'),primary:true},language('six','六级',2022,'550'),language('ielts','雅思',2024,'7.0')];expect(englishLanguage(d)).toBeNull();expect(readFieldValue(d,personal('cet4Score'))).toEqual({kind:'text',value:'480'});expect(readFieldValue(d,personal('cet6Score'))).toEqual({kind:'text',value:'550'});expect(readFieldValue(d,personal('ieltsScore'))).toEqual({kind:'text',value:'7.0'});d.personal.englishLanguageRecordId='six';expect(readFieldValue(d,personal('englishScore'))).toEqual({kind:'text',value:'550'});expect(readFieldValue(d,personal('englishLevel'))).toMatchObject({value:'CET-6'});
});
it('same-exam latest date can be selected; missing dates and deleted chosen sources stay unresolved',()=>{
 const d=data();d.languages=[language('old','CET-6',2020),language('new','CET-6',2022)];expect(englishLanguage(d)?.id).toBe('new');d.languages[0]!.examDate=null;expect(englishLanguage(d)).toBeNull();d.personal.englishLanguageRecordId='deleted';expect(englishLanguage(d)).toBeNull();
});
it('partial dates reject only definite inversions and never change supplied precision',()=>{
 const start={year:2026,month:9},end={year:2026};expect(dateRangeStatus(start,end)).toBe('uncertain');expect(rangeIsValid(start,end)).toBe(true);expect(rangeIsValid(start,{year:2025})).toBe(false);expect(dateRangeStatus({year:2026,month:9},{year:2026,month:10})).toBe('valid');expect(end).toEqual({year:2026});expect(new Date(dateBounds({year:2024,month:2}).max).getUTCDate()).toBe(29);
});
it('review selections survive unrelated edits but invalidate the affected value or source identity',()=>{
 const d=data();d.personal.email='one@example.com';const selection=new ReviewSelection();selection.set(d,[personal('fullName'),personal('email')],true);d.personal.email='two@example.com';expect(selection.valid(d)).toEqual([personal('fullName')]);
 d.languages=[language('a','CET-4',2020),language('b','CET-6',2022)];d.personal.englishLanguageRecordId='a';selection.set(d,[personal('englishScore')],true);const before=factSignature(d,personal('englishScore'));d.personal.englishLanguageRecordId='b';expect(factSignature(d,personal('englishScore'))).not.toBe(before);expect(selection.valid(d)).not.toContainEqual(personal('englishScore'));
});
it('null explicit properties do not turn derived values into bulk-reviewable stored facts',()=>{
 const d=data();d.personal.recentCompany=null;d.workExperiences=[work('formal',2021,2024)];expect(reviewableStandardSources(d)).not.toContainEqual(personal('recentCompany'));d.personal.noWorkExperience=false;expect(reviewableStandardSources(d)).toContainEqual(personal('noWorkExperience'));expect(profileDataSchema.safeParse(d).success).toBe(true);
});
it('old derived approvals cannot authorize changed rule results; explicit re-review stamps the new rule version',()=>{
 const d=data();d.workExperiences=[work('company',2021,2024)];const ref=personal('recentCompany'),made=createProfile(createEmptyState(),'规则档案',d,undefined,[ref]);const profile=made.state.profiles.at(-1)!;delete profile.data.fieldAuthorizations.find(p=>p.source.field==='recentCompany')!.derivationVersion;
 const descriptor=fieldDescriptorSchema.parse({fieldId:'recent',section:'personal',sectionInstanceId:'personal',recordInstanceId:null,label:'最近公司',normalizedLabel:'最近公司',nameHint:null,placeholderHint:null,controlKind:'text',required:false,disabled:false,readOnly:false,visible:true,empty:true,maxLength:null,options:[],semanticFingerprint:'recent',datePart:null,datePrecision:null,datePresentValue:null,degreeHint:null,recordIdentityHint:null,unsupportedReason:null,sensitive:false});
 const scan=scanResultSchema.parse({origin:'https://jobs.fixture.test',routeKey:'/apply',pageTitle:'规则',descriptors:[descriptor],recordInstances:[],addActions:[],adapterBindings:[],orderFallbackSections:[],jobCandidate:null,adapterId:'generic',adapterVersion:1,truncated:false,truncationReason:null,formFingerprint:'facts'});
 expect(planRun({scan,profile,rules:[]}).results[0]).toMatchObject({authorizationReason:'UNCONFIRMED'});
 const confirmed=confirmProfileFacts(made.state,profile.profileVersionId,[ref]).state.profiles.at(-1)!;expect(confirmed.data.fieldAuthorizations.find(p=>p.source.field==='recentCompany')?.derivationVersion).toBe(derivationVersionFor(personal('recentCompany')));expect(planRun({scan,profile:confirmed,rules:[]}).actions).toHaveLength(1);
});
it('equal score from a different selected exam loses inherited review on save',()=>{
 const d=data();d.languages=[language('a','CET-4',2020),language('b','CET-6',2022)];d.personal.englishLanguageRecordId='a';const made=createProfile(createEmptyState(),'考试',d,undefined,[personal('englishScore')]),profile=made.state.profiles.at(-1)!,next=structuredClone(profile.data);next.personal.englishLanguageRecordId='b';const saved=saveProfileVersion(made.state,profile.profileId,'考试',next).state.profiles.at(-1)!;expect(saved.data.fieldAuthorizations.find(p=>p.source.field==='englishScore')?.confirmedAt).toBeNull();
});
it('AI evidence cannot cross employer or section boundaries despite text appearing elsewhere',()=>{
 const text='工作经历\n公司：甲公司\n甲公司的职责内容。\n公司：乙公司\n乙公司的职责内容。\n项目经历\n项目名称：独立项目\n项目自己的说明。';const company=(record:string,value:string)=>({section:'workExperiences',record,field:'company',value,quote:value});
 const result=validateResumeAi({entries:[company('a','甲公司'),company('b','乙公司'),{section:'workExperiences',record:'a',field:'description',sourceSpans:[{startLine:3,endLine:5}]},{section:'workExperiences',record:'b',field:'description',value:'项目自己的说明。',quote:'项目自己的说明。'}]},text);expect(result.entries.some(e=>e.field==='description')).toBe(false);expect(result.warnings.join('')).toContain('不属于');
});

it.each([['最高已取得学历','highestObtainedDegree'],['最高在读学历','highestEnrolledDegree'],['英语六级成绩','cet6Score'],['最近实习单位','recentInternshipCompany']])('explicit website label %s maps to the correct business meaning', (label,field)=>{
 const d=data();const descriptor=fieldDescriptorSchema.parse({fieldId:'business',section:'personal',sectionInstanceId:'personal',recordInstanceId:null,label,normalizedLabel:normalizeLabel(label),nameHint:null,placeholderHint:null,controlKind:'text',required:false,disabled:false,readOnly:false,visible:true,empty:true,maxLength:null,options:[],semanticFingerprint:'business',datePart:null,datePrecision:null,datePresentValue:null,degreeHint:null,recordIdentityHint:null,unsupportedReason:null,sensitive:false});
 expect(matchField(descriptor,{data:d,profileId:'business',rules:[],recordBindings:new Map()})).toMatchObject({kind:'matched',source:{section:'personal',field}});
});

it('reimporting an identical snapshot with a derivation stamp remains idempotent and does not grant new consent',()=>{
 const d=data();d.workExperiences=[work('company',2020,2024)];const made=createProfile(createEmptyState(),'重复导入',d,undefined,[personal('recentCompany')]),profile=made.state.profiles.at(-1)!;
 const imported=importProfile(made.state,profile,'reject');expect(imported.outcome.kind).toBe('idempotent');expect(imported.state.profiles).toHaveLength(1);expect(imported.state.profiles[0]!.data.fieldAuthorizations.find(p=>p.source.field==='recentCompany')?.derivationVersion).toBe(derivationVersionFor(personal('recentCompany')));
});
