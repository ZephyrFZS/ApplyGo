import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { proposeResume, selectResumeCandidates } from '../../src/shared/resume/candidates';
import { checkDocumentFile, MAX_DOCUMENT_BYTES } from '../../src/shared/resume/document';
import { MAX_DOCUMENT_TEXT } from '../../src/shared/resume/limits';
import { createProfile } from '../../src/background/profiles';
import { createEmptyState } from '../../src/background/migrations';
import { uiMessageSchema } from '../../src/shared/protocol';
import { parseResumeDateToken } from '../../src/shared/resume/dates';

const source = `姓名：虚构导入用户\n邮箱：example@example.com\n手机号：13800000000\n教育经历\n学校：测试大学\n学历：硕士\n专业：计算机科学\n入学时间：2024-09\n毕业时间：2026-10\n项目经历\n项目名称：文档导入测试\n角色：产品经理\n开始时间：2026\n结束时间：至今\n描述：保留原文，不编造日期。`;
describe('文档候选映射', () => {
  it('只生成有明确依据的候选，保留日期精度、来源文本与未确认状态', () => {
    const proposal = proposeResume(source); const data = selectResumeCandidates(proposal, new Set(proposal.candidates.map((item) => item.id)));
    expect(data.personal.fullName).toBe('虚构导入用户'); expect(data.personal.email).toBe('example@example.com');
    expect(data.education[0]).toMatchObject({ school: '测试大学', degreeLevel: 'master', startDate: { year: 2024, month: 9 }, endDate: { year: 2026, month: 10 }, enrollmentStatus: null });
    expect(data.education[0]!.startDate).not.toHaveProperty('day');
    expect(data.projects[0]).toMatchObject({ startDate: { year: 2026 }, endDate: { present: true } });
    expect(proposal.candidates.find((item) => item.section === 'education')!.quote).toContain('学校：测试大学');
    expect(data.fieldAuthorizations).toEqual([]);
  });
  it('不猜第一行姓名，不把身份证子串当手机号，也不擅自选多个联系方式', () => {
    const proposal = proposeResume('某人的简历\n身份号码：123456138000000001\na@example.com b@example.com\n13800000000 13900000000');
    expect(proposal.data.personal.fullName).toBe(''); expect(proposal.data.personal.email).toBeNull(); expect(proposal.data.personal.phone).toBeNull();
    expect(proposal.warnings.join(' ')).toContain('多个候选');
  });
  it('缺少学历不默认本科，冲突标签不静默取最后一项，非法日期留空并提示', () => {
    expect(proposeResume('教育经历\n学校：大学').data.education).toEqual([]);
    expect(proposeResume('教育经历\n学校：大学\n学历：本科\n学历：硕士').data.education).toEqual([]);
    const proposal = proposeResume('实习经历\n公司：测试公司\n开始时间：2026-02-30\n结束时间：至今');
    expect(proposal.data.internships[0]!.startDate).toBeNull(); expect(proposal.warnings.join(' ')).toContain('日期');
  });
  it('明确分区和每条记录独立映射，取消候选不把它的值带入草稿', () => {
    const proposal = proposeResume(source+'\n项目名称：第二个项目\n角色：开发\n技能\n公司：不应被映射的技能文本');
    expect(proposal.data.projects).toHaveLength(2);
    const selected = new Set(['personal-fullName', 'document-projects-2']);
    const draft = selectResumeCandidates(proposal, selected);
    expect(draft.education).toEqual([]); expect(draft.personal.email).toBeNull(); expect(draft.projects.map((item) => item.name)).toEqual(['第二个项目']);
    draft.projects[0]!.name = '用户校正'; expect(proposal.data.projects[1]!.name).toBe('第二个项目');
  });
  it('拒绝过大的校正文，限制单分区候选数量', () => {
    expect(() => proposeResume('x'.repeat(MAX_DOCUMENT_TEXT + 1))).toThrow(/20 万/);
    const proposal = proposeResume('项目经历\n'+Array.from({ length: 22 }, (_, index) => `项目名称：项目${index}`).join('\n'));
    expect(proposal.data.projects).toHaveLength(20); expect(proposal.warnings.join(' ')).toContain('20 条');
  });
  it('文档来源只是出处，不赋予字段确认权，协议不接受原始文件或原文', () => {
    const proposal = proposeResume(source); const data = selectResumeCandidates(proposal, new Set(proposal.candidates.map((item) => item.id)));
    const result = createProfile(createEmptyState(), '导入', data, { format: 'docx', name: 'fictional.docx' });
    const profile = result.state.profiles[0]!;
    expect(profile.source).toMatchObject({ type: 'import', note: expect.stringContaining('fictional.docx') });
    // Formal create confirms eligible ordinary facts; a document source must add no authority.
    const withoutSource = createProfile(createEmptyState(), '导入', structuredClone(data)).state.profiles[0]!;
    const consent = (p: typeof profile) => p.data.fieldAuthorizations.map(policy => ({source:policy.source,confirmed:policy.confirmedAt!==null,fillPolicy:policy.fillPolicy}));
    expect(consent(profile)).toEqual(consent(withoutSource));
    expect(profile.data.fieldAuthorizations.filter(policy=>policy.sensitive||policy.decisionField).every(policy=>policy.confirmedAt===null)).toBe(true);
    const payload = { name: '导入', data, expectedRevision: 0, documentSource: { format: 'docx', name: 'fictional.docx', rawText: source } };
    expect(uiMessageSchema.safeParse({ type: 'CREATE_PROFILE', payload }).success).toBe(false);
  });
});
describe('导入文件边界', () => {
  it('支持 PDF 和 DOCX，旧 DOC、空文件、超大及其他类型明确拒绝', () => {
    expect(checkDocumentFile('resume.PDF', 1024)).toBe('pdf'); expect(checkDocumentFile('resume.docx', 2048)).toBe('docx');
    expect(() => checkDocumentFile('resume.doc', 1024)).toThrow(/旧版 DOC/);
    expect(() => checkDocumentFile('resume.pdf', 0)).toThrow(/为空/);
    expect(() => checkDocumentFile('resume.pdf', MAX_DOCUMENT_BYTES + 1)).toThrow(/10 MiB/);
    expect(() => checkDocumentFile('resume.exe', 100)).toThrow(/仅支持/);
  });
});

it('支持明确的中英文标签与国际电话，不从混合联系方式一行猜姓名', () => {
  const proposal = proposeResume('Name: Fictional User\nPhone: +61 412 345 678\nEducation\nSchool: Test University\nDegree: Master\nMajor: Computer Science\nStart date: 2024-09\nEnd date: 2026-10\nProjects\nProject name: Document Tool\nEnd date: Present');
  expect(proposal.data.personal.phone).toBe('+61 412 345 678');
  expect(proposal.data.education[0]).toMatchObject({ school: 'Test University', degreeLevel: 'master', endDate: { year: 2026, month: 10 } });
  expect(proposal.data.projects[0]!.endDate).toEqual({ present: true });
  expect(proposeResume('Name: Example Email: a@example.com').data.personal.fullName).toBe('');
});

it('长无分隔文本和超长邮箱不会被截断为虚假联系方式', () => {
  expect(proposeResume('基本资料\ncontact@example.com').data.personal.fullName).toBe('');
  expect(proposeResume('a'.repeat(MAX_DOCUMENT_TEXT)).data.personal.email).toBeNull();
  expect(proposeResume('a'.repeat(1000)+'@example.com').data.personal.email).toBeNull();
});

it('无标签中文简历自动映射姓名、两段教育、实习与项目，描述不串条', () => {
  const proposal = proposeResume(`张三
13800000000 | zhangsan@example.com
教育背景
2024.09—2026.10 虚构大学 计算机科学 硕士
2020.09—2024.06 测试学院 软件工程 本科
实习经历
示例科技有限公司 产品经理实习生 2025.06—2025.09
• 访谈用户并整理需求。
成果：完成需求文档。
另一家公司 产品助理 2026.01—至今
• 完成第二份产品调研。
项目经历
简历导入工具 产品经理 2026.03—2026.05
• 支持文档导入与字段核对。
校园信息工具 开发 2025—2026
• 完成校园查询页面。
技能
熟悉 SQL 与 Figma`);
  expect(proposal.data.personal.fullName).toBe('张三');
  expect(proposal.data.education).toHaveLength(2);
  expect(proposal.data.education[0]).toMatchObject({ school: '虚构大学', major: '计算机科学', degreeLevel: 'master', startDate: { year: 2024, month: 9 }, endDate: { year: 2026, month: 10 } });
  expect(proposal.data.education[1]).toMatchObject({ school: '测试学院', degreeLevel: 'bachelor' });
  expect(proposal.data.internships).toHaveLength(2);
  expect(proposal.data.internships[0]).toMatchObject({ company: '示例科技有限公司', title: '产品经理实习生', description: '• 访谈用户并整理需求。\n成果：完成需求文档。' });
  expect(proposal.data.internships[1]).toMatchObject({ company: '另一家公司', endDate: { present: true } });
  expect(proposal.data.projects).toHaveLength(2);
  expect(proposal.data.projects[0]).toMatchObject({ name: '简历导入工具', role: '产品经理', description: '• 支持文档导入与字段核对。' });
  expect(proposal.data.projects[1]!.startDate).toEqual({ year: 2025 });
  expect(proposal.data.fieldAuthorizations).toEqual([]);
});
it('独立日期行和无公司后缀的常见双列标题可映射，不把职责当下一家公司', () => {
  const proposal = proposeResume(`工作经历
示例科技 产品经理 2025/06 - 2025/09
• 与合作公司沟通需求。
项目经历
测试工具
2024.09 ~ 至今
产品经理
• 完成资料整理。
第二个工具 开发 2023—2024
• 第二段说明。`);
  expect(proposal.data.workExperiences).toHaveLength(1);
  expect(proposal.data.workExperiences![0]).toMatchObject({ company: '示例科技', title: '产品经理' });
  expect(proposal.data.projects).toHaveLength(2);
  expect(proposal.data.projects[0]).toMatchObject({ name: '测试工具', role: '产品经理', startDate: { year: 2024, month: 9 }, endDate: { present: true }, description: '• 完成资料整理。' });
});
it('不从正文猜学历、姓名和含糊公司，未识别内容明确提示', () => {
  const proposal = proposeResume(`产品经理
contact@example.com
教育经历
测试大学
• 负责硕士项目访谈。
工作经历
某部门产品增长
用户数量提升。`);
  expect(proposal.data.personal.fullName).toBe('');
  expect(proposal.data.education).toEqual([]);
  expect(proposal.data.workExperiences).toEqual([]);
  expect(proposal.warnings.join(' ')).toContain('未能识别标题');
});
it('混合标签与自由文本保留显式值和原文，不猜日期精度', () => {
  const proposal = proposeResume('一、教育背景\n测试大学 软件工程 硕士\n入学时间：2024\n毕业时间：2026-13\n二、项目经历\n项目名称：示例项目\n描述：首行成果。\n• 无标签的成果说明。');
  expect(proposal.data.education[0]).toMatchObject({ startDate: { year: 2024 }, endDate: null, degreeLevel: 'master' });
  expect(proposal.data.projects[0]!.description).toBe('首行成果。\n• 无标签的成果说明。');
  expect(proposal.warnings.join(' ')).toContain('日期');
});

it('复现 PDF 空格分区、括号校名、公司岗位跨行和国际手机混排，按正确记录写入', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../fixtures/documents/resume-spaced.txt', import.meta.url), 'utf8');
  const proposal = proposeResume(source); const data = proposal.data;
  expect(proposeResume(source.replaceAll(' ', '   ')).data).toEqual(data);
  expect(data.personal).toMatchObject({ fullName: '张三', email: 'layout-spaced@example.com', phone: '+86 139 1234 5678' });
  expect(data.education).toHaveLength(2);
  expect(data.education[0]).toMatchObject({ school: '示例海外大学', degreeLevel: 'master', major: '计算机科学与技术（信息技术）', startDate: { year: 2025, month: 5 }, endDate: { year: 2026, month: 10 } });
  expect(data.education[0]!.description).toContain('WAM 76');
  expect(data.education[1]).toMatchObject({ school: '虚构大学', degreeLevel: 'bachelor', major: '软件工程 & 金融学 （ 双学位 ）' });
  expect(data.workExperiences).toHaveLength(1);
  expect(data.workExperiences![0]).toMatchObject({ company: '示例资讯', title: '产品经理（社区用户、关注增长与创作者方向）', startDate: { year: 2021, month: 6 }, endDate: { year: 2024, month: 8 } });
  expect(data.workExperiences![0]!.description).toContain('协同运营完成上线与迭代。');
  expect(data.workExperiences![0]!.description).not.toContain('需求分析与交付');
  expect(data.internships).toHaveLength(1);
  expect(data.internships[0]).toMatchObject({ company: '示例网络股份有限公司', department: '产品 部', title: '产品助理（实习）', startDate: { year: 2020, month: 10 } });
  expect(data.projects).toHaveLength(1);
  expect(data.projects[0]).toMatchObject({ name: 'ABC 样本核验看板', startDate: { year: 2026, month: 6 }, endDate: { year: 2026, month: 8 } });
  expect(data.projects[0]!.description).toContain('IT 毕业设计（ HD ）');
  expect(data.projects[0]!.description).toContain('编写交接文档');
  expect(data.projects[0]!.description).not.toContain('产品设计：');
  expect(selectResumeCandidates(proposal, new Set(proposal.candidates.map((item) => item.id)))).toEqual(data);
});

it('空格手机号不截取身份证号，不把有日期的职责正文识别成公司', () => {
  expect(proposeResume('身份号码：123456139123456781').data.personal.phone).toBeNull();
  const data = proposeResume('工作经历\n示例集团\n产品经理 2021.06—2024.08\n(1) 负责增长｜与公司协作 2022.01—2023.01\n专 业 技 能\n产品分析').data;
  expect(data.workExperiences).toHaveLength(1);
  expect(data.workExperiences![0]!.description).toContain('与公司协作');
});

it('补充意向、技能、证书、获奖、语言与简介，保留原文且不确认事实', () => {
  const proposal = proposeResume(`姓名：测试用户
求职意向：产品经理、产品运营 ｜ 3 年经验 ｜ 随时到岗
意向城市：杭州、上海
专业技能
SQL、Python、Figma；负责需求分析与用户访谈。
证书
2024.06 软件设计师
描述：通过考试。
获奖经历
奖项名称：优秀毕业生
获奖时间：2021
颁发机构：虚构大学
语言能力
英语 IELTS 7.0
自我介绍
关注产品增长与数据分析。`);
  const data = proposal.data;
  expect(data.preferences).toMatchObject({ targetRoles: ['产品经理', '产品运营'], preferredCities: ['杭州', '上海'], availabilityText: '随时到岗' });
  expect(data.personal.workExperience).toBe('3年');
  expect(data.customFields[0]).toMatchObject({ label: '专业技能', type: 'text', value: 'SQL、Python、Figma；负责需求分析与用户访谈。', confirmedAt: null, fillPolicy: 'confirm' });
  expect(data.certificates![0]).toMatchObject({ name: '软件设计师', obtainedAt: { year: 2024, month: 6 } });
  expect(data.awards![0]).toMatchObject({ name: '优秀毕业生', date: { year: 2021 }, issuer: '虚构大学' });
  expect(data.languages[0]).toMatchObject({ language: '英语', certificate: 'IELTS', score: '7.0', examDate: null });
  expect(data.selfIntroduction).toBe('关注产品增长与数据分析。');
  expect(selectResumeCandidates(proposal, new Set(proposal.candidates.map((item) => item.id)))).toEqual(data);
});
it('冲突意向留空；额外分区不吞并工作经历，不把证书等级当日期', () => {
  const data = proposeResume('求职意向：产品经理\n求职意向：产品运营\n证书\nCET-6\n工作经历\n公司：测试公司\n专业技能\n使用 SQL').data;
  expect(data.preferences.targetRoles).toEqual([]);
  expect(data.certificates![0]).toMatchObject({ name: 'CET-6', obtainedAt: null });
  expect(data.workExperiences).toHaveLength(1);
  expect(data.customFields[0]).toMatchObject({ value: '使用 SQL' });
});

it('证书编号保留，只有明确日期才提取，日期无效时不删原文', () => {
  expect(proposeResume('证书\nISO 9001').data.certificates![0]).toMatchObject({ name: 'ISO 9001', obtainedAt: null });
  expect(proposeResume('证书\nISO 2000 (2024.06)').data.certificates![0]).toMatchObject({ name: 'ISO 2000', obtainedAt: { year: 2024, month: 6 } });
  expect(proposeResume('证书\n2026-13 测试资格证').data.certificates![0]).toMatchObject({ name: '2026-13 测试资格证', obtainedAt: null });
  expect(proposeResume('证书\n证书名称：ISO 9001\n获得时间：2024').data.certificates![0]).toMatchObject({ name: 'ISO 9001', obtainedAt: { year: 2024 } });
});
it('获奖续行归入描述，明确的新条目标志仍独立分段', () => {
  const data = proposeResume('获奖经历\n2024.06 全国软件创新竞赛二等奖\n负责产品策划与答辩。\n• 主导产品调研\n颁发机构：测试机构\n2025.07 产品创新奖\n参与调研和设计。').data;
  expect(data.awards).toHaveLength(2);
  expect(data.awards![0]).toMatchObject({ name: '全国软件创新竞赛二等奖', description: '负责产品策划与答辩。\n• 主导产品调研\n颁发机构：测试机构' });
  expect(data.awards![1]).toMatchObject({ name: '产品创新奖', description: '参与调研和设计。' });
});

it('无角色依据的两词项目名保持完整，明确岗位词仍可拆分', () => {
  const result = proposeResume('项目经历\nCampus Portal 2024.01—2024.06\n校园 信息平台 2025.01—2025.06\n报名系统 产品经理 2025.07—2025.09');
  expect(result.data.projects).toHaveLength(3);
  expect(result.data.projects[0]).toMatchObject({ name: 'Campus Portal', role: null });
  expect(result.data.projects[1]).toMatchObject({ name: '校园 信息平台', role: null });
  expect(result.data.projects[2]).toMatchObject({ name: '报名系统', role: '产品经理' });
});

it.each([
  ['硕士研究生', 'master'], ['Master of Science', 'master'], ["Master’s degree", 'master'],
  ['学士学位', 'bachelor'], ['Bachelor of Engineering', 'bachelor'], ['博士研究生', 'doctor'], ['Doctor of Philosophy', 'doctor'],
])('明确学历全称 %s 不丢弃教育经历', (degree, expected) => {
  const data = proposeResume(`姓名：测试用户\n教育经历\n学校：测试大学\n学历：${degree}\n专业：计算机科学\n入学时间：2024.09\n毕业时间：2026.10`).data;
  expect(data.education).toHaveLength(1);
  expect(data.education[0]).toMatchObject({ school: '测试大学', degreeLevel: expected, major: '计算机科学', endDate: { year: 2026, month: 10 } });
});
it.each(['研究生', '准备申请硕士', 'Not a Master of Science'])('含糊或否定学历 %s 不推断学位', (degree) => {
  const proposal = proposeResume(`教育经历\n学校：测试大学\n学历：${degree}`);
  expect(proposal.data.education).toHaveLength(0); expect(proposal.warnings.join('')).toContain('缺少明确学历');
});
it.each(['负责开发用户登录与权限模块', '参与产品运营和数据分析', 'Implemented features with the software engineer'])('职责句保留在描述中：%s', (line) => {
  const data = proposeResume(`项目经历\n项目名称：校园服务平台\n开始时间：2024.01\n结束时间：2024.06\n${line}\n实现单点登录`).data;
  expect(data.projects[0]!.role).toBeNull();
  // Paragraph cleanup may join layout wraps; this case verifies ownership and content.
  expect(data.projects[0]!.description?.replace(/\s/g, '')).toBe(`${line}实现单点登录`.replace(/\s/g, ''));
});
it('明确岗位保留，分栏职责不冒充角色，公司职责不冒充职位', () => {
  const projects = proposeResume('项目经历\n平台A ｜ 产品经理 2024.01—2024.06\n平台B ｜ 负责开发登录模块 2025.01—2025.06').data.projects;
  expect(projects[0]).toMatchObject({ role: '产品经理' });
  expect(projects[1]).toMatchObject({ role: null, description: '负责开发登录模块' });
  const work = proposeResume('工作经历\n测试公司 负责开发登录模块 2024.01—2024.06').data.workExperiences!;
  expect(work[0]).toMatchObject({ title: null, description: '负责开发登录模块' });
});
it.each(['至今', '现在', 'PRESENT', 'Expected', 'Current'])('同行、分行和显式结束时间统一识别 %s', (present) => {
  for (const content of [`平台 ${'2024.01'}—${present}`, `平台\n2024.01—${present}`, `平台\n产品经理 2024.01—${present}`, `项目名称：平台\n开始时间：2024.01\n结束时间：${present}`]) {
    const proposal = proposeResume(`项目经历\n${content}`);
    expect(proposal.data.projects[0]).toMatchObject({ startDate: { year: 2024, month: 1 }, endDate: { present: true } });
    expect(proposal.warnings.join('')).not.toContain('日期未能可靠识别');
  }
});

describe('AG-001 英文简历识别', () => {
  const fixture = (name: string) => readFileSync(path.resolve(__dirname, `../fixtures/documents/${name}`), 'utf8');

  it('parses English month names and Present/Expected without inventing days', () => {
    expect(parseResumeDateToken('Sept 2020')).toEqual({ year: 2020, month: 9 });
    expect(parseResumeDateToken('September 2019')).toEqual({ year: 2019, month: 9 });
    expect(parseResumeDateToken('Expected')).toBeNull();
    const proposal = proposeResume(fixture('resume-en-labelled.txt'));
    expect(proposal.data.personal).toMatchObject({ fullName: 'Alex Example', phone: '+61 412 345 678' });
    expect(proposal.data.education[0]).toMatchObject({
      school: 'Example University',
      degreeLevel: 'master',
      enrollmentStatus: 'enrolled',
      startDate: { year: 2020, month: 9 },
      endDate: { present: true },
    });
    expect(proposal.data.workExperiences?.[0]).toMatchObject({
      company: 'Example Labs Inc',
      title: 'Product Manager',
      startDate: { year: 2023, month: 1 },
      endDate: { present: true },
    });
    expect(proposal.data.projects[0]).toMatchObject({ name: 'Campus Portal', endDate: { present: true } });
  });

  it('recognizes bare English name, unlabelled intl phone, and Inc company with month range', () => {
    const proposal = proposeResume(fixture('resume-en-unlabelled.txt'));
    expect(proposal.data.personal.fullName).toBe('Alex Example');
    expect(proposal.data.personal.phone).toMatch(/\+1/);
    expect(proposal.data.education[0]).toMatchObject({
      school: 'Example University',
      degreeLevel: 'bachelor',
      startDate: { year: 2018, month: 9 },
      endDate: { year: 2022, month: 6 },
    });
    expect(proposal.data.workExperiences?.[0]).toMatchObject({
      company: 'Example Labs Inc',
      title: 'Product Manager',
      startDate: { year: 2023, month: 1 },
      endDate: { present: true },
    });
    expect(proposal.data.workExperiences?.[0]!.title).not.toContain('Inc');
    expect(proposal.data.projects[0]!.name).toContain('Campus Portal');
    expect(proposal.data.projects[0]).toMatchObject({ endDate: { present: true } });
  });

  it('maps Label | Value English table rows', () => {
    const proposal = proposeResume(fixture('resume-en-table-pipe.txt'));
    expect(proposal.data.personal).toMatchObject({ fullName: 'Jordan Sample', phone: '+44 7700 900123' });
    expect(proposal.data.education[0]).toMatchObject({
      school: 'Sample College',
      degreeLevel: 'bachelor',
      enrollmentStatus: 'enrolled',
      startDate: { year: 2019, month: 9 },
      endDate: { present: true },
    });
    expect(proposal.data.workExperiences?.[0]).toMatchObject({
      company: 'Sample Soft Ltd',
      title: 'Data Analyst',
      startDate: { year: 2023, month: 2 },
      endDate: { present: true },
    });
  });
});
