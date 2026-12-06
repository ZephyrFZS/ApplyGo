import type { ProfileData } from '../types';
/** Raw reference text and source line numbers must never pass through this formatter. */
const cjk=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const bullet=/^(?:[（(][一二三四五六七八九十\d]+[）)]|[一二三四五六七八九十]+[、．.]|\d{1,2}[、．.)](?!\d)|[①-⑳]|[•●▪◆]|[-*]\s)/u;
function heading(line:string):boolean{
 return /^(?:合作方|客户|项目类型|项目背景|团队规模|项目角色)\s*[:：]/.test(line)
  || /^(?:[A-Z]{1,8}\s+)?(?:毕业设计|课程项目|毕业项目)(?:\s*[（(][^）)]*[）)])?$/i.test(line)
  || /^(?:工作经历|实习经历|项目经历|项目经验|教育经历|教育背景|专业技能|技能|自我介绍|自我评价|个人简介|工作职责|项目描述|项目成果|工作成果|education|work experience|projects|skills|summary)[:：]?$/i.test(line)
  || /^(?:公司(?:名称)?|学校(?:名称)?|职位|岗位|项目名称|开始时间|结束时间|入学时间|毕业时间)\s*[:：]/.test(line)
  || /(?:有限公司|股份公司|集团|大学|学院|事业部|产品组)$/.test(line)
  || /(?:19|20)\d{2}[./年-]\d{1,2}.*(?:[-–—~～至]|to).*(?:(?:19|20)\d{2}|至今|present)/i.test(line)
  || /^(?:19|20)\d{2}(?:[./年-]\d{1,2}(?:[./月-]\d{1,2}日?)?)?月?$/.test(line);
}
function keepBreak(previous:string,next:string):boolean{
 if(heading(previous)||heading(next)||bullet.test(next))return true;
 if(/[。！？!?；;：:]\s*$/.test(previous))return true;
 // A short fragment without clear sentence continuation may be a subtitle or role.
 if(cjk.test(previous)&&previous.length<=8&&!/[，,、（(]$/.test(previous)&&!/(?:负责|围绕|推进|协同|设计|支持|建设|通过|针对|包括|以及|其中|实现|优化|推动|提升|对接|管理|打造|降低|扩大|增长)/.test(previous))return true;
 if(/[—–-]$/.test(previous))return true; // Never invent hyphenation repair.
 if(/(?:https?:\/\/|www\.|\S+@)/i.test(previous)||/(?:https?:\/\/|www\.|\S+@)/i.test(next))return true;
 if(/\d$/.test(previous)&&/^\d/.test(next))return true; // Do not merge two quantities.
 if(/\.$/.test(previous))return true;
 return false;
}
export function normalizeResumeParagraphs(text:string):string{
 const lines=text.split(/\r?\n/);if(lines.length<2)return text;
 let output=lines[0]!,previous=lines[0]!.trim();
 for(let index=1;index<lines.length;index++){
  const line=lines[index]!,next=line.trim();
  if(!previous||!next||keepBreak(previous,next))output+='\n'+line;
  else{
   // Chinese continuations need no inserted space; Latin word boundaries need one.
   const left=output.trimEnd(),right=line.trimStart();
   const separator=/[\p{L}\p{N}]$/u.test(left)&&/^[\p{L}\p{N}]/u.test(right)&&!cjk.test(left.slice(-1))&&!cjk.test(right[0]!)?' ':'';
   output=left+separator+right;
  }
  previous=output.slice(output.lastIndexOf('\n')+1).trim();
 }
 return output;
}
export interface ResumeParagraphChange {section:string;recordId?:string;label:string;before:string;after:string}
export interface NormalizeResumeLongTextOptions {
  /** Editor preview only — import/AI paths keep skills untouched (AG-009). */
  includeSkillFields?: boolean;
}
const names={education:'教育经历',workExperiences:'工作经历',internships:'实习经历',projects:'项目经历',awards:'获奖经历',publications:'论文／专著',certificates:'证书'} as const;

/** Professional-skills custom text fields eligible for optional paragraph cleanup. */
export function isSkillCustomField(field: { id: string; label: string; aliases?: string[]; type: string }): boolean {
  if (field.type !== 'text') return false;
  if (field.id === 'document-skills') return true;
  const labels = [field.label, ...(field.aliases ?? [])].map((value) => value.trim().toLowerCase());
  return labels.some((label) => /^(?:专业技能|技能|skills|technical skills)$/i.test(label));
}

export function normalizeResumeLongText(source:ProfileData, options: NormalizeResumeLongTextOptions = {}):{data:ProfileData;changes:ResumeParagraphChange[]}{
 const data=structuredClone(source),changes:ResumeParagraphChange[]=[];
 for(const [section,label]of Object.entries(names)){
  const records=data[section as keyof typeof names]??[];
  for(const record of records){if(!record.description)continue;const after=normalizeResumeParagraphs(record.description);if(after!==record.description){changes.push({section,recordId:record.id,label:`${label} / ${'company'in record?record.company:'school'in record?record.school:'name'in record?record.name:'描述'}`,before:record.description,after});record.description=after;}}
 }
 if(data.selfIntroduction){const after=normalizeResumeParagraphs(data.selfIntroduction);if(after!==data.selfIntroduction){changes.push({section:'selfIntroduction',label:'自我介绍',before:data.selfIntroduction,after});data.selfIntroduction=after;}}
 if (options.includeSkillFields) {
  for (const field of data.customFields) {
   if (!isSkillCustomField(field) || typeof field.value !== 'string' || !field.value) continue;
   const after = normalizeResumeParagraphs(field.value);
   if (after === field.value) continue;
   changes.push({ section: 'customFields', recordId: field.id, label: `自定义字段 / ${field.label || '专业技能'}`, before: field.value, after });
   field.value = after;
  }
 }
 return {data,changes};
}
