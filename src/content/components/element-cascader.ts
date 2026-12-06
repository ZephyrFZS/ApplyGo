import { normalizeLabel } from '../../shared/normalize';
import { delay, isVisible, setNativeValue, waitFor } from '../dom-utils';
import { readDropdownFeature } from '../controls/generic-dropdown';
import { failResult, okResult, revalidateTarget } from '../verify';
import type { ComponentBinding } from './types';

const key = (value: string) => normalizeLabel(value).toLowerCase()
  .replace(/(?:特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|自治州|地区|省|市)$/u, '');
/** Match an exact leaf or an explicitly supplied suffix path; never discard a supplied parent. */
export function cascaderPathMatches(path: string, source: string): boolean {
  const actual = path.split(/\s*[/＞>]\s*/).map(key);
  const wanted = source.split(/\s*[/＞>]\s*/).map(key);
  return wanted.every(Boolean) && actual.every(Boolean) && actual.length >= wanted.length &&
    wanted.every((value, i) => value === actual[actual.length - wanted.length + i]);
}

/** Searchable, single Element UI cascader. Popup structure must be confirmed at runtime. */
export function elementCascader(element: HTMLInputElement, revision: string): ComponentBinding | null {
  const root = element.closest<HTMLElement>('.el-cascader');
  if (!root || !element.matches('input.el-input__inner') || element.readOnly ||
      root.querySelector('.el-cascader__tags') || root.querySelectorAll('input').length !== 1) return null;
  return {
    id: 'generic-element-ui-search-cascader-v1', kind: 'combobox',
    // Search drafts contain only the leaf; only a formal breadcrumb counts as a value.
    readValue: node => node.getAttribute('aria-expanded') !== 'true' && (node as HTMLInputElement).value.includes('/') ? (node as HTMLInputElement).value : '',
    isDisabled: () => root.classList.contains('is-disabled'),
    fill: async (entry, values, _overwrite, shouldStop = () => false) => {
      const allowed = async () => {
        if (shouldStop() || !revalidateTarget(entry).ok) return false;
        const gate = await readDropdownFeature();
        return gate?.revision === revision && !shouldStop() && revalidateTarget(entry).ok;
      };
      const stopped = () => failResult('USER_CANCELLED', '级联选择已停止，请核对网页');
      if (!await allowed()) return stopped();
      const wanted = values[0]?.trim();
      if (!wanted) return failResult('SOURCE_MISSING', '缺少级联选择来源');
      // Keep even approved replacements manual until clearing a committed cascader is verified.
      const initial = element.value.trim();
      if (initial) return element.getAttribute('aria-expanded') !== 'true' && initial.includes('/') && cascaderPathMatches(initial, wanted)
        ? okResult('VALUE_ALREADY_EQUAL') : failResult('EXISTING_VALUE', '地区已有不同内容，请在网页核对');
      const document = element.ownerDocument;
      const popups = () => [...document.querySelectorAll<HTMLElement>('.el-cascader__dropdown')]
        .filter(node => isVisible(node) && !/leave|exit/.test(node.className));
      let popup: HTMLElement | null = null;
      let committed = false;
      const close = async () => {
        if (!await allowed()) return;
        element.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', keyCode: 27, bubbles: true}));
        document.body.dispatchEvent(new MouseEvent('mousedown', {bubbles: true}));
        document.body.dispatchEvent(new MouseEvent('mouseup', {bubbles: true}));
        element.blur();
        await delay(250);
      };
      try {
        element.scrollIntoView({block: 'center'});
        if (!await allowed()) return stopped();
        const before = new Set(popups());
        const alreadyOpen = element.getAttribute('aria-expanded') === 'true';
        element.focus();
        if (!alreadyOpen) element.click();
        await waitFor(() => element.getAttribute('aria-expanded') === 'true' && popups().length > 0, 1200);
        if (!await allowed()) return stopped();
        const opened = popups().filter(node => !before.has(node) || root.contains(node) || alreadyOpen && popups().length === 1);
        if (opened.length !== 1 || document.querySelectorAll('.el-cascader input[aria-expanded="true"]').length !== 1) {
          return failResult('UNSUPPORTED_WIDGET', '未确认当前级联选择的唯一弹层');
        }
        popup = opened[0]!;
        if (!popup.querySelector('.el-cascader__suggestion-list')) return failResult('UNSUPPORTED_WIDGET', '级联选择不提供已验证的搜索列表');
        if (!await allowed()) return stopped();
        setNativeValue(element, wanted.split(/\s*[/＞>]\s*/).at(-1)!);
        element.dispatchEvent(new Event('input', {bubbles: true}));
        const candidates = () => [...popup!.querySelectorAll<HTMLElement>('.el-cascader__suggestion-item')]
          .filter(node => isVisible(node) && !node.classList.contains('is-disabled') && node.getAttribute('aria-disabled') !== 'true');
        await waitFor(() => candidates().length > 0, 1800);
        await delay(200);
        if (!await allowed()) return stopped();
        const hits = candidates().filter(node => (node.textContent ?? '').includes('/') && cascaderPathMatches(node.textContent ?? '', wanted));
        if (hits.length !== 1) return failResult('AMBIGUOUS_OPTION', hits.length ? '级联搜索有多个同名结果，请手动确认路径' : '级联搜索没有精确匹配的路径', {
          code: hits.length ? 'option_multiple' : 'option_missing', stage: 'execute',
        });
        const target = hits[0]!, path = (target.textContent ?? '').trim();
        target.scrollIntoView({block: 'nearest'});
        const rect = target.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        if (!hit || !target.contains(hit) || !await allowed()) return await allowed()
          ? failResult('UNSUPPORTED_WIDGET', '级联候选被遮挡') : stopped();
        // Recheck after async gate: a delayed search response must not replace the selected path.
        if (!target.isConnected || !isVisible(target) || !popup.contains(target) ||
            (target.textContent ?? '').trim() !== path || candidates().filter(node => (node.textContent ?? '').includes('/') && cascaderPathMatches(node.textContent ?? '', wanted)).length !== 1) {
          return failResult('STALE_PAGE', '级联搜索结果已变化');
        }
        target.click();
        await waitFor(() => element.value.trim() === path && !isVisible(popup!), 1200);
        if (!await allowed()) return stopped();
        committed = element.value.trim() === path && !isVisible(popup);
        await close();
        if (!await allowed()) return stopped();
        return committed && element.value.trim() === path && !isVisible(popup)
          ? okResult('FILLED_VERIFIED', '级联路径在关闭及失焦后保留')
          : failResult('VALIDATION_FAILED', '级联选择没有保留正式路径', {code:'readback_mismatch', stage:'verify'});
      } finally {
        if (!committed) await close();
      }
    },
  };
}
