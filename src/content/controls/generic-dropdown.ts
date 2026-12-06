import { dropdownFeatureSchema } from '../../shared/dropdown-feature';
import { makeEnvelope } from '../../shared/protocol';
import { normalizeLabel } from '../../shared/normalize';
import { delay, dispatchInputEvents, isVisible, setNativeValue } from '../dom-utils';
import type { ControlEntry } from '../scanner';
import { failResult, okResult, readCurrentValue, revalidateTarget, type ControlResult } from '../verify';

const equal = (a: string, b: string) => normalizeLabel(a).toLowerCase() === normalizeLabel(b).toLowerCase();

export async function readDropdownFeature() {
  try {
    const reply = await Promise.race([
      chrome.runtime.sendMessage(makeEnvelope('GET_DROPDOWN_FEATURE', {})),
      delay(1000).then(() => null),
    ]);
    if (!reply?.ok) return null;
    const parsed = dropdownFeatureSchema.safeParse(reply.data);
    return parsed.success && parsed.data.enabled ? parsed.data : null;
  } catch { return null; }
}

/** No relationship and no dedicated driver: inspect the newly opened semantic list once. */
export async function tryGenericDropdown(
  entry: ControlEntry, acceptable: string[], overwrite: boolean, shouldStop: () => boolean,
): Promise<ControlResult | null> {
  const input = entry.primary;
  // Existing structural dropdown paths remain authoritative even without a component binding.
  if (input.closest('.ud__select, .atsx-select, .phoenix-select')) return null;
  if (input.getAttribute('role') !== 'combobox' || input.hasAttribute('aria-controls') ||
      input.hasAttribute('aria-owns') || entry.areaPickerKind || entry.datePickerKind) return null;
  const initial = await readDropdownFeature();
  if (shouldStop()) return failResult('USER_CANCELLED', '本轮填写已停止');
  if (!initial) return null; // Null means no enhanced interaction took place; keep the original path.
  const allowed = async () => {
    if (shouldStop() || !revalidateTarget(entry).ok) return false;
    const latest = await readDropdownFeature();
    return latest?.revision === initial.revision && !shouldStop() && revalidateTarget(entry).ok;
  };
  const cancelled = () => failResult('USER_CANCELLED', '增强操作已停止，请核对网页当前内容');
  const current = readCurrentValue(entry);
  if (acceptable.some(value => equal(value, current))) return okResult('VALUE_ALREADY_EQUAL');
  if (current.trim() && !overwrite) return failResult('EXISTING_VALUE', '网页已有不同选项，已保留原值');
  const document = input.ownerDocument;
  const activeList = (node: HTMLElement) => isVisible(node) && node.getAttribute('aria-hidden') !== 'true' &&
    !/leave|exit/.test(node.className) && node.getAttribute('role') === 'listbox';
  const before = new Set([...document.querySelectorAll<HTMLElement>('[role="listbox"]')].filter(activeList));
  let popup: HTMLElement | null = null;
  let searched = false;
  let clicked = false;
  const originalFilter = input instanceof HTMLInputElement ? input.value : '';
  const resolvePopup = () => {
    const ids = (input.getAttribute('aria-controls') ?? input.getAttribute('aria-owns') ?? '').trim().split(/\s+/).filter(Boolean);
    if (ids.length > 0) {
      const related = ids.length === 1 ? document.getElementById(ids[0]!) : null;
      return related && activeList(related) ? related : null;
    }
    const opened = [...document.querySelectorAll<HTMLElement>('[role="listbox"]')]
      .filter(node => activeList(node) && !before.has(node));
    return opened.length === 1 ? opened[0]! : null;
  };
  const wait = async (predicate: () => boolean, timeout: number) => {
    const end = Date.now() + timeout;
    do {
      if (!await allowed()) return false;
      if (predicate()) return true;
      await delay(100);
    } while (Date.now() < end);
    return false;
  };
  const options = () => popup && resolvePopup() === popup
    ? [...popup.querySelectorAll<HTMLElement>('[role="option"]')].filter(node => isVisible(node) &&
      node.getAttribute('aria-disabled') !== 'true' && !node.matches('[disabled]') &&
      !node.querySelector('[role="option"]')) : [];
  try {
    if (!await allowed()) return cancelled();
    input.focus({ preventScroll: true });
    if (!await allowed()) return cancelled();
    input.click();
    if (!await wait(() => { popup = resolvePopup(); return popup !== null; }, 2000)) {
      if (!await allowed()) return cancelled();
      return failResult('UNSUPPORTED_WIDGET', '未确认当前下拉的唯一选项弹层');
    }
    if (popup!.getAttribute('aria-multiselectable') === 'true' ||
        popup!.querySelector('[role="tree"],[role="grid"],[role="dialog"],[role="checkbox"],input[type="checkbox"]')) {
      return failResult('UNSUPPORTED_WIDGET', '这个控件需要已验证的多选或层级驱动');
    }
    let matched = options().filter(node => acceptable.some(value => equal(node.textContent ?? '', value)));
    if (matched.length === 0 && input instanceof HTMLInputElement && !input.readOnly) {
      // Single-select values are alternatives. Stop at the first alternative that has candidates.
      for (const value of acceptable.slice(0, 5)) {
        if (!await allowed()) return cancelled();
        searched = true;
        setNativeValue(input, value);
        dispatchInputEvents(input);
        // Give asynchronous filtering a turn before observing exact candidates.
        await delay(200);
        await wait(() => options().some(node => equal(node.textContent ?? '', value)), 1800);
        matched = options().filter(node => equal(node.textContent ?? '', value));
        if (matched.length) break;
      }
    }
    if (!await allowed()) return cancelled();
    if (matched.length !== 1) return failResult('AMBIGUOUS_OPTION', '没有唯一对应的下拉选项', {
      code: matched.length ? 'option_multiple' : 'option_missing', stage: 'execute',
    });
    if (popup!.getAttribute('aria-multiselectable') === 'true' || popup!.querySelector('[role="tree"],[role="grid"],[role="dialog"],[role="checkbox"],input[type="checkbox"]')) {
      return failResult('UNSUPPORTED_WIDGET', '列表类型已经变化，请手动选择');
    }
    const target = matched[0]!;
    if (!options().includes(target)) return failResult('STALE_PAGE', '选项列表已变化，请重新扫描');
    const declaredSize = Number(target.getAttribute('aria-setsize') ?? popup!.getAttribute('aria-setsize') ?? '0');
    if (declaredSize > options().length) return failResult('UNSUPPORTED_WIDGET', '列表尚未完整展示，请手动选择');
    const expected = target.textContent ?? '';
    if (!await allowed()) return cancelled();
    target.scrollIntoView({ block: 'nearest' });
    const rect = target.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    if (!hit || !target.contains(hit)) return failResult('UNSUPPORTED_WIDGET', '选项被遮挡，请手动检查');
    if (!await allowed()) return cancelled();
    if (!options().includes(target) || !target.isConnected) return failResult('STALE_PAGE', '点击前选项已变化');
    clicked = true;
    target.click();
    const confirmed = await wait(() => {
      const selected = target.getAttribute('aria-selected') === 'true';
      const closed = resolvePopup() === null;
      return equal(readCurrentValue(entry), expected) && (selected || (!searched && closed));
    }, 1200);
    if (!await allowed()) return cancelled();
    if (!confirmed) return failResult('VALIDATION_FAILED', '点击后未确认正式选中状态', { code: 'readback_mismatch', stage: 'verify' });
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    if (!await allowed()) return cancelled();
    input.blur();
    await delay(250);
    if (!await allowed()) return cancelled();
    return equal(readCurrentValue(entry), expected)
      ? okResult('FILLED_VERIFIED', '已确认关闭后保留所选值')
      : failResult('VALIDATION_FAILED', '关闭后选项未保留', { code: 'readback_mismatch', stage: 'verify' });
  } finally {
    // Never restore a stale value after a selection attempt or a stop request.
    if (await allowed()) {
      if (searched && !clicked && input instanceof HTMLInputElement) {
        setNativeValue(input, originalFilter); dispatchInputEvents(input);
      }
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      input.blur();
    }
  }
}
