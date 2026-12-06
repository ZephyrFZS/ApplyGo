import { expect, it } from 'vitest';
import { orderDocxBody, orderPdfPageGlyphs } from '../../src/shared/resume/reading-order';
import { proposeResume } from '../../src/shared/resume/candidates';

it('keeps single-column PDF glyphs in visual top-to-bottom order', () => {
  const ordered = orderPdfPageGlyphs([
    { str: '教育经历', x: 72, y: 700 },
    { str: '示例大学', x: 72, y: 680 },
    { str: '工作经历', x: 72, y: 640 },
  ], 612, 1);
  expect(ordered.reordered).toBe(false);
  expect(ordered.text.split('\n')).toEqual(['教育经历', '示例大学', '工作经历']);
  expect(ordered.blocks[0]!.source.page).toBe(1);
});

it('reorders clear two-column PDF pages left then right', () => {
  const ordered = orderPdfPageGlyphs([
    { str: '教育经历', x: 70, y: 700 },
    { str: '技能', x: 360, y: 700 },
    { str: '示例大学', x: 70, y: 680 },
    { str: 'Python', x: 360, y: 680 },
    { str: '工作经历', x: 70, y: 640 },
    { str: 'SQL', x: 360, y: 640 },
  ], 612, 2);
  expect(ordered.reordered).toBe(true);
  const lines = ordered.text.split('\n');
  expect(lines.indexOf('教育经历')).toBeLessThan(lines.indexOf('技能'));
  expect(lines.indexOf('示例大学')).toBeLessThan(lines.indexOf('Python'));
  expect(lines.indexOf('工作经历')).toBeLessThan(lines.indexOf('技能'));
  expect(ordered.blocks.some((block) => block.source.column === 0)).toBe(true);
  expect(ordered.blocks.some((block) => block.source.column === 1)).toBe(true);
  expect(ordered.warnings.join('')).toMatch(/双栏/);
});

it('reads Word layout tables column-major so skills do not interleave education', () => {
  const ordered = orderDocxBody([
    { kind: 'paragraph', text: '姓名：虚构双栏用户' },
    {
      kind: 'table',
      rows: [
        ['教育经历\n学校：示例大学\n学历：硕士', '技能\nPython\nSQL'],
        ['工作经历\n公司：示例雇主\n职位：产品经理', '证书\nCET-6'],
      ],
    },
  ]);
  expect(ordered.reordered).toBe(true);
  const lines = ordered.text.split('\n');
  expect(lines.indexOf('教育经历')).toBeLessThan(lines.indexOf('技能'));
  expect(lines.indexOf('学校：示例大学')).toBeLessThan(lines.indexOf('Python'));
  expect(lines.indexOf('工作经历')).toBeLessThan(lines.indexOf('技能'));
  expect(ordered.blocks.some((block) => block.source.table?.col === 0)).toBe(true);

  const proposal = proposeResume(ordered.text, ordered.blocks);
  expect(proposal.data.education[0]?.school).toBe('示例大学');
  expect(proposal.data.workExperiences?.[0]?.company).toBe('示例雇主');
  expect(proposal.data.education[0]?.school).not.toBe('Python');
});

it('keeps explicit spaces between PDF glyphs on one line', () => {
  const ordered = orderPdfPageGlyphs([
    { str: '电话：', x: 72, y: 700, width: 36 },
    { str: ' ', x: 108, y: 700, width: 4 },
    { str: '+86', x: 112, y: 700, width: 24 },
    { str: ' ', x: 136, y: 700, width: 4 },
    { str: '139', x: 140, y: 700, width: 24 },
    { str: ' ', x: 164, y: 700, width: 4 },
    { str: '1234', x: 168, y: 700, width: 28 },
    { str: ' ', x: 196, y: 700, width: 4 },
    { str: '5678', x: 200, y: 700, width: 28 },
  ], 612, 1);
  expect(ordered.text).toContain('+86 139 1234 5678');
});

it('keeps small label tables row-major', () => {
  const ordered = orderDocxBody([
    {
      kind: 'table',
      rows: [
        ['School', 'Example University'],
        ['Degree', 'Master'],
      ],
    },
  ]);
  expect(ordered.reordered).toBe(false);
  expect(ordered.text.split('\n')).toEqual(['School', 'Example University', 'Degree', 'Master']);
});

it('reorders clear three-column PDF pages left to right', () => {
  const ordered = orderPdfPageGlyphs([
    { str: '教育', x: 40, y: 700 },
    { str: '技能', x: 220, y: 700 },
    { str: '证书', x: 400, y: 700 },
    { str: '示例大学', x: 40, y: 680 },
    { str: 'Python', x: 220, y: 680 },
    { str: 'CET-6', x: 400, y: 680 },
    { str: '硕士', x: 40, y: 660 },
    { str: 'SQL', x: 220, y: 660 },
    { str: '驾照', x: 400, y: 660 },
  ], 612, 3);
  expect(ordered.reordered).toBe(true);
  const lines = ordered.text.split('\n');
  expect(lines.indexOf('教育')).toBeLessThan(lines.indexOf('技能'));
  expect(lines.indexOf('技能')).toBeLessThan(lines.indexOf('证书'));
  expect(lines.indexOf('示例大学')).toBeLessThan(lines.indexOf('Python'));
  expect(ordered.blocks.some((block) => block.source.column === 2)).toBe(true);
  expect(ordered.warnings.join('')).toMatch(/3 栏|三栏|约 3/);
});

it('reads Word three-column layout tables column-major', () => {
  const ordered = orderDocxBody([
    {
      kind: 'table',
      rows: [
        ['教育经历\n示例海外理工大学硕士', '专业技能\nPython 与 SQL', '证书资质\n大学英语六级'],
        ['工作经历\n示例科技雇主产品岗', '语言能力\n英语商务会话', '兴趣爱好\n阅读与写作'],
      ],
    },
  ]);
  expect(ordered.reordered).toBe(true);
  const lines = ordered.text.split('\n');
  expect(lines.indexOf('教育经历')).toBeLessThan(lines.indexOf('专业技能'));
  expect(lines.indexOf('专业技能')).toBeLessThan(lines.indexOf('证书资质'));
  expect(ordered.warnings.join('')).toMatch(/3 列/);
});
