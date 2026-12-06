import type { FieldRef, FillOutcome, ProfileFile } from './types';

/** 去掉空白与括号附注，便于匹配北森意向标签。 */
export function normalizeIntentLabel(label: string): string {
  return label.replace(/\s+/g, '').replace(/[（(][^）)]*[）)]/g, '');
}

/**
 * 意向区「职业／期望行业」等分类树槽：≠ 履历职位／意向岗位原文，产品不自动绑。
 * 结果页应引导网页选择，而不是假装能映射履历字段。
 */
export function isIntentTaxonomyLabel(label: string): boolean {
  return /^(?:现从事职业|期望从事职业|期望从事行业|现职业|期望职业)$/.test(normalizeIntentLabel(label));
}

export function isExpectedIndustryLabel(label: string): boolean {
  return /^(?:期望从事行业|期望行业)$/.test(normalizeIntentLabel(label));
}

export function isCurrentIndustryLabel(label: string): boolean {
  return /^(?:现从事行业|目前从事行业|现行业)$/.test(normalizeIntentLabel(label));
}

export function intentTaxonomyTodoReason(): string {
  return '这项是网站分类选项，无法从履历职位名自动对应。请到网页选择；选完后可标记「我已在网页完成」。';
}

export function intentTaxonomyLocateLabel(): string {
  return '去网页选择此项';
}

type IndustrySibling = {
  label: string;
  source: FieldRef | null;
  outcome: FillOutcome;
};

/**
 * 「期望从事行业」可确认采用的现行业来源：
 * 1) 本轮「现从事行业」已绑到工作经历 industry；
 * 2) 否则履历恰好一条带行业的工作经历。
 * 不静默写入；调用方必须走确认预览。
 */
export function findAdoptIndustrySource(
  fields: IndustrySibling[],
  profile: ProfileFile | null,
): FieldRef | null {
  const usable = new Set<FillOutcome>(['filled', 'unchanged', 'ready', 'pending']);
  const sibling = fields.find(
    (field) =>
      isCurrentIndustryLabel(field.label)
      && field.source?.section === 'workExperiences'
      && field.source.field === 'industry'
      && usable.has(field.outcome),
  );
  if (sibling?.source) return sibling.source;

  if (!profile) return null;
  const withIndustry = (profile.data.workExperiences ?? []).filter(
    (record) => typeof record.industry === 'string' && record.industry.trim().length > 0,
  );
  if (withIndustry.length !== 1) return null;
  return { section: 'workExperiences', recordId: withIndustry[0]!.id, field: 'industry' };
}
