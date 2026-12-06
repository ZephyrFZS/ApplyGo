import { normalizeLabel } from './normalize';
import type { CustomField } from './types';

export type CustomFieldTemplateGroup = '银行校招' | '国企央企' | '通用问卷';

export interface CustomFieldTemplate {
  id: string;
  group: CustomFieldTemplateGroup;
  label: string;
  aliases: string[];
  type: CustomField['type'];
  choices?: string[];
  fillPolicy: CustomField['fillPolicy'];
  sensitive: boolean;
  decisionField: boolean;
}

/** Curated questionnaire seeds for AG-014 — no first-class declarations schema. */
export const CUSTOM_FIELD_TEMPLATES: CustomFieldTemplate[] = [
  {
    id: 'tpl-relative-at-employer',
    group: '银行校招',
    label: '是否存在亲属在本单位工作',
    aliases: ['是否有亲属在本行工作', '本人或亲属是否在本单位任职', '亲属是否在应聘单位工作', '是否存在亲属在应聘单位工作'],
    type: 'boolean',
    fillPolicy: 'confirm',
    sensitive: false,
    decisionField: true,
  },
  {
    id: 'tpl-finance-industry',
    group: '银行校招',
    label: '本人或直系亲属是否从事金融相关工作',
    aliases: ['是否有亲属从事金融行业', '直系亲属是否在金融机构任职'],
    type: 'boolean',
    fillPolicy: 'confirm',
    sensitive: false,
    decisionField: true,
  },
  {
    id: 'tpl-why-bank',
    group: '银行校招',
    label: '为何报考本行／本单位',
    aliases: ['报考本行的理由', '为什么选择我们', '求职动机'],
    type: 'text',
    fillPolicy: 'confirm',
    sensitive: false,
    decisionField: false,
  },
  {
    id: 'tpl-accept-dispatch',
    group: '银行校招',
    label: '是否接受外派或基层锻炼',
    aliases: ['是否接受调剂至分支机构', '是否服从工作地点安排'],
    type: 'boolean',
    fillPolicy: 'confirm',
    sensitive: false,
    decisionField: true,
  },
  {
    id: 'tpl-soe-relative',
    group: '国企央企',
    label: '是否有亲属在本系统／本集团工作',
    aliases: ['是否存在亲属在本企业工作', '亲属是否在集团公司任职'],
    type: 'boolean',
    fillPolicy: 'confirm',
    sensitive: false,
    decisionField: true,
  },
  {
    id: 'tpl-discipline',
    group: '国企央企',
    label: '是否曾被学校或单位处分',
    aliases: ['有无处分记录', '是否受过党纪政纪处分'],
    type: 'boolean',
    fillPolicy: 'confirm',
    sensitive: true,
    decisionField: true,
  },
  {
    id: 'tpl-background-check',
    group: '国企央企',
    label: '是否同意开展背景调查',
    aliases: ['是否同意背调', '是否授权背景调查'],
    type: 'boolean',
    fillPolicy: 'confirm',
    sensitive: false,
    decisionField: true,
  },
  {
    id: 'tpl-integrity',
    group: '通用问卷',
    label: '诚信／无不良记录说明',
    aliases: ['诚信承诺补充说明', '无犯罪记录说明', '个人品行说明'],
    type: 'text',
    fillPolicy: 'confirm',
    sensitive: true,
    decisionField: true,
  },
  {
    id: 'tpl-other-notes',
    group: '通用问卷',
    label: '其他需要说明的情况',
    aliases: ['补充说明', '其他信息', '备注', '补充信息'],
    type: 'text',
    fillPolicy: 'confirm',
    sensitive: false,
    decisionField: false,
  },
  {
    id: 'tpl-availability-note',
    group: '通用问卷',
    label: '预计到岗时间说明',
    aliases: ['到岗时间补充', '可入职时间说明'],
    type: 'text',
    fillPolicy: 'confirm',
    sensitive: false,
    decisionField: false,
  },
  {
    id: 'tpl-accept-transfer',
    group: '通用问卷',
    label: '是否接受工作地点调剂',
    aliases: ['是否接受调剂', '是否服从地点安排', '服从调剂'],
    type: 'boolean',
    fillPolicy: 'confirm',
    sensitive: false,
    decisionField: true,
  },
  {
    id: 'tpl-channel',
    group: '通用问卷',
    label: '获知招聘信息的渠道',
    aliases: ['招聘信息来源', '从何处得知本职位'],
    type: 'choice',
    choices: ['校园宣讲', '官网／招聘系统', '招聘会', '内推／熟人介绍', '社交媒体', '其他'],
    fillPolicy: 'confirm',
    sensitive: false,
    decisionField: false,
  },
];

export function customFieldTemplateGroups(): CustomFieldTemplateGroup[] {
  return ['银行校招', '国企央企', '通用问卷'];
}

export function templatesInGroup(group: CustomFieldTemplateGroup): CustomFieldTemplate[] {
  return CUSTOM_FIELD_TEMPLATES.filter((item) => item.group === group);
}

export function customFieldLabelExists(fields: Array<{ label: string; aliases?: string[] }>, label: string): boolean {
  const key = normalizeLabel(label).toLowerCase();
  if (!key) return false;
  return fields.some((field) => {
    if (normalizeLabel(field.label).toLowerCase() === key) return true;
    return (field.aliases ?? []).some((alias) => normalizeLabel(alias).toLowerCase() === key);
  });
}

export function customFieldFromTemplate(template: CustomFieldTemplate): CustomField {
  const base = {
    scope: { kind: 'unbound' as const },
    id: `custom-${crypto.randomUUID()}`,
    label: template.label,
    aliases: [...template.aliases],
    fillPolicy: template.fillPolicy,
    confirmedAt: null,
    sensitive: template.sensitive,
    decisionField: template.decisionField,
    applicableDomains: [] as string[],
    value: null,
  };
  if (template.type === 'choice') {
    return { ...base, type: 'choice', choices: [...(template.choices ?? ['选项一', '选项二'])] };
  }
  return { ...base, type: template.type } as CustomField;
}

/** Match a page label to a curated template (label or alias). */
export function matchCustomFieldTemplate(pageLabel: string): CustomFieldTemplate | null {
  const key = normalizeLabel(pageLabel).toLowerCase();
  if (!key) return null;
  return CUSTOM_FIELD_TEMPLATES.find((template) => {
    if (normalizeLabel(template.label).toLowerCase() === key) return true;
    return template.aliases.some((alias) => normalizeLabel(alias).toLowerCase() === key);
  }) ?? null;
}

/** Seed a custom field from a NO_MATCH page label — template first, else blank text. */
export function customFieldFromPageLabel(pageLabel: string): CustomField {
  const trimmed = pageLabel.trim();
  const template = matchCustomFieldTemplate(trimmed);
  if (template) {
    const field = customFieldFromTemplate(template);
    if (normalizeLabel(field.label).toLowerCase() !== normalizeLabel(trimmed).toLowerCase()
      && !field.aliases.some((alias) => normalizeLabel(alias).toLowerCase() === normalizeLabel(trimmed).toLowerCase())) {
      field.aliases = [...field.aliases, trimmed];
    }
    return field;
  }
  return {
    scope: { kind: 'unbound' as const },
    id: `custom-${crypto.randomUUID()}`,
    label: trimmed,
    aliases: [],
    type: 'text',
    value: null,
    fillPolicy: 'confirm',
    confirmedAt: null,
    sensitive: false,
    decisionField: false,
    applicableDomains: [],
  };
}
