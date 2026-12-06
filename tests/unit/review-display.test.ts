import { expect, it } from 'vitest';
import {
  batchConfirmSummaryLine,
  confirmableTodoFields,
  formatCatalogValueDisplay,
  proposedFillDisplay,
} from '../../src/shared/review-display';
import type { FieldResult, ProfileFile } from '../../src/shared/types';

it('formats catalog values for review rows', () => {
  expect(formatCatalogValueDisplay({ kind: 'text', value: '一个月内' })).toBe('一个月内');
  expect(formatCatalogValueDisplay({ kind: 'stringList', value: ['杭州', '上海'] })).toBe('杭州、上海');
  expect(formatCatalogValueDisplay({ kind: 'missing' })).toBeNull();
});

it('does not show a midpoint band as the intended salary', () => {
  const data = {
    preferences: { expectedSalary: '22-30k', preferredCities: [] },
  } as unknown as ProfileFile['data'];
  expect(proposedFillDisplay({
    data,
    source: { section: 'preferences', field: 'expectedSalary' },
    descriptor: {
      fieldId: 'f1',
      label: '期望月薪(税前)',
      options: [
        { label: '15001～25000', value: 'a' },
        { label: '25001～30000', value: 'b' },
      ],
    },
  })).toEqual({ text: '22-30k（网页无完整对应档位，需本人选择）', masked: false });
});

it('collects confirmable todos with sources only', () => {
  const fields = [
    {
      fieldId: 'a', section: 'preferences', label: '期望月薪(税前)', outcome: 'pending',
      reasonCode: 'REQUIRES_USER_ACTION', authorizationReason: 'CONFIRMATION_REQUIRED',
      source: { section: 'preferences', field: 'expectedSalary' }, elapsedMs: 0,
    },
    {
      fieldId: 'b', section: 'preferences', label: '现从事职业', outcome: 'pending',
      reasonCode: 'NO_MATCH', source: null, elapsedMs: 0,
    },
  ] as FieldResult[];
  expect(confirmableTodoFields(fields)).toHaveLength(1);
  expect(batchConfirmSummaryLine(confirmableTodoFields(fields), {
    data: { preferences: { expectedSalary: '22-30k', preferredCities: [] } },
  } as unknown as ProfileFile)).toContain('期望月薪');
});
