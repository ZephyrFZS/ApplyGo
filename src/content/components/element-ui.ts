import { actionIsActive } from '../action-wait';
import { normalizeLabel } from '../../shared/normalize';
import { delay, isVisible, nextFrames, waitFor } from '../dom-utils';
import { fillDateInput } from '../controls/date';
import { failResult, okResult, readCurrentValue, verifyWrite } from '../verify';
import type { ComponentBinding } from './types';

/** Opt-in by a verified adapter. Structure/events checked against the site's shipped Element UI. */
export function elementUiComponent(element: HTMLElement, isAllowed?: () => Promise<boolean>): ComponentBinding | null {
  if (!(element instanceof HTMLInputElement) || !element.classList.contains('el-input__inner')) return null;
  const date = element.closest('.el-date-editor--date');
  if (date && !element.readOnly) return {
    id: 'element-ui-date-input', kind: 'date-picker', datePrecision: 'day',
    readValue: node => (node as HTMLInputElement).value,
    isDisabled: node => Boolean(node.closest('.is-disabled')),
    fill: async (entry, values, overwrite) => {
      const value = values[0] ?? '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return failResult('PRECISION_MISMATCH', '此日期控件要求完整年月日');
      const result = await fillDateInput(entry, value, overwrite);
      element.blur(); await nextFrames(2);
      return result.ok ? verifyWrite(entry, { expected: value, compare: 'value' }) : result;
    },
  };
  const root = element.closest<HTMLElement>('.el-select');
  // Multiple selections need an all-items contract; never silently select a single item.
  if (!root || root.querySelector('.el-select__tags')) return null;
  return {
    id: 'element-ui-single-select', kind: 'combobox', readOnlyShell: true,
    readValue: node => (node as HTMLInputElement).value,
    isDisabled: () => root.classList.contains('is-disabled'),
    fill: async (entry, values, overwrite) => {
      const cancelled = () => failResult('USER_CANCELLED', '增强操作已停止，请核对网页');
      if (isAllowed && !await isAllowed()) return cancelled();
      const wanted = new Set(values.map(value => normalizeLabel(value).toLowerCase()).filter(Boolean));
      const current = readCurrentValue(entry);
      if (wanted.has(normalizeLabel(current).toLowerCase())) return okResult('VALUE_ALREADY_EQUAL');
      if (current.trim() && !overwrite) return failResult('EXISTING_VALUE', '网页已有不同选项，已保留');
      const document = element.ownerDocument;
      const visible = () => [...document.querySelectorAll<HTMLElement>('.el-select-dropdown')]
        .filter(node => isVisible(node) && node.getAttribute('aria-hidden') !== 'true' && !/leave|exit/.test(node.className));
      const previous = new Set(visible());
      // Only the unique popup revealed by this control's click is eligible, never a pre-existing popup.
      if (isAllowed && !await isAllowed()) return cancelled();
      element.click();
      await waitFor(() => visible().some(popup => !previous.has(popup)), 1200);
      if (isAllowed && !await isAllowed()) return cancelled();
      const opened = visible().filter(popup => !previous.has(popup));
      if (opened.length !== 1) return failResult('UNSUPPORTED_WIDGET', '未能唯一确认此下拉展开的选项，请关闭已有菜单后重试');
      const popup = opened[0]!;
      try {
        if (popup.classList.contains('is-multiple')) return failResult('UNSUPPORTED_WIDGET', '此弹层为多选，请手动处理');
        const options = [...popup.querySelectorAll<HTMLElement>('.el-select-dropdown__item')]
          .filter(option => isVisible(option) && !option.classList.contains('is-disabled') && option.getAttribute('aria-disabled') !== 'true');
        const hits = options.filter(option => wanted.has(normalizeLabel(option.textContent ?? '').toLowerCase()));
        if (hits.length !== 1) return failResult('AMBIGUOUS_OPTION', '此下拉没有唯一的精确选项');
        if (isAllowed && !await isAllowed()) return cancelled();
        if (!hits[0]!.isConnected || !isVisible(hits[0]!) || !popup.contains(hits[0]!)) return failResult('STALE_PAGE', '选项已变化');
        hits[0]!.click(); await nextFrames(2);
        // Require the option's selected state as well as the visible value.
        if (!hits[0]!.classList.contains('selected')) return failResult('VALIDATION_FAILED', '网站未确认选中状态');
        if (isAllowed) {
          if (!await isAllowed()) return cancelled();
          if (isVisible(popup)) element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
          if (!await isAllowed()) return cancelled();
          element.blur(); await delay(250);
          if (!await isAllowed()) return cancelled();
        }
        return verifyWrite(entry, { expected: (hits[0]!.textContent ?? '').trim(), compare: 'text' });
      } finally {
        if (actionIsActive() && (!isAllowed || await isAllowed()) && isVisible(popup)) root.click();
      }
    },
  };
}
