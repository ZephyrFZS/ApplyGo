/** 表单项根：只用白名单结构名做诊断指纹，不导出页面随意 class 串。 */

export const FORM_ITEM_ROOT_SELECTOR =
  '.form-item, .atsx-form-item, .ud-formily-item, .am-list-item';

export type FormItemRootKind =
  | 'ud-formily-item'
  | 'atsx-form-item'
  | 'form-item'
  | 'am-list-item'
  | 'none';

const ROOT_ORDER: Array<{ kind: FormItemRootKind; selector: string }> = [
  { kind: 'ud-formily-item', selector: '.ud-formily-item' },
  { kind: 'atsx-form-item', selector: '.atsx-form-item' },
  { kind: 'form-item', selector: '.form-item' },
  { kind: 'am-list-item', selector: '.am-list-item' },
];

/** 控件所属表单项根；优先 Formily，再 atsx / Phoenix / Ant Mobile。 */
export function formItemRootOf(element: Element): Element | null {
  return element.closest(FORM_ITEM_ROOT_SELECTOR);
}

/** 诊断用稳定枚举，不含哈希类名或业务文案。 */
export function formItemRootKindOf(element: Element): FormItemRootKind {
  for (const entry of ROOT_ORDER) {
    if (element.closest(entry.selector)) return entry.kind;
  }
  return 'none';
}

export const FORM_ITEM_CONTROL_SHELL_SELECTOR =
  'input, textarea, select, [role="combobox"], .atsx-select, .ud__select, .atsx-date-picker, .ud__picker, .atsx-input, .ud__input, .atsx-input-affix-wrapper, [contenteditable="true"]';

export const FORM_ITEM_LABEL_SELECTOR =
  '.atsx-form-item-label, .ud-formily-item-label, .form-item__text, .am-list-content';
