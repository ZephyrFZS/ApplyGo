import type { EndDate, PartialDate } from './types';

/** 结构化日期投影。绝不做时区转换，也绝不补齐缺失的月或日。 */

export type DatePrecision = 'year' | 'month' | 'day';

export function isPresent(value: EndDate | null): value is { present: true } {
  return value !== null && typeof value === 'object' && 'present' in value;
}

export function asPartialDate(value: EndDate | null): PartialDate | null {
  if (value === null || isPresent(value)) return null;
  return value;
}

export function precisionOf(date: PartialDate): DatePrecision {
  if (date.day !== undefined) return 'day';
  if (date.month !== undefined) return 'month';
  return 'year';
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 只有精度足够时才返回 yyyy-mm-dd；精度不足返回 null，由调用方报告 PRECISION_MISMATCH。 */
export function toDateInputValue(date: PartialDate): string | null {
  if (date.month === undefined || date.day === undefined) return null;
  return `${date.year}-${pad2(date.month)}-${pad2(date.day)}`;
}

/** month 控件需要 yyyy-mm；只有年份时精度不足。 */
export function toMonthInputValue(date: PartialDate): string | null {
  if (date.month === undefined) return null;
  return `${date.year}-${pad2(date.month)}`;
}

/** 从 `<input type="date">` 的 yyyy-mm-dd 解析；非法值返回 null，不补造。 */
export function fromDateInputValue(text: string): PartialDate | null {
  const match = text.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/** 从 `<input type="month">` 的 yyyy-mm 解析；非法值返回 null，不补造日。 */
export function fromMonthInputValue(text: string): PartialDate | null {
  const match = text.trim().match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

export function toYearValue(date: PartialDate): string {
  return String(date.year);
}

export function toMonthNumberValue(date: PartialDate): string | null {
  if (date.month === undefined) return null;
  return String(date.month);
}

/** 中文显示用；仅按已有精度渲染。 */
export function formatPartialDate(date: PartialDate): string {
  if (date.day !== undefined && date.month !== undefined) return `${date.year} 年 ${date.month} 月 ${date.day} 日`;
  if (date.month !== undefined) return `${date.year} 年 ${date.month} 月`;
  return `${date.year} 年`;
}

export function formatEndDate(value: EndDate | null): string {
  if (value === null) return '未填写';
  if (isPresent(value)) return '至今';
  return formatPartialDate(value);
}

/** 供文本控件使用的常见写法，按精度生成，不虚构缺失部分。 */
export function toTextValue(date: PartialDate, style: 'dash' | 'chinese' | 'slash' = 'dash'): string {
  const parts: string[] = [String(date.year)];
  if (date.month !== undefined) parts.push(pad2(date.month));
  if (date.day !== undefined) parts.push(pad2(date.day));
  if (style === 'chinese') return formatPartialDate(date);
  return parts.join(style === 'slash' ? '/' : '-');
}

/** Bounds are used for reasoning only, never written back as invented month/day. */
export function dateBounds(date:PartialDate):{min:number;max:number}{
 const min=Date.UTC(date.year,(date.month??1)-1,date.day??1);
 const max=date.day!==undefined?min:date.month!==undefined?Date.UTC(date.year,date.month,0):Date.UTC(date.year,11,31);
 return {min,max};
}
export function compareDates(a:PartialDate,b:PartialDate):number{return a.year-b.year||(a.month??0)-(b.month??0)||(a.day??0)-(b.day??0);}
export function dateRangeStatus(start:PartialDate|null,end:EndDate|null):'valid'|'invalid'|'uncertain'{
 if(!start||!end||isPresent(end))return 'valid';
 const aa=dateBounds(start),bb=dateBounds(end);
 if(aa.min>bb.max)return 'invalid';
 if(aa.max<=bb.min||start.year===end.year&&start.month===end.month&&start.day===end.day)return 'valid';
 return 'uncertain';
}
export function rangeIsValid(start:PartialDate|null,end:EndDate|null):boolean{return dateRangeStatus(start,end)!=='invalid';}

/** UTC ISO 存储值按指定时区显示。不用于履历中的结构化日期。 */
export function formatTimestamp(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/** Compare a rendered date at the control's observed precision; an age suffix is never a day. */
export function dateDisplayMatches(current: string, expected: string, precision: 'month' | 'day'): boolean {
  const wanted = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(expected);
  const actual = /^(\d{4})\s*[-/.年]\s*(\d{1,2})(?:\s*[-/.月]\s*(\d{1,2})日?)?月?(?:\s*\((?:\d+\s*岁|age)\))?$/.exec(current.normalize('NFKC').trim());
  return Boolean(actual && wanted && actual[1] === wanted[1] && Number(actual[2]) === Number(wanted[2]) &&
    Number(actual[2]) >= 1 && Number(actual[2]) <= 12 &&
    (precision === 'month' || (wanted[3] !== undefined && actual[3] !== undefined &&
      Number(actual[3]) === Number(wanted[3]) && Number(actual[3]) >= 1 && Number(actual[3]) <= 31)));
}
