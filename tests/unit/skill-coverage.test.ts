import { expect, it } from 'vitest';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { baselineHasSkills, isUnassignedCoveredBySkills } from '../../src/shared/resume/skill-coverage';

const longSkill = 'Python、SQL、Figma；负责需求分析与用户访谈；熟悉指标体系与埋点方案；协同研发推进落地并持续迭代。'.repeat(2);

it('detects baseline skills and covers matching unassigned blocks', () => {
  const data = createProfileDraft();
  expect(baselineHasSkills(data)).toBe(false);
  data.customFields = [{
    id: 'document-skills',
    label: '专业技能',
    aliases: ['技能'],
    type: 'text',
    value: longSkill,
    fillPolicy: 'confirm',
    confirmedAt: null,
    sensitive: false,
    decisionField: false,
    applicableDomains: [],
  }];
  expect(baselineHasSkills(data)).toBe(true);
  expect(isUnassignedCoveredBySkills(longSkill.slice(0, 120), data)).toBe(true);
  expect(isUnassignedCoveredBySkills('负责社区用户关系与创作者相关产品，围绕内容供给推进业务并保留增长指标。'.repeat(2), data)).toBe(false);
});
