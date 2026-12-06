import { profileFileImportSchema } from '../../src/shared/schemas';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { projectValue, rankingRepresentations } from '../../src/shared/projection';
import { getCatalogField, readFieldValue } from '../../src/shared/field-catalog';
import { fieldFingerprint } from '../../src/shared/fingerprints';
import { normalizeLabel } from '../../src/shared/normalize';
import type {
  ControlKind, DatePart, FieldDescriptor, FieldOption, FieldRef, ProfileFile,
} from '../../src/shared/types';

const root = path.resolve(__dirname, '../..');
const demoProfile = profileFileImportSchema.parse(JSON.parse(readFileSync(path.join(root, 'fixtures/profile.demo.json'), 'utf8'))) as ProfileFile;
const data = demoProfile.data;

function descriptor(
  label: string,
  controlKind: ControlKind,
  options: FieldOption[] = [],
  extra: {
    maxLength?: number | null;
    datePart?: DatePart | null;
    datePrecision?: 'year' | 'month' | 'day' | null;
    datePresentValue?: string | null;
  } = {},
): FieldDescriptor {
  return {
    fieldId: `field-${label}`,
    section: 'unknown',
    sectionInstanceId: 'sec-0',
    recordInstanceId: null,
    label,
    normalizedLabel: normalizeLabel(label),
    nameHint: null,
    placeholderHint: null,
    controlKind,
    required: false,
    disabled: false,
    readOnly: false,
    visible: true,
    empty: true,
    maxLength: extra.maxLength ?? null,
    options,
    semanticFingerprint: fieldFingerprint({ section: 'unknown', label, controlKind, options, nameHint: null }),
    datePart: extra.datePart ?? null,
    datePrecision: extra.datePrecision ?? (controlKind === 'date-picker' ? 'month' : null),
    datePresentValue: extra.datePresentValue ?? null,
    degreeHint: null,
    recordIdentityHint: null,
    unsupportedReason: null,
    sensitive: false,
  };
}

function project(ref: FieldRef, target: FieldDescriptor) {
  const field = getCatalogField(ref.section, ref.field)!;
  return projectValue(readFieldValue(data, ref), target, field);
}

const masterEnd: FieldRef = { section: 'education', recordId: 'edu-demo-master', field: 'endDate' };
const masterStart: FieldRef = { section: 'education', recordId: 'edu-demo-master', field: 'startDate' };

describe('U02 日期精度与事实保护', () => {
  it('只精确到月的毕业日期在日控件保持待确认', () => {
    const result = project(masterEnd, descriptor('毕业时间', 'date'));
    expect(result).toMatchObject({ ok: false, reasonCode: 'PRECISION_MISMATCH' });
  });

  it('月份控件按 yyyy-mm 写入', () => {
    const result = project(masterEnd, descriptor('毕业时间', 'month'));
    expect(result).toEqual({ ok: true, value: '2027-06' });
  });

  it('分拆年/月分别得到年份与月份', () => {
    const year = project(masterStart, descriptor('入学时间', 'text', [], { datePart: { edge: 'start', unit: 'year' } }));
    expect(year).toEqual({ ok: true, value: '2024' });
    const month = project(masterStart, descriptor('入学时间', 'text', [], { datePart: { edge: 'start', unit: 'month' } }));
    expect(month).toEqual({ ok: true, value: '9' });
  });

  it('同一个日期面板表示一个年月端点时投影完整 YYYY-MM', () => {
    const result = project(masterStart, descriptor('开始时间', 'date-picker', [], {
      datePart: { edge: 'start', unit: 'month' }, datePrecision: 'month',
    }));
    expect(result).toEqual({ ok: true, value: '2024-09' });
  });

  it('教育开始时间只有年份时不补月份', () => {
    const yearOnly = structuredClone(data);
    yearOnly.education[0]!.startDate = { year: 2024 };
    const field = getCatalogField('education', 'startDate')!;
    const value = readFieldValue(yearOnly, masterStart);
    const result = projectValue(value, descriptor('入学时间', 'select', [{ label: '9月', value: '9' }], {
      datePart: { edge: 'start', unit: 'month' },
    }), field);
    expect(result).toMatchObject({ ok: false, reasonCode: 'PRECISION_MISMATCH' });
  });

  it('教育起止日期只有年份时不补月日', () => {
    const yearOnly = structuredClone(data);
    yearOnly.education[0]!.startDate = { year: 2024 };
    yearOnly.education[0]!.endDate = { year: 2027 };
    const startField = getCatalogField('education', 'startDate')!;
    const endField = getCatalogField('education', 'endDate')!;
    expect(projectValue(
      readFieldValue(yearOnly, masterStart),
      descriptor('入学日期', 'date'),
      startField,
    )).toMatchObject({ ok: false, reasonCode: 'PRECISION_MISMATCH' });
    expect(projectValue(
      readFieldValue(yearOnly, masterEnd),
      descriptor('毕业日期', 'date'),
      endField,
    )).toMatchObject({ ok: false, reasonCode: 'PRECISION_MISMATCH' });
  });

  it.each(['month', 'date-picker'] as const)('年精度不能被投影到 %s 年月控件', (kind) => {
    const field = getCatalogField('education', 'startDate')!;
    expect(projectValue({ kind: 'date', value: { year: 2024 } }, descriptor('入学时间', kind), field))
      .toMatchObject({ ok: false, reasonCode: 'PRECISION_MISMATCH' });
  });

  it.each(['date', 'date-picker'] as const)('完整日期在 %s 保留用户提供的非默认月日', (kind) => {
    const field = getCatalogField('education', 'endDate')!;
    const value = { kind: 'date' as const, value: { year: 2027, month: 7, day: 12 } };
    const before = structuredClone(value);
    expect(projectValue(value, descriptor('毕业时间', kind, [], { datePrecision: 'day' }), field))
      .toEqual({ ok: true, value: '2027-07-12' });
    expect(value).toEqual(before);
  });

  it('待确认日期补全后可重新投影，原始年月资料不被修改', () => {
    const field = getCatalogField('education', 'endDate')!;
    const value = { kind: 'date' as const, value: { year: 2027, month: 6 } };
    expect(projectValue(value, descriptor('毕业时间', 'date'), field))
      .toMatchObject({ ok: false, reasonCode: 'PRECISION_MISMATCH' });
    expect(value.value).toEqual({ year: 2027, month: 6 });
    expect(projectValue({ kind: 'date', value: { ...value.value, day: 18 } }, descriptor('毕业时间', 'date'), field))
      .toEqual({ ok: true, value: '2027-06-18' });
  });

  it('「至今」不会被替换成今天，也不能写进日期控件', () => {
    const ref: FieldRef = { section: 'projects', recordId: 'project-demo-001', field: 'endDate' };
    const dateResult = project(ref, descriptor('结束时间', 'date'));
    expect(dateResult.ok).toBe(false);
    if (!dateResult.ok) expect(dateResult.reasonCode).toBe('REQUIRES_USER_ACTION');

    const selectResult = project(ref, descriptor('结束时间', 'select', [
      { label: '至今', value: 'present' },
      { label: '2026-03', value: '2026-03' },
    ]));
    expect(selectResult).toEqual({ ok: true, value: 'present' });
  });

  it('未来的预计毕业时间可以正常使用', () => {
    const result = project(masterEnd, descriptor('预计毕业时间', 'text'));
    expect(result).toEqual({ ok: true, value: '2027-06' });
  });
});

describe('U05 枚举匹配只接受唯一等价选项', () => {
  const degreeRef: FieldRef = { section: 'education', recordId: 'edu-demo-master', field: 'degreeLevel' };

  it('唯一等价选项被选中', () => {
    const result = project(degreeRef, descriptor('学历', 'select', [
      { label: '本科', value: 'bk' },
      { label: '硕士', value: 'ss' },
      { label: '博士', value: 'bs' },
    ]));
    expect(result).toEqual({ ok: true, value: 'ss' });
  });

  it('没有等价选项时进入待处理', () => {
    const result = project(degreeRef, descriptor('学历', 'select', [
      { label: '专科及以下', value: 'a' },
      { label: '本科及以上', value: 'b' },
    ]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reasonCode).toBe('AMBIGUOUS_OPTION');
  });

  it('多个选项都能对应时进入待处理', () => {
    const result = project(degreeRef, descriptor('学历', 'select', [
      { label: '硕士', value: 'a' },
      { label: '研究生', value: 'b' },
    ]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reasonCode).toBe('AMBIGUOUS_OPTION');
  });

  it('学历层级不会被推导成学位名称', () => {
    const result = project(degreeRef, descriptor('学位名称', 'select', [
      { label: '工学硕士', value: 'a' },
      { label: '理学硕士', value: 'b' },
    ]));
    expect(result.ok).toBe(false);
  });

  it('个人信息区可以读取最高学历学习形式与英语等级投影', () => {
    const educationType = project(
      { section: 'personal', field: 'highestEducationType' },
      descriptor('学习形式', 'combobox'),
    );
    expect(educationType).toEqual({
      ok: true,
      value: expect.arrayContaining(['全国普通高等院校全日制', '全日制统招']),
    });

    const englishLevel = project(
      { section: 'personal', field: 'englishLevel' },
      descriptor('英语等级', 'combobox'),
    );
    expect(englishLevel).toEqual({
      ok: true,
      value: expect.arrayContaining(['CET-4', '大学英语四级', '四级']),
    });
    expect(project(
      { section: 'personal', field: 'englishScore' },
      descriptor('英语等级成绩', 'text'),
    )).toEqual({ ok: true, value: '500' });
  });

  it('随时到岗可安全投影为北森提供的一周内', () => {
    const result = project(
      { section: 'preferences', field: 'availabilityText' },
      descriptor('到岗时间', 'select', [
        { label: '一周内', value: 'week' },
        { label: '一个月内', value: 'month' },
        { label: '面议', value: 'negotiable' },
      ]),
    );
    expect(result).toEqual({ ok: true, value: 'week' });
  });
});

describe('多值、布尔与长度限制', () => {
  it('多个意向城市不会被擅自选第一项', () => {
    const result = project({ section: 'preferences', field: 'preferredCities' }, descriptor('意向城市', 'select', [
      { label: '杭州', value: '杭州' },
      { label: '上海', value: '上海' },
    ]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reasonCode).toBe('REQUIRES_USER_ACTION');
  });

  it('日期选择器明确提供“至今”时可投影进行中状态', () => {
    const result = project(
      { section: 'projects', recordId: 'project-demo-001', field: 'endDate' },
      descriptor('结束时间', 'date-picker', [], {
        datePart: { edge: 'end', unit: 'month' },
        datePrecision: 'month',
        datePresentValue: '至今',
      }),
    );
    expect(result).toEqual({ ok: true, value: '至今' });
  });

  it('动态 combobox 接收全部意向城市候选，由执行器与网页选项取唯一交集', () => {
    const result = project(
      { section: 'preferences', field: 'preferredCities' },
      descriptor('意向城市', 'combobox'),
    );
    expect(result).toEqual({ ok: true, value: ['杭州', '上海'] });
  });

  it('布尔 false 能选中「否」', () => {
    const result = project({ section: 'preferences', field: 'acceptsRelocation' }, descriptor('是否接受异地', 'radio', [
      { label: '是', value: 'yes' },
      { label: '否', value: 'no' },
    ]));
    expect(result).toEqual({ ok: true, value: 'no' });
  });

  it('布尔值写入 checkbox 保持 false', () => {
    const result = project({ section: 'preferences', field: 'acceptsRelocation' }, descriptor('是否接受异地', 'checkbox'));
    expect(result).toEqual({ ok: true, value: false });
  });

  it('数字可以匹配带单位的选项', () => {
    const result = project({ section: 'preferences', field: 'internshipMonths' }, descriptor('可实习月数', 'select', [
      { label: '3个月', value: '3个月' },
      { label: '6个月', value: '6个月' },
    ]));
    expect(result).toEqual({ ok: true, value: '6个月' });
  });

  it('超过网页字数限制时不截断，报告 TEXT_TOO_LONG', () => {
    const result = project({ section: 'selfIntroduction', field: 'text' }, descriptor('自我介绍', 'textarea', [], { maxLength: 20 }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reasonCode).toBe('TEXT_TOO_LONG');
  });

  it('出生日期可投影到已验证的年月选择器', () => {
    const result = project({ section: 'personal', field: 'birthDate' }, descriptor('出生日期', 'date-picker'));
    expect(result).toEqual({ ok: true, value: '2002-04' });
  });

  it('完整日期选择器保留已有日，月精度日期保持待确认', () => {
    const birth = project(
      { section: 'personal', field: 'birthDate' },
      descriptor('出生日期', 'date-picker', [], { datePrecision: 'day' }),
    );
    expect(birth).toEqual({ ok: true, value: '2002-04-15' });

    const award = project(
      { section: 'awards', recordId: 'award-demo-001', field: 'date' },
      descriptor('获奖时间', 'date-picker', [], { datePrecision: 'day' }),
    );
    expect(award).toMatchObject({ ok: false, reasonCode: 'PRECISION_MISMATCH' });
  });

  it('只要求年份的选择器不虚构月份', () => {
    const result = project(
      { section: 'awards', recordId: 'award-demo-001', field: 'date' },
      descriptor('获奖时间', 'date-picker', [], { datePrecision: 'year' }),
    );
    expect(result).toEqual({ ok: true, value: '2025' });
  });

  it('普通 date 控件仍然需要年月日', () => {
    const result = project({ section: 'personal', field: 'birthDate' }, descriptor('出生日期', 'date'));
    expect(result).toEqual({ ok: true, value: '2002-04-15' });
  });

  it('「至今」可直接投影为经历分区的 checkbox', () => {
    const result = project(
      { section: 'projects', recordId: 'project-demo-001', field: 'endDate' },
      descriptor('至今', 'checkbox'),
    );
    expect(result).toEqual({ ok: true, value: true });
  });

  it('履历中没有的内容报告 SOURCE_MISSING', () => {
    const result = project({ section: 'personal', field: 'github' }, descriptor('GitHub', 'text'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reasonCode).toBe('SOURCE_MISSING');
  });
});


it('国籍旧值中国恢复唯一等价候选，保留原事实；未知或有歧义的值不得猜选', () => {
 const copy=structuredClone(data);copy.personal.nationality='中国';
 const ref:FieldRef={section:'personal',field:'nationality'};
 const value=readFieldValue(copy,ref);
 expect(value).toMatchObject({kind:'enum',value:'中国',equivalents:expect.arrayContaining(['中国大陆','中华人民共和国'])});
 expect(projectValue(value,descriptor('国籍(地区)','combobox'),getCatalogField('personal','nationality')!)).toMatchObject({ok:true});
 expect(copy.personal.nationality).toBe('中国');
 copy.personal.nationality='未识别国籍';
 expect(readFieldValue(copy,ref)).toMatchObject({kind:'enum',equivalents:[]});
});

it('新多选驱动要求完整列表，单选保持候选语义', () => {
  const multi = descriptor('开发语言', 'combobox');
  multi.evidence = {componentId: 'generic-element-ui-multi-select-v1',labelSource:'component',sectionSource:'heading',sectionHeading:'求职意向'};
  const field = getCatalogField('preferences', 'developmentLanguages')!;
  expect(projectValue({kind:'stringList',value:['Python','SQL']},multi,field)).toEqual({ok:true,value:['Python','SQL']});
  expect(projectValue({kind:'text',value:'Python'},multi,field)).toMatchObject({ok:false,reasonCode:'REQUIRES_USER_ACTION'});
  expect(projectValue({kind:'stringList',value:['Python','SQL']},descriptor('开发语言','combobox'),field)).toMatchObject({ok:false});
});
it('排名只做精确比例转换，不向更好档位取整', () => {
  expect(rankingRepresentations('10/100')).toEqual(['10/100','前10%']);
  for(const raw of ['8/120','0/100','101/100','10/0','9007199254740990/9007199254740991','不详']) expect(rankingRepresentations(raw)).toEqual([raw]);
});

describe('精确工作年数表示',()=>{
  it('精确1年保留为1年，不转成1-3年',()=>{
    const source=structuredClone(data);source.personal.workExperience='1年';
    const value=readFieldValue(source,{section:'personal',field:'workExperience'});
    expect(value).toMatchObject({kind:'enum',equivalents:['1年','1 年']});
    expect(projectValue(value,descriptor('工作年限','combobox'),getCatalogField('personal','workExperience')!)).toMatchObject({ok:true,value:['1年','1 年']});
  });
  it('范围和无效文字不推成精确年数',()=>{
    const source=structuredClone(data);source.personal.workExperience='1-3年';
    const value=readFieldValue(source,{section:'personal',field:'workExperience'});
    expect(value.kind==='enum'&&value.equivalents).not.toContain('1年');
    source.personal.workExperience='大约一年多';
    expect(readFieldValue(source,{section:'personal',field:'workExperience'})).toMatchObject({kind:'enum',equivalents:[]});
  });
});

describe('北森意向选项形（0.16.86）', () => {
  it('工作城市「杭州」投影含「杭州市」', () => {
    const source = structuredClone(data);
    const baseWork = source.workExperiences?.[0];
    expect(baseWork).toBeTruthy();
    source.workExperiences = [{
      ...baseWork!,
      id: 'work-1',
      city: '杭州',
    }];
    const value = readFieldValue(source, { section: 'workExperiences', field: 'city', recordId: 'work-1' });
    expect(projectValue(value, descriptor('现工作城市', 'combobox'), getCatalogField('workExperiences', 'city')!))
      .toEqual({ ok: true, value: ['杭州', '杭州市'] });
    expect(projectValue(
      value,
      descriptor('现工作城市', 'select', [{ label: '杭州市', value: 'hz' }]),
      getCatalogField('workExperiences', 'city')!,
    )).toEqual({ ok: true, value: 'hz' });
  });

  it('行业复合写法仅保留完整的分隔符等价候选，不写死站点别名', () => {
    const source = structuredClone(data);
    const baseWork = source.workExperiences?.[0];
    expect(baseWork).toBeTruthy();
    source.workExperiences = [{
      ...baseWork!,
      id: 'work-1',
      industry: '互联网／软件',
    }];
    const value = readFieldValue(source, { section: 'workExperiences', field: 'industry', recordId: 'work-1' });
    expect(value).toMatchObject({
      kind: 'enum',
      equivalents: ['互联网／软件', '互联网/软件'],
    });
    expect(projectValue(value, descriptor('现从事行业', 'combobox'), getCatalogField('workExperiences', 'industry')!))
      .toMatchObject({ ok: true, value: ['互联网／软件', '互联网/软件'] });
  });

  it('目录内行业键不丢失完整路径（如电子／半导体）', () => {
    const source = structuredClone(data);
    const baseWork = source.workExperiences?.[0];
    expect(baseWork).toBeTruthy();
    source.workExperiences = [{
      ...baseWork!,
      id: 'work-1',
      industry: '电子／半导体',
    }];
    const value = readFieldValue(source, { section: 'workExperiences', field: 'industry', recordId: 'work-1' });
    expect(value.kind === 'enum' && value.equivalents).toEqual(
      expect.arrayContaining(['电子／半导体', '电子/半导体']),
    );
  });
});
