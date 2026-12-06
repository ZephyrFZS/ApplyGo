import {expect,it} from 'vitest';
import {proposeResume} from '../../src/shared/resume/candidates';
import {validateResumeAi,buildResumeAi} from '../../src/shared/resume/ai';
import {planResumeMerge,applyResumeConflicts} from '../../src/shared/resume/merge';
import {readFieldValue,factSignature,getCatalogField} from '../../src/shared/field-catalog';
import {profileDataSchema} from '../../src/shared/schemas';
import {projectValue} from '../../src/shared/projection';
import type {FieldDescriptor} from '../../src/shared/types';
const source=(grade:string)=>`姓名：测试用户\n教育经历\n学校：示例大学\n学历：硕士\n${grade}`;
it.each([['WAM 76','wam','76',null],['GPA 3.7/4.0','gpa','3.7','4.0'],['均分 86/100','average','86','100']])('本地保留原始成绩体系 %s，不换算或补满分',(text,type,value,scale)=>{
 const d=proposeResume(source(text!)).data;expect(d.education[0]).toMatchObject({scoreType:type,score:value,scoreScale:scale});expect(profileDataSchema.safeParse(d).success).toBe(true);
});
it('WAM不用于GPA，保留学业成绩和均分来源，旧GPA仍可读取',()=>{
 const d=proposeResume(source('WAM 76')).data;const ref=(field:string)=>({section:'education' as const,recordId:d.education[0]!.id,field});
 expect(readFieldValue(d,ref('gpa')).kind).toBe('missing');expect(readFieldValue(d,ref('wamScore'))).toEqual({kind:'text',value:'76'});expect(readFieldValue(d,ref('averageScore'))).toEqual({kind:'text',value:'76'});
 delete d.education[0]!.scoreType;delete d.education[0]!.score;delete d.education[0]!.scoreScale;d.education[0]!.gpa='3.7';d.education[0]!.gpaScale='4.0';expect(readFieldValue(d,ref('gpa'))).toEqual({kind:'text',value:'3.7'});
});
it('同数值换成绩体系使确认签名失效',()=>{
 const d=proposeResume(source('WAM 76')).data,ref={section:'education' as const,recordId:d.education[0]!.id,field:'score'};const before=factSignature(d,ref);d.education[0]!.scoreType='average';expect(factSignature(d,ref)).not.toBe(before);
});
it('AI把WAM写成GPA会被本地拒绝，合法WAM成绩和类型被接受',()=>{
 const text=source('WAM 76');const entry=(field:string,value:string)=>({section:'education',record:'edu',field,value,quote:'WAM 76'});
 const result=validateResumeAi({entries:[{section:'education',record:'edu',field:'school',value:'示例大学',quote:'学校：示例大学'}, {section:'education',record:'edu',field:'degreeLevel',value:'硕士',quote:'学历：硕士'},entry('gpa','76'),entry('scoreType','GPA'),entry('scoreType','WAM'),entry('score','76'),entry('scoreScale','100')]},text);
 expect(result.entries.filter(e=>e.field.startsWith('gpa'))).toHaveLength(0);expect(result.entries.filter(e=>e.field==='scoreScale')).toHaveLength(0);
 const data=buildResumeAi(result.entries).data;expect(data.education[0]).toMatchObject({scoreType:'wam',score:'76',gpa:null});expect(data.education[0]!.scoreScale??null).toBeNull();
});
it('类型非法不让整批AI候选崩溃，接受仍有依据的数值',()=>{
 const result=validateResumeAi({entries:[{section:'education',record:'edu',field:'scoreType',value:'imaginary',quote:'WAM 76'},{section:'education',record:'edu',field:'score',value:'76',quote:'WAM 76'}]},source('WAM 76'));expect(result.entries.map(e=>e.field)).toEqual(['score']);
});
it('即使手动绑定，也不把WAM写入GPA，四分制不接收76',()=>{
 const descriptor={label:'GPA（4分制）',controlKind:'text',maxLength:null} as FieldDescriptor;
 expect(projectValue({kind:'text',value:'76'},descriptor,getCatalogField('education','wamScore')!).ok).toBe(false);
 expect(projectValue({kind:'text',value:'76'},descriptor,getCatalogField('education','gpa')!).ok).toBe(false);
 expect(projectValue({kind:'text',value:'3.7'},descriptor,getCatalogField('education','gpa')!).ok).toBe(true);
 expect(projectValue({kind:'text',value:'3.7'},descriptor,getCatalogField('education','gpa')!,'100').ok).toBe(false);
 expect(projectValue({kind:'text',value:'3.7'},descriptor,getCatalogField('education','gpa')!,'4.0').ok).toBe(true);
});
it('AI漏掉技能、意向、到岗说明时保留本地内容，原对象不变且不继承授权',()=>{
 const base=proposeResume('姓名：测试用户\n求职意向：产品经理｜3年经验｜随时到岗\n专业技能\n掌握SQL和Python，具备需求分析能力。').data;
 const ai=proposeResume('姓名：测试用户').data;const before=structuredClone(base);const merged=planResumeMerge(base,ai);
 expect(merged.data.preferences).toEqual(base.preferences);expect(merged.data.customFields).toEqual(base.customFields.map(f=>({...f,confirmedAt:null})));expect(merged.data.personal.workExperience).toBe('3年');expect(base).toEqual(before);expect(merged.data.fieldAuthorizations.every(p=>p.confirmedAt===null)).toBe(true);
});
it('同名唯一经历按身份合并，差异逐项选择，未选择时保留手工修改',()=>{
 const base=proposeResume(source('WAM 76')).data;const ai=proposeResume(source('WAM 80')).data;ai.education[0]!.id='other-id';base.education[0]!.startDate={year:2025,month:9,day:10};ai.education[0]!.startDate={year:2025,month:5};
 const merged=planResumeMerge(base,ai);expect(merged.data.education).toHaveLength(1);expect(merged.data.education[0]!.startDate).toEqual({year:2025,month:9,day:10});const index=merged.conflicts.findIndex(c=>c.path.at(-1)==='score');expect(index).toBeGreaterThanOrEqual(0);
 const applied=applyResumeConflicts(merged.data,merged.conflicts,new Set([index]));expect(applied.education[0]!.score).toBe('80');expect(applied.education[0]!.startDate).toEqual(base.education[0]!.startDate);expect(profileDataSchema.safeParse(applied).success).toBe(true);
});
it('同名多段经历不按顺序合并，也不复制一份冒充新经历',()=>{
 const base=proposeResume('工作经历\n公司：示例公司\n职位：经理\n公司：示例公司\n职位：工程师').data,ai=proposeResume('工作经历\n公司：示例公司\n职位：助理').data;
 const merged=planResumeMerge(base,ai);expect(merged.data.workExperiences).toHaveLength(2);expect(merged.warnings.join('')).toContain('多条同名');
});
