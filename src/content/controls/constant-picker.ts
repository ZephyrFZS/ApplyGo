import { normalizeLabel } from '../../shared/normalize';
import { industryLabelMatchesCandidate } from '../../shared/profile-enums';
import { delay, dispatchInputEvents, isVisible, nextFrames, setNativeValue, waitFor } from '../dom-utils';
import type { ControlEntry } from '../scanner';
import { failResult, okResult, readCurrentValue, type ControlResult } from '../verify';

/**
 * 北森 Phoenix 常量单选弹层（行业等）：
 * `.constant-main-selector-container` + 搜索 + radio（已选 0/1）+ 取消／确定。
 * 2026-12-02 实站「现从事行业」：搜「互联网」唯一「互联网/电子商务」。
 */

const OPEN_TIMEOUT_MS = 2_000;
const SEARCH_TIMEOUT_MS = 2_500;
const COMMIT_TIMEOUT_MS = 1_000;

function visibleConstantPicker(document: Document): HTMLElement | null {
  const matches = [...document.querySelectorAll<HTMLElement>('.common-unmodeled-layer .constant-main-selector-container')]
    .filter(isVisible);
  return matches.length === 1 ? matches[0]! : null;
}

function exactLeaf(root: Element, selector: string, label: string): HTMLElement[] {
  const wanted = normalizeLabel(label).toLowerCase();
  return [...root.querySelectorAll<HTMLElement>(selector)]
    .filter(isVisible)
    .filter((node) => normalizeLabel(node.textContent ?? '').toLowerCase() === wanted);
}

async function cancel(picker: HTMLElement): Promise<void> {
  const buttons = exactLeaf(picker, '.phoenix-button__content', '取消');
  if (buttons.length === 1) buttons[0]!.click();
  else picker.ownerDocument.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await nextFrames(1);
}

function itemLabel(item: HTMLElement): string {
  return normalizeLabel(item.querySelector('.item-text-label')?.textContent ?? '');
}

function matchingConstantItems(picker: HTMLElement, candidate: string): HTMLElement[] {
  const items = [...picker.querySelectorAll<HTMLElement>('.list-item-container')].filter(isVisible);
  const strict = items.filter((item) => industryLabelMatchesCandidate(itemLabel(item), candidate));
  return strict;
}

function clickRadioIcon(item: HTMLElement): void {
  const icon = [...item.querySelectorAll<HTMLElement>('.icon-container')].find(isVisible);
  if (!icon) throw new Error('missing-constant-icon');
  const target = icon.querySelector<Element>('[class*="RadioUnchecked"], [class*="RadioChecked"], svg') ?? icon;
  if (target instanceof HTMLElement) target.click();
  else target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

function selectedConstantLabels(picker: HTMLElement): string[] {
  // 右侧已选区文案不稳定；用「已选1/1」附近的项或勾选态行。
  const checked = [...picker.querySelectorAll<HTMLElement>('.list-item-container')]
    .filter(isVisible)
    .filter((item) => item.querySelector('[class*="RadioChecked"]'));
  if (checked.length > 0) return checked.map(itemLabel).filter(Boolean);
  const capacity = normalizeLabel(picker.textContent ?? '');
  if (!/已选\s*1\s*\/\s*1/.test(capacity)) return [];
  return [...picker.querySelectorAll<HTMLElement>('.item-text-label')]
    .filter(isVisible)
    .map((node) => normalizeLabel(node.textContent ?? ''))
    .filter(Boolean)
    .slice(0, 1);
}

export async function fillBeisenConstantPicker(
  entry: ControlEntry,
  acceptable: string[],
  overwrite: boolean,
): Promise<ControlResult> {
  const input = entry.primary as HTMLInputElement;
  const current = readCurrentValue(entry).trim();
  const candidates = [...new Set(acceptable.map((item) => normalizeLabel(item)).filter(Boolean))];
  if (candidates.some((candidate) => industryLabelMatchesCandidate(current, candidate) || industryLabelMatchesCandidate(candidate, current))) {
    return okResult('VALUE_ALREADY_EQUAL', '网页上已经是这个选项');
  }
  if (current && current !== '请选择' && !overwrite) {
    return failResult('EXISTING_VALUE', '网页已有不同选项，已保留原值');
  }
  if (candidates.length === 0) return failResult('AMBIGUOUS_OPTION', '履历中的值无法用于搜索');

  input.focus({ preventScroll: true });
  input.click();
  const opened = await waitFor(() => visibleConstantPicker(input.ownerDocument) !== null, OPEN_TIMEOUT_MS);
  let picker = visibleConstantPicker(input.ownerDocument);
  if (!opened || !picker) return failResult('TIMEOUT', '常量选择器没有在 2 秒内打开');

  const searchInputs = [...picker.querySelectorAll<HTMLInputElement>('input[placeholder="搜索"]')]
    .filter(isVisible)
    .filter((candidate) => !candidate.disabled && !candidate.readOnly);
  if (searchInputs.length !== 1) {
    await cancel(picker);
    return failResult('AMBIGUOUS_OPTION', '无法唯一定位常量搜索框');
  }

  let selectedLabel: string | null = null;
  let matches: HTMLElement[] = [];
  for (const candidate of candidates) {
    setNativeValue(searchInputs[0]!, candidate);
    dispatchInputEvents(searchInputs[0]!);
    const found = await waitFor(() => {
      const currentPicker = visibleConstantPicker(input.ownerDocument);
      return currentPicker !== null && matchingConstantItems(currentPicker, candidate).length > 0;
    }, SEARCH_TIMEOUT_MS);
    picker = visibleConstantPicker(input.ownerDocument);
    matches = picker ? matchingConstantItems(picker, candidate) : [];
    if (found && matches.length === 1) {
      selectedLabel = itemLabel(matches[0]!);
      break;
    }
    if (found && matches.length > 1) {
      await cancel(picker!);
      return failResult('AMBIGUOUS_OPTION', `常量搜索「${candidate}」有 ${matches.length} 个对应项，需要手动选择`);
    }
  }

  picker = visibleConstantPicker(input.ownerDocument);
  if (!picker || !selectedLabel || matches.length !== 1) {
    if (picker) await cancel(picker);
    return failResult('AMBIGUOUS_OPTION', '常量搜索中没有对应选项，需要手动选择');
  }

  clickRadioIcon(matches[0]!);
  const selected = await waitFor(() => {
    const currentPicker = visibleConstantPicker(input.ownerDocument);
    return currentPicker !== null && selectedConstantLabels(currentPicker).some((label) => industryLabelMatchesCandidate(label, selectedLabel!));
  }, COMMIT_TIMEOUT_MS);
  if (!selected) {
    const currentPicker = visibleConstantPicker(input.ownerDocument);
    if (currentPicker) await cancel(currentPicker);
    return failResult('VALIDATION_FAILED', '常量选项没有进入已选列表');
  }

  picker = visibleConstantPicker(input.ownerDocument);
  if (!picker) return failResult('STALE_PAGE', '选中常量后弹层结构已变化');
  const confirmButtons = exactLeaf(picker, '.phoenix-button__content', '确定');
  if (confirmButtons.length !== 1) {
    await cancel(picker);
    return failResult('AMBIGUOUS_OPTION', '无法唯一定位常量确认按钮');
  }
  confirmButtons[0]!.click();
  const closed = await waitFor(
    () => visibleConstantPicker(input.ownerDocument) === null,
    COMMIT_TIMEOUT_MS,
  );
  await nextFrames(2);
  await delay(60);
  if (!closed) {
    await cancel(picker);
    return failResult('TIMEOUT', '确认常量后弹窗没有关闭');
  }
  if (!input.isConnected) return failResult('STALE_PAGE', '选择常量后网页替换了节点');
  const after = readCurrentValue(entry);
  if (!industryLabelMatchesCandidate(after, selectedLabel) && !candidates.some((candidate) => industryLabelMatchesCandidate(after, candidate))) {
    return failResult('VALIDATION_FAILED', '确认常量后网页没有回显目标值');
  }
  return okResult('FILLED_VERIFIED', '');
}
