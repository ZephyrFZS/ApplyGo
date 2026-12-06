import { normalizeLabel } from './normalize';

/**
 * 月薪档位：把履历写法与网页区间做唯一对齐。
 * 不做站点别名表；零命中／多命中返回 null，由调用方保持待办。
 */

export interface SalaryRange {
  min: number;
  max: number;
}

function parseAmountToken(raw: string): number | null {
  const text = normalizeLabel(raw).toLowerCase().replace(/,/g, '').replace(/\s+/g, '');
  if (!text) return null;
  const wan = text.match(/^(\d+(?:\.\d+)?)\s*万$/);
  if (wan) return Math.round(Number(wan[1]) * 10_000);
  const k = text.match(/^(\d+(?:\.\d+)?)\s*k$/);
  if (k) return Math.round(Number(k[1]) * 1_000);
  const plain = text.match(/^(\d+(?:\.\d+)?)$/);
  if (plain) return Math.round(Number(plain[1]));
  return null;
}

/** 解析「15k-20k」「15001～25000」「1000以下」「30k以上」「0」等。 */
export function parseSalaryRange(raw: string): SalaryRange | null {
  const text = normalizeLabel(raw).toLowerCase().replace(/,/g, '').replace(/\s+/g, '');
  if (!text) return null;

  const below = text.match(/^(\d+(?:\.\d+)?\s*[万k]?)以下$/);
  if (below) {
    const max = parseAmountToken(below[1]!);
    return max == null ? null : { min: 0, max };
  }
  const above = text.match(/^(\d+(?:\.\d+)?\s*[万k]?)以上$/);
  if (above) {
    const min = parseAmountToken(above[1]!);
    return min == null ? null : { min, max: Number.POSITIVE_INFINITY };
  }

  const range = text.match(
    /^(\d+(?:\.\d+)?\s*[万k]?)\s*[-~～—–到至]+\s*(\d+(?:\.\d+)?\s*[万k]?)$/,
  );
  if (range) {
    const leftRaw = range[1]!;
    const rightRaw = range[2]!;
    let min = parseAmountToken(leftRaw);
    let max = parseAmountToken(rightRaw);
    // 单位只写一侧时继承：15-25k → 双方按 k；10-15万 同理。
    const leftUnit = leftRaw.match(/[万k]/i)?.[0]?.toLowerCase();
    const rightUnit = rightRaw.match(/[万k]/i)?.[0]?.toLowerCase();
    const unit = rightUnit || leftUnit;
    if (unit && min != null && !/[万k]/i.test(leftRaw)) {
      min = unit === 'k' ? min * 1_000 : Math.round(min * 10_000);
    }
    if (unit && max != null && !/[万k]/i.test(rightRaw)) {
      max = unit === 'k' ? max * 1_000 : Math.round(max * 10_000);
    }
    if (min == null || max == null || max < min) return null;
    return { min, max };
  }

  const single = parseAmountToken(text);
  if (single == null) return null;
  return { min: single, max: single };
}

/**
 * 网页档位是否覆盖履历区间。
 * 允许千位边界差 1（履历 15000–20000 ↔ 网页 15001～25000）。
 */
export function salaryRangeCoveredBy(profile: SalaryRange, option: SalaryRange): boolean {
  const minOk = option.min <= profile.min || (option.min === profile.min + 1 && profile.min % 1000 === 0);
  const maxOk = profile.max <= option.max || (option.max !== Number.POSITIVE_INFINITY
    && profile.max === option.max + 1
    && option.max % 1000 === 0);
  return minOk && maxOk;
}

/** 履历区间与网页档重叠长度；无重叠为 0。开放上界档只计有限侧。 */
export function salaryRangeOverlap(profile: SalaryRange, option: SalaryRange): number {
  const optionMax = option.max === Number.POSITIVE_INFINITY ? Number.POSITIVE_INFINITY : option.max;
  const profileMax = profile.max === Number.POSITIVE_INFINITY ? Number.POSITIVE_INFINITY : profile.max;
  const lo = Math.max(profile.min, option.min);
  const hi = Math.min(profileMax, optionMax);
  if (!(hi >= lo)) return 0;
  if (hi === Number.POSITIVE_INFINITY) return Number.POSITIVE_INFINITY;
  return hi - lo;
}

function pointInSalaryRange(point: number, option: SalaryRange): boolean {
  if (point < option.min) return false;
  if (option.max === Number.POSITIVE_INFINITY) return true;
  return point <= option.max;
}

/**
 * 在网页选项中找唯一对齐的档位文案。
 * 优先：履历区间被唯一档完全覆盖（含千位边界差 1）。
 * 跨多个网页档位时不取中点或最大重叠，交由本人选择。
 * 单点：落入唯一档位；单点 0 不映射（意向不明）。
 * 多档打平／无法唯一 → null，保持待办（不要求用户改成预置）。
 */
export function matchSalaryOption(profileValue: string, optionLabels: string[]): string | null {
  const profile = parseSalaryRange(profileValue);
  if (!profile) return null;
  if (profile.min === 0 && profile.max === 0) return null;

  const parsed = optionLabels
    .map((label) => ({ label, range: parseSalaryRange(label) }))
    .filter((item): item is { label: string; range: SalaryRange } => item.range !== null);

  const covered = parsed.filter((item) => salaryRangeCoveredBy(profile, item.range));
  if (covered.length === 1) return covered[0]!.label;
  if (covered.length > 1) return null;

  // 单点薪资：落入唯一档位。
  if (profile.min === profile.max) {
    const singles = parsed.filter((item) => pointInSalaryRange(profile.min, item.range));
    return singles.length === 1 ? singles[0]!.label : null;
  }

  // A midpoint/overlap is a suggestion, not an equivalent salary fact.
  // It must not select a different range or bless an already-present partial range.
  return null;
}

/** 供 combobox 精确试搜的字符串候选（不含站点特判档）。 */
export function salarySearchCandidates(raw: string): string[] {
  const text = raw.trim();
  if (!text) return [];
  const range = parseSalaryRange(text);
  // 单点 0：不展开 0-0／0k，避免执行器拿无意义关键词过滤下拉空转。
  if (range && range.min === 0 && range.max === 0) return [text];
  const out: string[] = [];
  const push = (value: string) => {
    const item = value.trim();
    if (item && !out.includes(item)) out.push(item);
  };
  push(text);
  push(text.replace(/~/g, '～').replace(/-/g, '～'));
  push(text.replace(/～/g, '-').replace(/—|–/g, '-'));
  if (range && range.max !== Number.POSITIVE_INFINITY) {
    push(`${range.min}-${range.max}`);
    push(`${range.min}～${range.max}`);
    if (range.min % 1000 === 0 && range.max % 1000 === 0) {
      push(`${range.min / 1000}k-${range.max / 1000}k`);
      push(`${range.min / 1000}k～${range.max / 1000}k`);
    }
  }
  return out;
}

/** 计划阶段：明显无法唯一落档时提前失败（如资料为 0）。 */
export function salaryProjectionBlocked(raw: string): string | null {
  const range = parseSalaryRange(raw);
  if (range && range.min === 0 && range.max === 0) {
    return '履历薪资为 0，无法唯一对应网页档位，请手动选择或先改资料';
  }
  return null;
}

function trimAmountLabel(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 10) / 10);
}

/** 年包区间文案（用于期望年收入「采用推算」）。面议／无法解析／无月数 → null。 */
export function suggestAnnualFromMonthly(monthly: string | null | undefined, months: number | null | undefined): string | null {
  if (!monthly?.trim() || months == null || !Number.isFinite(months) || months < 1) return null;
  if (/^面议$/i.test(monthly.trim())) return null;
  const range = parseSalaryRange(monthly);
  if (!range || range.max === Number.POSITIVE_INFINITY) return null;
  const min = range.min * months;
  const max = range.max * months;
  if (min === max) {
    if (min >= 10_000) return `${trimAmountLabel(min / 10_000)}万`;
    return String(min);
  }
  if (min >= 10_000 && max >= 10_000) {
    return `${trimAmountLabel(min / 10_000)}-${trimAmountLabel(max / 10_000)}万`;
  }
  return `${min}-${max}`;
}

/** Boss 观感预览：月薪×月数；有推算时附带年约。 */
export function formatSalaryBossPreview(monthly: string | null | undefined, months: number | null | undefined): string | null {
  const text = monthly?.trim();
  if (!text) return null;
  if (months == null || !Number.isFinite(months) || months < 1) return text;
  const annual = suggestAnnualFromMonthly(text, months);
  const base = `${text} × ${months}月`;
  return annual ? `${base} · 年约 ${annual}` : base;
}
