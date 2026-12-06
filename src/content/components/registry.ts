import { elementDropdownButton } from './element-dropdown-button';
import { nativeMultipleDriver } from './native-multiple';
import { genericElementSelect } from './generic-element-select';
import {fillFeishuUdTreeArea, readFeishuUdAreaValues} from '../controls/feishu-ud-tree';
import { fillAreaPicker, fillBeisenMultiAreaPicker, fillFeishuAreaPicker, readBeisenMultiAreaValue } from '../controls/area-picker';
import { fillDatePicker } from '../controls/date-picker';
import { isOwnElement, isVisible } from '../dom-utils';
import { antMobileDriver } from './ant-mobile';
import type { ComponentBinding, ComponentDriver, ComponentHints } from './types';

const DRIVERS: ComponentDriver[] = [nativeMultipleDriver, antMobileDriver];

export function discoverComponentControls(root: ParentNode): HTMLElement[] {
  return [...new Set(DRIVERS.flatMap((driver) => driver.discover?.(root) ?? []))]
    .filter((element) => !isOwnElement(element) && isVisible(element));
}

/** 站点声明的已验证变体优先；通用组件识别不依赖当前站点适配器。 */
export function resolveComponent(
  element: HTMLElement,
  label: string,
  hints: ComponentHints = {},
): ComponentBinding | null {
  if (hints.datePickerKind) {
    return {
      id: hints.datePickerKind,
      kind: 'date-picker',
      datePrecision: hints.datePickerKind === 'beisen-phoenix-day' || hints.datePickerKind === 'moka-day' ? 'day'
        : hints.datePickerKind === 'feishu-year' ? 'year'
        : 'month',
      fill: (entry, values, overwrite) => fillDatePicker(entry, values[0] ?? '', overwrite),
    };
  }
  if (hints.areaPickerKind) {
    if (hints.areaPickerKind === 'feishu-ud-tree-area' || hints.areaPickerKind === 'feishu-ud-tree-area-multi') {
      return {id:hints.areaPickerKind,kind:'combobox',readOnlyShell:true,
        readValue:(element)=>readFeishuUdAreaValues(element).join('、'),fill:fillFeishuUdTreeArea};
    }
    const multi = hints.areaPickerKind === 'beisen-phoenix-area-multi';
    return {
      id: hints.areaPickerKind,
      kind: 'combobox',
      ...(multi ? { readValue: readBeisenMultiAreaValue, isDisabled: (element: HTMLElement) => Boolean(element.closest('.phoenix-select--disabled')) } : {}),
      fill: hints.areaPickerKind === 'beisen-phoenix-area'
        ? fillAreaPicker
        : multi
          ? fillBeisenMultiAreaPicker
          : fillFeishuAreaPicker,
    };
  }
  if (hints.genericDropdownRevision) {
    const button = elementDropdownButton(element, hints.genericDropdownRevision);
    if (button) return button;
    const elementSelect = genericElementSelect(element, hints.genericDropdownRevision);
    if (elementSelect) return elementSelect;
  }
  const matches = DRIVERS.flatMap((driver) => {
    const match = driver.resolve(element, label);
    return match ? [match] : [];
  });
  // 多个组件同时声称拥有同一控件时，不选择其中一个碰运气。
  return matches.length === 1 ? matches[0]! : null;
}
