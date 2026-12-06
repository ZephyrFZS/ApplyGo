import { describeFieldRef, readFieldValue, standardFieldSources } from '../shared/field-catalog';
import { reviewableStandardSources } from '../shared/profile-draft';
import type { FieldRef, ProfileData } from '../shared/types';
import { el, on } from './common';

export const sourceKey = (ref: FieldRef) => JSON.stringify([ref.section, ref.recordId ?? null, ref.field]);
export function derivedSources(data: ProfileData): FieldRef[] {
  const stored = new Set(reviewableStandardSources(data).map(sourceKey));
  return standardFieldSources(data).filter((ref) => !stored.has(sourceKey(ref)) && readFieldValue(data, ref).kind !== 'missing');
}
export function factText(data: ProfileData, ref: FieldRef): string {
  const value = readFieldValue(data, ref);
  if (value.kind === 'missing') return '未填写';
  if (value.kind === 'date') return [value.value.year, value.value.month, value.value.day].filter((item) => item !== undefined).join('-');
  if (value.kind === 'endDate') return 'present' in value.value ? '至今' : [value.value.year, value.value.month, value.value.day].filter((item) => item !== undefined).join('-');
  if (value.kind === 'enum') return value.equivalents[0] ?? value.value;
  if (typeof value.value === 'boolean') return value.value ? '是' : '否';
  return Array.isArray(value.value) ? value.value.join('、') : String(value.value);
}
export function individualFactChecks(data: ProfileData, refs: FieldRef[], selected: Set<string>, className: string, changed?:(ref:FieldRef,checked:boolean)=>void): HTMLElement {
  const host = el('div');
  for (const ref of refs) {
    const check = el('input', { type: 'checkbox', class: className, checked:selected.has(sourceKey(ref)), 'data-source-key':sourceKey(ref), 'data-fact-review': 'individual' });
    on(check, 'change', () => { if (check.checked) selected.add(sourceKey(ref)); else selected.delete(sourceKey(ref));changed?.(ref,check.checked); });
    host.append(el('label', { class: 'check-row' }, [check, el('span',{text:`我已核对：${describeFieldRef(data, ref)} = ${factText(data, ref)}`})]));
  }
  return host;
}
export function importFactReview(data: ProfileData) {
  const refs = reviewableStandardSources(data);
  const additional = [...derivedSources(data), ...data.customFields.map((field) => ({ section: 'customFields' as const, recordId: field.id, field: 'value' })).filter((ref) => readFieldValue(data, ref).kind !== 'missing')];
  const selected = new Set<string>();
  const host = el('section', { class: 'card' });
  host.append(el('h4', { text: '导入与事实核对分开' }), el('p', { text: '文件自带的确认时间不会生效。未勾选的事实保持待核对；敏感及决策答案核对后仍需单次填写确认。重复导入已有快照不会修改其核对状态，请通过编辑核对。' }));
  const details = el('details', {}, [el('summary', { text: `查看标准资料（${refs.length} 项）` })]);
  for (const ref of refs) details.append(el('p', { text: `${describeFieldRef(data, ref)}：${factText(data, ref)}` }));
  const check = el('input', { type: 'checkbox', id: 'import-review-standard' });
  host.append(details, el('label', {}, [check, ' 我已核对以上标准资料，导入时确认这些事实']));
  if (additional.length) host.append(el('p', { text: '以下为推导信息或自定义答案，请逐项核对；标准资料批量核对不包含这些项。' }), individualFactChecks(data, additional, selected, 'import-additional-review'));
  return { host, sources: () => [...(check.checked ? refs : []), ...additional.filter((ref) => selected.has(sourceKey(ref)))] };
}
