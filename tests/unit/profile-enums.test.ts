import { describe, expect, it } from 'vitest';
import { createProfileDraft, synchronizeStandardPolicies } from '../../src/shared/profile-draft';
import { getCatalogField, readFieldValue } from '../../src/shared/field-catalog';
import { profileDataSchema } from '../../src/shared/schemas';
import { ETHNICITY_VALUES, POLITICAL_STATUS_VALUES } from '../../src/shared/profile-enums';

describe('profile enum coverage', () => {
  it('accepts controlled personal and family fields', () => {
    const data = createProfileDraft();
    data.personal.fullName = '虚构枚举用户';
    data.personal.ethnicity = '汉族';
    data.personal.politicalStatus = '共青团员';
    data.personal.maritalStatus = '未婚';
    data.personal.idDocumentType = '居民身份证';
    data.personal.nationality = '中华人民共和国';
    data.personal.sourcePlace = '江苏苏州';
    data.personal.freshGraduate = true;
    data.personal.graduationYear = 2026;
    data.personal.employmentStatus = '应届毕业生';
    data.preferences.acceptsTransfer = false;
    data.familyMembers = [{
      id: 'family-1', name: '虚构亲属', relation: '父亲', birthDate: null, gender: 'male',
      phone: null, employer: null, occupation: null, title: null, politicalStatus: '群众',
      educationLevel: 'bachelor', retired: false, financialIndustry: false, worksAtTargetEmployer: false,
    }];
    data.campusRoles = [{
      id: 'campus-1', organization: '学生会', title: '干事', startDate: { year: 2023 }, endDate: { present: true }, description: null,
    }];
    data.education = [{
      id: 'edu-1', school: '虚构大学', department: null, degreeLevel: 'bachelor', enrollmentStatus: 'enrolled',
      major: '软件工程', startDate: { year: 2022 }, endDate: { year: 2026 }, gpa: null, gpaScale: null, description: null,
      city: '苏州', schoolingYears: 4, schoolCategory: '双一流', overseasEducation: false,
    }];
    synchronizeStandardPolicies(data);
    expect(profileDataSchema.safeParse(data).success).toBe(true);
    expect(readFieldValue(data, { section: 'personal', field: 'ethnicity' })).toEqual({
      kind: 'enum', value: '汉族', equivalents: ['汉族'],
    });
    expect(readFieldValue(data, { section: 'personal', field: 'sourcePlace' })).toEqual({
      kind: 'text', value: '江苏苏州',
    });
    expect(getCatalogField('personal', 'nativePlace')?.aliases).not.toContain('生源地');
    expect(getCatalogField('personal', 'sourcePlace')?.aliases).toContain('生源地');
    expect(ETHNICITY_VALUES).toHaveLength(57);
    expect(POLITICAL_STATUS_VALUES).toContain('群众');
  });

  it('keeps legacy free-text nationality and proficiency readable', () => {
    const data = createProfileDraft();
    data.personal.fullName = '虚构兼容用户';
    data.personal.nationality = '新加坡';
    data.languages = [{
      id: 'lang-1', language: '英语', certificate: null, score: null, examDate: null, proficiency: '商务交流水平',
    }];
    synchronizeStandardPolicies(data);
    expect(profileDataSchema.safeParse(data).success).toBe(true);
  });
});
