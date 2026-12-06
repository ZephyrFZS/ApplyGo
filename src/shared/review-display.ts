import { formatPartialDate } from './dates';
import { getCatalogField, readFieldValue, type CatalogValue } from './field-catalog';
import { matchSalaryOption } from './salary-bands';
import { isOpenTodo } from './run-feedback';
import type { FieldRef, FieldResult, ProfileData, ProfileFile } from './types';

/** 结果页展示用：把履历取值收成一行可读文案。 */
export function formatCatalogValueDisplay(value: CatalogValue): string | null {
  switch (value.kind) {
    case 'missing':
      return null;
    case 'text':
    case 'longText':
    case 'enum':
      return value.value.trim() || null;
    case 'number':
      return String(value.value);
    case 'boolean':
      return value.value ? '是' : '否';
    case 'stringList':
      return value.value.filter((item) => item.trim()).join('、') || null;
    case 'date':
      return formatPartialDate(value.value);
    case 'endDate':
      return 'present' in value.value && value.value.present
        ? '至今'
        : formatPartialDate(value.value as { year: number; month?: number; day?: number });
    default:
      return null;
  }
}

/** 展示层只需标签与选项；快照里 options 可能是数组或数量。 */
export type ReviewDisplayDescriptor = {
  fieldId?: string;
  label?: string;
  options?: Array<{ label: string; value?: string }> | number;
};

export function isReviewSensitiveSource(source: FieldRef): boolean {
  if (source.section === 'customFields') return false;
  return Boolean(getCatalogField(source.section, source.field)?.sensitiveAutofill);
}

function maskSensitive(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= 4) return '••••';
  return `${trimmed.slice(0, 2)}…${trimmed.slice(-2)}`;
}

/** 有选项的月薪控件：尽量显示将命中的网页档，否则退回履历原文。 */
export function proposedFillDisplay(input: {
  data: ProfileData;
  source: FieldRef;
  descriptor?: ReviewDisplayDescriptor | null;
}): { text: string; masked: boolean } | null {
  const value = readFieldValue(input.data, input.source);
  const raw = formatCatalogValueDisplay(value);
  if (!raw) return null;
  const masked = isReviewSensitiveSource(input.source);
  if (masked) return { text: maskSensitive(raw), masked: true };

  const rawOptions = input.descriptor?.options;
  const options = Array.isArray(rawOptions) ? rawOptions.map((option) => option.label).filter(Boolean) : [];
  if (options.length > 0 && /月薪|薪资|年薪|salary/i.test(input.descriptor?.label ?? '')) {
    const hit = matchSalaryOption(raw, options);
    if (hit) return { text: hit, masked: false };
    return { text: `${raw}（网页无完整对应档位，需本人选择）`, masked: false };
  }
  return { text: raw, masked: false };
}

export type ConfirmableTodo = FieldResult & { source: FieldRef };

/** 结果页可进「一键确认并填写」的项：待办 + 需确认 + 已有源。 */
export function confirmableTodoFields(fields: FieldResult[]): ConfirmableTodo[] {
  return fields.filter((field): field is ConfirmableTodo => (
    isOpenTodo(field)
    && field.authorizationReason === 'CONFIRMATION_REQUIRED'
    && field.source !== null
  ));
}

export function batchConfirmSummaryLine(
  fields: ConfirmableTodo[],
  profile: ProfileFile | null,
  descriptors: ReviewDisplayDescriptor[] = [],
): string {
  if (!profile || fields.length === 0) return `${fields.length} 项需确认后写入`;
  const parts = fields.slice(0, 4).map((field) => {
    const display = proposedFillDisplay({
      data: profile.data,
      source: field.source,
      descriptor: descriptors.find((item) => item.fieldId === field.fieldId),
    });
    return display ? `${field.label} ${display.text}` : field.label;
  });
  const more = fields.length > 4 ? `等 ${fields.length} 项` : '';
  return more ? `将确认写入：${parts.join('、')}，${more}` : `将确认写入：${parts.join('、')}`;
}
