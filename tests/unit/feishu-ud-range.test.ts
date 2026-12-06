import { expect, it } from 'vitest';
import { PERIOD_FIELD_LABEL } from '../../src/content/adapters/feishu-ud-range';

/**
 * 与 feishu-ud-range.ts 判定规则对齐的轻量复现（无 jsdom）。
 * 优先级：显式 range 类 → .ud__picker 内双 input／分隔 → 起止表单项双 input。
 */
function isUdRangeByStructure(flags: {
  hasExplicitRangeClass: boolean;
  insideUdPicker: boolean;
  inputCount: number;
  hasSeparator: boolean;
  periodLabel: boolean;
}): boolean {
  if (flags.hasExplicitRangeClass) return true;
  if (flags.insideUdPicker) {
    if (flags.hasSeparator) return true;
    return flags.inputCount >= 2;
  }
  return flags.periodLabel && flags.inputCount >= 2;
}

it('rejects bare single-month ud__picker', () => {
  expect(isUdRangeByStructure({
    hasExplicitRangeClass: false, insideUdPicker: true, inputCount: 1, hasSeparator: false, periodLabel: false,
  })).toBe(false);
});

it('accepts live-like dual input + separator without rangeInput class', () => {
  expect(isUdRangeByStructure({
    hasExplicitRangeClass: false, insideUdPicker: true, inputCount: 2, hasSeparator: true, periodLabel: false,
  })).toBe(true);
});

it('accepts dual inputs inside ud__picker even without separator class', () => {
  expect(isUdRangeByStructure({
    hasExplicitRangeClass: false, insideUdPicker: true, inputCount: 2, hasSeparator: false, periodLabel: false,
  })).toBe(true);
});

it('accepts explicit range class', () => {
  expect(isUdRangeByStructure({
    hasExplicitRangeClass: true, insideUdPicker: false, inputCount: 0, hasSeparator: false, periodLabel: false,
  })).toBe(true);
});

it('accepts period-labeled form item with dual inputs and no ud__picker', () => {
  expect(isUdRangeByStructure({
    hasExplicitRangeClass: false, insideUdPicker: false, inputCount: 2, hasSeparator: false, periodLabel: true,
  })).toBe(true);
});

it('rejects dual inputs without picker and without period label', () => {
  expect(isUdRangeByStructure({
    hasExplicitRangeClass: false, insideUdPicker: false, inputCount: 2, hasSeparator: false, periodLabel: false,
  })).toBe(false);
});

it('period label pattern matches 起止时间', () => {
  expect(PERIOD_FIELD_LABEL.test('起止时间')).toBe(true);
  expect(PERIOD_FIELD_LABEL.test('专业')).toBe(false);
});
