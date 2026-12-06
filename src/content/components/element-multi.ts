import { normalizeLabel } from '../../shared/normalize';
import { readDropdownFeature } from '../controls/generic-dropdown';
import { delay, isVisible, waitFor } from '../dom-utils';
import { failResult, okResult, revalidateTarget } from '../verify';
import type { ComponentBinding } from './types';

const equal = (a: string, b: string) => normalizeLabel(a).toLowerCase() === normalizeLabel(b).toLowerCase();
export function readElementTags(element: HTMLElement): string[] {
  const root = element.closest('.el-select');
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>('.el-select__tags-text')]
    .filter(isVisible).map(node => (node.textContent ?? '').trim()).filter(Boolean);
}
export function elementMulti(element: HTMLInputElement, revision: string): ComponentBinding | null {
  const root = element.closest<HTMLElement>('.el-select');
  if (!root?.querySelector('.el-select__tags') || !element.matches('input.el-input__inner[readonly]')) return null;
  return {
    id: 'generic-element-ui-multi-select-v1', kind: 'combobox', readOnlyShell: true,
    readValue: node => readElementTags(node).join('、'), readValues: readElementTags,
    isDisabled: () => root.classList.contains('is-disabled'),
    fill: async (entry, values, _overwrite, shouldStop = () => false) => {
      const allowed = async () => {
        if (shouldStop() || !revalidateTarget(entry).ok) return false;
        const gate = await readDropdownFeature();
        return gate?.revision === revision && !shouldStop() && revalidateTarget(entry).ok;
      };
      const stopped = () => failResult('USER_CANCELLED', '多选增强已停止，请核对已选内容');
      if (!await allowed()) return stopped();
      const wanted = values.map(value => value.trim()).filter(Boolean)
        .filter((value, index, all) => all.findIndex(other => equal(other, value)) === index);
      if (!wanted.length) return failResult('SOURCE_MISSING', '缺少多选列表');
      const selected = () => readElementTags(element);
      const has = (value: string) => selected().some(item => equal(item, value));
      // Existing unrelated choices require manual adjustment, even when a general overwrite was approved.
      if (selected().some(value => !wanted.some(item => equal(item, value)))) {
        return failResult('EXISTING_VALUE', '多选已有不同内容，请先预览并在网页调整');
      }
      const verified = selected().filter(value => wanted.some(item => equal(item, value)));
      if (wanted.every(has)) return okResult('VALUE_ALREADY_EQUAL');
      const document = element.ownerDocument;
      const popups = () => [...document.querySelectorAll<HTMLElement>('.el-select-dropdown')]
        .filter(node => isVisible(node) && node.getAttribute('aria-hidden') !== 'true' && !/leave|exit/.test(node.className));
      let popup: HTMLElement | null = null;
      let missing = false, ambiguous = false;
      const open = async () => {
        if (popup?.isConnected && popups().includes(popup)) return true;
        if (!await allowed()) return false;
        element.scrollIntoView({block: 'center'});
        if (!await allowed()) return false;
        const before = new Set(popups());
        element.click();
        await waitFor(() => popups().some(node => !before.has(node)), 1200);
        const opened = popups().filter(node => !before.has(node));
        if (opened.length !== 1 || !opened[0]!.classList.contains('is-multiple')) return false;
        popup = opened[0]!; return true;
      };
      const close = async () => {
        if (popup && popups().includes(popup) && await allowed()) root.click();
        if (await allowed()) element.blur();
        await delay(250);
      };
      try {
        for (const value of wanted) {
          if (!await allowed()) return stopped();
          if (selected().some(item => !wanted.some(wantedValue => equal(item, wantedValue)))) return failResult('EXISTING_VALUE', '多选内容在执行期间发生变化');
          if (verified.some(item => !has(item))) return failResult('VALIDATION_FAILED', '网页撤销了已选项', {code:'readback_mismatch',stage:'verify'});
          if (has(value)) continue;
          if (!await open()) return await allowed() ? failResult('UNSUPPORTED_WIDGET', '未确认当前多选的唯一弹层') : stopped();
          if (!await allowed()) return stopped();
          const options = [...popup!.querySelectorAll<HTMLElement>('.el-select-dropdown__item')]
            .filter(node => isVisible(node) && !node.classList.contains('is-disabled') && node.getAttribute('aria-disabled') !== 'true');
          const hits = options.filter(node => equal(node.textContent ?? '', value));
          if (hits.length > 1) { ambiguous = true; continue; }
          if (!hits.length) { missing = true; continue; }
          const target = hits[0]!;
          const declaredSize = Number(target.getAttribute('aria-setsize') ?? '0');
          if (declaredSize > options.length) return failResult('UNSUPPORTED_WIDGET', '多选列表未完整展示');
          target.scrollIntoView({block:'nearest'});
          const rect = target.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          if (!hit || !target.contains(hit)) return failResult('UNSUPPORTED_WIDGET', '多选候选被遮挡或不在可见范围');
          if (!await allowed()) return stopped();
          if (!target.isConnected || !popup!.contains(target) || !isVisible(target)) return failResult('STALE_PAGE', '选项已变化');
          target.click();
          await waitFor(() => has(value) && target.classList.contains('selected'), 1000);
          if (!await allowed()) return stopped();
          if (!has(value) || !target.classList.contains('selected')) return failResult('VALIDATION_FAILED', '选择后没有正式多选标签', {code:'readback_mismatch',stage:'verify'});
          verified.push(value);
        }
        await close();
        if (!await allowed()) return stopped();
        if (popup && popups().includes(popup)) return failResult('VALIDATION_FAILED', '未确认多选弹层已关闭');
        if (verified.some(item => !has(item))) return failResult('VALIDATION_FAILED', '关闭后已选项未保留', {code:'readback_mismatch',stage:'verify'});
        if (wanted.every(has)) return okResult('FILLED_VERIFIED', '全部目标多选项已在关闭后保留');
        if (missing || ambiguous) return failResult('AMBIGUOUS_OPTION', `已保留${wanted.filter(has).length}/${wanted.length}项，其余请手动选择`, {
          code: ambiguous ? 'option_multiple' : 'option_missing', stage:'execute',
        });
        return failResult('VALIDATION_FAILED', '关闭后部分选择未保留', {code:'readback_mismatch',stage:'verify'});
      } finally { await close(); }
    },
  };
}
