import { expect, it } from 'vitest';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { readFieldValue } from '../../src/shared/field-catalog';
import { acceptableRepresentations } from '../../src/shared/projection';

it('puts 海外及港澳台 first when education.overseasEducation is true', () => {
  const data = createProfileDraft();
  data.education = [{
    id: 'document-education-1',
    school: '新南威尔士大学',
    degreeLevel: 'master',
    educationType: 'fullTimeUnified',
    overseasEducation: true,
    major: '计算机科学与技术（信息技术）',
    startDate: { year: 2025, month: 5 },
    endDate: { year: 2026, month: 10 },
  } as typeof data.education[number]];
  const value = readFieldValue(data, {
    section: 'education',
    recordId: 'document-education-1',
    field: 'educationType',
  });
  expect(value.kind).toBe('enum');
  if (value.kind !== 'enum') return;
  const reps = acceptableRepresentations(value);
  expect(reps[0]).toBe('海外及港澳台');
  expect(reps).toContain('统招全日制');
});

it('keeps domestic educationType equivalents without overseas labels', () => {
  const data = createProfileDraft();
  data.education = [{
    id: 'document-education-2',
    school: '河南大学',
    degreeLevel: 'bachelor',
    educationType: 'fullTimeUnified',
    overseasEducation: false,
    major: '软件工程',
    startDate: { year: 2020, month: 9 },
    endDate: { year: 2024, month: 6 },
  } as typeof data.education[number]];
  const value = readFieldValue(data, {
    section: 'education',
    recordId: 'document-education-2',
    field: 'educationType',
  });
  expect(value.kind).toBe('enum');
  if (value.kind !== 'enum') return;
  const reps = acceptableRepresentations(value);
  expect(reps[0]).toBe('全日制统招');
  expect(reps).not.toContain('海外及港澳台');
});
