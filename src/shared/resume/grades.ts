import type {EducationRecord} from '../types';
export const SCORE_TYPES:Record<string,string[]>={gpa:['GPA','绩点','平均绩点'],wam:['WAM','加权平均分','加权均分'],average:['平均分','均分','百分制'],other:['其他','other']};
export function extractAcademicScore(text:string):{scoreType:EducationRecord['scoreType'];score:string;scoreScale:string|null}|null{
 const match=text.match(/(?:\b(GPA|WAM)\b|(加权平均分|加权均分|平均绩点|绩点|平均分|均分))\s*[:：]?\s*(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?/i);
 if(!match)return null;
 const label=(match[1]??match[2]!).toLowerCase();
 return {scoreType:/gpa|绩点/.test(label)?'gpa':/wam|加权/.test(label)?'wam':'average',score:match[3]!,scoreScale:match[4]??null};
}
export function academicScore(record:EducationRecord){return {type:record.scoreType??(record.gpa?'gpa':null),value:record.score??record.gpa,scale:record.scoreScale??record.gpaScale};}
export function academicField(record:EducationRecord,field:string):unknown{
 const score=academicScore(record);
 if(field==='gpa')return score.type==='gpa'?score.value:null;
 if(field==='gpaScale')return score.type==='gpa'?score.scale:null;
 if(field==='wamScore')return score.type==='wam'?score.value:null;
 if(field==='averageScore')return score.type==='average'||score.type==='wam'?score.value:null;
 if(field==='scoreType')return score.type;
 if(field==='score')return score.value;
 if(field==='scoreScale')return score.scale;
 return (record as unknown as Record<string,unknown>)[field];
}
