import { expect, it } from 'vitest';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { compareProfileScalars } from '../../src/shared/profile-diff';

it('compares personal scalars and custom fields without expanding experience bodies', () => {
  const before = createProfileDraft();
  const after = createProfileDraft();
  before.personal.fullName = '甲';
  after.personal.fullName = '乙';
  before.preferences.availabilityText = '一周内';
  after.preferences.availabilityText = '一个月内';
  before.customFields = [{
    id: 'custom-1', label: '补充说明', aliases: [], type: 'text', value: '旧',
    fillPolicy: 'confirm', confirmedAt: null, sensitive: false, decisionField: false, applicableDomains: [],
  }];
  after.customFields = [{
    id: 'custom-1', label: '补充说明', aliases: [], type: 'text', value: '新',
    fillPolicy: 'confirm', confirmedAt: null, sensitive: false, decisionField: false, applicableDomains: [],
  }];
  before.education = [{
    id: 'edu-1', school: 'A', department: null, degreeLevel: 'bachelor', enrollmentStatus: null,
    major: null, startDate: null, endDate: null, gpa: null, gpaScale: null, description: '很长正文不会出现在 diff 明细里',
  }];
  after.education = [];

  const diffs = compareProfileScalars(before, after);
  expect(diffs.some((item) => item.path === 'personal.fullName' && item.before === '甲' && item.after === '乙')).toBe(true);
  expect(diffs.some((item) => item.path === 'preferences.availabilityText')).toBe(true);
  expect(diffs.some((item) => item.path === 'customFields.custom-1' && item.after === '新')).toBe(true);
  expect(diffs.some((item) => item.path === 'education.length' && item.before === '1' && item.after === '0')).toBe(true);
  expect(diffs.every((item) => !item.after.includes('很长正文'))).toBe(true);
});
