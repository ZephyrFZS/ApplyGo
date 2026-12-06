/**
 * 飞书校招 Formily / Universe Design 起止年月。
 *
 * 实站不一定带 `ud__picker-range` / `ud__picker-rangeInput` 类名；常见是
 * `.ud__picker` + 两个 `.ud__picker-input`（外包 `inputWrapper`）+ 中间分隔。
 * 若只认 range 类名，透明 input 会被扫描跳过，只剩「起止时间*」孤儿 → UNSUPPORTED_WIDGET。
 *
 * 小鹏等校招页还出现：表单项标签是「起止时间」，控件区两个并排 input + 中间「-」，
 * 外层甚至没有 `.ud__picker`。此时两个 input 都会被标成「起止时间*」且
 * datePickerKind=null → UNSUPPORTED_WIDGET；必须按表单项+双 input 认成区间。
 */

import { normalizeLabel } from '../../shared/normalize';
import { FORM_ITEM_LABEL_SELECTOR, formItemRootOf } from '../form-item';

const RANGE_ROOT_SELECTOR =
  '.throne-biz-date-range-picker-wrapper, .ud__picker-rangeInput, .ud__picker-range, .ud__picker--range, .ud__picker';

const RANGE_SEPARATOR_SELECTOR =
  '.throne-biz-date-range-picker-rangeInput-seperator, .throne-biz-date-range-picker-seperator, .ud__picker-rangeInput-seperator, .ud__picker-seperator, .ud__picker__footer__range, .ud__picker-separator';

const PERIOD_FIELD_LABEL = /^(起止时间|起止日期|起止|任职时间|在职时间)$/;

export function feishuUdRangeInputs(root: Element): HTMLInputElement[] {
  const throne = root.matches?.('.throne-biz-date-range-picker-wrapper')
    ? root
    : root.querySelector('.throne-biz-date-range-picker-wrapper');
  if (throne) {
    const throneInputs = [...throne.querySelectorAll<HTMLInputElement>(
      '.throne-biz-date-range-picker-input input, input.ud__native-input',
    )].filter((input) => input.type !== 'hidden' && input.type !== 'password');
    if (throneInputs.length >= 2) return throneInputs.slice(0, 2);
  }
  const preferred = [...root.querySelectorAll<HTMLInputElement>('input.ud__picker-input')]
    .filter((input) => input.type !== 'hidden' && input.type !== 'password');
  if (preferred.length >= 2) return preferred.slice(0, 2);
  const fallback = [...root.querySelectorAll<HTMLInputElement>('input')]
    .filter((input) => input.type !== 'hidden' && input.type !== 'password')
    // 同表单项里的搜索下拉透明框不要算进区间两端。
    .filter((input) => !input.closest('.atsx-select, .ud__select'));
  return fallback.length >= 2 ? fallback.slice(0, 2) : fallback;
}

function periodLabeledFormItem(element: Element): Element | null {
  const item = formItemRootOf(element);
  if (!item) return null;
  const label = normalizeLabel(
    item.querySelector(FORM_ITEM_LABEL_SELECTOR)?.textContent ?? '',
  );
  if (!PERIOD_FIELD_LABEL.test(label)) return null;
  if (feishuUdRangeInputs(item).length < 2) return null;
  return item;
}

/** 若 element 属于 UD 双端年月区间，返回区间根；否则 null。 */
export function findFeishuUdRangeRoot(element: Element): Element | null {
  // 小鹏校招：throne-biz-date-range-picker-wrapper（无 .ud__picker）。
  const throne = element.closest('.throne-biz-date-range-picker-wrapper');
  if (throne && feishuUdRangeInputs(throne).length >= 2) return throne;

  const explicit = element.closest('.ud__picker-rangeInput, .ud__picker-range, .ud__picker--range');
  if (explicit) return explicit.closest('.ud__picker') ?? explicit;

  const picker = element.closest('.ud__picker');
  if (picker) {
    // 单月／单日选择器也是 .ud__picker，必须用「双 input 或区间分隔」区分。
    if (picker.querySelector(RANGE_SEPARATOR_SELECTOR)) return picker;
    if (feishuUdRangeInputs(picker).length >= 2) return picker;
  }

  // 无 .ud__picker 时：起止表单项内双 input（实站小鹏／校招常见）。
  return periodLabeledFormItem(element);
}

export function isFeishuUdRangeMonthElement(element: Element): boolean {
  return findFeishuUdRangeRoot(element) !== null;
}

export { RANGE_ROOT_SELECTOR, PERIOD_FIELD_LABEL };
