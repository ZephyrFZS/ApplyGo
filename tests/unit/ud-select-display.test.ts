import { expect, it } from 'vitest';

/**
 * 与 custom-select / feishu visiblePopupFor 的 UD 打开／关闭判定对齐。
 * 完整 displayedSelectValue DOM 回读由实站／e2e 验收；本仓 unit 无 jsdom。
 */
function isUdDropdownEffectivelyClosedClass(className: string): boolean {
  if (className.includes('ud__select__dropdown-hidden')) return true;
  const leaving = /\b(?:ud-slide-up-leave|ud-slide-down-leave|slide-up-leave|slide-down-leave)\b/.test(className);
  const entering = /\b(?:ud-slide-up-enter|ud-slide-down-enter|slide-up-enter|slide-down-enter)\b/.test(className);
  return leaving && !entering;
}

function isOpenUdSelectDropdownClass(className: string): boolean {
  if (!/(?:^|\s)ud__select__dropdown(?:\s|$)/.test(className)) return false;
  return !isUdDropdownEffectivelyClosedClass(className);
}

it('treats leave-without-enter as closed even when dropdown-hidden is missing', () => {
  expect(isUdDropdownEffectivelyClosedClass(
    'ud__select__dropdown ud-slide-up-leave ud-slide-up-leave-start ud-slide-up',
  )).toBe(true);
  expect(isOpenUdSelectDropdownClass(
    'ud__select__dropdown ud-slide-up-leave ud-slide-up-leave-start ud-slide-up',
  )).toBe(false);
});

it('treats enter (and stable non-hidden) as open', () => {
  expect(isOpenUdSelectDropdownClass(
    'ud__select__dropdown ud-slide-up-enter ud-slide-up-enter-prepare ud-slide-up',
  )).toBe(true);
  expect(isOpenUdSelectDropdownClass(
    'ud__select__dropdown ud__select__dropdown-placement-bottomLeft',
  )).toBe(true);
  expect(isOpenUdSelectDropdownClass('ud__select__dropdown ud__select__dropdown-hidden')).toBe(false);
});
