import {expect,it} from 'vitest';
import {proposeResume} from '../../src/shared/resume/candidates';
import {normalizeResumeParagraphs} from '../../src/shared/resume/paragraphs';

it('公司跨行岗位中分离部门和省市，七条职责保留且实习不串段',()=>{
 const bullets=Array.from({length:7},(_,i)=>`(${i+1}) 具体成果：负责平台建设，\n保留第${i+1}项完整内容与指标。`);
 const data=proposeResume(['工作经历','示例资讯｜大资讯事业部 · 社区产品组 浙江 杭州','产品经理（用户增长方向） 2021.06–2024.08','负责社区产品与用户增长，','协同团队推进落地。',...bullets,'示例网络股份有限公司｜产品 部｜产品助理（实习）','2020.10–2021.04','负责实习项目交付。'].join('\n')).data;
 expect(data.workExperiences).toHaveLength(1);
 const work=data.workExperiences![0]!;
 expect(work).toMatchObject({company:'示例资讯',department:'大资讯事业部 · 社区产品组',city:'杭州',title:'产品经理（用户增长方向）',startDate:{year:2021,month:6},endDate:{year:2024,month:8}});
 expect(work.description).toBe(['负责社区产品与用户增长，协同团队推进落地。',...bullets.map(b=>b.replace('\n',''))].join('\n'));
 expect(data.internships[0]).toMatchObject({department:'产品 部',title:'产品助理（实习）',description:'负责实习项目交付。'});
});
it('未知头部信息保留，不从正文中的地点或团队提取字段',()=>{
 const data=proposeResume('工作经历\n示例公司｜业务探索方向\n产品经理 2021.06–2024.08\n负责浙江 杭州用户调研，协同产品组推进落地。').data;
 expect(data.workExperiences![0]).toMatchObject({department:null,city:null});
 expect(data.workExperiences![0]!.description).toContain('业务探索方向');
 expect(data.workExperiences![0]!.description).toContain('负责浙江 杭州用户调研');
});
it('支持有明确标签的城市和工作地点，不重复进入职责正文',()=>{
 for(const label of ['城市','工作地点','city']){
 const work=proposeResume(`工作经历\n公司：示例公司\n职位：产品经理\n${label}：南京\n负责业务交付。`).data.workExperiences![0]!;
 expect(work.city).toBe('南京');expect(work.description).toBe('负责业务交付。');
 }
 const project=proposeResume('项目经历\n项目名称：核验项目\n工作地点：南京\n完成交付。').data.projects[0]!;
 expect(project.description).toContain('工作地点：南京');
});
it('项目类型、合作方和正文各自分段，正文排版续行仍合并且重复整理稳定',()=>{
 const source='IT 毕业设计（ HD ）\n合作方：某研究机构｜5 人团队，需求分析与开发负责人\n直接对接客户，主导需求梳理与交互设计；\n支持结果比对，\n保留交付成果。';
 const expected='IT 毕业设计（ HD ）\n合作方：某研究机构｜5 人团队，需求分析与开发负责人\n直接对接客户，主导需求梳理与交互设计；\n支持结果比对，保留交付成果。';
 expect(normalizeResumeParagraphs(source)).toBe(expected);expect(normalizeResumeParagraphs(expected)).toBe(expected);
 expect(source.replace(/\s/g,'')).toBe(expected.replace(/\s/g,''));
 const project=proposeResume(`项目经历\n核验看板｜IT 毕业设计（ HD ） 2026.06–2026.08\n${source.split('\n').slice(1).join('\n')}`).data.projects[0]!;
 expect(project.description).toBe(expected);
});
