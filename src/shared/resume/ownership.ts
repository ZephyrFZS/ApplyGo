import {classifyResumeHeading} from './structure';
/** Evidence must belong to the same employer/school/project, not merely occur somewhere in the resume. */
interface Entry {section:string;record:string|null;field:string;value?:string;sourceSpans?:Array<{startLine:number;endLine:number}>}
const normalize=(value:string)=>value.replace(/\s/g,'').toLowerCase();
const headingKey=(value:string)=>normalize(value).replace(/^(?:[（(]?[一二三四五六七八九十\d]+[、.．)）])/,'').replace(/[:：]$/,'');
const identity:Record<string,string>={workExperiences:'company',internships:'company',education:'school',projects:'name'};
const headings:Record<string,string>={工作经历:'workExperiences',实习经历:'internships',教育经历:'education',教育背景:'education',项目经历:'projects',项目经验:'projects',workexperience:'workExperiences',workexperiences:'workExperiences',internships:'internships',internshipexperience:'internships',education:'education',projects:'projects',projectexperience:'projects',技能:'other',专业技能:'other',获奖经历:'other',自我介绍:'other',证书:'other'};
export function resumeOwnership(entries:Entry[],text:string){
 const lines=text.split(/\r?\n/),groups=new Map<string,Entry[]>();for(const entry of entries)if(entry.record&&identity[entry.section]){const key=JSON.stringify([entry.section,entry.record]);groups.set(key,[...(groups.get(key)??[]),entry]);}
 const anchors=new Map<string,number|null>(),boundaries=new Set<number>();const sectionAt:string[]=[];let current='';
 lines.forEach((line,index)=>{const classified=classifyResumeHeading(line);const heading=classified?.kind==='known'?classified.section:classified&&classified.kind!=='subheading'?'other':headings[headingKey(line)];if(heading){current=heading;boundaries.add(index);}sectionAt.push(current);if(/^(?:公司(?:名称)?|学校(?:名称)?|项目名称)\s*[:：]/.test(line.trim()))boundaries.add(index);});
 for(const[key,group]of groups){const entry=group.find(entry=>entry.field===identity[entry.section]&&entry.value);if(!entry)continue;const value=normalize(entry.value!);
  const candidates=lines.flatMap((line,index)=>{const raw=normalize(line);return raw.includes(value)&&raw.length<=value.length+80&&!/[。；;]/.test(raw)?[index]:[];});
  const compatible=candidates.filter(index=>!sectionAt[index]||sectionAt[index]===entry.section||entry.section==='internships'&&sectionAt[index]==='workExperiences'&&/实习|\bintern/i.test(lines.slice(index,index+3).join('\n')));
  const tagged=compatible.filter(index=>/^(?:公司(?:名称)?|学校(?:名称)?|项目名称)\s*[:：]/.test(lines[index]!.trim()));const locations=tagged.length?tagged:compatible;
  const location=locations.length===1?locations[0]!:null;anchors.set(key,location);if(location!==null)boundaries.add(location);
 }
 return (entry:Entry,quote:string):boolean=>{
  if(!entry.record||!identity[entry.section])return true;
  const key=JSON.stringify([entry.section,entry.record]);if(!anchors.has(key))return true; // Incomplete record cannot be built without its required identity.
  const start=anchors.get(key);if(start==null)return false;
  if(['workExperiences','internships'].includes(entry.section)){const company=groups.get(key)?.find(item=>item.field==='company'&&item.value)?.value;if(company){const line=normalize(lines[start]!),offset=line.indexOf(normalize(company));if(offset>=0&&/(?:客户(?:公司)?|项目客户|合作方|甲方|乙方|服务对象|client(?:company)?|customer(?:company)?|projectclient|partner)[:：]?$/.test(line.slice(0,offset)))return false;}}
  const end=[...boundaries].filter(index=>index>start).sort((a,b)=>a-b)[0]??lines.length;
  const section=sectionAt[start];const internshipInWork=section==='workExperiences'&&entry.section==='internships'&&/实习|\bintern/i.test(lines.slice(start,end).join('\n'));
  if(section&&section!==entry.section&&!internshipInWork)return false;
  if(entry.sourceSpans)return entry.sourceSpans.every(span=>span.startLine>=start+1&&span.endLine<=end);
  return normalize(lines.slice(start,end).join('\n')).includes(normalize(quote));
 };
}
