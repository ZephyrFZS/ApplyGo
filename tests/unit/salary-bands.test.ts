import { expect, it } from 'vitest';
import {
  formatSalaryBossPreview, matchSalaryOption, parseSalaryRange, salaryProjectionBlocked,
  salaryRangeCoveredBy, salarySearchCandidates, suggestAnnualFromMonthly,
} from '../../src/shared/salary-bands';
import { SALARY_MONTHLY_PRESETS } from '../../src/shared/profile-enums';

const BEISEN_BANDS = [
  '1000以下', '1000～2000', '2001～4000', '4001～6000', '6001～8000', '8001～10000',
  '10001～15000', '15001～25000', '25001～30000', '30001～50000',
];

it('解析履历与网页常见月薪写法', () => {
  expect(parseSalaryRange('15k-20k')).toEqual({ min: 15_000, max: 20_000 });
  expect(parseSalaryRange('15001～25000')).toEqual({ min: 15_001, max: 25_000 });
  expect(parseSalaryRange('1000以下')).toEqual({ min: 0, max: 1_000 });
  expect(parseSalaryRange('30k以上')).toEqual({ min: 30_000, max: Number.POSITIVE_INFINITY });
});

it('千位边界差1仍算覆盖（15k-20k → 15001～25000）', () => {
  expect(salaryRangeCoveredBy(
    { min: 15_000, max: 20_000 },
    { min: 15_001, max: 25_000 },
  )).toBe(true);
});

it('北森档位：完全覆盖可对齐；跨档不得按中点或重叠替用户改范围', () => {
  expect(matchSalaryOption('15k-20k', BEISEN_BANDS)).toBe('15001～25000');
  expect(matchSalaryOption('18k', BEISEN_BANDS)).toBe('15001～25000');
  // 自定义跨档必须本人选择；不能由数学近似代替事实。
  expect(matchSalaryOption('22-30k', BEISEN_BANDS)).toBeNull();
  expect(matchSalaryOption('12-20k', BEISEN_BANDS)).toBeNull();
  expect(matchSalaryOption('0', BEISEN_BANDS)).toBeNull();
  expect(matchSalaryOption('面议', BEISEN_BANDS)).toBeNull();
});

it('搜索候选含斜杠与数字展开，不含站点死别名', () => {
  expect(salarySearchCandidates('15k-20k')).toEqual(expect.arrayContaining([
    '15k-20k', '15000-20000', '15000～20000',
  ]));
  expect(salarySearchCandidates('0')).toEqual(['0']);
  expect(salaryProjectionBlocked('0')).toMatch(/无法唯一对应/);
  expect(salaryProjectionBlocked('15k-20k')).toBeNull();
});

it('月薪×月数推算年包与 Boss 预览；预置避开跨档默认项', () => {
  expect(parseSalaryRange('15-25k')).toEqual({ min: 15_000, max: 25_000 });
  expect(parseSalaryRange('10-15k')).toEqual({ min: 10_000, max: 15_000 });
  expect(suggestAnnualFromMonthly('15k-20k', 13)).toBe('19.5-26万');
  expect(suggestAnnualFromMonthly('15-25k', 12)).toBe('18-30万');
  expect(suggestAnnualFromMonthly('面议', 13)).toBeNull();
  expect(suggestAnnualFromMonthly('15k-20k', null)).toBeNull();
  expect(formatSalaryBossPreview('15k-20k', 13)).toBe('15k-20k × 13月 · 年约 19.5-26万');
  expect(formatSalaryBossPreview('15k-20k', null)).toBe('15k-20k');
  expect(SALARY_MONTHLY_PRESETS).toEqual(expect.arrayContaining(['10-15k', '15-25k', '25-30k']));
  expect(SALARY_MONTHLY_PRESETS).not.toContain('12-20k');
  expect(SALARY_MONTHLY_PRESETS).not.toContain('20-30k');
  expect(matchSalaryOption('15-25k', [
    '10001～15000', '15001～25000', '25001～30000',
  ])).toBe('15001～25000');
  expect(matchSalaryOption('10-15k', [
    '10001～15000', '15001～25000',
  ])).toBe('10001～15000');
});

it('独立回读不能把仅部分覆盖的网页薪资当作相同事实', () => {
  expect(matchSalaryOption('22-30k', ['25001～30000'])).toBeNull();
  expect(matchSalaryOption('12-20k', ['15001～25000'])).toBeNull();
  expect(matchSalaryOption('30k以上', ['30001～50000'])).toBeNull();
  expect(matchSalaryOption('25-30k', ['25001～30000'])).toBe('25001～30000');
});
