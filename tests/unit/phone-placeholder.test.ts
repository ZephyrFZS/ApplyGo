import { expect, it } from 'vitest';
import {
  isFictionalPhonePlaceholder,
  isPhoneFieldLabel,
  shouldPreserveExistingPhone,
} from '../../src/shared/normalize';

it('recognizes all-zero demo phones and phone-like labels', () => {
  expect(isFictionalPhonePlaceholder('00000000000')).toBe(true);
  expect(isFictionalPhonePlaceholder('000-0000-0000')).toBe(true);
  expect(isFictionalPhonePlaceholder('00000000001')).toBe(false);
  expect(isFictionalPhonePlaceholder('0000000')).toBe(false);
  expect(isFictionalPhonePlaceholder('13900001111')).toBe(false);
  expect(isPhoneFieldLabel('手机号')).toBe(true);
  expect(isPhoneFieldLabel('联系手机*')).toBe(true);
  expect(isPhoneFieldLabel('紧急联系人电话')).toBe(true);
  expect(isPhoneFieldLabel('Mobile Phone')).toBe(true);
  expect(isPhoneFieldLabel('邮箱')).toBe(false);
});

it('preserves a real page phone when the resume value is a zero placeholder', () => {
  expect(shouldPreserveExistingPhone('手机号', '13900001111', '00000000000')).toBe(true);
  expect(shouldPreserveExistingPhone('联系电话', '13800138000', '00000000000')).toBe(true);
  // overwrite path: still preserve
  expect(shouldPreserveExistingPhone('手机号码', '13900001111', '00000000000')).toBe(true);
});

it('still allows empty-page demo fills and equal/placeholder-to-placeholder cases', () => {
  expect(shouldPreserveExistingPhone('手机号', '', '00000000000')).toBe(false);
  expect(shouldPreserveExistingPhone('手机号', '00000000000', '00000000000')).toBe(false);
  expect(shouldPreserveExistingPhone('手机号', '00000000000', '00000000001')).toBe(false);
  expect(shouldPreserveExistingPhone('邮箱', 'a@example.com', '00000000000')).toBe(false);
  expect(shouldPreserveExistingPhone('手机号', '13900001111', '13800138000')).toBe(false);
});
