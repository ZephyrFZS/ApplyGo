import { expect, it } from 'vitest';
import {
  CUSTOM_FIELD_TEMPLATES,
  customFieldFromPageLabel,
  customFieldFromTemplate,
  customFieldLabelExists,
  customFieldTemplateGroups,
  matchCustomFieldTemplate,
} from '../../src/shared/custom-field-templates';
import { customFieldSchema } from '../../src/shared/schemas';

it('ships curated questionnaire templates that validate as custom fields', () => {
  expect(customFieldTemplateGroups()).toEqual(['银行校招', '国企央企', '通用问卷']);
  expect(CUSTOM_FIELD_TEMPLATES.length).toBeGreaterThanOrEqual(10);
  for (const template of CUSTOM_FIELD_TEMPLATES) {
    const field = customFieldFromTemplate(template);
    expect(customFieldSchema.safeParse(field).success).toBe(true);
    expect(field.value).toBeNull();
    expect(field.confirmedAt).toBeNull();
    expect(field.fillPolicy).toBe('confirm');
  }
});

it('detects duplicate labels and aliases before adding a template', () => {
  const existing = [{ label: '是否存在亲属在本单位工作', aliases: ['其他别名'] }];
  expect(customFieldLabelExists(existing, '是否存在亲属在本单位工作')).toBe(true);
  expect(customFieldLabelExists(existing, '是否有亲属在本行工作')).toBe(false);
  expect(customFieldLabelExists([{ label: '已有', aliases: ['是否有亲属在本行工作'] }], '是否有亲属在本行工作')).toBe(true);
  expect(customFieldLabelExists(existing, '为何报考本行／本单位')).toBe(false);
});

it('seeds NO_MATCH page labels from templates or blank text fields', () => {
  expect(matchCustomFieldTemplate('是否有亲属在本行工作')?.id).toBe('tpl-relative-at-employer');
  expect(matchCustomFieldTemplate('是否存在亲属在应聘单位工作')?.id).toBe('tpl-relative-at-employer');
  expect(matchCustomFieldTemplate('补充信息')?.id).toBe('tpl-other-notes');
  expect(matchCustomFieldTemplate('服从调剂')?.id).toBe('tpl-accept-transfer');
  const fromAlias = customFieldFromPageLabel('是否有亲属在本行工作');
  expect(customFieldSchema.safeParse(fromAlias).success).toBe(true);
  expect(fromAlias.label).toBe('是否存在亲属在本单位工作');
  expect(fromAlias.type).toBe('boolean');
  const blank = customFieldFromPageLabel('本站特有开放题 XYZ');
  expect(blank.type).toBe('text');
  expect(blank.label).toBe('本站特有开放题 XYZ');
  expect(blank.value).toBeNull();
});
