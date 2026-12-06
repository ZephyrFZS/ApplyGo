import {describe,it,expect} from 'vitest';
import {createFullCoverageProfiles} from '../../fixtures/full-coverage';
import {profileFileImportSchema,educationSchema,backupFileImportSchema} from '../../src/shared/schemas';
import {readFieldValue,getCatalogField} from '../../src/shared/field-catalog';
import {createEmptyState} from '../../src/background/migrations';
import {resumeAiCatalog} from '../../src/shared/resume/ai';
import {proposeResume} from '../../src/shared/resume/candidates';
const profile=()=>structuredClone(createFullCoverageProfiles().baseline!);
describe('独立学位资料',()=>{
 it('旧履历导入不从学历或毕业状态补学位',()=>{
  const legacy=profile();for(const e of legacy.data.education)delete e.academicDegree;
  const p=profileFileImportSchema.parse(legacy);
  for(const e of p.data.education)expect(e.academicDegree==null).toBe(true);
  for(const e of p.data.education)expect(readFieldValue(p.data,{section:'education',recordId:e.id,field:'academicDegree'})).toEqual({kind:'missing'});
 });
 it('学历与学位分别读取，按经历独立保存',()=>{
  const p=profile();p.data.education[1]!.academicDegree='学士';
  const parsed=profileFileImportSchema.parse(p);
  expect(readFieldValue(parsed.data,{section:'education',recordId:parsed.data.education[1]!.id,field:'academicDegree'})).toEqual({kind:'text',value:'学士'});
  expect(readFieldValue(parsed.data,{section:'education',recordId:parsed.data.education[1]!.id,field:'degreeLevel'})).toMatchObject({kind:'enum',value:'bachelor'});
  expect(readFieldValue(parsed.data,{section:'education',recordId:parsed.data.education[0]!.id,field:'academicDegree'})).toEqual({kind:'missing'});
  expect(getCatalogField('education','academicDegree')?.aliases).toContain('学位');
 });
 it('备份恢复保留明确值和空值',()=>{
  const p=profile();p.data.education[0]!.academicDegree=null;p.data.education[1]!.academicDegree='学士';
  const state=createEmptyState();state.profiles=[p];
  const copy=backupFileImportSchema.parse(JSON.parse(JSON.stringify({kind:'applygo-backup',schemaVersion:5,exportedAt:new Date().toISOString(),state})));
  expect(copy.state.profiles[0]!.data.education.map(e=>e.academicDegree)).toEqual([null,'学士']);
 });
 it('本次不扩大AI提取学位的能力',()=>{expect(resumeAiCatalog().find(s=>s.section==='education')?.fields.some(f=>f.field==='academicDegree')).toBe(false);});
 it('学位采用既有容量约束，超过100字拒绝',()=>{
  const e=profile().data.education[0]!;
  expect(educationSchema.safeParse({...e,academicDegree:'学'.repeat(101)}).success).toBe(false);
 });
 it('本地文本导入只在明确学位标签存在时提取',()=>{
  const source='姓名：虚构用户\n教育经历\n学校：测试大学\n学历：本科\n学位：学士\n专业：计算机';
  expect(proposeResume(source).data.education[0]?.academicDegree).toBe('学士');
  expect(proposeResume(source.replace('学位：学士\n','')).data.education[0]?.academicDegree).toBeNull();
 });
});
