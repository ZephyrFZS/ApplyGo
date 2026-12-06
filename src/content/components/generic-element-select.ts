import { elementCascader } from './element-cascader';
import { elementMulti } from './element-multi';
import { fillText } from '../controls/text';
import { failResult } from '../verify';
import { readDropdownFeature } from '../controls/generic-dropdown';
import { revalidateTarget } from '../verify';
import { elementUiComponent } from './element-ui';
import type { ComponentBinding } from './types';

/** Recognize the component generation using its own shell, never the company URL. */
export function genericElementSelect(element: HTMLElement, revision: string): ComponentBinding | null {
  if (!(element instanceof HTMLInputElement)) return null;
  const cascader = elementCascader(element, revision);
  if (cascader) return cascader;
  const dateRoot = element.closest('.el-date-editor--date');
  if (dateRoot && !element.readOnly && element.matches('input.el-input__inner')) {
    const row = element.closest('.info_box');
    const dates = [...row?.querySelectorAll<HTMLInputElement>('.el-date-editor--date input.el-input__inner') ?? []];
    const title = row?.querySelector(':scope > .subtitle')?.textContent ?? '';
    const paired = dates.length === 2 && /起止|时间范围|日期范围/.test(title);
    if (dates.length > 1 && !paired) return null;
    const binding = elementUiComponent(element);
    if (!binding) return null;
    return {
      ...binding, id: 'generic-element-ui-date-input-v1',
      ...(paired ? {label: dates.indexOf(element) === 0 ? '开始时间' : '结束时间'} : {}),
      fill: async (entry, values, overwrite, shouldStop = () => false) => {
        const gate = await readDropdownFeature();
        if (gate?.revision !== revision || shouldStop() || !revalidateTarget(entry).ok) return failResult('USER_CANCELLED', '日期增强已停止');
        const result = await binding.fill(entry, values, overwrite);
        const after = await readDropdownFeature();
        return after?.revision === revision && !shouldStop() ? result : failResult('USER_CANCELLED', '日期增强已停止，请核对网页');
      },
    };
  }
  const multiple = elementMulti(element, revision);
  if (multiple) return multiple;
  // NameSearch exposes editable free text and optional suggestions, unlike readonly selection shells.
  if (element.matches('input.inp.el-input__inner[maxlength="100"]') && !element.readOnly &&
      element.parentElement?.matches('.select') && element.parentElement.querySelectorAll('input').length === 1 &&
      !element.hasAttribute('role') && !element.hasAttribute('aria-controls') && !element.hasAttribute('aria-owns')) {
    return {
      id: 'generic-name-search-text-v1', kind: 'text',
      readValue: node => (node as HTMLInputElement).value,
      fill: async (entry, values, overwrite, shouldStop = () => false) => {
        const gate = await readDropdownFeature();
        if (gate?.revision !== revision || shouldStop() || !revalidateTarget(entry).ok) {
          return failResult('USER_CANCELLED', '增强操作已停止，请核对网页');
        }
        return fillText(entry, values[0] ?? '', overwrite);
      },
    };
  }
  if (!element.matches('input.el-input__inner[readonly]')) return null;
  const root = element.closest('.el-select');
  if (!root || element.parentElement?.parentElement !== root ||
      root.querySelector('.el-select__tags') || root.querySelectorAll('input.el-input__inner').length !== 1) return null;
  const original = elementUiComponent(element);
  if (!original) return null;
  return {
    ...original,
    id: 'generic-element-ui-single-select-v1',
    fill: async (entry, values, overwrite, shouldStop = () => false) => {
      const allowed = async () => {
        if (shouldStop() || !revalidateTarget(entry).ok) return false;
        const gate = await readDropdownFeature();
        return gate?.revision === revision && !shouldStop() && revalidateTarget(entry).ok;
      };
      const guarded = elementUiComponent(element, allowed)!;
      return guarded.fill(entry, values, overwrite);
    },
  };
}
