import { expect, it } from 'vitest';
import { proposeResume } from '../../src/shared/resume/candidates';
import { joinReadingOrderPages } from '../../src/shared/resume/reading-order';
import type { ResumeBlock } from '../../src/shared/resume/structure';

function block(text: string, page: number, line: number): ResumeBlock {
  return { id: `source-line-${line}`, text, source: { format: 'pdf', line, page } };
}

it('joinReadingOrderPages keeps page metadata and joins text with a page gap', () => {
  const joined = joinReadingOrderPages([
    {
      text: '工作经历\n示例科技 产品经理',
      blocks: [block('工作经历', 1, 1), block('示例科技 产品经理', 1, 2)],
      reordered: false,
      warnings: [],
    },
    {
      text: '• 完成需求整理',
      blocks: [block('• 完成需求整理', 2, 1)],
      reordered: false,
      warnings: [],
    },
  ]);
  expect(joined.blocks).toHaveLength(3);
  expect(joined.blocks.map((item) => item.source.page)).toEqual([1, 1, 2]);
  expect(joined.blocks.map((item) => item.source.line)).toEqual([1, 2, 3]);
  expect(joined.text).toContain('示例科技 产品经理\n\n• 完成需求整理');
});

it('continues work bullets across pages into one employer', () => {
  const blocks = [
    block('工作经历', 1, 1),
    block('示例科技有限公司 产品经理 2022.01—2024.06', 1, 2),
    block('• 完成用户访谈', 1, 3),
    block('• 跟进上线验收', 2, 4),
  ];
  const proposal = proposeResume(blocks.map((item) => item.text).join('\n'), blocks);
  expect(proposal.data.workExperiences).toHaveLength(1);
  expect(proposal.data.workExperiences![0]).toMatchObject({ company: '示例科技有限公司', title: '产品经理' });
  expect(proposal.data.workExperiences![0]!.description).toContain('跟进上线验收');
});

it('suppresses false split when the next page repeats the same company header', () => {
  const blocks = [
    block('工作经历', 1, 1),
    block('示例科技有限公司 产品经理 2022.01—2024.06', 1, 2),
    block('• 完成用户访谈', 1, 3),
    block('示例科技有限公司 产品经理 2022.01—2024.06', 2, 4),
    block('• 跟进上线验收', 2, 5),
  ];
  const proposal = proposeResume(blocks.map((item) => item.text).join('\n'), blocks);
  expect(proposal.data.workExperiences).toHaveLength(1);
  expect(proposal.data.workExperiences![0]!.description).toContain('跟进上线验收');
  expect(proposal.warnings.join('')).toMatch(/跨页/);
});

it('still opens a new employer when the next page has a different company', () => {
  const blocks = [
    block('工作经历', 1, 1),
    block('示例科技有限公司 产品经理 2022.01—2023.06', 1, 2),
    block('• 完成用户访谈', 1, 3),
    block('另一家网络股份有限公司 产品助理 2023.07—2024.06', 2, 4),
    block('• 支持活动运营', 2, 5),
  ];
  const proposal = proposeResume(blocks.map((item) => item.text).join('\n'), blocks);
  expect(proposal.data.workExperiences).toHaveLength(2);
  expect(proposal.data.workExperiences!.map((item) => item.company)).toEqual([
    '示例科技有限公司',
    '另一家网络股份有限公司',
  ]);
});

it('flushes before a section boundary on the next page', () => {
  const blocks = [
    block('工作经历', 1, 1),
    block('示例科技有限公司 产品经理 2022.01—2024.06', 1, 2),
    block('• 完成用户访谈', 1, 3),
    block('专业技能', 2, 4),
    block('SQL、Python', 2, 5),
  ];
  const proposal = proposeResume(blocks.map((item) => item.text).join('\n'), blocks);
  expect(proposal.data.workExperiences).toHaveLength(1);
  expect(proposal.data.customFields.some((field) => /技能/.test(field.label))).toBe(true);
});
