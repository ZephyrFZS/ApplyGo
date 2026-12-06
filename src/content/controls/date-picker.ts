import { dateDisplayMatches } from '../../shared/dates';
import { normalizeLabel } from '../../shared/normalize';
import { feishuUdRangeInputs, findFeishuUdRangeRoot } from '../adapters/feishu-ud-range';
import { delay, isVisible, nextFrames, waitFor } from '../dom-utils';
import type { ControlEntry } from '../scanner';
import { failResult, okResult, readCurrentValue, type ControlResult } from '../verify';

/** 已验证的 ATS 年月选择器：逐步点选后回读，不直接改视觉 input。 */

const OPEN_TIMEOUT_MS = 2_000;
const STEP_TIMEOUT_MS = 1_000;
const MONTHS = [
  '一月', '二月', '三月', '四月', '五月', '六月',
  '七月', '八月', '九月', '十月', '十一月', '十二月',
];

function pickerRoot(input: HTMLInputElement): Element | null {
  return input.closest('[class*="Dropdown-container"]');
}

function visibleOne(root: Element, selector: string): HTMLElement | null {
  const matches = [...root.querySelectorAll<HTMLElement>(selector)].filter(isVisible);
  return matches.length === 1 ? matches[0]! : null;
}

function visibleWrappers(root: Element): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[class*="sd-basic-year-wrapper"]')]
    .filter(isVisible)
    .filter((item) => !String(item.className || '').includes('disabled'));
}

/**
 * Moka 日期弹层：演示页挂在 Dropdown 内；搜狐实站常 portal 到 body。
 * 打开后优先用控件壳内的面板，否则取文档中唯一可见的年份标题祖先。
 */
function mokaPickerScope(shell: Element | null, document: Document): Element | null {
  if (shell && visibleOne(shell, '[class*="sd-basic-selector-year"]')) return shell;
  const headers = [...document.querySelectorAll<HTMLElement>('[class*="sd-basic-selector-year"]')]
    .filter(isVisible);
  if (headers.length !== 1) return null;
  const header = headers[0]!;
  let node: Element | null = header.parentElement;
  for (let hop = 0; hop < 8 && node; hop += 1) {
    if (node.querySelectorAll('[class*="sd-basic-year-wrapper"]').length > 0 ||
      node.querySelector('[class*="sd-basic-selector-year"]')) {
      return node;
    }
    node = node.parentElement;
  }
  return header.parentElement;
}

/**
 * 搜狐实站：仅 `.click()` 打不开出生日期弹层（afterClickOnly=false）；
 * 必须对 addon／label 发完整 pointer→mouse 序列。不要再二次 click input，否则可能立刻关掉。
 */
function openMokaPicker(input: HTMLInputElement): void {
  const label = input.closest('label');
  const addon = label?.querySelector<HTMLElement>('[class*="picker-addon"], [class*="Input-addon"]');
  const target = (addon ?? label ?? input) as HTMLElement;
  input.focus({ preventScroll: true });
  const rect = target.getBoundingClientRect();
  const x = rect.left + Math.max(rect.width / 2, 1);
  const y = rect.top + Math.max(rect.height / 2, 1);
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const) {
    if (type.startsWith('pointer')) {
      target.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0,
      }));
    } else {
      target.dispatchEvent(new MouseEvent(type, {
        bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, view: input.ownerDocument.defaultView,
      }));
    }
  }
}

function exactText(items: HTMLElement[], wanted: string): HTMLElement[] {
  const target = normalizeLabel(wanted).toLowerCase();
  return items.filter((item) => normalizeLabel(item.textContent ?? '').toLowerCase() === target);
}

/** Moka 把点击处理挂在内部 item；点击 wrapper 不会向子节点传播。 */
function optionTarget(wrapper: HTMLElement): HTMLElement | null {
  const items = [...wrapper.querySelectorAll<HTMLElement>('[class*="sd-basic-year-item"]')]
    .filter(isVisible);
  if (items.length === 0) return wrapper;
  return items.length === 1 ? items[0]! : null;
}

async function closePicker(input: HTMLInputElement): Promise<void> {
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  input.ownerDocument.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await nextFrames(1);
}

function hasMonthValue(current: string, value: string): boolean {
  const wanted = /^(\d{4})-(\d{2})$/.exec(value);
  if (!wanted) return false;
  const actual = /(\d{4})\D{0,3}(\d{1,2})/.exec(current);
  return Boolean(actual && actual[1] === wanted[1] && Number(actual[2]) === Number(wanted[2]));
}

function hasDayValue(current: string, value: string): boolean {
  return dateDisplayMatches(current, value, 'day');
}

async function fillMokaDatePicker(
  entry: ControlEntry,
  value: string,
  overwrite: boolean,
): Promise<ControlResult> {
  const input = entry.primary as HTMLInputElement;
  const needDay = entry.datePickerKind === 'moka-day';
  const dayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(value);
  if (needDay && !dayMatch) {
    return failResult('PRECISION_MISMATCH', '出生日期需要 YYYY-MM-DD');
  }
  if (!needDay && !monthMatch && !dayMatch) {
    return failResult('PRECISION_MISMATCH', '日期选择器需要 YYYY-MM');
  }
  const parts = dayMatch ?? monthMatch!;
  const targetYear = Number(parts[1]);
  const targetMonth = Number(parts[2]);
  const targetDay = dayMatch ? Number(dayMatch[3]) : null;
  const monthValue = `${parts[1]}-${parts[2]}`;
  if (targetMonth < 1 || targetMonth > 12) return failResult('PRECISION_MISMATCH', '月份不合法');
  if (targetDay !== null && (targetDay < 1 || targetDay > 31)) {
    return failResult('PRECISION_MISMATCH', '日期不合法');
  }

  const current = readCurrentValue(entry).trim();
  if (needDay && targetDay !== null && hasDayValue(current, value)) {
    return okResult('VALUE_ALREADY_EQUAL', '网页上已经是这个日期');
  }
  if (!needDay && hasMonthValue(current, monthValue)) {
    return okResult('VALUE_ALREADY_EQUAL', '网页上已经是这个年月');
  }
  if (current.length > 0 && !overwrite) return failResult('EXISTING_VALUE', '网页已有出生日期，已保留原值');

  const shell = pickerRoot(input);
  if (!shell) return failResult('UNSUPPORTED_WIDGET', '找不到日期选择器自己的弹层容器');

  let opened = false;
  for (let attempt = 0; attempt < 3 && !opened; attempt += 1) {
    if (attempt > 0) {
      await closePicker(input);
      await delay(120);
    }
    input.scrollIntoView?.({ block: 'center', inline: 'nearest' });
    await nextFrames(1);
    openMokaPicker(input);
    opened = await waitFor(
      () => mokaPickerScope(shell, input.ownerDocument) !== null,
      OPEN_TIMEOUT_MS,
    );
  }
  if (!opened) return failResult('TIMEOUT', '日期选择器没有在 2 秒内打开');

  const scopeOf = () => mokaPickerScope(shell, input.ownerDocument);
  let root = scopeOf();
  if (!root) return failResult('UNSUPPORTED_WIDGET', '日期选择器缺少年份标题');

  let header = visibleOne(root, '[class*="sd-basic-selector-year"]');
  if (!header) return failResult('UNSUPPORTED_WIDGET', '日期选择器缺少年份标题');
  if (/^\d{4}年$/.test(normalizeLabel(header.textContent ?? ''))) {
    header.click();
    await waitFor(() => {
      root = scopeOf();
      return Boolean(root && /\d{4}\s*-\s*\d{4}/.test(normalizeLabel(
        visibleOne(root, '[class*="sd-basic-selector-year"]')?.textContent ?? '',
      )));
    }, STEP_TIMEOUT_MS);
  }

  for (let guard = 0; guard < 30; guard += 1) {
    root = scopeOf();
    if (!root) {
      await closePicker(input);
      return failResult('UNSUPPORTED_WIDGET', '日期选择器面板已消失');
    }
    header = visibleOne(root, '[class*="sd-basic-selector-year"]');
    const decade = /(\d{4})\s*-\s*(\d{4})/.exec(normalizeLabel(header?.textContent ?? ''));
    if (!decade) {
      await closePicker(input);
      return failResult('UNSUPPORTED_WIDGET', '日期选择器的年份面板结构已变化');
    }
    const start = Number(decade[1]);
    const end = Number(decade[2]);
    if (targetYear >= start && targetYear <= end) break;
    const direction = targetYear < start ? 'doubleLeft' : 'doubleRight';
    const arrow = visibleOne(root, `[class*="icon${direction}"]`);
    if (!arrow) {
      await closePicker(input);
      return failResult('UNSUPPORTED_WIDGET', '找不到可用的年份翻页按钮');
    }
    arrow.click();
    await delay(40);
  }

  root = scopeOf();
  if (!root) {
    await closePicker(input);
    return failResult('UNSUPPORTED_WIDGET', '日期选择器面板已消失');
  }
  const yearMatches = exactText(visibleWrappers(root), String(targetYear));
  if (yearMatches.length !== 1) {
    await closePicker(input);
    return failResult('AMBIGUOUS_OPTION', `无法唯一定位年份 ${targetYear}`);
  }
  const yearTarget = optionTarget(yearMatches[0]!);
  if (!yearTarget) {
    await closePicker(input);
    return failResult('AMBIGUOUS_OPTION', '年份选项包含多个点击目标');
  }
  yearTarget.click();
  const monthReady = await waitFor(() => {
    root = scopeOf();
    return Boolean(root && exactText(visibleWrappers(root), MONTHS[targetMonth - 1]!).length === 1);
  }, STEP_TIMEOUT_MS);
  if (!monthReady || !root) {
    await closePicker(input);
    return failResult('TIMEOUT', '月份选择面板没有出现');
  }

  const monthTarget = optionTarget(exactText(visibleWrappers(root), MONTHS[targetMonth - 1]!)[0]!);
  if (!monthTarget) {
    await closePicker(input);
    return failResult('AMBIGUOUS_OPTION', '月份选项包含多个点击目标');
  }
  monthTarget.click();
  await nextFrames(2);
  await delay(60);

  if (needDay && targetDay !== null) {
    // 搜狐实站：选月后直接回写「YYYY-MM (N岁)」且无日格；夹具才继续出日面板。
    const dayReady = await waitFor(() => {
      const shownNow = readCurrentValue(entry).trim();
      if (hasDayValue(shownNow, value) || hasMonthValue(shownNow, monthValue)) return true;
      root = scopeOf();
      if (!root) return false;
      return exactText(visibleWrappers(root), String(targetDay)).length === 1;
    }, STEP_TIMEOUT_MS);
    const shownAfterMonth = readCurrentValue(entry).trim();
    if (!hasDayValue(shownAfterMonth, value)) {
      if (hasMonthValue(shownAfterMonth, monthValue)) {
        // 月精度出生日期控件：页面已回显年月即可。
      } else {
        root = scopeOf();
        const dayMatches = root ? exactText(visibleWrappers(root), String(targetDay)) : [];
        if (!dayReady || dayMatches.length !== 1) {
          await closePicker(input);
          return failResult('TIMEOUT', '日期选择面板没有出现目标日');
        }
        const dayTarget = optionTarget(dayMatches[0]!);
        if (!dayTarget) {
          await closePicker(input);
          return failResult('AMBIGUOUS_OPTION', '日期选项包含多个点击目标');
        }
        dayTarget.click();
        await nextFrames(2);
        await delay(60);
      }
    }
  }

  if (!input.isConnected) return failResult('STALE_PAGE', '选择日期后网页替换了节点');
  const shown = readCurrentValue(entry).trim();
  if (needDay && targetDay !== null) {
    if (!hasDayValue(shown, value) && !hasMonthValue(shown, monthValue)) {
      await closePicker(input);
      return failResult('VALIDATION_FAILED', '点选日期后网页没有回显目标值');
    }
  } else if (!hasMonthValue(shown, monthValue)) {
    await closePicker(input);
    return failResult('VALIDATION_FAILED', '点选年月后网页没有回显目标值');
  }
  return okResult('FILLED_VERIFIED', '');
}

function phoenixPicker(document: Document): HTMLElement | null {
  const popups = [...document.querySelectorAll<HTMLElement>('.common-unmodeled-layer')]
    .filter(isVisible)
    .filter((layer) => layer.querySelector('.phoenix-date-picker'));
  return popups.length === 1 ? popups[0]! : null;
}

async function selectPhoenixYear(
  input: HTMLInputElement,
  root: HTMLElement,
  targetYear: number,
  precision: 'month' | 'day',
): Promise<ControlResult | null> {
  const yearButtonSelector = precision === 'day'
    ? '.phoenix-calendar-year-select'
    : '.phoenix-calendar-month-panel-year-select';
  const yearTextSelector = precision === 'day'
    ? '.phoenix-calendar-year-select'
    : '.phoenix-calendar-month-panel-year-select-content';
  const yearText = () => visibleOne(root, yearTextSelector);
  const shownYear = Number.parseInt(normalizeLabel(yearText()?.textContent ?? ''), 10);
  if (!Number.isInteger(shownYear)) {
    await closePicker(input);
    return failResult('UNSUPPORTED_WIDGET', 'Phoenix 日期选择器缺少当前年份');
  }
  if (shownYear === targetYear) return null;

  const yearButton = visibleOne(root, yearButtonSelector);
  yearButton?.click();
  const panelOpened = await waitFor(
    () => visibleOne(root, '.phoenix-calendar-year-panel-decade-select-content') !== null,
    350,
  );
  if (panelOpened) {
    for (let guard = 0; guard < 30; guard += 1) {
      const decadeNode = visibleOne(root, '.phoenix-calendar-year-panel-decade-select-content');
      const decade = /(\d{4})\s*-\s*(\d{4})/.exec(normalizeLabel(decadeNode?.textContent ?? ''));
      if (!decade) {
        await closePicker(input);
        return failResult('UNSUPPORTED_WIDGET', 'Phoenix 年份面板结构已变化');
      }
      const start = Number(decade[1]);
      const end = Number(decade[2]);
      if (targetYear >= start && targetYear <= end) break;
      const arrow = visibleOne(root, targetYear < start
        ? '.phoenix-calendar-year-panel-prev-decade-btn'
        : '.phoenix-calendar-year-panel-next-decade-btn');
      if (!arrow) {
        await closePicker(input);
        return failResult('UNSUPPORTED_WIDGET', '找不到 Phoenix 年代翻页按钮');
      }
      const before = normalizeLabel(decadeNode?.textContent ?? '');
      arrow.click();
      const moved = await waitFor(
        () => normalizeLabel(visibleOne(root, '.phoenix-calendar-year-panel-decade-select-content')?.textContent ?? '') !== before,
        STEP_TIMEOUT_MS,
      );
      if (!moved) {
        await closePicker(input);
        return failResult('TIMEOUT', 'Phoenix 年代没有按预期翻页');
      }
    }

    const years = exactText(
      [...root.querySelectorAll<HTMLElement>('.phoenix-calendar-year-panel-year')]
        .filter(isVisible)
        .filter((option) => !String(option.parentElement?.className || '').includes('disabled')),
      String(targetYear),
    );
    if (years.length !== 1) {
      await closePicker(input);
      return failResult('AMBIGUOUS_OPTION', `无法唯一定位年份 ${targetYear}`);
    }
    years[0]!.click();
    const selected = await waitFor(
      () => Number.parseInt(normalizeLabel(yearText()?.textContent ?? ''), 10) === targetYear,
      STEP_TIMEOUT_MS,
    );
    if (!selected) {
      await closePicker(input);
      return failResult('TIMEOUT', 'Phoenix 年份选择没有生效');
    }
    return null;
  }

  // 旧版 Phoenix 月选择器没有年代面板，保留逐年翻页作为兼容路径。
  const difference = targetYear - shownYear;
  if (Math.abs(difference) > 100) {
    await closePicker(input);
    return failResult('PRECISION_MISMATCH', '目标年份超出可安全翻页范围');
  }
  const arrowSelector = difference < 0
    ? precision === 'day' ? '.phoenix-calendar-prev-year-btn' : '.phoenix-calendar-month-panel-prev-year-btn'
    : precision === 'day' ? '.phoenix-calendar-next-year-btn' : '.phoenix-calendar-month-panel-next-year-btn';
  for (let step = 0; step < Math.abs(difference); step += 1) {
    const before = Number.parseInt(normalizeLabel(yearText()?.textContent ?? ''), 10);
    const arrow = visibleOne(root, arrowSelector);
    if (!arrow) {
      await closePicker(input);
      return failResult('UNSUPPORTED_WIDGET', '找不到 Phoenix 年份翻页按钮');
    }
    arrow.click();
    const moved = await waitFor(
      () => Number.parseInt(normalizeLabel(yearText()?.textContent ?? ''), 10) !== before,
      STEP_TIMEOUT_MS,
    );
    if (!moved) {
      await closePicker(input);
      return failResult('TIMEOUT', 'Phoenix 年份没有按预期翻页');
    }
  }
  return null;
}

async function fillBeisenDatePicker(
  entry: ControlEntry,
  value: string,
  overwrite: boolean,
): Promise<ControlResult> {
  const input = entry.primary as HTMLInputElement;
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return failResult('PRECISION_MISMATCH', '日期选择器需要 YYYY-MM');
  const targetYear = Number(match[1]);
  const targetMonth = Number(match[2]);
  if (targetMonth < 1 || targetMonth > 12) return failResult('PRECISION_MISMATCH', '月份不合法');

  const current = readCurrentValue(entry).trim();
  if (hasMonthValue(current, value)) return okResult('VALUE_ALREADY_EQUAL', '网页上已经是这个年月');
  if (current && !overwrite) return failResult('EXISTING_VALUE', '网页已有年月，已保留原值');

  input.focus({ preventScroll: true });
  input.click();
  const opened = await waitFor(() => phoenixPicker(input.ownerDocument) !== null, OPEN_TIMEOUT_MS);
  const root = phoenixPicker(input.ownerDocument);
  if (!opened || !root) return failResult('TIMEOUT', 'Phoenix 日期选择器没有在 2 秒内打开');

  const yearError = await selectPhoenixYear(input, root, targetYear, 'month');
  if (yearError) return yearError;

  const monthOptions = [...root.querySelectorAll<HTMLElement>('.phoenix-calendar-month-panel-month')]
    .filter(isVisible)
    .filter((option) => !String(option.parentElement?.className || '').includes('disabled'));
  const matches = exactText(monthOptions, `${targetMonth}月`);
  if (matches.length !== 1) {
    await closePicker(input);
    return failResult('AMBIGUOUS_OPTION', `无法唯一定位 ${targetMonth} 月`);
  }
  matches[0]!.click();
  await nextFrames(2);
  await delay(60);
  if (!input.isConnected) return failResult('STALE_PAGE', '选择日期后网页替换了节点');
  if (!hasMonthValue(readCurrentValue(entry), value)) {
    await closePicker(input);
    return failResult('VALIDATION_FAILED', '点选年月后网页没有回显目标值');
  }
  return okResult('FILLED_VERIFIED', '');
}

async function fillBeisenDayPicker(
  entry: ControlEntry,
  value: string,
  overwrite: boolean,
): Promise<ControlResult> {
  const input = entry.primary as HTMLInputElement;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return failResult('PRECISION_MISMATCH', '日期选择器需要 YYYY-MM-DD');
  const targetYear = Number(match[1]);
  const targetMonth = Number(match[2]);
  const targetDay = Number(match[3]);
  if (targetMonth < 1 || targetMonth > 12 || targetDay < 1 || targetDay > 31) {
    return failResult('PRECISION_MISMATCH', '日期不合法');
  }

  const current = readCurrentValue(entry).trim();
  if (hasDayValue(current, value)) return okResult('VALUE_ALREADY_EQUAL', '网页上已经是这个日期');
  if (current && !overwrite) return failResult('EXISTING_VALUE', '网页已有日期，已保留原值');

  input.focus({ preventScroll: true });
  input.click();
  const opened = await waitFor(() => phoenixPicker(input.ownerDocument) !== null, OPEN_TIMEOUT_MS);
  const root = phoenixPicker(input.ownerDocument);
  if (!opened || !root) return failResult('TIMEOUT', 'Phoenix 日期选择器没有在 2 秒内打开');
  if (!visibleOne(root, '.phoenix-calendar-date-panel')) {
    await closePicker(input);
    return failResult('UNSUPPORTED_WIDGET', '网页日期选择器不是完整日期模式');
  }

  const yearError = await selectPhoenixYear(input, root, targetYear, 'day');
  if (yearError) return yearError;

  const monthButton = visibleOne(root, '.phoenix-calendar-month-select');
  if (!monthButton) {
    await closePicker(input);
    return failResult('UNSUPPORTED_WIDGET', 'Phoenix 日期选择器缺少月份入口');
  }
  monthButton.click();
  const monthReady = await waitFor(
    () => exactText(
      [...root.querySelectorAll<HTMLElement>('.phoenix-calendar-month-panel-month')].filter(isVisible),
      `${targetMonth}月`,
    ).length === 1,
    STEP_TIMEOUT_MS,
  );
  if (!monthReady) {
    await closePicker(input);
    return failResult('TIMEOUT', 'Phoenix 月份面板没有出现');
  }
  const monthMatches = exactText(
    [...root.querySelectorAll<HTMLElement>('.phoenix-calendar-month-panel-month')]
      .filter(isVisible)
      .filter((option) => !String(option.parentElement?.className || '').includes('disabled')),
    `${targetMonth}月`,
  );
  if (monthMatches.length !== 1) {
    await closePicker(input);
    return failResult('AMBIGUOUS_OPTION', `无法唯一定位 ${targetMonth} 月`);
  }
  monthMatches[0]!.click();
  const dayReady = await waitFor(
    () => visibleOne(root, '.phoenix-calendar-date-panel') !== null,
    STEP_TIMEOUT_MS,
  );
  if (!dayReady) {
    await closePicker(input);
    return failResult('TIMEOUT', 'Phoenix 日期面板没有恢复');
  }

  const days = exactText(
    [...root.querySelectorAll<HTMLElement>('.phoenix-calendar-tbody .phoenix-calendar-date')]
      .filter(isVisible)
      .filter((day) => day.getAttribute('aria-disabled') !== 'true')
      .filter((day) => {
        const cellClass = String(day.closest('.phoenix-calendar-cell')?.className || '');
        // Phoenix 不同版本对相邻月份日期使用过两套类名。
        // 它们会与当月出现相同的日数，必须排除后才能唯一点选。
        return !/(?:last|next)-month-(?:cell|btn-day)/.test(cellClass);
      }),
    String(targetDay),
  );
  if (days.length !== 1) {
    await closePicker(input);
    return failResult('AMBIGUOUS_OPTION', `无法唯一定位 ${targetDay} 日`);
  }
  days[0]!.click();
  await nextFrames(2);
  await delay(60);
  if (!input.isConnected) return failResult('STALE_PAGE', '选择日期后网页替换了节点');
  if (!hasDayValue(readCurrentValue(entry), value)) {
    await closePicker(input);
    return failResult('VALIDATION_FAILED', '点选日期后网页没有回显目标值');
  }
  return okResult('FILLED_VERIFIED', '');
}

function visibleFeishuDropdown(document: Document, childSelector: string): HTMLElement | null {
  const matches = [...document.querySelectorAll<HTMLElement>('.atsx-date-picker-dropdown, .ud__picker-dropdown')]
    .filter(isVisible)
    .filter((dropdown) => dropdown.querySelector(childSelector));
  return matches.length === 1 ? matches[0]! : null;
}

/** 小鹏 throne 面板常绝对定位到视口外，checkVisibility=false，但仍可点选写入。 */
function isMountedUdPickerPanel(node: HTMLElement): boolean {
  const className = String(node.className || '');
  if (className.includes('throne-biz-date-range-picker-panel')) {
    return node.querySelector('.ud__picker-month-panel-cell, .ud__picker-year-panel-cell, .ud__picker-date-panel') !== null;
  }
  if (/(?:^|\s)(?:ud__picker-dropdown|ud-date-picker-dropdown|atsx-date-picker-dropdown)(?:\s|$)/.test(className)) {
    return true;
  }
  return false;
}

function visibleUdPickerDropdown(document: Document): HTMLElement | null {
  const throne = [...document.querySelectorAll<HTMLElement>('.throne-biz-date-range-picker-panel')]
    .filter(isMountedUdPickerPanel);
  if (throne.length === 1) return throne[0]!;
  if (throne.length > 1) return throne[0]!;

  const matches = [...document.querySelectorAll<HTMLElement>(
    '.ud__picker-dropdown, .ud-date-picker-dropdown, .atsx-date-picker-dropdown',
  )].filter((node) => isVisible(node) || isMountedUdPickerPanel(node));
  return matches.length === 1 ? matches[0]! : matches.find((node) => isVisible(node)) ?? matches[0] ?? null;
}

function udPanelCells(dropdown: Element): HTMLElement[] {
  const monthCells = [...dropdown.querySelectorAll<HTMLElement>('.ud__picker-month-panel-cell')];
  if (monthCells.length > 0) return monthCells;
  const preferred = [
    ...dropdown.querySelectorAll<HTMLElement>(
      '.ud__picker-year-panel-cell, .ud__picker__cell__inner, .ud__picker__cell-interactive-area, [class*="panel-cell"], [class*="month-panel"] [class*="cell"], [class*="year-panel"] [class*="cell"]',
    ),
  ];
  const connected = preferred.filter((node) => node.isConnected);
  if (connected.length > 0) return connected;
  // 实站小鹏：月面板只有「01月」…「12月」文案，类名不一定带 panel-cell。
  return [...dropdown.querySelectorAll<HTMLElement>('*')]
    .filter((node) => node.isConnected)
    .filter((node) => node.children.length === 0)
    .filter((node) => {
      const text = normalizeLabel(node.textContent ?? '');
      return /^(?:\d{4}|至今|现在|Present|\d{1,2}月)$/.test(text);
    });
}

/**
 * 小鹏 throne 结束端：面板常挂在 `ud-slide-up-appear-prepare` 父层上，
 * 计算样式为 opacity:0 + pointer-events:none，且 top/left 到视口外。
 * isMounted 能找到面板，但点击被父层吞掉 → 起止结束端永远 TIMEOUT／不回写。
 * 点选前把父层临时打成可交互（实站复现：不强制则点月无效）。
 */
function ensureThronePanelInteractive(dropdown: Element): void {
  if (!(dropdown instanceof HTMLElement)) return;
  if (!String(dropdown.className || '').includes('throne-biz-date-range-picker-panel')) return;
  const parent = dropdown.parentElement;
  if (!parent) return;
  const view = dropdown.ownerDocument.defaultView;
  const cs = view?.getComputedStyle(parent);
  const rect = dropdown.getBoundingClientRect();
  const stuck =
    !cs ||
    cs.opacity === '0' ||
    cs.pointerEvents === 'none' ||
    /appear-prepare|appear-start/.test(parent.className) ||
    rect.top < -500 ||
    rect.left < -500;
  if (!stuck) return;
  parent.style.setProperty('opacity', '1', 'important');
  parent.style.setProperty('pointer-events', 'auto', 'important');
  parent.style.setProperty('transform', 'none', 'important');
  if (rect.top < -500 || rect.left < -500 || rect.width === 0) {
    parent.style.setProperty('left', '120px', 'important');
    parent.style.setProperty('top', '120px', 'important');
  }
}

function clickUdPanelValue(dropdown: Element, value: string): boolean {
  ensureThronePanelInteractive(dropdown);
  const wanted = normalizeLabel(value);
  const cells = udPanelCells(dropdown);
  const exact = cells.filter((cell) => {
    const text = normalizeLabel(cell.textContent ?? '');
    const data = cell.getAttribute('data-value') ?? cell.getAttribute('data-cy') ?? '';
    return text === wanted || data === value || text === `${wanted}年` || text === `${wanted}月` ||
      (wanted.length <= 2 && /^\d+$/.test(wanted) && (text === `${wanted.padStart(2, '0')}月` || text === `${Number(wanted)}月`));
  });
  if (exact.length !== 1) return false;
  const cell = exact[0]!;
  const target = cell.querySelector<HTMLElement>('.ud__picker__cell-interactive-area, .ud__picker__cell__inner') ?? cell;
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  target.click();
  return true;
}

function headerYear(dropdown: Element): number | null {
  const btn = [...dropdown.querySelectorAll<HTMLElement>('.ud__picker-panel-header-btn')]
    .map((node) => normalizeLabel(node.textContent ?? ''))
    .find((text) => /^\d{4}年?$/.test(text) && text.length <= 6);
  const header = btn ?? [...dropdown.querySelectorAll<HTMLElement>('*')]
    .map((node) => normalizeLabel(node.textContent ?? ''))
    .find((text) => /^\d{4}年?$/.test(text) && text.length <= 6);
  if (!header) return null;
  const match = /^(\d{4})/.exec(header);
  return match ? Number(match[1]) : null;
}

async function ensureUdPickerYear(dropdown: Element, document: Document, year: string): Promise<boolean> {
  const target = Number(year);
  if (!Number.isFinite(target)) return false;
  if (headerYear(dropdown) === target) return true;
  if (clickUdPanelValue(dropdown, year)) {
    await nextFrames(1);
    return true;
  }
  // 小鹏 throne：左右翻年按钮带 data-icon LeftBoldOutlined / RightBoldOutlined。
  for (let step = 0; step < 40; step += 1) {
    const panel = visibleUdPickerDropdown(document) ?? dropdown;
    ensureThronePanelInteractive(panel);
    const current = headerYear(panel);
    if (current === target) return true;
    if (current == null) break;
    const left = panel.querySelector<HTMLElement>('.ud__picker-panel-header-icon [data-icon="LeftBoldOutlined"]')
      ?.closest<HTMLElement>('button, .ud__picker-panel-header-icon');
    const right = panel.querySelector<HTMLElement>('.ud__picker-panel-header-icon [data-icon="RightBoldOutlined"]')
      ?.closest<HTMLElement>('button, .ud__picker-panel-header-icon');
    const control = current > target ? left : right;
    if (!control) break;
    control.click();
    // React may already have committed the new year. Waiting for frames plus a
    // fixed timer on every step consumes the action budget in background pages.
    // Verify the state change instead; keep the existing bounded/cancellable wait.
    const changed = await waitFor(() => {
      const next = headerYear(visibleUdPickerDropdown(document) ?? dropdown);
      return next !== null && next !== current;
    }, STEP_TIMEOUT_MS);
    if (!changed) break;
  }
  if (headerYear(visibleUdPickerDropdown(document) ?? dropdown) === target) return true;

  // 点标题「2026年」展开年列表再点年份。
  const yearHeader = [...(visibleUdPickerDropdown(document) ?? dropdown).querySelectorAll<HTMLElement>('.ud__picker-panel-header-btn')]
    .find((node) => /^\d{4}年?$/.test(normalizeLabel(node.textContent ?? '')));
  yearHeader?.click();
  await nextFrames(1);
  const panel = visibleUdPickerDropdown(document) ?? dropdown;
  if (clickUdPanelValue(panel, year)) {
    await nextFrames(1);
    return true;
  }
  return headerYear(visibleUdPickerDropdown(document) ?? dropdown) === target;
}

/**
 * Formily / Universe Design 区间年月：`.ud__picker-rangeInput` 内两个 input。
 * 点开 `.ud__picker-dropdown` 后点选年／月单元格；支持「至今」。
 */
async function fillFeishuUdRangeMonth(
  entry: ControlEntry,
  value: string,
  overwrite: boolean,
): Promise<ControlResult> {
  const presentValue = entry.descriptor.datePresentValue;
  const selectingPresent = Boolean(presentValue && normalizeLabel(value) === normalizeLabel(presentValue));
  const match = selectingPresent ? null : /^(\d{4})-(\d{2})$/.exec(value);
  if (!selectingPresent && !match) return failResult('PRECISION_MISMATCH', '年月区间需要 YYYY-MM 或已验证的“至今”选项');
  const year = match?.[1] ?? '';
  const month = match?.[2] ?? '';
  if (!selectingPresent && (Number(month) < 1 || Number(month) > 12)) {
    return failResult('PRECISION_MISMATCH', '月份不合法');
  }

  const input = entry.primary instanceof HTMLInputElement
    ? entry.primary
    : entry.primary.querySelector('input');
  if (!(input instanceof HTMLInputElement)) {
    return failResult('UNSUPPORTED_WIDGET', '找不到区间年月输入框');
  }
  const rangeRoot = findFeishuUdRangeRoot(input) ?? input.closest('.ud__picker');
  if (!rangeRoot) return failResult('UNSUPPORTED_WIDGET', '找不到 UD 区间年月容器');

  const current = readCurrentValue(entry).trim();
  if (selectingPresent && normalizeLabel(current) === normalizeLabel(presentValue!)) {
    return okResult('VALUE_ALREADY_EQUAL', '网页上已经选择了“至今”');
  }
  if (!selectingPresent && (current === value || current === `${year}-${month}` || current === `${year}/${month}` || current === `${year}年${Number(month)}月`)) {
    return okResult('VALUE_ALREADY_EQUAL', '网页上已经是这个年月');
  }
  if (current && !overwrite) return failResult('EXISTING_VALUE', '网页已有不同年月，已保留原值');

  const document = input.ownerDocument;
  if (visibleUdPickerDropdown(document)) {
    await closeFeishuPicker(input);
    await waitFor(() => visibleUdPickerDropdown(document) === null, 250);
  }

  // 小鹏实站：input 外包层是 `.ud__input`，再外才是 `.throne-biz-date-range-picker-input`。
  // `closest('throne..., .ud__input')` 会先命中内层 ud__input；点它打不开面板 → TIMEOUT。
  // 必须优先点 throne 壳（实站：shell 打开后带 ud__dropdown-open，月格可直接点选）。
  const shell = (
    input.closest('.throne-biz-date-range-picker-input') ??
    input.closest('.ud__picker-inputWrapper, .ud__picker-input') ??
    input.closest('.ud__input')
  ) as HTMLElement | null;
  const openTarget = shell && shell !== input ? shell : input;
  const fireOpen = (): void => {
    // 只 focus，不要在点开壳后再 input.click()：
    // 小鹏实站 shell→再 click input 会立刻关掉面板（panelN=0）→ 整轮 TIMEOUT。
    input.focus({ preventScroll: true });
    const rect = openTarget.getBoundingClientRect();
    const x = rect.left + Math.max(rect.width / 2, 1);
    const y = rect.top + Math.max(rect.height / 2, 1);
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const) {
      if (type.startsWith('pointer')) {
        openTarget.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0,
        }));
      } else {
        openTarget.dispatchEvent(new MouseEvent(type, {
          bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, view: input.ownerDocument.defaultView,
        }));
      }
    }
  };
  let dropdown: HTMLElement | null = null;
  for (let attempt = 0; attempt < 4 && !dropdown; attempt += 1) {
    if (attempt > 0) {
      await closeFeishuPicker(input);
      await delay(120);
    }
    rangeRoot.scrollIntoView?.({ block: 'center', inline: 'nearest' });
    await nextFrames(2);
    await delay(80);
    // 实站：结束端合成点击常打不开；先点同区间开始端再切到当前 input（仍用异步等待，勿 busy-wait）。
    if (attempt >= 2) {
      const inputs = feishuUdRangeInputs(rangeRoot);
      const startInput = inputs[0];
      const startShell = startInput
        ? ((startInput.closest('.throne-biz-date-range-picker-input') ??
          startInput.closest('.ud__picker-inputWrapper, .ud__picker-input') ??
          startInput.closest('.ud__input')) as HTMLElement | null)
        : null;
      if (startShell && startShell !== openTarget) {
        startShell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        startShell.click();
        await delay(200);
      }
    }
    fireOpen();
    await waitFor(() => visibleUdPickerDropdown(document) !== null, OPEN_TIMEOUT_MS);
    dropdown = visibleUdPickerDropdown(document);
    if (dropdown) ensureThronePanelInteractive(dropdown);
  }
  if (!dropdown) {
    await closeFeishuPicker(input);
    return failResult('TIMEOUT', 'UD 年月选择器没有在 2 秒内打开');
  }
  ensureThronePanelInteractive(dropdown);

  if (selectingPresent) {
    const presentCells = udPanelCells(dropdown)
      .filter((node) => {
        const text = normalizeLabel(node.textContent ?? '');
        const cy = node.getAttribute('data-cy') ?? '';
        return cy === '-' || text === normalizeLabel(presentValue!) || text === '至今' || text === '现在' || text === 'Present';
      });
    if (presentCells.length !== 1) {
      await closeFeishuPicker(input);
      return failResult('AMBIGUOUS_OPTION', '无法唯一定位“至今”选项');
    }
    const presentCell = presentCells[0]!;
    presentCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    presentCell.click();
    // 实站／夹具都可能在 click 里异步写回；等输入框出现「至今」再关层。
    await waitFor(
      () => normalizeLabel(readCurrentValue(entry)) === normalizeLabel(presentValue!),
      800,
    );
  } else {
    // 实站常见：一打开就是「2026年」标题 + 01月…12月网格。先对齐年份，再直接点月。
    const monthPanel = visibleUdPickerDropdown(document) ?? dropdown;
    const monthLabels = [
      month,
      `${month}月`,
      String(Number(month)),
      `${Number(month)}月`,
      MONTHS[Number(month) - 1]!,
    ];
    const monthGridReady = monthLabels.some((label) => {
      const wanted = normalizeLabel(label);
      return udPanelCells(monthPanel).some((cell) => {
        const text = normalizeLabel(cell.textContent ?? '');
        return text === wanted || text === `${wanted}月` || text === `${wanted.padStart(2, '0')}月`;
      });
    });
    if (monthGridReady) {
      if (!(await ensureUdPickerYear(monthPanel, document, year))) {
        await closeFeishuPicker(input);
        return failResult('AMBIGUOUS_OPTION', `找不到年份 ${year}`);
      }
      const panel = visibleUdPickerDropdown(document) ?? dropdown;
      if (!monthLabels.some((label) => clickUdPanelValue(panel, label))) {
        await closeFeishuPicker(input);
        return failResult('AMBIGUOUS_OPTION', `找不到月份 ${month}`);
      }
    } else if (!clickUdPanelValue(dropdown, year)) {
      if (!(await ensureUdPickerYear(dropdown, document, year))) {
        await closeFeishuPicker(input);
        return failResult('AMBIGUOUS_OPTION', `找不到年份 ${year}`);
      }
      await nextFrames(2);
      await delay(60);
      const panel = visibleUdPickerDropdown(document) ?? dropdown;
      if (!monthLabels.some((label) => clickUdPanelValue(panel, label))) {
        await closeFeishuPicker(input);
        return failResult('AMBIGUOUS_OPTION', `找不到月份 ${month}`);
      }
    } else {
      await nextFrames(2);
      await delay(60);
      const panel = visibleUdPickerDropdown(document) ?? dropdown;
      if (!monthLabels.some((label) => clickUdPanelValue(panel, label))) {
        await closeFeishuPicker(input);
        return failResult('AMBIGUOUS_OPTION', `找不到月份 ${month}`);
      }
    }
  }

  await nextFrames(2);
  await delay(80);
  await closeFeishuPicker(input);
  const after = readCurrentValue(entry).trim();
  if (selectingPresent) {
    if (normalizeLabel(after) !== normalizeLabel(presentValue!)) {
      return failResult('VALIDATION_FAILED', '选择“至今”后网页没有回显');
    }
    return okResult('FILLED_VERIFIED', '');
  }
  if (!(after === value || after === `${year}-${month}` || after === `${year}/${month}` || after.includes(year) && after.includes(String(Number(month))))) {
    return failResult('VALIDATION_FAILED', '点选年月后网页没有回显目标值');
  }
  return okResult('FILLED_VERIFIED', '');
}

function exactDataValue(root: Element, selector: string, value: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(selector)]
    .filter(isVisible)
    .filter((item) => (item.getAttribute('data-cy') ?? normalizeLabel(item.textContent ?? '')) === value);
}

async function closeFeishuPicker(element: HTMLElement): Promise<void> {
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  element.blur();
  element.ownerDocument.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await nextFrames(1);
}

async function openFeishuPeriodPicker(
  root: Element,
  label: HTMLElement,
  input: HTMLElement,
): Promise<HTMLElement | null> {
  const document = input.ownerDocument;
  // 连续处理多条经历时，先清理上一条记录可能残留的弹层和焦点。
  if (visibleFeishuDropdown(document, '.atsx-date-picker-period-month-panel')) {
    await closeFeishuPicker(input);
    await waitFor(
      () => visibleFeishuDropdown(document, '.atsx-date-picker-period-month-panel') === null,
      250,
    );
  }

  const opened = () => visibleFeishuDropdown(document, '.atsx-date-picker-period-month-panel');
  const activate = (target: HTMLElement) => {
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    target.click();
  };

  // ATSX 的动态新增记录有时第一次只切换起止端焦点；分阶段尝试标签、
  // 整个区间控件和隐藏输入框，每一步都先观察是否已经成功打开。
  label.focus({ preventScroll: true });
  activate(label);
  if (await waitFor(() => opened() !== null, 350)) return opened();

  activate(root as HTMLElement);
  if (await waitFor(() => opened() !== null, 550)) return opened();

  input.focus({ preventScroll: true });
  activate(input);
  if (await waitFor(() => opened() !== null, OPEN_TIMEOUT_MS - 900)) return opened();
  return null;
}

/** 飞书把一段起止年月放在同一个控件内；descriptor.datePart 指定本次操作左端还是右端。 */
async function fillFeishuPeriodMonth(
  entry: ControlEntry,
  value: string,
  overwrite: boolean,
): Promise<ControlResult> {
  const presentValue = entry.descriptor.datePresentValue;
  const selectingPresent = Boolean(presentValue && normalizeLabel(value) === normalizeLabel(presentValue));
  const match = selectingPresent ? null : /^(\d{4})-(\d{2})$/.exec(value);
  if (!selectingPresent && !match) return failResult('PRECISION_MISMATCH', '年月区间需要 YYYY-MM 或已验证的“至今”选项');
  const year = match?.[1] ?? '';
  const month = match?.[2] ?? '';
  if (!selectingPresent && (Number(month) < 1 || Number(month) > 12)) {
    return failResult('PRECISION_MISMATCH', '月份不合法');
  }

  const current = readCurrentValue(entry).trim();
  if (selectingPresent && normalizeLabel(current) === normalizeLabel(presentValue!)) {
    return okResult('VALUE_ALREADY_EQUAL', '网页上已经选择了“至今”');
  }
  if (!selectingPresent && hasMonthValue(current, value)) return okResult('VALUE_ALREADY_EQUAL', '网页上已经是这个年月');
  if (current && !overwrite) return failResult('EXISTING_VALUE', '网页已有不同年月，已保留原值');

  const root = entry.primary.closest('.atsx-date-picker-period-month');
  const labels = root?.querySelectorAll<HTMLElement>('.atsx-date-picker-period-month-label') ?? [];
  const index = entry.descriptor.datePart?.edge === 'end' ? 1 : 0;
  const label = labels[index] ?? null;
  if (!root || labels.length !== 2 || !label || !isVisible(label)) {
    return failResult('UNSUPPORTED_WIDGET', '无法唯一定位年月区间的起止端');
  }

  const dropdown = await openFeishuPeriodPicker(root, label, entry.primary as HTMLElement);
  if (!dropdown) {
    await closeFeishuPicker(entry.primary as HTMLElement);
    return failResult('TIMEOUT', '年月选择器没有在 2 秒内打开');
  }

  const lists = [...dropdown.querySelectorAll<HTMLElement>('.atsx-date-picker-period-month-panel-list')]
    .filter(isVisible);
  if (lists.length !== 2) {
    await closeFeishuPicker(entry.primary);
    return failResult('UNSUPPORTED_WIDGET', '年月选择器的年份和月份列表不完整');
  }
  if (selectingPresent) {
    const presentOptions = [...lists[0]!.querySelectorAll<HTMLElement>('.atsx-date-picker-period-month-panel-list-item')]
      .filter(isVisible)
      .filter((item) => item.getAttribute('data-cy') === '-' || normalizeLabel(item.textContent ?? '') === normalizeLabel(presentValue!));
    if (presentOptions.length !== 1) {
      await closeFeishuPicker(entry.primary);
      return failResult('AMBIGUOUS_OPTION', '无法唯一定位“至今”选项');
    }
    presentOptions[0]!.click();
    await nextFrames(2);
    await delay(60);
    if (!entry.primary.isConnected) return failResult('STALE_PAGE', '选择“至今”后网页替换了节点');
    if (normalizeLabel(readCurrentValue(entry)) !== normalizeLabel(presentValue!)) {
      await closeFeishuPicker(entry.primary);
      return failResult('VALIDATION_FAILED', '选择“至今”后网页没有回显该状态');
    }
    await closeFeishuPicker(entry.primary);
    return okResult('FILLED_VERIFIED', '');
  }
  const years = exactDataValue(lists[0]!, '.atsx-date-picker-period-month-panel-list-item', year);
  const months = exactDataValue(lists[1]!, '.atsx-date-picker-period-month-panel-list-item', month);
  if (years.length !== 1 || months.length !== 1) {
    await closeFeishuPicker(entry.primary);
    return failResult('AMBIGUOUS_OPTION', '年月选择器中找不到唯一对应的年份或月份');
  }
  years[0]!.click();
  await nextFrames(1);
  months[0]!.click();
  await nextFrames(2);
  await delay(60);
  if (!entry.primary.isConnected) return failResult('STALE_PAGE', '选择年月后网页替换了节点');
  if (!hasMonthValue(readCurrentValue(entry), value)) {
    await closeFeishuPicker(entry.primary);
    return failResult('VALIDATION_FAILED', '选择年月后网页没有回显目标值');
  }
  await closeFeishuPicker(entry.primary);
  return okResult('FILLED_VERIFIED', '');
}

/** UD year panel is distinct from the older ATSX calendar. */
async function fillFeishuUdYear(entry: ControlEntry, value: string): Promise<ControlResult> {
  const input = entry.primary as HTMLInputElement;
  const document = input.ownerDocument;
  const panels = () => [...document.querySelectorAll<HTMLElement>('.ud__picker-date-panel')]
    .filter(panel => isVisible(panel) && panel.querySelector('.ud__picker-year-panel') !== null)
    .filter(panel => {
      for (let node: HTMLElement | null = panel; node && node !== document.body; node = node.parentElement) {
        if (/\b(?:ud-slide-up-leave|ud-slide-down-leave)\b/.test(node.className)) return false;
      }
      return true;
    });
  const before = new Set(panels());
  // Do not bind an unrelated already-open year portal.
  const panel = () => {
    const opened = panels().filter(node => !before.has(node));
    return opened.length === 1 ? opened[0]! : null;
  };
  const target = input.closest<HTMLElement>('.ud__picker-inputWrapper') ?? input;
  input.scrollIntoView({block: 'center', inline: 'nearest'});
  input.focus({preventScroll: true});
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    target.dispatchEvent(type.startsWith('pointer')
      ? new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse'})
      : new MouseEvent(type, {bubbles: true, cancelable: true}));
  }
  if (!await waitFor(() => panel() !== null, OPEN_TIMEOUT_MS)) {
    await closeFeishuPicker(input);
    return failResult('TIMEOUT', '未确认当前控件的 UD 年份面板');
  }
  for (let step = 0; step < 20; step += 1) {
    const current = panel();
    if (!current || !input.isConnected) return failResult('STALE_PAGE', '年份选择器已变化');
    const cells = [...current.querySelectorAll<HTMLElement>('.ud__picker-year-panel-cell')]
      .filter(isVisible)
      .filter(cell => !/disabled/.test(cell.className) && cell.getAttribute('aria-disabled') !== 'true')
      .filter(cell => normalizeLabel(cell.textContent ?? '') === value);
    if (cells.length === 1) {
      const cell = cells[0]!.querySelector<HTMLElement>('.ud__picker__cell-interactive-area') ?? cells[0]!;
      cell.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true}));
      cell.click();
      await waitFor(() => readCurrentValue(entry).trim() === value, 1000);
      await closeFeishuPicker(input);
      await delay(180);
      if (!input.isConnected) return failResult('STALE_PAGE', '选择年份后网页替换了节点');
      return readCurrentValue(entry).trim() === value
        ? okResult('FILLED_VERIFIED', '已确认年份关闭后保留')
        : failResult('VALIDATION_FAILED', '关闭年份面板后未保留目标值', {code: 'readback_mismatch', stage: 'verify'});
    }
    const header = current.querySelector('.ud__picker-panel-header-btn')?.textContent ?? '';
    const range = /(\d{4})\s*-\s*(\d{4})/.exec(header);
    if (cells.length > 1 || !range || (Number(value) >= Number(range[1]) && Number(value) <= Number(range[2]))) {
      await closeFeishuPicker(input);
      return failResult('AMBIGUOUS_OPTION', '年份不存在、禁用或不能唯一确认');
    }
    const icon = Number(value) < Number(range[1]) ? 'LeftBoldOutlined' : 'RightBoldOutlined';
    const buttons = [...current.querySelectorAll<HTMLElement>(`.ud__picker-panel-header-icon`)]
      .filter(button => isVisible(button) && button.querySelector(`[data-icon="${icon}"]`) !== null &&
        !button.hasAttribute('disabled') && button.getAttribute('aria-disabled') !== 'true');
    if (buttons.length !== 1) {
      await closeFeishuPicker(input);
      return failResult('AMBIGUOUS_OPTION', '无法唯一定位年份翻页按钮');
    }
    buttons[0]!.click();
    if (!await waitFor(() => (panel()?.querySelector('.ud__picker-panel-header-btn')?.textContent ?? header) !== header, 600)) break;
  }
  await closeFeishuPicker(input);
  return failResult('TIMEOUT', '年份翻页未到达目标范围');
}

/** 飞书获奖时间使用只选择年份的面板。 */
async function fillFeishuYear(
  entry: ControlEntry,
  value: string,
  overwrite: boolean,
): Promise<ControlResult> {
  if (!/^\d{4}$/.test(value)) return failResult('PRECISION_MISMATCH', '年份选择器需要 YYYY');
  const input = entry.primary as HTMLInputElement;
  const current = readCurrentValue(entry).trim();
  if (current === value) return okResult('VALUE_ALREADY_EQUAL', '网页上已经是这个年份');
  if (current && !overwrite) return failResult('EXISTING_VALUE', '网页已有不同年份，已保留原值');

  if (input.closest('.ud__picker')) return fillFeishuUdYear(entry, value);

  input.focus({ preventScroll: true });
  input.click();
  const opened = await waitFor(
    () => visibleFeishuDropdown(input.ownerDocument, '.atsx-date-picker-panel-body-year') !== null,
    OPEN_TIMEOUT_MS,
  );
  if (!opened) return failResult('TIMEOUT', '年份选择器没有在 2 秒内打开');

  for (let step = 0; step < 20; step += 1) {
    const dropdown = visibleFeishuDropdown(input.ownerDocument, '.atsx-date-picker-panel-body-year');
    if (!dropdown) return failResult('STALE_PAGE', '年份选择器已意外关闭');
    const matches = exactDataValue(dropdown, '.atsx-date-picker-panel-body-cell-content', value);
    if (matches.length === 1) {
      matches[0]!.click();
      await nextFrames(2);
      await delay(60);
      if (readCurrentValue(entry).trim() !== value) {
        return failResult('VALIDATION_FAILED', '选择年份后网页没有回显目标值');
      }
      return okResult('FILLED_VERIFIED', '');
    }
    if (matches.length > 1) {
      await closeFeishuPicker(input);
      return failResult('AMBIGUOUS_OPTION', '年份面板出现了重复目标年份');
    }
    const rangeText = normalizeLabel(dropdown.querySelector('.atsx-date-picker-panel-header-title')?.textContent ?? '');
    const range = /^(\d{4})-(\d{4})$/.exec(rangeText);
    if (!range) {
      await closeFeishuPicker(input);
      return failResult('UNSUPPORTED_WIDGET', '无法读取年份面板范围');
    }
    const direction = Number(value) < Number(range[1]) ? 'prev' : 'next';
    const buttons = [...dropdown.querySelectorAll<HTMLElement>(`.atsx-date-picker-panel-header [data-cy="${direction}"]`)]
      .filter(isVisible);
    if (buttons.length !== 1) {
      await closeFeishuPicker(input);
      return failResult('AMBIGUOUS_OPTION', '无法唯一定位年份翻页按钮');
    }
    buttons[0]!.click();
    await nextFrames(1);
  }
  await closeFeishuPicker(input);
  return failResult('TIMEOUT', '翻页后仍未找到目标年份');
}

function feishuMonthPanelOpen(document: Document): HTMLElement | null {
  return visibleFeishuDropdown(document, '.atsx-date-picker-period-month-panel')
    ?? visibleFeishuDropdown(document, '.atsx-date-picker-panel-body-month')
    ?? visibleFeishuDropdown(document, '.atsx-date-picker-month-panel');
}

/** 飞书单月选择器（出生日期等，占位 YYYY-MM）。 */
async function fillFeishuMonth(
  entry: ControlEntry,
  value: string,
  overwrite: boolean,
): Promise<ControlResult> {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return failResult('PRECISION_MISMATCH', '单月选择器需要 YYYY-MM');
  const year = match[1]!;
  const month = match[2]!;
  if (Number(month) < 1 || Number(month) > 12) return failResult('PRECISION_MISMATCH', '月份不合法');

  const input = entry.primary as HTMLInputElement;
  // 蔚来等 Formily／UD：`.ud__picker-input` + `.ud__picker-dropdown` 月格（01月…），
  // 与区间共用打开／点选路径；旧 atsx 面板仍走下方逻辑。
  if (
    input.classList.contains('ud__picker-input') ||
    input.closest('.ud__picker') !== null ||
    String(input.className || '').includes('ud__picker-input')
  ) {
    return fillFeishuUdRangeMonth(entry, value, overwrite);
  }

  const current = readCurrentValue(entry).trim().replace(/\//g, '-');
  if (hasMonthValue(current, value)) return okResult('VALUE_ALREADY_EQUAL', '网页上已经是这个年月');
  if (current && !overwrite) return failResult('EXISTING_VALUE', '网页已有不同年月，已保留原值');

  input.focus({ preventScroll: true });
  input.click();
  const opened = await waitFor(() => feishuMonthPanelOpen(input.ownerDocument) !== null, OPEN_TIMEOUT_MS);
  const dropdown = feishuMonthPanelOpen(input.ownerDocument);
  if (!opened || !dropdown) return failResult('TIMEOUT', '单月选择器没有在 2 秒内打开');

  // 变体 A：与区间控件相同的年/月双列表。
  const lists = [...dropdown.querySelectorAll<HTMLElement>('.atsx-date-picker-period-month-panel-list')]
    .filter(isVisible);
  if (lists.length === 2) {
    const years = exactDataValue(lists[0]!, '.atsx-date-picker-period-month-panel-list-item', year);
    const months = exactDataValue(lists[1]!, '.atsx-date-picker-period-month-panel-list-item', month);
    if (years.length !== 1 || months.length !== 1) {
      await closeFeishuPicker(input);
      return failResult('AMBIGUOUS_OPTION', '单月选择器中找不到唯一对应的年份或月份');
    }
    years[0]!.click();
    await nextFrames(1);
    months[0]!.click();
    await nextFrames(2);
    await delay(60);
    if (!hasMonthValue(readCurrentValue(entry).replace(/\//g, '-'), value)) {
      await closeFeishuPicker(input);
      return failResult('VALIDATION_FAILED', '选择年月后网页没有回显目标值');
    }
    await closeFeishuPicker(input);
    return okResult('FILLED_VERIFIED', '');
  }

  // 变体 B：年月面板——先定位年份标题，再点月份单元格。
  for (let step = 0; step < 24; step += 1) {
    const panel = feishuMonthPanelOpen(input.ownerDocument);
    if (!panel) return failResult('STALE_PAGE', '单月选择器已意外关闭');
    const title = normalizeLabel(
      panel.querySelector('.atsx-date-picker-panel-header-title, .atsx-date-picker-month-panel-year-btn')?.textContent ?? '',
    );
    const titleYear = /^(\d{4})/.exec(title)?.[1] ?? '';
    if (titleYear && titleYear !== year) {
      const direction = Number(year) < Number(titleYear) ? 'prev' : 'next';
      const buttons = [...panel.querySelectorAll<HTMLElement>(
        `.atsx-date-picker-panel-header [data-cy="${direction}"], .atsx-date-picker-month-panel-${direction}-btn`,
      )].filter(isVisible);
      if (buttons.length !== 1) {
        await closeFeishuPicker(input);
        return failResult('AMBIGUOUS_OPTION', '无法唯一定位单月选择器翻年按钮');
      }
      buttons[0]!.click();
      await nextFrames(1);
      continue;
    }
    const monthMatches = [
      ...exactDataValue(panel, '.atsx-date-picker-panel-body-cell-content', month),
      ...exactDataValue(panel, '.atsx-date-picker-period-month-panel-list-item', month),
      ...[...panel.querySelectorAll<HTMLElement>('.atsx-date-picker-cell-inner, .atsx-date-picker-month-panel-month')]
        .filter(isVisible)
        .filter((item) => (item.getAttribute('data-cy') ?? normalizeLabel(item.textContent ?? '')) === month
          || normalizeLabel(item.textContent ?? '') === String(Number(month))),
    ];
    const unique = [...new Map(monthMatches.map((item) => [item, item])).keys()];
    if (unique.length !== 1) {
      await closeFeishuPicker(input);
      return failResult('AMBIGUOUS_OPTION', '单月选择器中找不到唯一对应的月份');
    }
    unique[0]!.click();
    await nextFrames(2);
    await delay(60);
    if (!hasMonthValue(readCurrentValue(entry).replace(/\//g, '-'), value)) {
      await closeFeishuPicker(input);
      return failResult('VALIDATION_FAILED', '选择年月后网页没有回显目标值');
    }
    await closeFeishuPicker(input);
    return okResult('FILLED_VERIFIED', '');
  }
  await closeFeishuPicker(input);
  return failResult('TIMEOUT', '翻页后仍未找到目标年月');
}

export async function fillDatePicker(
  entry: ControlEntry,
  value: string,
  overwrite: boolean,
): Promise<ControlResult> {
  if (entry.datePickerKind === 'beisen-phoenix-month') {
    return fillBeisenDatePicker(entry, value, overwrite);
  }
  if (entry.datePickerKind === 'beisen-phoenix-day') {
    return fillBeisenDayPicker(entry, value, overwrite);
  }
  if (entry.datePickerKind === 'feishu-period-month') {
    return fillFeishuPeriodMonth(entry, value, overwrite);
  }
  if (entry.datePickerKind === 'feishu-ud-range-month') {
    return fillFeishuUdRangeMonth(entry, value, overwrite);
  }
  if (entry.datePickerKind === 'feishu-year') {
    return fillFeishuYear(entry, value, overwrite);
  }
  if (entry.datePickerKind === 'feishu-month') {
    return fillFeishuMonth(entry, value, overwrite);
  }
  if (entry.datePickerKind === 'moka-month' || entry.datePickerKind === 'moka-day') {
    return fillMokaDatePicker(entry, value, overwrite);
  }
  return failResult('UNSUPPORTED_WIDGET', '没有可验证的日期组件驱动');
}
