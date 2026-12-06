import { normalizeLabel } from './normalize';

/** Shared resume enum options: schema keys, catalog aliases, and editor selects. */

export function selfEquivalents(values: readonly string[]): Record<string, string[]> {
  return Object.fromEntries(values.map((value) => [value, [value]]));
}

export const EMPLOYMENT_STATUS_VALUES = ['在校生', '应届毕业生', '往届毕业生', '在职', '离职', '其他'] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUS_VALUES)[number];
export const EMPLOYMENT_STATUS_EQUIVALENTS: Record<string, string[]> = {
  在校生: ['在校生', '学生', '在校'],
  应届毕业生: ['应届毕业生', '应届', '应届生', 'fresh graduate'],
  往届毕业生: ['往届毕业生', '往届', '非应届'],
  在职: ['在职', '在职人员'],
  离职: ['离职', '待业'],
  其他: ['其他'],
};

export const POLITICAL_STATUS_VALUES = [
  '群众', '共青团员', '中共党员', '中共预备党员', '民主党派', '无党派人士', '其他',
] as const;
export type PoliticalStatus = (typeof POLITICAL_STATUS_VALUES)[number];
export const POLITICAL_STATUS_EQUIVALENTS = selfEquivalents(POLITICAL_STATUS_VALUES);

export const MARITAL_STATUS_VALUES = ['未婚', '已婚', '离异', '丧偶', '其他'] as const;
export type MaritalStatus = (typeof MARITAL_STATUS_VALUES)[number];
export const MARITAL_STATUS_EQUIVALENTS: Record<string, string[]> = {
  未婚: ['未婚', '单身'],
  已婚: ['已婚'],
  离异: ['离异', '离婚'],
  丧偶: ['丧偶'],
  其他: ['其他'],
};

export const ID_DOCUMENT_TYPE_VALUES = [
  '居民身份证', '护照', '港澳居民来往内地通行证', '台湾居民来往大陆通行证', '其他',
] as const;
export type IdDocumentType = (typeof ID_DOCUMENT_TYPE_VALUES)[number];
export const ID_DOCUMENT_TYPE_EQUIVALENTS: Record<string, string[]> = {
  居民身份证: ['居民身份证', '身份证', '中国居民身份证'],
  护照: ['护照', '普通护照'],
  港澳居民来往内地通行证: ['港澳居民来往内地通行证', '回乡证', '港澳通行证'],
  台湾居民来往大陆通行证: ['台湾居民来往大陆通行证', '台胞证'],
  其他: ['其他'],
};

export const NATIONALITY_VALUES = [
  '中华人民共和国', '中国香港', '中国澳门', '中国台湾', '其他',
] as const;
export type NationalityValue = (typeof NATIONALITY_VALUES)[number];
export const NATIONALITY_EQUIVALENTS: Record<string, string[]> = {
  // 短别名靠前：飞书 UD 可搜索国籍过滤「中华人民共和国」会空，页面选项是「中国」。
  中华人民共和国: ['中国', '中国大陆', '中华人民共和国', 'China', 'PRC'],
  中国香港: ['中国香港', '香港', 'Hong Kong'],
  中国澳门: ['中国澳门', '澳门', 'Macao', 'Macau'],
  中国台湾: ['中国台湾', '台湾', 'Taiwan'],
  其他: ['其他', 'Other'],
};

/** 中国法定 56 个民族，便于网申下拉对齐；未知选「其他」。 */
export const ETHNICITY_VALUES = [
  '汉族', '蒙古族', '回族', '藏族', '维吾尔族', '苗族', '彝族', '壮族', '布依族', '朝鲜族',
  '满族', '侗族', '瑶族', '白族', '土家族', '哈尼族', '哈萨克族', '傣族', '黎族', '傈僳族',
  '佤族', '畲族', '高山族', '拉祜族', '水族', '东乡族', '纳西族', '景颇族', '柯尔克孜族', '土族',
  '达斡尔族', '仫佬族', '羌族', '布朗族', '撒拉族', '毛南族', '仡佬族', '锡伯族', '阿昌族', '普米族',
  '塔吉克族', '怒族', '乌孜别克族', '俄罗斯族', '鄂温克族', '德昂族', '保安族', '裕固族', '京族', '塔塔尔族',
  '独龙族', '鄂伦春族', '赫哲族', '门巴族', '珞巴族', '基诺族', '其他',
] as const;
export type Ethnicity = (typeof ETHNICITY_VALUES)[number];
export const ETHNICITY_EQUIVALENTS = selfEquivalents(ETHNICITY_VALUES);

export const FAMILY_RELATION_VALUES = [
  '父亲', '母亲', '配偶', '儿子', '女儿', '兄弟', '姐妹', '祖父', '祖母', '外祖父', '外祖母', '其他亲属', '其他',
] as const;
export type FamilyRelation = (typeof FAMILY_RELATION_VALUES)[number];
export const FAMILY_RELATION_EQUIVALENTS = selfEquivalents(FAMILY_RELATION_VALUES);

export const EMERGENCY_RELATION_VALUES = [
  '父母', '父亲', '母亲', '配偶', '兄弟姐妹', '子女', '朋友', '同事', '其他',
] as const;
export type EmergencyRelation = (typeof EMERGENCY_RELATION_VALUES)[number];
export const EMERGENCY_RELATION_EQUIVALENTS = selfEquivalents(EMERGENCY_RELATION_VALUES);

export const SCHOOL_CATEGORY_VALUES = [
  '985', '211', '双一流', '普通本科', '专科', '海外院校', '其他',
] as const;
export type SchoolCategory = (typeof SCHOOL_CATEGORY_VALUES)[number];
export const SCHOOL_CATEGORY_EQUIVALENTS: Record<string, string[]> = {
  '985': ['985', '985工程'],
  '211': ['211', '211工程'],
  双一流: ['双一流', '世界一流大学', '一流学科'],
  普通本科: ['普通本科', '本科院校'],
  专科: ['专科', '高职', '大专院校'],
  海外院校: ['海外院校', '海外', '境外院校', '国外院校'],
  其他: ['其他'],
};

export const SCHOOLING_YEARS_VALUES = [2, 3, 4, 5, 6, 7, 8] as const;

export const LANGUAGE_PROFICIENCY_VALUES = ['精通', '熟练', '良好', '一般', '入门', '其他'] as const;
export type LanguageProficiency = (typeof LANGUAGE_PROFICIENCY_VALUES)[number];
export const LANGUAGE_PROFICIENCY_EQUIVALENTS: Record<string, string[]> = {
  精通: ['精通', '母语', 'Native', 'Fluent'],
  熟练: ['熟练', 'Proficient'],
  良好: ['良好', '较好'],
  一般: ['一般', '中等', 'Intermediate'],
  入门: ['入门', '基础', 'Basic'],
  其他: ['其他'],
};

export const LEAVE_REASON_VALUES = [
  '合同到期', '个人发展', '家庭原因', '健康原因', '实习结束', '项目结束', '其他',
] as const;
export type LeaveReason = (typeof LEAVE_REASON_VALUES)[number];
export const LEAVE_REASON_EQUIVALENTS = selfEquivalents(LEAVE_REASON_VALUES);

export const YES_NO_OPTIONS: Array<[string, string]> = [
  ['true', '是'],
  ['false', '否'],
];

export const WORK_EXPERIENCE_VALUES = [
  '在校无经验', '应届生', '1年以内', '1-3年', '3-5年', '5-10年', '10年以上', '其他',
] as const;
export type WorkExperienceBand = (typeof WORK_EXPERIENCE_VALUES)[number];
export const WORK_EXPERIENCE_EQUIVALENTS: Record<string, string[]> = {
  在校无经验: ['在校无经验', '无经验', '在校生', '0年'],
  应届生: ['应届生', '应届', '应届毕业生'],
  '1年以内': ['1年以内', '一年以内', '不满一年', '<1年'],
  '1-3年': ['1-3年', '1到3年', '一到三年'],
  '3-5年': ['3-5年', '3到5年'],
  '5-10年': ['5-10年', '5到10年'],
  '10年以上': ['10年以上', '十年以上'],
  其他: ['其他'],
};

export const AVAILABILITY_VALUES = [
  '随时到岗', '一周内', '两周内', '一个月内', '三个月内', '三个月以上', '面议', '其他',
] as const;
export type AvailabilityOption = (typeof AVAILABILITY_VALUES)[number];
export const AVAILABILITY_EQUIVALENTS = selfEquivalents(AVAILABILITY_VALUES);

export const INDUSTRY_VALUES = [
  '互联网', '计算机软件', '人工智能', '电子／半导体', '通信', '金融', '银行', '证券／基金', '保险',
  '咨询', '教育', '医疗健康', '生物医药', '制造业', '汽车', '新能源', '房地产', '建筑',
  '零售／电商', '快消', '物流', '媒体／广告', '游戏', '政务／公共事业', '研究所／高校', '其他',
] as const;
export type IndustryOption = (typeof INDUSTRY_VALUES)[number];
export const INDUSTRY_EQUIVALENTS = selfEquivalents(INDUSTRY_VALUES);

/**
 * 行业写入搜索候选（站点无关）：原文与斜杠全半角变体；不把行业片段当作等价事实。
 * 执行器按序搜索，仅唯一命中才写入；多命中或零命中保持待办，不猜「其他」、不堆站点别名表。
 * 例：互联网／软件 → 互联网／软件、互联网/软件。
 */
export function industrySearchCandidates(raw: string): string[] {
  const text = raw.trim();
  if (!text) return [];
  const out: string[] = [];
  const push = (value: string) => {
    const item = value.trim();
    if (item && !out.includes(item)) out.push(item);
  };
  push(text);
  if (text.includes('／')) push(text.replace(/／/g, '/'));
  if (text.includes('/')) push(text.replace(/\//g, '／'));
  return out;
}

/**
 * 行业／常量回读：履历候选与网页选项（或已填文案）是否同一路径语义。
 * - 全文（斜杠归一）相等；不能把父类自动变为不同细分类；
 * - 或选项末级与完整候选相等（半导体 → 电子/半导体），仍由调用方要求唯一。
 */
export function industryLabelMatchesCandidate(label: string, candidate: string): boolean {
  const left = normalizeLabel(label).toLowerCase().replace(/／/g, '/');
  const right = normalizeLabel(candidate).toLowerCase().replace(/／/g, '/');
  if (!left || !right) return false;
  if (left === right) return true;
  // A unique full path may add a parent to an unchanged leaf, never a new child.
  return !right.includes('/') && left.split('/').at(-1) === right;
}

/** 预置避开易跨两档的 12-20k／20-30k，便于对齐常见站月薪档（如 10–15k、15–25k）。旧值仍可走自定义。 */
export const SALARY_MONTHLY_PRESETS = [
  '面议', '3k以下', '3-5k', '5-8k', '8-12k', '10-15k', '15-25k', '25-30k', '30k以上',
] as const;

/** 发放月数（Boss 观感预览／年包推算）；不默认填 12。 */
export const SALARY_MONTH_CHOICES = [12, 13, 14, 15, 16, 18, 24] as const;

export const SALARY_ANNUAL_PRESETS = [
  '面议', '10万以下', '10-15万', '15-20万', '20-30万', '30-50万', '50万以上',
] as const;

export const DEVELOPMENT_LANGUAGE_PRESETS = [
  'Java', 'Python', 'C++', 'C', 'Go', 'JavaScript', 'TypeScript', 'Rust', 'Kotlin', 'Swift',
  'C#', 'PHP', 'Scala', 'MATLAB', 'SQL', 'R', '其他',
] as const;

export function enumSelectOptions(values: readonly string[]): string[][] {
  return values.map((value) => [value, value]);
}

export function numberSelectOptions(values: readonly number[], suffix = '年'): string[][] {
  return values.map((value) => [String(value), `${value}${suffix}`]);
}

export function yearSelectOptions(fromYear: number, toYear: number): string[][] {
  const years: string[][] = [];
  for (let year = toYear; year >= fromYear; year -= 1) years.push([String(year), String(year)]);
  return years;
}
