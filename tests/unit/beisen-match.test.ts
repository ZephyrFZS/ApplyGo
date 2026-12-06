import { expect, it } from 'vitest';
import {
  beisenAdapter, isBeisenIndustryConstantLabel, isBeisenSingleAreaLabel,
} from '../../src/content/adapters/beisen';
import { normalizeLabel } from '../../src/shared/normalize';
import type { FieldDescriptor } from '../../src/shared/types';

/**
 * 与 beisen.isBeisenPhoenixDocument 规则对齐（本仓 unit 无 jsdom，只测判定布尔组合）。
 * 实站贝壳 campus.ke.com/form：有 Phoenix + _addButton；zhiye 仅需 Phoenix。
 */
function isBeisenPhoenixDocument(
  origin: string,
  opts: { hasPhoenix: boolean; hasAddButton: boolean },
): boolean {
  if (!opts.hasPhoenix) return false;
  if (/^https:\/\/([a-z0-9-]+\.)*zhiye\.com$/i.test(origin)) return true;
  return opts.hasAddButton;
}

it('matches zhiye.com when Phoenix form exists', () => {
  expect(isBeisenPhoenixDocument('https://beisen.zhiye.com', { hasPhoenix: true, hasAddButton: false })).toBe(true);
  expect(isBeisenPhoenixDocument('https://transsion.zhiye.com', { hasPhoenix: true, hasAddButton: true })).toBe(true);
});

it('matches campus.ke.com only with Phoenix and _addButton', () => {
  expect(isBeisenPhoenixDocument('https://campus.ke.com', { hasPhoenix: true, hasAddButton: true })).toBe(true);
  expect(isBeisenPhoenixDocument('https://campus.ke.com', { hasPhoenix: true, hasAddButton: false })).toBe(false);
  expect(isBeisenPhoenixDocument('https://campus.ke.com', { hasPhoenix: false, hasAddButton: true })).toBe(false);
});

it('does not match unrelated hosts without Beisen add-button marker', () => {
  expect(isBeisenPhoenixDocument('https://xiaopeng.jobs.feishu.cn', { hasPhoenix: true, hasAddButton: false })).toBe(false);
  expect(isBeisenPhoenixDocument('https://example.test', { hasPhoenix: true, hasAddButton: false })).toBe(false);
});

it('bindField keeps cross-section intent bindings (preferences label → workExperiences)', () => {
  const el = { closest: () => null } as unknown as Element;
  const desc = (label: string, section: FieldDescriptor['section']): FieldDescriptor => ({
    fieldId: `f-${label}`,
    section,
    sectionInstanceId: 's0',
    recordInstanceId: null,
    label,
    normalizedLabel: normalizeLabel(label),
    nameHint: null,
    placeholderHint: null,
    controlKind: 'combobox',
    required: false,
    disabled: false,
    readOnly: false,
    visible: true,
    empty: true,
    maxLength: null,
    options: [],
    semanticFingerprint: 'x',
    datePart: null,
    datePrecision: null,
    datePresentValue: null,
    degreeHint: null,
    recordIdentityHint: null,
    unsupportedReason: null,
    sensitive: false,
  });
  expect(beisenAdapter.bindField?.(desc('现从事行业', 'preferences'), el)).toEqual({
    section: 'workExperiences', field: 'industry',
  });
  expect(beisenAdapter.bindField?.(desc('现工作城市', 'preferences'), el)).toEqual({
    section: 'workExperiences', field: 'city',
  });
  expect(beisenAdapter.bindField?.(desc('现月薪(税前)', 'preferences'), el)).toEqual({
    section: 'preferences', field: 'currentSalary',
  });
});

it('现工作城市走单选地区弹窗标签（实站 area-selector 0/1），期望城市仍非单选标签', () => {
  expect(isBeisenSingleAreaLabel('现工作城市')).toBe(true);
  expect(isBeisenSingleAreaLabel('目前工作城市')).toBe(true);
  expect(isBeisenSingleAreaLabel('现居住地')).toBe(true);
  expect(isBeisenSingleAreaLabel('期望工作城市')).toBe(false);
});

it('现／期望从事行业均走常量弹窗；期望仍不自动绑源，仅确认后可填', () => {
  expect(isBeisenIndustryConstantLabel('现从事行业')).toBe(true);
  expect(isBeisenIndustryConstantLabel('目前从事行业')).toBe(true);
  expect(isBeisenIndustryConstantLabel('期望从事行业')).toBe(true);
});
