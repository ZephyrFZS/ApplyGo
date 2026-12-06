import {declaredDegree} from './layout';
import {classifyResumeHeading} from './structure';
import {extractAcademicScore,SCORE_TYPES} from './grades';
import { resumeOwnership } from './ownership';
import { normalizeResumeLongText } from './paragraphs';
import { z } from 'zod';
import { CATALOG, getCatalogField } from '../field-catalog';
import { createProfileDraft, synchronizeStandardPolicies } from '../profile-draft';
import { MAX_TEXT, partialDateSchema, academicEducationSchema, internshipSchema, workExperienceSchema, projectSchema, languageSchema, awardSchema, publicationSchema, certificateSchema, profileDataV1Schema } from '../schemas';
import type { ProfileData } from '../types';
const sections=['personal','education','workExperiences','internships','projects','languages','awards','publications','certificates','selfIntroduction'] as const;
export const resumeAiEntrySchema=z.object({section:z.enum(sections),record:z.string().max(60).nullable(),field:z.string().max(60),value:z.string().trim().min(1).max(MAX_TEXT),quote:z.string().min(1).max(MAX_TEXT)}).strict();
const resumeAiSpanSchema=z.object({section:z.enum(sections),record:z.string().min(1).max(60),field:z.literal('description'),sourceSpans:z.array(z.object({startLine:z.number().int().min(1),endLine:z.number().int().min(1)}).strict()).min(1).max(50)}).strict();
export const resumeAiResultSchema=z.object({entries:z.array(z.union([resumeAiEntrySchema,resumeAiSpanSchema])).max(120)}).strict();
export interface ResumeUnassignedBlock {startLine:number;endLine:number;text:string}
export function resumeSourceLines(text:string){return text.split(/\r?\n/).map((text,index)=>({line:index+1,text}));}
export type ResumeAiEntry=z.infer<typeof resumeAiEntrySchema>;
const personal=new Set(['fullName','englishName','email','phone','birthDate','currentCity','nativePlace','sourcePlace','homepage','github','gender','nationality','wechat','ethnicity','politicalStatus','maritalStatus','idDocumentType','freshGraduate','graduationYear','qq']);
export function resumeAiCatalog(){return CATALOG.filter(s=>sections.includes(s.section as typeof sections[number])).map(s=>({section:s.section,label:s.label,repeated:s.repeated,fields:s.fields.filter(f=>!['wamScore','averageScore','gpa','gpaScale','isHighestDegree','academicDegree'].includes(f.field)&&!f.sensitiveAutofill&&(s.section!=='personal'||personal.has(f.field))).map(f=>({field:f.field,label:f.label,type:f.valueKind}))}));}
const normalized=(s:string)=>s.replace(/\s+/g,'').toLowerCase();
function convert(entry:ResumeAiEntry):unknown{
 const field=getCatalogField(entry.section,entry.field)!;
 if(field.valueKind==='date'||field.valueKind==='endDate'){
  if(field.valueKind==='endDate'&&/^(至今|现在|present|current)$/i.test(entry.value))return {present:true};
  const match=entry.value.match(/^(\d{4})(?:[年./-](\d{1,2})(?:[月./-](\d{1,2})日?)?)?月?$/);
  if(!match)throw new Error('日期格式不明确');
  return partialDateSchema.parse({year:Number(match[1]),...(match[2]?{month:Number(match[2])}:{}),...(match[3]?{day:Number(match[3])}:{})});
 }
 if(field.valueKind==='enum'&&field.enumEquivalents){for(const [key,aliases]of Object.entries(field.enumEquivalents))if([key,...aliases].some(v=>normalized(v)===normalized(entry.value)))return key;throw new Error('枚举含义不明确');}
 if(!['text','longText','enum'].includes(field.valueKind))throw new Error('当前不支持此类型');
 return entry.value;
}
const templates={
 education:{school:'',department:null,degreeLevel:null,enrollmentStatus:null,major:null,startDate:null,endDate:null,gpa:null,gpaScale:null,description:null},
 workExperiences:{company:'',department:null,title:null,city:null,startDate:null,endDate:null,description:null},
 internships:{company:'',department:null,title:null,city:null,startDate:null,endDate:null,description:null},
 projects:{name:'',role:null,startDate:null,endDate:null,url:null,description:null},
 languages:{language:'',certificate:null,score:null,examDate:null},awards:{name:'',date:null,issuer:null,description:null},publications:{name:'',publishedAt:null,description:null},certificates:{name:'',obtainedAt:null,description:null},
};
const recordSchemas={education:academicEducationSchema,workExperiences:workExperienceSchema,internships:internshipSchema,projects:projectSchema,languages:languageSchema,awards:awardSchema,publications:publicationSchema,certificates:certificateSchema};
/** Reject ungrounded values and unsupported fields; never accept model IDs or authorization policy. */
export function validateResumeAi(raw:unknown,text:string){
 const parsed=resumeAiResultSchema.parse(raw),entries:ResumeAiEntry[]=[],warnings:string[]=[],seen=new Set<string>(),conflicts=new Set<string>();
 const allowed=resumeAiCatalog(),owned=resumeOwnership(parsed.entries,text);
 for(const rawEntry of parsed.entries){
  let entry:ResumeAiEntry;
  if('sourceSpans' in rawEntry){
   const lines=resumeSourceLines(text);const spans=[...rawEntry.sourceSpans].sort((a,b)=>a.startLine-b.startLine);
   if(spans.some((span,index)=>span.endLine<span.startLine||span.endLine>lines.length||(index>0&&span.startLine<=spans[index-1]!.endLine))){warnings.push('有职责原文范围无效或重叠，未采用，请对照原文补充。');continue;}
   const value=spans.map(span=>lines.slice(span.startLine-1,span.endLine).map(line=>line.text).join('\n')).join('\n').trim();
   if(!value||value.length>MAX_TEXT){warnings.push(`有职责原文为空或超过${MAX_TEXT}字符，未截断，请人工拆分。`);continue;}
   entry={section:rawEntry.section,record:rawEntry.record,field:rawEntry.field,value,quote:value};
  }else entry=rawEntry;
  if(!owned(rawEntry,entry.quote)){warnings.push('有经历字段的原文不属于该公司／学校／项目，或来源不唯一，已留待手动归属确认。');continue;}
  if(entry.section==='education'&&['scoreType','score','scoreScale','gpa','gpaScale'].includes(entry.field)){const score=extractAcademicScore(entry.quote);const expected=entry.field==='scoreType'?score?.scoreType:entry.field==='score'||entry.field==='gpa'?score?.score:score?.scoreScale;if(!score||(entry.field.startsWith('gpa')&&score.scoreType!=='gpa')||(entry.field==='scoreType'?![String(expected),...(SCORE_TYPES[String(expected)]??[])].some(alias=>normalized(alias)===normalized(entry.value)):normalized(entry.value)!==normalized(expected??''))){warnings.push('学业成绩类型或数值与原文不一致，未采用；WAM、均分与GPA不换算。');continue;}}
  if(entry.section==='education'&&entry.field==='degreeLevel'){try{const degree=declaredDegree(entry.quote);if(!degree||convert(entry)!==convert({...entry,value:degree}))throw new Error('ambiguous degree');}catch{warnings.push('学历原文含否定、计划或含义不明确，未采用，请本人核对。');continue;}}
  if(['workExperiences','internships'].includes(entry.section)&&entry.field==='company'&&/^(?:服务客户|合作客户|客户|合作方|甲方|乙方|服务对象)/.test(entry.value)){warnings.push('客户名称不作为本人雇主导入。');continue;}
  const key=JSON.stringify([entry.section,entry.record,entry.field]);
  if(entry.section==='personal'&&['fullName','phone','email'].includes(entry.field)){const context=text.split(/\n/).filter(line=>normalized(line).includes(normalized(entry.value))).join(' ');if(/证明人|推荐人|紧急联系|家属|父母|担保人/.test(entry.quote+' '+context)){warnings.push('第三方联系人信息不作为本人联系方式导入。');continue;}}
  if(seen.has(key)&&entry.field!=='description'){conflicts.add(key);warnings.push('同一字段出现多个答案，已排除，请对照原文补充。');continue;}seen.add(key);
  if(!allowed.find(s=>s.section===entry.section)?.fields.some(f=>f.field===entry.field)||(!('sourceSpans' in rawEntry)&&!normalized(text).includes(normalized(entry.quote)))||!(entry.field==='scoreType'&&entry.section==='education')&&!normalized(entry.quote).includes(normalized(entry.value))||Boolean(entry.record)!==Boolean(CATALOG.find(s=>s.section===entry.section)?.repeated)){warnings.push('有建议缺少原文依据、归属或使用了不支持的字段，已排除。');continue;}
  try{convert(entry);const previous=entry.field==='description'?entries.find(candidate=>candidate.section===entry.section&&candidate.record===entry.record&&candidate.field==='description'):undefined;if(previous){const source=normalized(text),first=source.indexOf(normalized(previous.value.split('\n')[0]!)),second=source.indexOf(normalized(entry.value.split('\n')[0]!));const ordered=first>=0&&second>=0&&second<first?[entry,previous]:[previous,entry];const values=normalized(previous.value).includes(normalized(entry.value))?[previous]:normalized(entry.value).includes(normalized(previous.value))?[entry]:ordered;const value=values.map(item=>item.value).join('\n');if(value.length>MAX_TEXT){warnings.push('同一经历的职责合并后过长，未截断，请人工拆分。');continue;}previous.value=value;previous.quote=values.map(item=>item.quote).join('\n');}else entries.push(entry);}catch{warnings.push(`「${getCatalogField(entry.section,entry.field)?.label??entry.field}」无法可靠转换，已留待人工核对。`);}
 }
 const valid=entries.filter(e=>!conflicts.has(JSON.stringify([e.section,e.record,e.field])));
 const unassignedBlocks=findUnassignedResumeBlocks(text,valid);if(unassignedBlocks.length)warnings.push(`还有${unassignedBlocks.length}段较长原文未进入候选，请检查并选择对应经历，不会自动丢弃或猜测归属。`);
 return {entries:valid,warnings,unassignedBlocks};
}
export function buildResumeAi(entries:ResumeAiEntry[]):{data:ProfileData;warnings:string[]}{
 const data=createProfileDraft(),warnings:string[]=[],groups=new Map<string,{section:keyof typeof templates;record:Record<string,unknown>}>();
 for(const entry of entries){
  const value=convert(entry);
  if(entry.section==='personal'){
   const schema=profileDataV1Schema.shape.personal.shape[entry.field as keyof typeof profileDataV1Schema.shape.personal.shape];
   if(schema?.safeParse(value).success)(data.personal as unknown as Record<string,unknown>)[entry.field]=value;else warnings.push(`「${entry.field}」格式未通过校验，已留空。`);
  }else if(entry.section==='selfIntroduction')data.selfIntroduction=String(value);
  else{
   const key=JSON.stringify([entry.section,entry.record]);let group=groups.get(key);
   if(!group){group={section:entry.section,record:{...templates[entry.section],id:`ai-resume-${groups.size+1}`}};groups.set(key,group);}group.record[entry.field]=value;if(entry.section==='education'&&['score','scoreType','scoreScale','gpa','gpaScale'].includes(entry.field)){const grade=extractAcademicScore(entry.quote);if(grade)group.record['scoreType']=grade.scoreType;}
  }
 }
 for(const group of groups.values()){
  const parsed=recordSchemas[group.section].safeParse(group.record);
  if(parsed.success){const list=data[group.section] as unknown[];if(list.length<20)list.push(parsed.data);else warnings.push('同类经历超过20条，超出部分请人工补充。');}
  else warnings.push('有经历缺少必要标题／学历或字段格式不完整，未生成条目，请对照原文补充。');
 }
 const formatted=normalizeResumeLongText(data).data;synchronizeStandardPolicies(formatted);return{data:formatted,warnings};
}

export function findUnassignedResumeBlocks(text:string,entries:ResumeAiEntry[]):ResumeUnassignedBlock[]{
 const values=entries.flatMap(entry=>[normalized(entry.value),normalized(entry.quote)]);const lines=resumeSourceLines(text),blocks:ResumeUnassignedBlock[]=[];
 let start=0,body:string[]=[];
 const flush=()=>{const text=body.join('\n').trim();if(normalized(text).length>=80)blocks.push({startLine:start,endLine:start+body.length-1,text});body=[];};
 for(const item of lines){
  const value=normalized(item.text);
  if(!value){if(body.length)body.push(item.text);continue;}
  if((classifyResumeHeading(item.text)&&classifyResumeHeading(item.text)?.kind!=='subheading')||/^(?:公司(?:名称)?|学校(?:名称)?|职位|岗位|项目名称)[:：]/.test(item.text.trim())||/^(?:工作经历|实习经历|项目经历|教育经历|教育背景|专业技能|获奖经历|证书|自我介绍|workexperience|education|projects)$/i.test(value)){flush();continue;}
  const covered=values.some(candidate=>candidate.includes(value));
  if(covered){flush();continue;}
  // Split numbered responsibilities and obvious section headings for practical manual attribution.
  if(/^(?:[（(]?[一二三四五六七八九十\d]+[）).、．]|[•●▪])/.test(item.text.trim())&&body.length)flush();
  if(!body.length)start=item.line;body.push(item.text);
 }
 flush();return blocks;
}
export function appendResumeBlock(entries:ResumeAiEntry[],block:ResumeUnassignedBlock,section:ResumeAiEntry['section'],record:string):ResumeAiEntry[]{
 if(!['workExperiences','internships','projects','education'].includes(section)||!entries.some(entry=>entry.section===section&&entry.record===record))throw new Error('请选择现有的对应经历');
 const next=entries.map(entry=>({...entry}));const entry=next.find(entry=>entry.section===section&&entry.record===record&&entry.field==='description');
 if(entry&&normalized(entry.value).includes(normalized(block.text)))return next;
 const replaces=Boolean(entry&&normalized(block.text).includes(normalized(entry.value)));
 const value=entry&&!replaces?entry.value+'\n'+block.text:block.text;if(value.length>MAX_TEXT)throw new Error(`合并后超过${MAX_TEXT}字符，请在编辑器中拆分，未截断原文`);
 if(entry){entry.value=value;entry.quote=replaces?block.text:entry.quote+'\n'+block.text;}else next.push({section,record,field:'description',value:block.text,quote:block.text});return next;
}
