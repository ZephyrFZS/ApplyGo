import { expect, it } from 'vitest';
import { normalizeLabel, normalizeText } from '../../src/shared/normalize';

/** 与 feishu.ts isAddButtonLabel 保持一致：实站「+ 添加」必须命中。 */
function isAddButtonLabel(text: string): boolean {
  return /^\+?\s*(?:添加|新增)$/u.test(normalizeText(text));
}

it('accepts Feishu campus empty-section labels including leading plus', () => {
  expect(isAddButtonLabel('添加')).toBe(true);
  expect(isAddButtonLabel('+ 添加')).toBe(true);
  expect(isAddButtonLabel('+添加')).toBe(true);
  expect(isAddButtonLabel('＋ 添加')).toBe(true);
  expect(isAddButtonLabel('新增')).toBe(true);
});

it('rejects the old exact normalizeLabel===添加 trap for plus-prefixed copy', () => {
  // 回归：normalizeLabel('+ 添加') === '添加' 为 false，旧适配器因此漏掉添加入口。
  expect(normalizeLabel('+ 添加')).toBe('+ 添加');
  expect(normalizeLabel('+ 添加') === '添加').toBe(false);
  expect(isAddButtonLabel('+ 添加')).toBe(true);
});

it('rejects unrelated buttons', () => {
  expect(isAddButtonLabel('添加学校全称')).toBe(false);
  expect(isAddButtonLabel('没有工作经历')).toBe(false);
  expect(isAddButtonLabel('保存')).toBe(false);
});
