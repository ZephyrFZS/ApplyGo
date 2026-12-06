import { expect, it } from 'vitest';
import { industryLabelMatchesCandidate, industrySearchCandidates } from '../../src/shared/profile-enums';

it('行业仅保留完整事实及分隔符变体', () => {
  expect(industrySearchCandidates('互联网／软件')).toEqual([
    '互联网／软件', '互联网/软件',
  ]);
  expect(industrySearchCandidates('证券／基金')).toEqual([
    '证券／基金', '证券/基金',
  ]);
});

it('无斜杠时只保留原文', () => {
  expect(industrySearchCandidates('银行')).toEqual(['银行']);
  expect(industrySearchCandidates('  保险  ')).toEqual(['保险']);
});

it('空串无候选', () => {
  expect(industrySearchCandidates('')).toEqual([]);
  expect(industrySearchCandidates('   ')).toEqual([]);
});

it('行业回读不能因父类相同而认可不同细分', () => {
  expect(industryLabelMatchesCandidate('互联网/电子商务', '互联网')).toBe(false);
  expect(industryLabelMatchesCandidate('互联网/电子商务', '互联网／软件')).toBe(false);
  expect(industryLabelMatchesCandidate('电子/半导体', '半导体')).toBe(true);
  const candidates = industrySearchCandidates('互联网／软件');
  expect(candidates.some((item) => industryLabelMatchesCandidate('互联网/电子商务', item))).toBe(false);
});

it('只允许同一路径或唯一同名末级，不允许搜索子串充当来源', () => {
 expect(industryLabelMatchesCandidate('互联网/软件','互联网／软件')).toBe(true);
 expect(industryLabelMatchesCandidate('计算机软件','软件')).toBe(false);
 expect(industryLabelMatchesCandidate('互联网/软件','互联网/电子商务')).toBe(false);
});
