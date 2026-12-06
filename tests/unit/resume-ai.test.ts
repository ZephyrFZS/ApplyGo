import { expect,it } from 'vitest';
import { appendResumeBlock,validateResumeAi,buildResumeAi } from '../../src/shared/resume/ai';
const entry=(patch:Record<string,unknown>={})=>({section:'personal',record:null,field:'fullName',value:'虚构用户',quote:'姓名：虚构用户',...patch});
it('only explicit source-backed values survive, unknown fields and authorization injection are rejected',()=>{
 expect(validateResumeAi({entries:[entry(),entry({field:'email',value:'invented@example.com'})]},'姓名：虚构用户').entries).toHaveLength(1);
 expect(validateResumeAi({entries:[entry({field:'identityNumber'})]},'姓名：虚构用户').entries).toEqual([]);
 expect(()=>validateResumeAi({entries:[entry({confirmedAt:'fake'})]},'姓名：虚构用户')).toThrow();
 expect(validateResumeAi({entries:[entry({field:'__proto__'})]},'姓名：虚构用户').entries).toEqual([]);
});
it('third-party contacts and conflicting values cannot become personal facts',()=>{
 expect(validateResumeAi({entries:[entry({field:'phone',value:'00000000000',quote:'00000000000'})]},'证明人电话：00000000000').entries).toEqual([]);
 expect(validateResumeAi({entries:[entry(),entry({value:'另一用户',quote:'另一用户'})]},'姓名：虚构用户 另一用户').entries).toEqual([]);
});
it('groups are locally assigned IDs, dates retain month precision, facts remain unconfirmed',()=>{
 const entries=[entry(),...Object.entries({school:'虚构大学',degreeLevel:'硕士',startDate:'2024.09',endDate:'2026.10'}).map(([field,value])=>entry({section:'education',record:'school-1',field,value,quote:value}))];
 const valid=validateResumeAi({entries},'姓名：虚构用户 虚构大学 硕士 2024.09 2026.10');
 const built=buildResumeAi(valid.entries);expect(built.data.education[0]).toMatchObject({id:'ai-resume-1',school:'虚构大学',degreeLevel:'master',endDate:{year:2026,month:10}});
 expect(built.data.education[0]?.endDate).not.toHaveProperty('day');expect(built.data.fieldAuthorizations.every(p=>p.confirmedAt===null)).toBe(true);
});
it('missing degree and invalid contact formats stay manual; no arbitrary fallback values',()=>{
 const source='姓名：虚构用户 学校：虚构大学 邮箱：无效邮箱';
 const valid=validateResumeAi({entries:[entry(),entry({section:'education',record:'school',field:'school',value:'虚构大学',quote:'学校：虚构大学'}),entry({field:'email',value:'无效邮箱',quote:'邮箱：无效邮箱'})]},source);
 const built=buildResumeAi(valid.entries);expect(built.data.education).toEqual([]);expect(built.data.personal.email).toBeNull();expect(built.warnings.length).toBeGreaterThan(0);
});
it('selection preserves separate experiences and no current status is inferred',()=>{
 const entries=[entry(),entry({section:'projects',record:'a',field:'name',value:'项目甲',quote:'项目甲'}),entry({section:'projects',record:'b',field:'name',value:'项目乙',quote:'项目乙'})];
 const valid=validateResumeAi({entries},'姓名：虚构用户 项目甲 项目乙');expect(buildResumeAi(valid.entries.slice(0,2)).data.projects).toHaveLength(1);
 expect(buildResumeAi(valid.entries).data.projects).toHaveLength(2);expect(buildResumeAi(valid.entries).data.projects[0]?.endDate).toBeNull();
});

it('long numbered work responsibilities are restored from source ranges without model summarization',()=>{
 const bullets=Array.from({length:7},(_,i)=>`（${i+1}）职责与成果${i+1}：`+'保留具体行动、业务指标、工具及结果。'.repeat(55));
 const text=['工作经历','公司：虚构科技','职位：产品经理','工作概述',...bullets,'项目经历','项目名称：另一项目'].join('\n');
 const result=validateResumeAi({entries:[entry({section:'workExperiences',record:'work-1',field:'company',value:'虚构科技',quote:'公司：虚构科技'}),{section:'workExperiences',record:'work-1',field:'description',sourceSpans:[{startLine:4,endLine:11}]}]},text);
 const data=buildResumeAi(result.entries).data;expect(data.workExperiences?.[0]?.description).toBe(['工作概述',...bullets].join('\n'));expect(data.workExperiences?.[0]?.description?.length).toBeGreaterThan(6000);expect(data.workExperiences?.[0]?.description).not.toContain('另一项目');expect(result.unassignedBlocks).toEqual([]);
});
it('missing long body is disclosed, then explicitly attached without another AI call or losing existing summary',()=>{
 const summary='负责用户关系与创作者产品。',body='（1）关系链建设与用户增长：'+'保留关注增长和次日回访指标4990万到8710万。'.repeat(10);
 const text=['工作经历','虚构公司',summary,body].join('\n');
 const result=validateResumeAi({entries:[entry({section:'workExperiences',record:'work-1',field:'company',value:'虚构公司',quote:'虚构公司'}),entry({section:'workExperiences',record:'work-1',field:'description',value:summary,quote:summary})]},text);
 expect(result.unassignedBlocks).toHaveLength(1);expect(result.unassignedBlocks[0]?.text).toBe(body);
 const next=appendResumeBlock(result.entries,result.unassignedBlocks[0]!,'workExperiences','work-1');expect(buildResumeAi(next).data.workExperiences?.[0]?.description).toBe(summary+'\n'+body);
 expect(()=>appendResumeBlock(result.entries,result.unassignedBlocks[0]!,'workExperiences','other')).toThrow();
});
it('separate description bullets merge within one record only, conflicting scalar facts remain excluded',()=>{
 const first='第一项职责：'+ '增长与体验指标。'.repeat(15),second='第二项职责：'+'作者工具与审核流程。'.repeat(15);const text=first+'\n'+second;
 const result=validateResumeAi({entries:[entry({section:'workExperiences',record:'work-1',field:'description',value:second,quote:second}),entry({section:'workExperiences',record:'work-1',field:'description',value:first,quote:first}),entry({section:'workExperiences',record:'work-2',field:'description',value:first,quote:first})]},text);
 expect(result.entries.find(e=>e.record==='work-1')?.value).toBe(first+'\n'+second);expect(result.entries.find(e=>e.record==='work-2')?.value).toBe(first);
});
it('out-of-bounds, reversed and overlapping source spans are rejected rather than reading arbitrary fields',()=>{
 for(const sourceSpans of [[{startLine:1,endLine:99}],[{startLine:2,endLine:1}],[{startLine:1,endLine:2},{startLine:2,endLine:3}]])expect(validateResumeAi({entries:[{section:'workExperiences',record:'work-1',field:'description',sourceSpans}]},'第一行\n第二行\n第三行').entries).toEqual([]);
});
it('long source limits never silently truncate descriptions; a larger containing block replaces short duplicate summary',()=>{
 const summary='原来的概述',entries=validateResumeAi({entries:[entry({section:'workExperiences',record:'work-1',field:'description',value:summary,quote:summary})]},summary).entries;
 const block={startLine:1,endLine:2,text:summary+'\n'+'完整职责'.repeat(40)};
 expect(appendResumeBlock(entries,block,'workExperiences','work-1')[0]?.value).toBe(block.text);
 expect(()=>appendResumeBlock(entries,{...block,text:'字'.repeat(10001)},'workExperiences','work-1')).toThrow(/10000/);
});

it('unassigned body stops before the next employer and title even when the model omitted the next title',()=>{
 const body='（1）完整工作职责：'+'增长成果与工具细节。'.repeat(15);const next='下一份工作的描述。';const text=['工作经历','公司：甲公司',body,'公司：乙公司','职位：高级产品经理',next].join('\n');
 const result=validateResumeAi({entries:[entry({section:'workExperiences',record:'a',field:'company',value:'甲公司',quote:'甲公司'}),entry({section:'workExperiences',record:'b',field:'company',value:'乙公司',quote:'乙公司'}),entry({section:'workExperiences',record:'b',field:'description',value:next,quote:next})]},text);
 expect(result.unassignedBlocks.map(block=>block.text)).toEqual([body]);
});
