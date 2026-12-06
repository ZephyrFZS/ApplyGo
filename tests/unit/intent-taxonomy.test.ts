import { expect, it } from 'vitest';
import {
  findAdoptIndustrySource,
  intentTaxonomyLocateLabel,
  intentTaxonomyTodoReason,
  isCurrentIndustryLabel,
  isExpectedIndustryLabel,
  isIntentTaxonomyLabel,
} from '../../src/shared/intent-taxonomy';
import { fieldTodoReason, showFieldMappingControls, todoGroupForField } from '../../src/shared/run-feedback';
import { resultGroup } from '../../src/shared/result-view';
import type { FieldResult, ProfileFile } from '../../src/shared/types';

it('classifies Beisen intent taxonomy labels for page-first UX', () => {
  expect(isIntentTaxonomyLabel('现从事职业')).toBe(true);
  expect(isIntentTaxonomyLabel('期望从事职业')).toBe(true);
  expect(isIntentTaxonomyLabel('期望从事行业')).toBe(true);
  expect(isIntentTaxonomyLabel('期望从事行业（选填）')).toBe(true);
  expect(isIntentTaxonomyLabel('现从事行业')).toBe(false);
  expect(isExpectedIndustryLabel('期望从事行业')).toBe(true);
  expect(isCurrentIndustryLabel('目前从事行业')).toBe(true);
  expect(intentTaxonomyLocateLabel()).toContain('网页选择');
  expect(intentTaxonomyTodoReason()).toContain('分类选项');
});

it('routes taxonomy NO_MATCH to page group and hides mapping as primary', () => {
  expect(todoGroupForField({ reasonCode: 'NO_MATCH', label: '现从事职业' })).toBe('page');
  expect(todoGroupForField({ reasonCode: 'NO_MATCH', label: '姓名' })).toBe('profile');
  expect(showFieldMappingControls({ reasonCode: 'NO_MATCH', label: '期望从事职业' })).toBe(false);
  expect(showFieldMappingControls({ reasonCode: 'NO_MATCH', label: '户籍地' })).toBe(true);
  expect(fieldTodoReason({ reasonCode: 'NO_MATCH', label: '期望从事行业' })).toContain('网页选择');
  expect(resultGroup({
    fieldId: 'f', section: 'preferences', source: null, label: '现从事职业',
    elapsedMs: 0, outcome: 'pending', reasonCode: 'NO_MATCH',
  } satisfies FieldResult)).toBe('page');
});

it('adopts current industry from sibling source or unique work record', () => {
  expect(findAdoptIndustrySource([
    { label: '现从事行业', source: { section: 'workExperiences', recordId: 'w1', field: 'industry' }, outcome: 'filled' },
    { label: '期望从事行业', source: null, outcome: 'pending' },
  ], null)).toEqual({ section: 'workExperiences', recordId: 'w1', field: 'industry' });

  const profile = {
    profileId: 'p',
    profileVersionId: 'v',
    name: 't',
    createdAt: '2026-01-01T00:00:00.000Z',
    data: {
      workExperiences: [
        { id: 'only', company: 'A', industry: '互联网／软件' },
      ],
    },
  } as unknown as ProfileFile;
  expect(findAdoptIndustrySource([
    { label: '期望从事行业', source: null, outcome: 'pending' },
  ], profile)).toEqual({ section: 'workExperiences', recordId: 'only', field: 'industry' });

  expect(findAdoptIndustrySource([
    { label: '期望从事行业', source: null, outcome: 'pending' },
  ], null)).toBeNull();
});
