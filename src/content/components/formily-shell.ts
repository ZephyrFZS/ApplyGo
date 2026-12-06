/**
 * Formily / UD 壳识别说明（飞书校招长表）。
 *
 * 真实控件发现与透明壳采集在 scanner + form-item 完成，不在此注册独立 Driver：
 * - 表单项根：`.ud-formily-item`（见 form-item.ts）
 * - 标签：`.ud-formily-item-label`
 * - 下拉/输入壳：`.ud__select` / `.ud__input`（透明 input 仍挂在壳内）
 * - 区间年月：`.ud__picker-rangeInput` + `.ud__picker-dropdown`（见 `feishu-ud-range-month`）
 * - 稳定字段名：`data-form-field-id`（飞书适配器 bindField）
 *
 * 站点适配器只应补充扫描根与已验证日期/地区变体，不要按租户域名复制本文件逻辑。
 */
export const FORMILY_SHELL = {
  item: 'ud-formily-item',
  label: 'ud-formily-item-label',
  select: 'ud__select',
  input: 'ud__input',
  fieldIdAttr: 'data-form-field-id',
} as const;
