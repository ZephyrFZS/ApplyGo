import type {DegreeLevel,FieldRef,ProfileData,PartialDate,LanguageRecord,WorkExperienceRecord} from './types';
import {dateRangeStatus,dateBounds,isPresent} from './dates';
export const DERIVATION_VERSION=1;
const degreeRank:Record<DegreeLevel,number>={other:0,associate:1,bachelor:2,master:3,doctor:4};
export type EducationScope='all'|'obtained'|'enrolled';
function educationRecords(data:ProfileData,scope:EducationScope){return data.education.filter(record=>(!record.startDate||dateBounds(record.startDate).min<=Date.now())&&(scope==='all'||record.enrollmentStatus===(scope==='obtained'?'graduated':'enrolled'))&&(scope!=='obtained'||!record.endDate||isPresent(record.endDate)||dateBounds(record.endDate).min<=Date.now()));}
export function highestDegree(data:ProfileData,scope:EducationScope='all'):DegreeLevel|null{
 const records=educationRecords(data,scope);
 return records.reduce<DegreeLevel|null>((degree,record)=>degree===null||degreeRank[record.degreeLevel]>degreeRank[degree]?record.degreeLevel:degree,null);
}
export function highestEducationCandidates(data:ProfileData,scope:EducationScope='all'){const degree=highestDegree(data,scope);return educationRecords(data,scope).filter(record=>record.degreeLevel===degree);}
export function highestEducation(data:ProfileData,scope:EducationScope='all'){
 const records=highestEducationCandidates(data,scope);
 const id=scope==='obtained'?data.personal.obtainedEducationRecordId:scope==='all'?data.personal.highestEducationRecordId:null;
 if(id)return records.find(record=>record.id===id)??null;
 return records.length===1?records[0]!:null;
}
/** No arbitrary tie break when incomplete dates overlap. Default record/order never means latest. */
function later(a:PartialDate,b:PartialDate):number|null{
 if(a.year===b.year&&a.month===b.month&&a.day===b.day)return 0;
 const aa=dateBounds(a),bb=dateBounds(b);return aa.min>bb.max?1:aa.max<bb.min?-1:null;
}
function employmentCandidates(records:WorkExperienceRecord[],now=new Date()):WorkExperienceRecord[]{
 const eligible=records.filter(record=>record.company.trim()&&(!record.startDate||dateBounds(record.startDate).min<=now.getTime()));
 if(!eligible.length)return [];
 const current=eligible.filter(record=>record.endDate&&isPresent(record.endDate));
 if(current.length)return current;
 if(new Set(eligible.map(record=>record.company.trim())).size===1)return eligible;
 if(eligible.some(record=>!record.endDate||isPresent(record.endDate)))return [];
 const winners=eligible.filter(record=>eligible.every(other=>{
  if(other===record||record.company.trim()===other.company.trim())return true;
  const comparison=later(record.endDate as PartialDate,other.endDate as PartialDate);
  if(comparison===1)return true;
  return comparison===0&&Boolean(record.startDate&&other.startDate&&later(record.startDate,other.startDate)===1);
 }));
 return winners;
}
export function latestEmployment(records:WorkExperienceRecord[],now=new Date()):WorkExperienceRecord|null{const candidates=employmentCandidates(records,now);return candidates.length===1?candidates[0]!:null;}
/** Company may be certain even when several employment spells remain indistinguishable. */
export function employmentCompany(records:WorkExperienceRecord[],now=new Date()):{company:string;recordIds:string[]}|null{
 const candidates=employmentCandidates(records,now),companies=new Set(candidates.map(record=>record.company.trim()));
 return companies.size===1?{company:[...companies][0]!,recordIds:candidates.map(record=>record.id).sort()}:null;
}
export function recentCompany(data:ProfileData):string|null{return data.personal.recentCompany?.trim()||employmentCompany(data.workExperiences??[])?.company||null;}
export function noWorkExperience(data:ProfileData):boolean|null{
 const recorded=(data.workExperiences??[]).some(record=>record.company.trim());
 if(recorded&&data.personal.noWorkExperience===true)return null;
 return recorded?false:data.personal.noWorkExperience??null;
}
const examKey=(value:string)=>{const key=value.toLowerCase().replace(/[\s_–—-]/g,'');return ({'四级':'cet4','英语四级':'cet4','大学英语四级':'cet4','六级':'cet6','英语六级':'cet6','大学英语六级':'cet6','雅思':'ielts','托福':'toefl'} as Record<string,string>)[key]??key;};
export function englishCertificate(value:string|null):string|null{if(!value)return null;return ({cet4:'CET-4',cet6:'CET-6',ielts:'IELTS',toefl:'TOEFL'} as Record<string,string>)[examKey(value)]??value;}
export function isFutureEnglishExam(record:LanguageRecord,now=new Date()):boolean{const todayEnd=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()+1)-1;return /^(?:英语|english)$/i.test(record.language.trim())&&Boolean(record.examDate&&dateBounds(record.examDate).min>todayEnd);}
export function englishLanguageCandidates(data:ProfileData,now=new Date()){return data.languages.filter(record=>/^(?:英语|english)$/i.test(record.language.trim())&&!isFutureEnglishExam(record,now));}
export function englishLanguage(data:ProfileData,exam?:'CET-4'|'CET-6'|'IELTS'|'TOEFL'){
 const records=englishLanguageCandidates(data).filter(record=>(!exam||examKey(record.certificate??'')===examKey(exam)||({IELTS:'雅思',TOEFL:'托福'} as Record<string,string>)[exam]===record.certificate));
 const selected=data.personal.englishLanguageRecordId;
 if(selected){const record=records.find(record=>record.id===selected);if(record)return record;if(!exam)return null;}
 if(records.length===1)return records[0]!;
 if(!records.length||records.some(record=>!record.examDate))return null;
 const types=new Set(records.map(record=>examKey(record.certificate??'')));if(types.size!==1)return null;
 const candidates=records.filter(record=>records.every(other=>other===record||later(record.examDate!,other.examDate!)===1));return candidates.length===1?candidates[0]!:null;
}
const educationFields=new Set(['highestDegree','highestEducationType','highestEducationEndDate','highestObtainedDegree','highestObtainedEducationType','highestObtainedEducationEndDate','highestEnrolledDegree']);
const englishFields:Record<string,'CET-4'|'CET-6'|'IELTS'|'TOEFL'|undefined>={englishLevel:undefined,englishScore:undefined,cet4Score:'CET-4',cet6Score:'CET-6',ieltsScore:'IELTS',toeflScore:'TOEFL'};
/** Only changed derivations need renewed approval; education and other v1 rules stay valid. */
export function derivationVersionFor(ref:FieldRef):number{return ref.section==='personal'&&(ref.field in englishFields||['recentCompany','recentInternshipCompany'].includes(ref.field))?2:DERIVATION_VERSION;}
export function isDerivedFact(data:ProfileData,ref:FieldRef):boolean{
 if(ref.section==='education'&&(ref.field==='isHighestDegree'||['wamScore','averageScore'].includes(ref.field)||['gpa','gpaScale'].includes(ref.field)&&Boolean(data.education.find(item=>item.id===ref.recordId)?.scoreType)))return true;
 return ref.section==='personal'&&(educationFields.has(ref.field)||ref.field in englishFields||ref.field==='recentInternshipCompany'||ref.field==='recentCompany'&&!data.personal.recentCompany?.trim()||ref.field==='noWorkExperience'&&data.personal.noWorkExperience==null);
}
export function factOrigin(data:ProfileData,ref:FieldRef):unknown{
 if(ref.section==='education'&&ref.field==='isHighestDegree')return highestEducation(data)?.id??null;
 if(ref.section==='education'&&['gpa','gpaScale','score','scoreScale','wamScore','averageScore'].includes(ref.field)){const record=data.education.find(item=>item.id===ref.recordId);return {type:record?.scoreType??(record?.gpa?'gpa':null)};}
 if(ref.section!=='personal')return null;
 if(educationFields.has(ref.field)){const scope=ref.field.includes('Obtained')?'obtained':ref.field.includes('Enrolled')?'enrolled':'all';return {scope,record:highestEducation(data,scope)?.id??null,degree:highestDegree(data,scope)};}
 if(ref.field in englishFields)return englishLanguage(data,englishFields[ref.field])?.id??null;
 if(ref.field==='recentCompany')return data.personal.recentCompany?.trim()?{manual:true}:employmentCompany(data.workExperiences??[]);
 if(ref.field==='recentInternshipCompany')return employmentCompany(data.internships);
 if(ref.field==='noWorkExperience'&&data.personal.noWorkExperience!=null)return {explicit:data.personal.noWorkExperience};
 if(ref.field==='noWorkExperience')return {explicit:null,records:(data.workExperiences??[]).filter(record=>record.company.trim()).map(record=>record.id).sort()};
 return null;
}
export function factResolutionNotes(data:ProfileData):string[]{
 const notes:string[]=[],work=(data.workExperiences??[]).filter(record=>record.company.trim()),latest=employmentCompany(work);
 if(data.personal.noWorkExperience===true&&work.length)notes.push('你选择了没有正式工作经历，但已填写工作记录。请处理冲突；该答案暂不用于填写。');
 if(data.personal.recentCompany?.trim()&&latest&&data.personal.recentCompany.trim()!==latest.company)notes.push(`最近正式公司由本人指定为「${data.personal.recentCompany}」，与按时间判断的「${latest.company}」不同。本人指定值保留，请核对。`);
 if(!data.personal.recentCompany?.trim()&&work.length&&!latest)notes.push('最近正式公司无法唯一判断：存在并行在职、缺失或重叠日期。请补日期或本人指定。');
 const eligibleExams=new Set(englishLanguageCandidates(data).map(record=>record.id));const futureSelected=data.personal.englishLanguageRecordId&&data.languages.find(record=>record.id===data.personal.englishLanguageRecordId&&/^(英语|english)$/i.test(record.language.trim())&&!eligibleExams.has(record.id));if(futureSelected)notes.push('所选英语考试日期在未来，暂不作为等级或成绩来源，请修正日期或选择已取得的记录。');
 if(highestDegree(data)&&!highestEducation(data))notes.push('最高学历详情没有唯一来源，请选择对应教育经历；默认记录和列表顺序不参与推导。');
 if(data.languages.filter(record=>/^(?:英语|english)$/i.test(record.language.trim())).length>1&&!englishLanguage(data))notes.push('英语等级和成绩没有唯一来源，请选择对应考试记录；四级、六级、雅思与托福不混用。');
 for(const [section,label]of [['education','教育'],['workExperiences','工作'],['internships','实习'],['projects','项目']]as const)for(const record of data[section]??[])if(dateRangeStatus(record.startDate,record.endDate)==='uncertain')notes.push(`${label}经历「${'school'in record?record.school:'company'in record?record.company:record.name}」的日期精度不同，先后无法确定；可保留原精度或补充日期，不会补写月日。`);
 return notes;
}
