import { getCatalogField, getSection, describeFieldRef, readFieldValue } from '../shared/field-catalog';
import { synchronizeStandardPolicies } from '../shared/profile-draft';
import { normalizeDomain } from '../shared/applygo/authorization';
import type { ProfileData, StandardFieldAuthorization } from '../shared/types';
import { el, on } from './common';

function labelled(text: string, control: HTMLElement): HTMLElement {
  control.id = `policy-${crypto.randomUUID()}`;
  return el('div', { class: 'form-field' }, [el('label', { for: control.id, text }), control]);
}
function policyRow(data: ProfileData, policy: StandardFieldAuthorization): HTMLElement {
  const source = policy.source;
  const catalog = getCatalogField(source.section, source.field)!;
  const sensitiveFloor = catalog.sensitiveAutofill === true;
  const decisionFloor = catalog.requiresConfirmation === true || (source.section === 'preferences' && ['currentSalary', 'expectedSalary', 'acceptsRelocation', 'availabilityText'].includes(source.field));
  const row = el('div', { class: 'record standard-policy-row', 'data-section': source.section, 'data-field': source.field, 'data-record-id': source.recordId ?? '', 'data-path': `fieldAuthorizations.${data.fieldAuthorizations.indexOf(policy)}` });
  row.append(el('strong', { text: describeFieldRef(data, source) }));
  row.append(el('p', { class: 'hint', text: readFieldValue(data, source).kind === 'missing' ? '尚未填写。可预先设置策略；保存策略不会确认事实。' : policy.confirmedAt ? '保存版本的事实已核对；修改事实后需要重新核对。' : '事实尚未核对，选择自动填写也不会立即放行。' }));
  const select = el('select');
  const auto = el('option', { value: 'auto', text: '自动填写' });
  select.append(auto, el('option', { value: 'confirm', text: '每次确认' }), el('option', { value: 'manual', text: '仅手动' }));
  const limit = el('p', { class: 'hint' });
  const sync = () => {
    const requiresConfirmation = sensitiveFloor || decisionFloor || policy.sensitive || policy.decisionField;
    auto.disabled = requiresConfirmation;
    if (requiresConfirmation && policy.fillPolicy === 'auto') policy.fillPolicy = 'confirm';
    select.value = policy.fillPolicy;
    limit.textContent = requiresConfirmation ? '敏感或求职决策字段至少每次确认；仅手动会更严格。' : '自动填写仍须事实已核对，并符合适用网站限制。';
  };
  on(select, 'change', () => { policy.fillPolicy = select.value as StandardFieldAuthorization['fillPolicy']; sync(); });
  row.append(labelled('填写策略', select));
  const domains = el('textarea', { rows: 2, placeholder: '例如 join.qq.com，每行一个域名' });
  domains.value = policy.applicableDomains.join('\n');
  const error = el('p', { class: 'error', role: 'alert' });
  on(domains, 'input', () => {
    const values = domains.value.split('\n').map((value) => value.trim()).filter(Boolean);
    // Preserve invalid input in the draft so schema validation cannot silently drop restrictions.
    policy.applicableDomains = values.map((value) => normalizeDomain(value) ?? value);
    error.textContent = values.some((value) => normalizeDomain(value) === null)
      ? '仅填写域名，不含网址协议、路径、端口或通配符。'
      : new Set(policy.applicableDomains).size !== policy.applicableDomains.length ? '适用网站不能重复。' : '';
  });
  row.append(labelled('适用网站（每行一个域名，留空表示全部）', domains), el('p', { class: 'hint', text: '域名精确匹配；填写 join.qq.com 不包含其他子域名。' }), error);
  for (const [key, text, floor] of [['sensitive', '包含敏感资料', sensitiveFloor], ['decisionField', '涉及薪资、资格或求职决策', decisionFloor]] as const) {
    const check = el('input', { type: 'checkbox', checked: floor || policy[key], disabled: floor });
    on(check, 'change', () => { policy[key] = check.checked; sync(); });
    row.append(labelled(text, check));
  }
  const root = `fieldAuthorizations.${data.fieldAuthorizations.indexOf(policy)}`; select.dataset['path'] = `${root}.fillPolicy`; domains.dataset['path'] = `${root}.applicableDomains`;
  sync(); row.append(limit);
  return row;
}

export function renderStandardPolicies(data: ProfileData): HTMLElement {
  synchronizeStandardPolicies(data);
  const host = el('section', { class: 'card', id: 'standard-policies-editor', 'data-policy-edit': 'standard' }, [
    el('h3', { text: '标准字段填写授权' }),
    el('p', { text: '按分区展开设置。保存后生效，不改写网页，也不代替事实核对或本次填写确认。' }),
  ]);
  const groups = new Map<string, StandardFieldAuthorization[]>();
  for (const policy of data.fieldAuthorizations) {
    const values = groups.get(policy.source.section) ?? []; values.push(policy); groups.set(policy.source.section, values);
  }
  for (const [section, policies] of groups) {
    const details = el('details', { class: 'standard-policy-group', 'data-section': section }, [
      el('summary', { text: `${getSection(section as never)?.label ?? section}（${policies.length} 项）` }),
    ]);
    // Large profiles may have thousands of fields. Build controls only for opened groups.
    let rendered = false;
    details.addEventListener('toggle', () => {
      if (!details.open || rendered) return;
      rendered = true;
      for (const policy of policies) details.append(policyRow(data, policy));
    });
    host.append(details);
  }
  return host;
}
