import {expect,it} from 'vitest';
import {proposeResume} from '../../src/shared/resume/candidates';
import {resumeBlocks,classifyResumeHeading} from '../../src/shared/resume/structure';
it('分行学校括号、空格学历、专业和日期组成同一条教育，原文与行号不改',()=>{
 const text='姓名：虚构用户\n教育背景\n示例大学（QS: 19）\n硕 士\n信息技术（计算机科学）\n2025.05–2026.10\n另一大学（双一流）\n本 科\n软件工程 & 金融学（双学位）\n2017.09–2021.06';
 const blocks=resumeBlocks(text,'docx'),result=proposeResume(text,blocks);
 expect(result.data.education).toHaveLength(2);expect(result.data.education[0]).toMatchObject({school:'示例大学',degreeLevel:'master',major:'信息技术（计算机科学）',startDate:{year:2025,month:5},endDate:{year:2026,month:10}});
 expect(result.data.education[1]).toMatchObject({school:'另一大学',degreeLevel:'bachelor',major:'软件工程 & 金融学（双学位）'});
 expect(result.records[0]!.sourceBlockIds).toEqual(['source-line-3','source-line-4','source-line-5','source-line-6']);expect(blocks[3]!.text).toBe('硕 士');
});
it('公司、地区、岗位、日期四行组装，下一家公司不混入',()=>{
 const result=proposeResume('工作经历\n示例资讯｜某事业部 - 社区\n浙江 杭州\n产品经理（中后台）\n2021.06–2024.08\n负责产品交付。\n另一公司｜产品部\n产品助理实习生 2020.10–2021.04\n负责实习交付。');
 expect(result.data.workExperiences).toHaveLength(1);expect(result.data.workExperiences![0]).toMatchObject({company:'示例资讯',department:'某事业部 - 社区',city:'杭州',title:'产品经理（中后台）',startDate:{year:2021,month:6},endDate:{year:2024,month:8},description:'负责产品交付。'});
 expect(result.data.internships).toHaveLength(1);expect(result.data.internships[0]!.description).toBe('负责实习交付。');
});
it('非标准毕业项目单独生成，校园与其他未知分区独立保留不污染实习',()=>{
 const result=proposeResume('实习经历\n公司：示例公司\n职位：助理\n负责实习交付。\n硕士毕业设计项目\n核验看板｜IT毕业设计（HD） 2026.06–2026.08\n负责项目交付。\n在校任职与荣誉\n学生会办公室副主任\n综合素质\n沟通与协调能力\n专业技能\n熟悉SQL。');
 expect(result.data.internships[0]!.description).toBe('负责实习交付。');expect(result.data.projects[0]).toMatchObject({name:'核验看板',description:'IT毕业设计（HD）负责项目交付。'});
 expect(result.unresolvedBlocks.map(b=>b.text).join('\n')).toContain('学生会办公室副主任');expect(result.data.projects[0]!.description).not.toContain('学生会');expect(result.data.customFields[0]!.value).toContain('SQL');
});
it('缺必要字段仍保留部分结构与原文引用，不猜学历或生成正式经历',()=>{
 const result=proposeResume('教育背景\n示例大学（未知学历）\n计算机科学\n2024–2026');
 expect(result.data.education).toHaveLength(0);expect(result.records[0]).toMatchObject({label:'示例大学',fields:{学校:'示例大学',开始时间:'2024',结束时间:'2026'},issues:['缺少明确学历']});expect(result.warnings.join('')).toContain('待补全');
});
it('不跨正文向后寻找岗位或日期，不把职责中的公司或新小标题当记录',()=>{
 const result=proposeResume('工作经历\n公司：已有公司\n职位：产品经理\n负责增长｜与业务协作\n浙江 杭州\n产品经理\n2021–2024\n(1) 围绕校园经历提升产品体验。');
 expect(result.data.workExperiences).toHaveLength(1);expect(result.data.workExperiences![0]!.description).toContain('负责增长');expect(classifyResumeHeading('围绕校园经历提升产品体验。')).toBeNull();
});
