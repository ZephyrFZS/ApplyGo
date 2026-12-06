import {expect,it} from 'vitest';
import {normalizeResumeParagraphs,normalizeResumeLongText} from '../../src/shared/resume/paragraphs';
import {createProfileDraft} from '../../src/shared/profile-draft';
import {validateResumeAi,buildResumeAi} from '../../src/shared/resume/ai';
import {proposeResume} from '../../src/shared/resume/candidates';
const wrapped='负责社区用户关系与创作者相关产品，\n围绕内容供给、关系建立和持续回访\n推进业务，保留增长4990万→8710万。';
const joined='负责社区用户关系与创作者相关产品，围绕内容供给、关系建立和持续回访推进业务，保留增长4990万→8710万。';
it('joins Chinese layout wraps while retaining all wording and metrics',()=>{
 expect(normalizeResumeParagraphs(wrapped)).toBe(joined);
 expect(normalizeResumeParagraphs(wrapped).replace(/\s/g,'')).toBe(wrapped.replace(/\s/g,''));
});
it('Latin word continuations retain spaces, mixed Chinese and English remain readable',()=>{
 expect(normalizeResumeParagraphs('We improved customer\nengagement through AWS\nLambda and AI tools.')).toBe('We improved customer engagement through AWS Lambda and AI tools.');
 expect(normalizeResumeParagraphs('负责搭建用户运营工具和 AI\n模型接入能力。')).toBe('负责搭建用户运营工具和 AI模型接入能力。');
});
it('preserves numbered bullets, section headings, blank paragraphs and completed sentences',()=>{
 const text='工作职责\n（1）关系链建设：围绕用户增长，\n提升发现与关注体验。\n（2）作者工具：针对创作者需求，\n协同研发推进落地。\n\n项目成果\n①指标增长：保留23%→27%。\n②另一项成果。';
 expect(normalizeResumeParagraphs(text)).toBe('工作职责\n（1）关系链建设：围绕用户增长，提升发现与关注体验。\n（2）作者工具：针对创作者需求，协同研发推进落地。\n\n项目成果\n①指标增长：保留23%→27%。\n②另一项成果。');
});
it('preserves employer, role and date boundaries and ambiguous short subtitles',()=>{
 const text='公司：虚构公司甲\n职位：产品经理\n2021.06 – 2024.08\n负责建设运营工具与用户增长平台，\n协同研发团队推进落地。\n虚构公司乙有限公司\n能力概览\n另一段描述';
 const result=normalizeResumeParagraphs(text);expect(result).toContain('公司：虚构公司甲\n职位：产品经理\n2021.06 – 2024.08\n');expect(result).toContain('落地。\n虚构公司乙有限公司\n能力概览\n另一段描述');
});
it('does not repair unknown hyphenation, merge quantities, or rewrite links and emails',()=>{
 for(const text of ['Used cross-\nplatform tooling.','转化提升到23\n27%','https://example.com/path\nnext','contact@example.com\n下一行'])expect(normalizeResumeParagraphs(text)).toBe(text);
});
it('formatting is repeatable and never removes non-whitespace content',()=>{
 for(const text of [wrapped,'负责搭建完整内容与运营平台\n用户侧\n并持续迭代业务功能','First line for users\nsecond\nthird follows.','工作职责\n第一段。\n\n第二段。']){
  const result=normalizeResumeParagraphs(text);expect(normalizeResumeParagraphs(result)).toBe(result);expect(result.replace(/\s/g,'')).toBe(text.replace(/\s/g,''));
 }
});
it('updates only long text in a clone, keeping record IDs, scalar facts and source object untouched',()=>{
 const data=createProfileDraft();data.personal.fullName='虚构用户';data.selfIntroduction=wrapped;data.workExperiences=[{id:'work-a',company:'甲公司',department:null,title:'产品经理',city:null,startDate:null,endDate:null,description:wrapped},{id:'work-b',company:'乙公司',department:null,title:null,city:null,startDate:null,endDate:null,description:'另一家公司。'}];
 const result=normalizeResumeLongText(data);expect(result.changes).toHaveLength(2);expect(data.selfIntroduction).toBe(wrapped);expect(result.data.workExperiences?.[0]?.description).toBe(joined);expect(result.data.workExperiences?.[1]?.description).toBe('另一家公司。');expect(result.data.workExperiences?.[0]?.id).toBe('work-a');expect(result.data.personal).toEqual(data.personal);
});
it('formats professional skills only when includeSkillFields is set, leaving import path unchanged',()=>{
 const skill='Python、SQL、\nFigma；负责需求分析\n与用户访谈。';
 const joinedSkill=normalizeResumeParagraphs(skill);
 const data=createProfileDraft();
 data.customFields=[{id:'document-skills',label:'专业技能',aliases:['技能'],type:'text',value:skill,fillPolicy:'confirm',confirmedAt:null,sensitive:false,decisionField:false,applicableDomains:[]}];
 expect(normalizeResumeLongText(data).changes).toHaveLength(0);
 expect(normalizeResumeLongText(data).data.customFields[0]!.value).toBe(skill);
 const preview=normalizeResumeLongText(data,{includeSkillFields:true});
 expect(preview.changes).toHaveLength(1);
 expect(preview.changes[0]).toMatchObject({section:'customFields',recordId:'document-skills',label:'自定义字段 / 专业技能'});
 expect(preview.data.customFields[0]!.value).toBe(joinedSkill);
 expect(normalizeResumeLongText(preview.data,{includeSkillFields:true}).changes).toHaveLength(0);
});
it('local and AI import use identical formatting without modifying source quotes or line ranges',()=>{
 const text='姓名：虚构用户\n工作经历\n公司：虚构公司\n职位：产品经理\n'+wrapped;
 const local=proposeResume(text);expect(local.data.workExperiences?.[0]?.description).toBe(joined);expect(local.candidates.find(candidate=>candidate.section==='workExperiences')?.quote).toContain(wrapped);
 const ai=validateResumeAi({entries:[{section:'workExperiences',record:'work-1',field:'company',value:'虚构公司',quote:'虚构公司'},{section:'workExperiences',record:'work-1',field:'description',sourceSpans:[{startLine:5,endLine:7}]}]},text);
 expect(ai.entries.find(entry=>entry.field==='description')?.quote).toBe(wrapped);expect(ai.entries.find(entry=>entry.field==='description')?.value).toBe(wrapped);expect(buildResumeAi(ai.entries).data.workExperiences?.[0]?.description).toBe(joined);
});
