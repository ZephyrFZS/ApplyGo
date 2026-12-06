import { collapseWhitespace, normalizeLabel } from '../../shared/normalize';
import { matchSalaryOption } from '../../shared/salary-bands';
import { resolveMokaCustomSelectFallback } from '../adapters/moka';
import {
  delay, dispatchInputEvents, isVisible, nextFrames, selectContainersOf, setNativeValue, waitFor,
} from '../dom-utils';
import { areaValuesEqual } from './area-picker';
import type { ControlEntry } from '../scanner';
import { failResult, okResult, readCurrentValue, type ControlResult } from '../verify';

/**
 * 自定义下拉（没有任何 ARIA 关系的那种，例如 Moka / 多数国内 ATS）。
 *
 * 做法与 ARIA combobox 完全一致，只是列表要靠结构而不是 aria-controls 找到：
 * 点开 → 等待选项出现在**这个控件自己的容器内** → 精确唯一匹配 → 点击 → 回读确认。
 *
 * 三条硬约束：
 * 1. 只在控件自己的下拉容器里找选项，绝不全页搜索。
 * 2. 只接受唯一的精确匹配；找不到或有歧义就原样退出并报告。
 * 3. 退出前把控件恢复原状（清掉为了过滤而输入的文字），不给页面留垃圾。
 */

const OPEN_TIMEOUT_MS = 500;
/** Formily UD：ArrowDown 后选项层常异步挂载／enter 动画，500ms 不够。 */
const UD_OPEN_TIMEOUT_MS = 1500;
const FILTER_TIMEOUT_MS = 2500;
/**
 * 选项元素：优先语义 option，其次常见 option 类名；Moka 的年份菜单只有
 * `sd-Menu-content-item-*` 包装，没有 option 类名，也纳入同一控件容器内的严格查找。
 */
const OPTION_SELECTOR = [
  '[role="option"]',
  '[class*="Menu-content-item"]',
  '[class*="menu-content-item"]',
  '.phoenix-selectList__listItem',
  '[class*="auto-complete"][class*="item"]',
  // 飞书 Formily UD：只取 list item 行，不取内部 __content（小鹏实站已验证）。
  '.ud__select__list__item',
].join(', ');
const FALLBACK_OPTION_SELECTOR = '[class*="option"], [class*="Option"]';
/** 日历单元格等结构不能当作选项。 */
const CALENDAR_HINT = /(calendar|datepicker|day|week|month-cell)/i;

/** Moka 的学校/专业候选把副标题也放在整行里，匹配时只读主标题。 */
function optionText(option: HTMLElement): string {
  const explicit = option.querySelector<HTMLElement>([
    '.ud__select__list__item__content',
    '[class*="option-label"]',
    '[class*="Option-label"]',
    '.phoenix-selectList__singleLabel',
    '[class*="auto-complete"][class*="label"]',
  ].join(', '));
  const explicitText = collapseWhitespace(explicit?.textContent ?? '');
  if (explicitText) return explicitText;
  const first = option.firstElementChild;
  const firstText = collapseWhitespace(first?.textContent ?? '');
  return firstText || collapseWhitespace(option.textContent ?? '');
}

function optionsIn(
  container: Element,
  opts: { allowUdLeave?: boolean } = {},
): HTMLElement[] {
  const structural = [...container.querySelectorAll<HTMLElement>(OPTION_SELECTOR)]
    // 只要行本身，不要嵌套命中。
    .filter((option) => !option.querySelector(OPTION_SELECTOR));
  const candidates = structural.length > 0
    ? structural
    : [...container.querySelectorAll<HTMLElement>(FALLBACK_OPTION_SELECTOR)]
      .filter((option) => option.querySelector(FALLBACK_OPTION_SELECTOR) === null);
  return candidates
    .filter((option) => option.getAttribute('aria-disabled') !== 'true')
    .filter((option) => !CALENDAR_HINT.test(String(option.className || '')))
    .filter((option) => isVisible(option) || option.closest('.ud__select__dropdown') !== null)
    .filter((option) => {
      // UD 层：默认跳过 leave；对「刚打开的目标层」允许 leave（实站常 open 后立刻带 leave 类仍可点）。
      const dropdown = option.closest<HTMLElement>('.ud__select__dropdown');
      if (dropdown && !opts.allowUdLeave) {
        const className = String(dropdown.className || '');
        if (/\b(?:ud-slide-up-leave|ud-slide-down-leave|slide-up-leave|slide-down-leave)\b/.test(className)) {
          return false;
        }
      }
      return true;
    })
    .filter((option) => {
      const text = optionText(option);
      return text.length > 0 && text.length <= 60;
    });
}

function matchOptions(
  options: HTMLElement[],
  acceptable: string[],
  administrativeArea: boolean,
  salaryField = false,
): HTMLElement[] {
  const wanted = new Set(acceptable.map((item) => normalizeLabel(item).toLowerCase()).filter(Boolean));
  let hits = options.filter((option) => {
    const text = optionText(option);
    const normalized = normalizeLabel(text).toLowerCase();
    return wanted.has(normalized) ||
      (administrativeArea && acceptable.some((candidate) => areaValuesEqual(text, candidate)));
  });
  // 月薪：履历「15k-20k」对网页「15001～25000」——仅唯一区间对齐时采纳。
  if (hits.length === 0 && salaryField) {
    const labels = options.map((option) => optionText(option)).filter(Boolean);
    for (const candidate of acceptable) {
      const hit = matchSalaryOption(candidate, labels);
      if (!hit) continue;
      const matched = options.filter((option) => normalizeLabel(optionText(option)).toLowerCase() === normalizeLabel(hit).toLowerCase());
      if (matched.length === 1) {
        hits = matched;
        break;
      }
    }
  }
  // 同一个文本可能有嵌套包装，按文本去重。
  const byText = new Map<string, HTMLElement>();
  for (const hit of hits) {
    const key = normalizeLabel(optionText(hit)).toLowerCase();
    if (!byText.has(key)) byText.set(key, hit);
  }
  return [...byText.values()];
}

function isSalarySelectLabel(label: string): boolean {
  return /月薪|薪资|年薪/.test(normalizeLabel(label));
}

function visibleButtons(containers: Element[], label: string): HTMLButtonElement[] {
  const wanted = normalizeLabel(label).toLowerCase();
  const seen = new Set<HTMLButtonElement>();
  const buttons: HTMLButtonElement[] = [];
  for (const container of containers) {
    for (const button of container.querySelectorAll<HTMLButtonElement>('button[type="button"]')) {
      if (seen.has(button) || !isVisible(button) || button.disabled) continue;
      if (normalizeLabel(button.textContent ?? '').toLowerCase() !== wanted) continue;
      seen.add(button);
      buttons.push(button);
    }
  }
  return buttons;
}

function dispatchEscape(target: HTMLElement): void {
  const event = new KeyboardEvent('keydown', {
    key: 'Escape', code: 'Escape', bubbles: true, cancelable: true,
  });
  // 旧版 rc-select 仍读取 keyCode/which，而构造出的 KeyboardEvent 默认都是 0。
  Object.defineProperty(event, 'keyCode', { value: 27 });
  Object.defineProperty(event, 'which', { value: 27 });
  target.dispatchEvent(event);
}

/** Formily UD 只读 combobox：小鹏实站靠 ArrowDown 展开；仅点 selector 经常仍保持 dropdown-hidden。 */
function dispatchArrowDown(target: HTMLElement): void {
  const event = new KeyboardEvent('keydown', {
    key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true,
  });
  Object.defineProperty(event, 'keyCode', { value: 40 });
  Object.defineProperty(event, 'which', { value: 40 });
  target.dispatchEvent(event);
}

/**
 * UD portal 是否处于关闭态。
 * 小鹏实站：Esc／点选后常卡在 `ud-slide-*-leave` 且不加 `dropdown-hidden`；
 * 真正打开是 `enter`（或非 leave 的非 hidden）。两套「学历类型」同文案层都 leave 时，
 * 若仍按「无 hidden = 开」会让 newlyOpened 永远为空、unique 双命中 → 硕士 AMBIGUOUS、本科偶发成功。
 */
function isUdDropdownEffectivelyClosed(drop: HTMLElement): boolean {
  const className = String(drop.className || '');
  if (className.includes('ud__select__dropdown-hidden')) return true;
  const leaving = /\b(?:ud-slide-up-leave|ud-slide-down-leave|slide-up-leave|slide-down-leave)\b/.test(className);
  const entering = /\b(?:ud-slide-up-enter|ud-slide-down-enter|slide-up-enter|slide-down-enter)\b/.test(className);
  return leaving && !entering;
}

/**
 * 已挂载的 UD 选项层若能唯一命中目标值则直接用它。
 * 优先只看非关闭层（多段教育打开其中一套时）；全部关闭时再退回含 hidden 的全局唯一（婚姻等短枚举）。
 */
function uniqueUdDropdownMatching(
  document: Document,
  acceptable: string[],
  administrativeArea: boolean,
): HTMLElement | null {
  const drops = [...document.querySelectorAll<HTMLElement>('.ud__select__dropdown')];
  const open = drops.filter((drop) => !isUdDropdownEffectivelyClosed(drop));
  const pool = open.length > 0 ? open : drops;
  const hits = pool.filter(
    (drop) => matchOptions(optionsIn(drop, { allowUdLeave: true }), acceptable, administrativeArea).length === 1,
  );
  return hits.length === 1 ? hits[0]! : null;
}

/** 打开前快照：记录有效关闭态；打开后只认 leave/hidden → enter／非 leave 的层。 */
function snapshotUdDropdownHidden(document: Document): Map<HTMLElement, boolean> {
  const map = new Map<HTMLElement, boolean>();
  for (const drop of document.querySelectorAll<HTMLElement>('.ud__select__dropdown')) {
    map.set(drop, isUdDropdownEffectivelyClosed(drop));
  }
  return map;
}

function newlyOpenedUdDropdown(
  document: Document,
  beforeHidden: Map<HTMLElement, boolean>,
): HTMLElement | null {
  const opened: HTMLElement[] = [];
  for (const drop of document.querySelectorAll<HTMLElement>('.ud__select__dropdown')) {
    const nowClosed = isUdDropdownEffectivelyClosed(drop);
    const wasClosed = beforeHidden.get(drop) ?? true;
    if (wasClosed && !nowClosed) opened.push(drop);
    else if (!beforeHidden.has(drop) && !nowClosed) opened.push(drop);
  }
  if (opened.length === 1) return opened[0]!;
  // 多段教育同文案层：禁止随便取最后一个（会点到本科层、硕士仍空）。只认唯一 enter。
  const entering = opened.filter((drop) =>
    /\b(?:ud-slide-up-enter|ud-slide-down-enter|slide-up-enter|slide-down-enter)\b/.test(
      String(drop.className || ''),
    ));
  if (entering.length === 1) return entering[0]!;
  const withItems = opened.filter((drop) => drop.querySelector('.ud__select__list__item'));
  return withItems.length === 1 ? withItems[0]! : null;
}

function mokaEntryLabels(isSchool: boolean): string[] {
  return isSchool
    ? ['添加学校全称', '添加学校', '添加就读学校']
    : ['添加专业全称', '添加专业', '添加就读专业'];
}

/** 仅全称弹层输入框；不要包含主搜索框占位符，否则会匹配到原控件。 */
function mokaEntryPlaceholders(isSchool: boolean): string[] {
  return isSchool
    ? ['请输入就读学校全称', '请输入学校全称']
    : ['请输入专业全称', '请输入就读专业全称'];
}

/** 优先 button，其次菜单项；同一文案只取一个。 */
function findMokaEntryTrigger(containers: Element[], labels: string[]): HTMLElement | null {
  for (const label of labels) {
    const buttons = visibleButtons(containers, label);
    if (buttons.length === 1) return buttons[0]!;
  }
  const wanted = new Set(labels.map((label) => normalizeLabel(label).toLowerCase()));
  const hits: HTMLElement[] = [];
  for (const container of containers) {
    for (const node of container.querySelectorAll<HTMLElement>('[role="option"], [class*="Menu-content-item"], [class*="option"]')) {
      if (!isVisible(node)) continue;
      const text = normalizeLabel(optionText(node)).toLowerCase();
      if (wanted.has(text)) hits.push(node);
    }
  }
  return hits.length === 1 ? hits[0]! : null;
}

/** 北森 Phoenix 学校搜索：可编辑 auto-complete；词库无精确项时按输入原文提交（实站 placeholder「请输入」）。 */
function isPhoenixAutoCompleteFreeText(element: Element): boolean {
  return element instanceof HTMLInputElement
    && !element.readOnly
    && !element.disabled
    && Boolean(element.closest('.phoenix-auto-complete-container'));
}

/**
 * 无精确候选时保留履历原文：写入 → input/change → 真实 blur。
 * 证据：zhiye 学校为 phoenix-auto-complete + 请输入；旧路径无匹配会 restore 清空并 AMBIGUOUS_OPTION。
 */
async function commitPhoenixAutoCompleteFreeText(
  entry: ControlEntry,
  value: string,
): Promise<ControlResult> {
  const element = entry.primary;
  if (!(element instanceof HTMLInputElement) || !isPhoenixAutoCompleteFreeText(element)) {
    return failResult('UNSUPPORTED_WIDGET', '不是可自由输入的北森学校搜索框');
  }
  const trimmed = value.trim();
  if (!trimmed) return failResult('AMBIGUOUS_OPTION', '履历中的学校名为空');

  element.focus({ preventScroll: true });
  setNativeValue(element, trimmed);
  dispatchInputEvents(element);
  await nextFrames(1);
  dispatchEscape(element);
  element.blur();
  element.ownerDocument.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await nextFrames(2);
  await delay(80);

  if (!element.isConnected) return failResult('STALE_PAGE', '提交学校原文后网页替换了节点');
  const after = normalizeLabel(readCurrentValue(entry)).toLowerCase();
  if (after !== normalizeLabel(trimmed).toLowerCase()) {
    return failResult('VALIDATION_FAILED', '无词库选项时网页没有保留填写的学校原文');
  }
  return okResult('FILLED_VERIFIED', '词库无精确项，已按填写原文保留');
}

/** Moka 未收录学校/专业时的明确两步流程：「添加…全称」→ 输入全称 →「添加」。 */
async function commitMokaFreeText(
  entry: ControlEntry,
  containers: Element[],
  value: string,
): Promise<ControlResult | null> {
  if (!entry.customSelectFallback) return null;
  const isSchool = entry.customSelectFallback === 'moka-school';
  const firstLabels = mokaEntryLabels(isSchool);
  const placeholders = mokaEntryPlaceholders(isSchool);
  const firstTrigger = findMokaEntryTrigger(containers, firstLabels);
  if (!firstTrigger) return null;

  firstTrigger.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  await nextFrames(1);
  firstTrigger.click();
  const customInputReady = await waitFor(
    () => containers.some((container) => [...container.querySelectorAll<HTMLInputElement>('input')]
      .some((input) => isVisible(input) && placeholders.includes(normalizeLabel(input.placeholder)))),
    FILTER_TIMEOUT_MS,
  );
  if (!customInputReady) {
    return failResult('TIMEOUT', `点击“${firstLabels[0]}”后没有出现全称输入框`);
  }

  const customInputs = [...new Set(containers.flatMap((container) => [...container.querySelectorAll<HTMLInputElement>('input')]))]
    .filter((input) => isVisible(input) && placeholders.includes(normalizeLabel(input.placeholder)));
  if (customInputs.length !== 1) return failResult('AMBIGUOUS_OPTION', '无法唯一定位全称输入框');
  const customInput = customInputs[0]!;
  customInput.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  customInput.focus({ preventScroll: true });
  setNativeValue(customInput, value);
  dispatchInputEvents(customInput);
  await nextFrames(1);

  // The confirmation belongs to this full-name input, not any other Add button in the Select.
  const commitButtons = visibleButtons([customInput.parentElement!], '添加');
  if (commitButtons.length !== 1) return failResult('AMBIGUOUS_OPTION', '无法唯一定位全称确认按钮');
  commitButtons[0]!.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  await nextFrames(1);
  commitButtons[0]!.click();
  await nextFrames(2);
  dispatchEscape(entry.primary);
  entry.primary.blur();
  entry.primary.ownerDocument.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await nextFrames(1);
  await delay(120);

  if (!entry.primary.isConnected) return failResult('STALE_PAGE', '添加全称后网页替换了节点');
  const after = normalizeLabel(readCurrentValue(entry)).toLowerCase();
  if (after !== normalizeLabel(value).toLowerCase()) {
    return failResult('VALIDATION_FAILED', '添加全称后网页没有保留该值');
  }
  return okResult('FILLED_VERIFIED', '已通过网页的全称添加入口确认');
}

export async function fillCustomSelect(
  entry: ControlEntry,
  acceptable: string[],
  overwrite: boolean,
): Promise<ControlResult> {
  if (!(entry.primary instanceof HTMLInputElement)) {
    return failResult('UNSUPPORTED_WIDGET', '这个自定义下拉没有可搜索的输入框');
  }
  const element = entry.primary;
  // 扫描时学校常是 idle「请选择」，聚焦后 placeholder 才会变成「请输入就读学校」；填写前再解析一次。
  if (!entry.customSelectFallback) {
    entry.customSelectFallback = resolveMokaCustomSelectFallback(element);
  }
  const original = readCurrentValue(entry);
  const originalInputValue = element.value;
  const wanted = new Set(acceptable.map((item) => normalizeLabel(item).toLowerCase()).filter(Boolean));
  const administrativeArea = /(?:城市|地点|现居|籍贯)/.test(entry.descriptor.normalizedLabel);
  const salaryField = isSalarySelectLabel(entry.descriptor.normalizedLabel);
  if (wanted.size === 0) {
    return failResult('AMBIGUOUS_OPTION', '履历中的值无法对应到这个控件的选项');
  }

  if (wanted.has(normalizeLabel(original).toLowerCase()) ||
      (administrativeArea && acceptable.some((candidate) => areaValuesEqual(original, candidate))) ||
      (salaryField && original.trim() && acceptable.some((candidate) => matchSalaryOption(candidate, [original]) === original))) {
    return okResult('VALUE_ALREADY_EQUAL', '网页上已经是这个选项');
  }
  if (original.trim().length > 0 && !overwrite) {
    return failResult('EXISTING_VALUE', '网页已有不同选项，已保留原值');
  }

  const localContainers = selectContainersOf(element);
  if (localContainers.length === 0 && !entry.getSelectPopup) {
    return failResult('UNSUPPORTED_WIDGET', '找不到这个下拉自己的容器，需要手动选择');
  }
  const udShell = element.closest('.ud__select') as HTMLElement | null;
  let boundUdDropdown: HTMLElement | null = null;
  const activeContainers = (): Element[] => {
    if (boundUdDropdown?.isConnected) {
      return [...localContainers, boundUdDropdown];
    }
    const popup = entry.getSelectPopup?.() ?? null;
    if (popup) return [...localContainers, popup];
    // 仅当全局唯一命中时用已挂载层（婚姻等）；学历类型等多套同文案层会返回 null。
    if (udShell && (udShell.classList.contains('ud__select--focus') ||
        udShell.querySelector('.ud__select__selector-focus'))) {
      const mounted = uniqueUdDropdownMatching(element.ownerDocument, acceptable, administrativeArea);
      if (mounted) return [...localContainers, mounted];
    }
    return localContainers;
  };
  /** 展开后，取由近及远第一个真正含有选项的容器。 */
  const currentOptions = (): HTMLElement[] => {
    for (const container of activeContainers()) {
      const options = optionsIn(container, { allowUdLeave: boundUdDropdown !== null });
      if (options.length > 0) return options;
    }
    return [];
  };

  /** 恢复原状：清掉过滤文字并关闭菜单。 */
  const restore = async () => {
    if (element.value !== originalInputValue) {
      setNativeValue(element, originalInputValue);
      dispatchInputEvents(element);
    }
    dispatchEscape(element);
    element.ownerDocument.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await nextFrames(1);
  };

  const beforeUdHidden = udShell ? snapshotUdDropdownHidden(element.ownerDocument) : null;
  element.focus({ preventScroll: true });
  if (!entry.customSelectFallback) {
    entry.customSelectFallback = resolveMokaCustomSelectFallback(element);
  }
  // UD 只读：少点 selector（易 toggle 关掉），主路径 ArrowDown；打不开再点一次 selector。
  if (udShell) {
    dispatchArrowDown(element);
  } else {
    element.click();
    const selectShell = element.closest('.atsx-select, .phoenix-select') as HTMLElement | null;
    if (selectShell) {
      const selector = selectShell.querySelector<HTMLElement>('.atsx-select-selection, .phoenix-select__switchArrow, .phoenix-select__content');
      const openTarget = selector ?? selectShell;
      openTarget.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      openTarget.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
      openTarget.click();
    }
  }
  if (udShell && beforeUdHidden) {
    await waitFor(() => {
      boundUdDropdown = newlyOpenedUdDropdown(element.ownerDocument, beforeUdHidden);
      return boundUdDropdown !== null &&
        optionsIn(boundUdDropdown, { allowUdLeave: true }).length > 0;
    }, UD_OPEN_TIMEOUT_MS);
    if (!boundUdDropdown) {
      const selector = udShell.querySelector<HTMLElement>('.ud__select__selector') ?? udShell;
      const snap = snapshotUdDropdownHidden(element.ownerDocument);
      selector.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      selector.click();
      await waitFor(() => {
        boundUdDropdown = newlyOpenedUdDropdown(element.ownerDocument, snap);
        return boundUdDropdown !== null &&
          optionsIn(boundUdDropdown, { allowUdLeave: true }).length > 0;
      }, UD_OPEN_TIMEOUT_MS);
    }
    if (!boundUdDropdown) {
      // 短枚举且全局唯一：退回已挂载 hidden 层（婚姻）；多教育同文案则仍失败。
      boundUdDropdown = uniqueUdDropdownMatching(element.ownerDocument, acceptable, administrativeArea);
    }
  }
  // 普通菜单通常立即出现；北森 portal 下拉／可搜索远程菜单需要更长等待。
  const openTimeoutMs = udShell || entry.getSelectPopup ? UD_OPEN_TIMEOUT_MS : OPEN_TIMEOUT_MS;
  await waitFor(
    () => currentOptions().length > 0,
    openTimeoutMs,
  );

  // Some Moka Select generations open on the label shell, while input clicks only focus.
  // One structural fallback, only while neither options nor the explicit custom-entry trigger is open.
  const mokaShell = entry.customSelectFallback
    ? element.closest<HTMLElement>('[class*="sd-Select-container"]') : null;
  if (mokaShell && currentOptions().length === 0 &&
      !findMokaEntryTrigger(activeContainers(), mokaEntryLabels(entry.customSelectFallback === 'moka-school'))) {
    mokaShell.click();
    await waitFor(() => currentOptions().length > 0 ||
      findMokaEntryTrigger(activeContainers(), mokaEntryLabels(entry.customSelectFallback === 'moka-school')) !== null,
    OPEN_TIMEOUT_MS);
  }

  let matched = matchOptions(currentOptions(), acceptable, administrativeArea, salaryField);

  // 月薪档位已完整展开却对不上：立刻失败，禁止用「0」「0-0」等关键词过滤空转导致 TIMEOUT。
  if (matched.length === 0 && salaryField && currentOptions().length > 0) {
    await restore();
    return failResult('AMBIGUOUS_OPTION', '履历薪资无法唯一对应到网页档位，需要手动选择');
  }

  // 可搜索下拉：选项要先输入关键字才出现。
  // 小鹏国籍：履历规范值是「中华人民共和国」，页面选项是「中国」；用长规范名过滤会空列表。
  // 按可接受写法逐个试，优先能打出唯一精确命中的短词。
  if (matched.length === 0 && !salaryField && !element.readOnly && !element.disabled) {
    const keywords = [...acceptable].sort((left, right) => left.length - right.length);
    for (const keyword of keywords) {
      if (!keyword) continue;
      setNativeValue(element, keyword);
      dispatchInputEvents(element);
      await waitFor(
        () => matchOptions(currentOptions(), acceptable, administrativeArea, salaryField).length > 0,
        Math.min(FILTER_TIMEOUT_MS, 900),
      );
      matched = matchOptions(currentOptions(), acceptable, administrativeArea, salaryField);
      if (matched.length === 1) break;
      matched = [];
    }
  }

  if (matched.length === 0) {
    // 词库没有时优先走全称添加；只接受成功结果，失败则换下一候选写法。
    let lastFail: ControlResult | null = null;
    const entryLabels = mokaEntryLabels(entry.customSelectFallback === 'moka-school');
    for (const candidate of acceptable) {
      if (!findMokaEntryTrigger(activeContainers(), entryLabels)) {
        element.click();
        await waitFor(() => Boolean(findMokaEntryTrigger(activeContainers(), entryLabels)) || currentOptions().length > 0, OPEN_TIMEOUT_MS);
      }
      const fallback = await commitMokaFreeText(entry, activeContainers(), candidate);
      if (!fallback) continue;
      if (fallback.ok) return fallback;
      lastFail = fallback;
    }
    // 北森学校 auto-complete：无精确选项时按履历原文提交，不清空已输入内容。
    if (isPhoenixAutoCompleteFreeText(element)) {
      for (const candidate of acceptable) {
        const free = await commitPhoenixAutoCompleteFreeText(entry, candidate);
        if (free.ok) return free;
        lastFail = free;
      }
      return lastFail ?? failResult('AMBIGUOUS_OPTION', '学校搜索无精确选项，且原文未能保留');
    }
    await restore();
    return lastFail ?? failResult(
      'AMBIGUOUS_OPTION',
      entry.customSelectFallback
        ? '系统专业／学校词库没有完全对应项，且全称添加入口不可用，需要手动选择或添加'
        : '下拉里没有完全对应的选项，需要手动选择',
    );
  }
  if (matched.length > 1) {
    // 海外优先／统招次之：按 acceptable 顺序逐个试，取第一个能唯一命中页面选项的写法。
    let preferred: HTMLElement[] = [];
    for (const candidate of acceptable) {
      const one = matchOptions(currentOptions(), [candidate], administrativeArea, salaryField);
      if (one.length === 1) {
        preferred = one;
        break;
      }
    }
    if (preferred.length === 1) {
      matched = preferred;
    } else {
      await restore();
      return failResult('AMBIGUOUS_OPTION', `有 ${matched.length} 个选项都能对应，需要手动选择`);
    }
  }

  const target = matched[0]!;
  const expected = optionText(target);
  // UD 实站：先 hover 再 mousedown/click（小鹏学历类型打开后常停在首项 active 却未提交）。
  const content = target.querySelector<HTMLElement>('.ud__select__list__item__content');
  const clickNode = content ?? target;
  clickNode.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
  clickNode.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, cancelable: true }));
  clickNode.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  clickNode.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
  clickNode.click();
  await nextFrames(2);
  await delay(60);

  if (!element.isConnected) {
    return failResult('STALE_PAGE', '写入后网页替换了这个节点，无法确认结果');
  }
  let after = normalizeLabel(readCurrentValue(entry)).toLowerCase();
  const salaryEcho = salaryField && acceptable.some((candidate) => {
    const hit = matchSalaryOption(candidate, [readCurrentValue(entry)]);
    return hit !== null && normalizeLabel(hit).toLowerCase() === after;
  });
  const selected = after === normalizeLabel(expected).toLowerCase() ||
    (administrativeArea && acceptable.some((candidate) => areaValuesEqual(after, candidate))) ||
    salaryEcho;
  if (!selected) {
    await restore();
    return failResult('VALIDATION_FAILED', '点击选项后网页没有回显该值');
  }

  // 飞书多选选择成功后会继续保持搜索菜单展开。主动失焦并关闭，避免菜单
  // 遮住后续控件，也让回读从搜索关键字切换到已选项的真实文案。
  dispatchEscape(element);
  if (element.ownerDocument.activeElement instanceof HTMLElement &&
      element.ownerDocument.activeElement !== element) {
    dispatchEscape(element.ownerDocument.activeElement);
  }
  element.blur();
  const outside = element.ownerDocument.querySelector<HTMLElement>('.resumeEditForm-header, .createFormSection-title')
    ?? element.ownerDocument.body;
  outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  outside.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
  outside.click();
  await nextFrames(1);
  await delay(40);
  after = normalizeLabel(readCurrentValue(entry)).toLowerCase();
  const salaryKept = salaryField && acceptable.some((candidate) => {
    const hit = matchSalaryOption(candidate, [readCurrentValue(entry)]);
    return hit !== null && normalizeLabel(hit).toLowerCase() === after;
  });
  if (after !== normalizeLabel(expected).toLowerCase() &&
      !(administrativeArea && acceptable.some((candidate) => areaValuesEqual(after, candidate))) &&
      !salaryKept) {
    return failResult('VALIDATION_FAILED', '关闭下拉后网页没有保留已选项');
  }
  return okResult('FILLED_VERIFIED', '');
}
