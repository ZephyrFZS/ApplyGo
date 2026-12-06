import type {ProfileData,SectionKind} from '../types';
import {resetImportedFacts} from '../profile-draft';
import {getCatalogField,getSection} from '../field-catalog';
export interface ResumeConflict {path:(string|number)[];label:string;existing:unknown;incoming:unknown}
const empty=(value:unknown)=>value==null||value===''||Array.isArray(value)&&!value.length;
const equal=(a:unknown,b:unknown)=>typeof a==='string'&&typeof b==='string'?a.replace(/\s/g,'')===b.replace(/\s/g,''):JSON.stringify(a)===JSON.stringify(b);
const identity:Record<string,string>={education:'school',workExperiences:'company',internships:'company',projects:'name',languages:'language',awards:'name',publications:'name',certificates:'name'};
/** AI fills gaps; differing facts need a choice. Never join records by their array position. */
export function planResumeMerge(base:ProfileData,ai:ProfileData){
 const data=structuredClone(base),conflicts:ResumeConflict[]=[],warnings:string[]=[];
 const merge=(target:Record<string,unknown>,incoming:Record<string,unknown>,path:(string|number)[],section:string,recordLabel='')=>{
  for(const[field,value]of Object.entries(incoming)){
   if(['id','primary'].includes(field)||empty(value))continue;
   const current=target[field];if(equal(current,value))continue;
   if(empty(current))target[field]=structuredClone(value);
   else conflicts.push({path:[...path,field],label:`${getSection(section as SectionKind)?.label??section}${recordLabel?' / '+recordLabel:''} / ${getCatalogField(section as SectionKind,field)?.label??field}`,existing:current,incoming:value});
  }
 };
 merge(data.personal as unknown as Record<string,unknown>,ai.personal as unknown as Record<string,unknown>,['personal'],'personal');
 merge(data.preferences as unknown as Record<string,unknown>,ai.preferences as unknown as Record<string,unknown>,['preferences'],'preferences');
 if(ai.selfIntroduction){if(empty(data.selfIntroduction))data.selfIntroduction=ai.selfIntroduction;else if(!equal(data.selfIntroduction,ai.selfIntroduction))conflicts.push({path:['selfIntroduction'],label:'自我介绍',existing:data.selfIntroduction,incoming:ai.selfIntroduction});}
 for(const[section,key]of Object.entries(identity)){
  const target=(data as unknown as Record<string,unknown[]>)[section] as Record<string,unknown>[];
  const incoming=(ai as unknown as Record<string,unknown[]>)[section] as Record<string,unknown>[];
  for(const record of incoming){
   const matches=target.map((item,index)=>({item,index})).filter(({item})=>equal(item[key],record[key]));
   if(matches.length>1){warnings.push(`「${record[key]}」有多条同名经历，AI结果未自动合并，请对照原文核对。`);continue;}
   if(!matches.length){if(target.length>=20){warnings.push('经历已达20条，新增AI经历未合入，请人工整理。');continue;}const added=structuredClone(record);added.id=`merge-${crypto.randomUUID()}`;delete added.primary;target.push(added);}
   else{const {item,index}=matches[0]!;merge(item,record,[section,index],section,String(record[key]));}
  }
 }
 resetImportedFacts(data);return {data,conflicts,warnings};
}
export function applyResumeConflicts(data:ProfileData,conflicts:ResumeConflict[],incoming:Set<number>):ProfileData{
 const result=structuredClone(data);
 conflicts.forEach((conflict,index)=>{if(!incoming.has(index))return;let target:Record<string|number,unknown>=result as unknown as Record<string,unknown>;for(const key of conflict.path.slice(0,-1))target=target[key] as Record<string|number,unknown>;target[conflict.path.at(-1)!]=structuredClone(conflict.incoming);});
 resetImportedFacts(result);return result;
}
