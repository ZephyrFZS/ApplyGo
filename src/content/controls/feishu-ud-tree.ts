import { normalizeText } from '../../shared/normalize';
import { delay, dispatchInputEvents, isVisible, nextFrames, setNativeValue, waitFor } from '../dom-utils';
import type { ControlEntry } from '../scanner';
import { failResult, okResult, type ControlResult } from '../verify';
import { areaSearchChoices, areaValuesEqual } from './area-picker';

/** UD 2.x TreeSelect: selection lives in selectItem/tags; the input is only a filter. */
export function readFeishuUdAreaValues(element: Element): string[] {
  const root = element.closest('.ud__select');
  if (!root) return [];
  const multi = root.querySelector('.ud__select__selector-multiple') !== null;
  const nodes = root.querySelectorAll<HTMLElement>(multi
    ? '.ud__select__selector__tag'
    : '.ud__select__selector__selectItem');
  return [...nodes].filter(isVisible).map((node) => normalizeText(node.textContent ?? '')).filter(Boolean);
}

function key(input: HTMLElement, value: 'ArrowDown' | 'Escape'): void {
  const event = new KeyboardEvent('keydown', { key: value, code: value, bubbles: true, cancelable: true });
  const code = value === 'ArrowDown' ? 40 : 27;
  Object.defineProperty(event, 'keyCode', { value: code });
  Object.defineProperty(event, 'which', { value: code });
  input.dispatchEvent(event);
}

function openPopup(node: HTMLElement): boolean {
  const cls = node.className;
  if (/\b(?:ud-slide-up-leave|ud-slide-down-leave|slide-up-leave|slide-down-leave)\b/.test(cls) &&
      !/\b(?:ud-slide-up-enter|ud-slide-down-enter|slide-up-enter|slide-down-enter)\b/.test(cls)) return false;
  return !node.classList.contains('ud__select__dropdown-hidden') && isVisible(node) &&
    node.querySelector('.ud__treeSelect__overlay .ud__tree') !== null;
}

/** Resolve only an evidenced province→city same-name chain. Siblings remain ambiguous. */
function matches(popup: HTMLElement, target: string): HTMLElement[] {
  const rows = [...popup.querySelectorAll<HTMLElement>('.ud__tree__node')].filter(isVisible);
  const candidates = rows.filter((node) =>
    !node.classList.contains('ud__tree__node-disabled') && node.getAttribute('aria-disabled') !== 'true' &&
    areaValuesEqual(node.querySelector('.ud__tree__node__label')?.textContent ?? '', target));
  if (candidates.length < 2) return candidates;
  const depth = (node: HTMLElement) => node.querySelectorAll(':scope > .ud__tree__node__indent').length;
  const deepest = candidates[candidates.length - 1]!;
  // Captured UD data has country=0, province=1, city=2. Do not guess district or unrelated paths.
  if (depth(deepest) !== 2) return candidates;
  const ancestors: HTMLElement[] = [];
  for (const row of rows) {
    const level = depth(row);
    ancestors.length = level;
    if (row === deepest) {
      return candidates.slice(0, -1).every((parent) => depth(parent) === 1 && ancestors[1] === parent)
        ? [deepest] : candidates;
    }
    ancestors[level] = row;
  }
  return candidates;
}

export async function fillFeishuUdTreeArea(
  entry: ControlEntry, acceptable: string[], overwrite: boolean,
): Promise<ControlResult> {
  const root = entry.primary.closest<HTMLElement>('.ud__select');
  const input = entry.primary;
  if (!root || !(input instanceof HTMLInputElement)) {
    return failResult('UNSUPPORTED_WIDGET', '无法确认 UD 城市选择器的输入壳');
  }
  const multiple = entry.areaPickerKind === 'feishu-ud-tree-area-multi';
  const wanted = acceptable.map((value) => value.trim()).filter(Boolean)
    .filter((value, index, all) => all.findIndex((other) => areaValuesEqual(value, other)) === index);
  if (wanted.length === 0) return failResult('SOURCE_MISSING', '缺少城市资料');
  const selected = () => readFeishuUdAreaValues(input);
  const has = (target: string) => selected().some((value) => areaValuesEqual(value, target));
  const complete = () => multiple ? wanted.every(has) : wanted.some(has);
  if (complete()) return okResult('VALUE_ALREADY_EQUAL', '网页已有对应城市');
  if (!overwrite && selected().some(value => !wanted.some(target => areaValuesEqual(value, target)))) return failResult('EXISTING_VALUE', '网页已有不同城市，已保留原值');

  const document = input.ownerDocument;
  const before = new Map([...document.querySelectorAll<HTMLElement>('.ud__select__dropdown')]
    .map((node) => [node, openPopup(node)]));
  const existing = [...document.querySelectorAll<HTMLElement>('.ud__select__dropdown')].filter(openPopup);
  let bound: HTMLElement | null = root.querySelector('.ud__select__selector-open') &&
    document.querySelectorAll('.ud__select__selector-open').length === 1 && existing.length === 1 ? existing[0]! : null;
  const popup = (): HTMLElement | null => {
    if (bound?.isConnected && openPopup(bound)) return bound;
    // Prefer an explicit relationship; otherwise require this open operation to reveal one unique tree portal.
    const ids = (input.getAttribute('aria-controls') ?? input.getAttribute('aria-owns') ?? '').split(/\s+/).filter(Boolean);
    if (ids.length === 1) {
      const target = document.getElementById(ids[0]!);
      const related = target?.closest<HTMLElement>('.ud__select__dropdown');
      if (related && openPopup(related)) return bound = related;
    }
    const candidates = [...document.querySelectorAll<HTMLElement>('.ud__select__dropdown')].filter(openPopup);
    const opened = candidates.filter((node) => before.get(node) !== true);
    if (opened.length === 1) return bound = opened[0]!;
    return null;
  };
  const close = async () => {
    if (input.value) { setNativeValue(input, ''); dispatchInputEvents(input); }
    key(input, 'Escape');
    input.blur();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    await nextFrames(2);
    await delay(180);
  };
  input.focus({ preventScroll: true });
  key(input, 'ArrowDown');
  let opened = await waitFor(() => popup() !== null, 1000);
  if (!opened) {
    // One structural fallback, never click both input and selector (that can toggle the menu closed again).
    (root.querySelector<HTMLElement>('.ud__select__selector') ?? root).click();
    opened = await waitFor(() => popup() !== null, 1000);
  }
  if (!opened) { await close(); return failResult('TIMEOUT', '未确认当前控件的 UD 城市树弹层'); }

  let wrote = false;
  for (const target of wanted) {
    if (multiple && has(target)) continue;
    if (!overwrite && selected().some(value => !wanted.some(item => areaValuesEqual(value, item)))) {
      await close(); return failResult('EXISTING_VALUE', '执行期间网页出现其他城市，已停止添加');
    }
    let rows: HTMLElement[] = [];
    if (input.readOnly || input.disabled) {
      const current = popup(); rows = current ? matches(current, target) : [];
    } else {
      for (const choice of areaSearchChoices(target)) {
        setNativeValue(input, choice);
        dispatchInputEvents(input);
        await waitFor(() => { const current = popup(); return current !== null && matches(current, target).length > 0; }, 1800);
        const current = popup(); rows = current ? matches(current, target) : [];
        if (rows.length > 0) break;
      }
    }
    if (rows.length > 1) {
      await close(); return failResult('AMBIGUOUS_OPTION', '城市树中有多个同名结果，请手动选择', { code: 'option_multiple', stage: 'execute' });
    }
    if (rows.length === 0) {
      if (multiple) { await close(); return failResult('AMBIGUOUS_OPTION', '部分城市没有唯一可选结果，请检查网页已保留的选择', { code: 'option_missing', stage: 'execute' }); }
      continue;
    }
    if (multiple && has(target)) continue; // Never toggle an already selected city off.
    // The deployed UD tree handles row/label click; expand icons and checkbox wrappers have separate toggles.
    const label = rows[0]!.querySelector<HTMLElement>('.ud__tree__node__label')!;
    label.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    label.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    label.click();
    const committed = await waitFor(() => has(target), 1200);
    if (!committed) { await close(); return failResult('VALIDATION_FAILED', '点击城市后未读到正式已选项', { code: 'readback_mismatch', stage: 'verify' }); }
    wrote = true;
    if (!multiple) break;
  }
  await close();
  if (!wrote) return failResult('AMBIGUOUS_OPTION', '城市树没有对应的可选城市', { code: 'option_missing', stage: 'execute' });
  if (!complete()) return failResult('VALIDATION_FAILED', '关闭城市树后未保留全部所选城市', { code: 'readback_mismatch', stage: 'verify' });
  return okResult('FILLED_VERIFIED', '已确认城市正式回显并在关闭后保留');
}
