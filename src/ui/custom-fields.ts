import {
  CUSTOM_FIELD_TEMPLATES,
  customFieldFromTemplate,
  customFieldLabelExists,
  customFieldTemplateGroups,
  templatesInGroup,
} from '../shared/custom-field-templates';
import { isSkillCustomField, normalizeResumeParagraphs } from '../shared/resume/paragraphs';
import type { CustomField, PartialDate, ProfileData, QuestionScope } from '../shared/types';
import { el, on, toast, describeError } from './common';
import { actionDialog } from './dialog';
import { questionScopeIdentity } from '../shared/question-scope';

type DateEditor = (
  label: string,
  value: PartialDate | null,
  update: (value: PartialDate | null) => void,
  path?: string,
  precision?: 'day' | 'month',
) => HTMLElement;
let customPath = '';
function labelled(label: string, control: HTMLElement): HTMLElement {
  const key = ({ '问题名称': 'label', '别名（每行一项）': 'aliases', '答案类型': 'type', '答案': 'value', '可选答案（每行一项）': 'choices', '填写策略': 'fillPolicy', '适用网站（留空表示全部，仅填域名）': 'applicableDomains' } as Record<string, string>)[label];
  if (key) control.dataset['path'] = `${customPath}.${key}`;
  const id = `custom-${crypto.randomUUID()}`;
  control.id = id;
  return el('div', { class: 'form-field' }, [el('label', { for: id, text: label }), control]);
}
function input(value: string, update: (value: string) => void): HTMLInputElement {
  const control = el('input', { type: 'text', value });
  on(control, 'input', () => update(control.value));
  return control;
}
function lines(value: string[], update: (value: string[]) => void): HTMLTextAreaElement {
  const control = el('textarea', { rows: 3 });
  control.value = value.join('\n');
  on(control, 'input', () => update(control.value.split('\n').map((text) => text.trim()).filter(Boolean)));
  return control;
}
function checkbox(label: string, value: boolean, update: (value: boolean) => void): HTMLElement {
  const control = el('input', { type: 'checkbox', checked: value });
  on(control, 'change', () => update(control.checked));
  return labelled(label, control);
}

export function renderCustomFields(data: ProfileData, rerender: () => void, dateEditor: DateEditor, reviewed: Set<string>,onReview?:(id:string,checked:boolean)=>void, applicationScope?: QuestionScope
): HTMLElement {
  const host = el('section', { class: 'card', id: 'custom-fields-editor' }, [
    el('h3', { text: '网申问卷与补充题' }),
    el('p', { class: 'hint', text: '适合银行、国企和定制招聘页的开放题、是否题、单选题。勾选类声明、隐私协议请在招聘网页自行阅读并决定，扩展不会代勾。保存与核对分开：只有已核对、允许自动填写且适用当前网站的答案才会自动使用。' }),
  ]);
  for (const [index, field] of data.customFields.entries()) {
    customPath = `customFields.${index}`;
    const box = el('div', { class: 'record custom-field-editor', 'data-custom-id': field.id, 'data-path': `customFields.${index}` });
    const scopeSelect = el('select', { 'aria-label': '答案适用范围' });
    if(applicationScope) scopeSelect.append(el('option',{value:'current',text:applicationScope.kind==='application' ? '仅本页申请（刷新后需重新关联）' : '仅本轮，重扫后需重新指定'}));
    scopeSelect.append(el('option',{value:'restricted',text:field.scope?.kind==='application' ? `仅本页申请 · ${field.scope.label}（刷新后需重新关联）` : field.scope?.kind==='run' ? '仅原扫描轮次，重扫后需重新指定' : '尚未关联申请（不自动使用）'}),el('option',{value:'general',text:'可用于其他申请'}));
    scopeSelect.value = field.scope ? 'restricted' : 'general';
    const restrictedScope = field.scope;
    if(applicationScope && field.scope && questionScopeIdentity(field)!==questionScopeIdentity({scope:applicationScope})) box.append(el('p',{class:'warn',text:'这份答案未关联当前页面。为当前申请另写时会保留旧答案。'}));
    on(scopeSelect,'change',()=>{
      if(scopeSelect.value==='current' && applicationScope && field.scope && field.scope.kind!=='unbound' && questionScopeIdentity(field)!==questionScopeIdentity({scope:applicationScope})) {
        if(data.customFields.length>=100){toast('问卷已满，未改变旧答案范围','error');scopeSelect.value='restricted';return;}
        if(customFieldLabelExists(data.customFields.filter(item=>questionScopeIdentity(item)===questionScopeIdentity({scope:applicationScope})),field.label)){toast('本次申请已有同名答案，请查看现有题目','info');scopeSelect.value='restricted';return;}
        data.customFields.push({...structuredClone(field),id:`custom-${crypto.randomUUID()}`,scope:applicationScope,value:null,confirmedAt:null});
        rerender();toast('已为本次申请新建空答案，旧答案保留。请填写并核对。','success');return;
      }
      field.scope = scopeSelect.value==='general' ? undefined : scopeSelect.value==='current' ? applicationScope : restrictedScope ?? {kind:'unbound'};
      field.confirmedAt = null; reviewed.delete(field.id); onReview?.(field.id,false); rerender();
    });
    box.append(labelled('答案适用范围',scopeSelect),el('p',{class:'hint',text:'同一招聘平台不等于同一公司。更改范围后请重新核对答案。'}));
    box.append(labelled('问题名称' , input(field.label, (value) => { field.label = value; })));
    box.append(labelled('别名（每行一项）', lines(field.aliases, (value) => { field.aliases = value; })));
    const type = el('select');
    for (const [value, label] of [['text', '文本'], ['number', '数字'], ['boolean', '是否'], ['date', '日期'], ['choice', '单选']]) type.append(el('option', { value, text: label }));
    type.value = field.type;
    on(type, 'change', () => {
      const { type: _type, value: _value, ...metadata } = field;
      const { choices: _choices, ...base } = metadata as typeof metadata & { choices?: string[] };
      const replacement = { ...base, type: type.value, value: null, confirmedAt: null, ...(type.value === 'choice' ? { choices: ['选项一', '选项二'] } : {}) } as CustomField;
      data.customFields = data.customFields.map((item) => item.id === field.id ? replacement : item);
      rerender();
    });
    box.append(labelled('答案类型', type));
    switch (field.type) {
      case 'text': {
        const control = el('textarea', { rows: 3 });
        control.value = field.value ?? '';
        on(control, 'input', () => { field.value = control.value.trim() ? control.value : null; });
        if (isSkillCustomField(field)) {
          const tidy = el('button', { type: 'button', class: 'tiny', text: '整理此段' });
          on(tidy, 'click', () => {
            const before = control.value;
            const after = normalizeResumeParagraphs(before);
            if (after === before) { toast('未发现可明确合并的断行，内容保持不变。', 'info'); return; }
            tidy.disabled = true;
            void actionDialog({
              title: '预览本段整理',
              description: `仅整理「${field.label || '专业技能'}」的断行与必要空格，不改文字；不调用 AI。`,
              confirmLabel: '采用本段整理',
              body: (body) => {
                const old = el('textarea', { readonly: true, rows: 5, 'aria-label': '整理前' });
                old.value = before;
                const next = el('textarea', { readonly: true, rows: 5, 'aria-label': '整理后' });
                next.value = after;
                body.append(el('p', { text: '整理前' }), old, el('p', { text: '整理后' }), next);
              },
              submit: async () => {
                control.value = after;
                field.value = after.trim() ? after : null;
                return true;
              },
            }).catch((error) => toast(describeError(error), 'error')).finally(() => { tidy.disabled = false; });
          });
          box.append(labelled('答案', el('div', { class: 'long-text-with-tidy' }, [control, tidy])));
        } else {
          box.append(labelled('答案', control));
        }
        break;
      }
      case 'number': {
        const control = el('input', { type: 'number', value: field.value === null ? '' : String(field.value) });
        on(control, 'input', () => { field.value = control.value === '' ? null : Number(control.value); });
        box.append(labelled('答案', control)); break;
      }
      case 'boolean': {
        const control = el('select');
        for (const [value, label] of [['', '未填写'], ['true', '是'], ['false', '否']]) control.append(el('option', { value, text: label }));
        control.value = field.value === null ? '' : String(field.value);
        on(control, 'change', () => { field.value = control.value === '' ? null : control.value === 'true'; });
        box.append(labelled('答案', control)); break;
      }
      case 'date': {
        const date = dateEditor('答案日期', field.value, (value) => { field.value = value; }, `${customPath}.value`, 'day');
        date.dataset['path'] = `${customPath}.value`;
        box.append(date);
        break;
      }
      case 'choice': {
        box.append(labelled('可选答案（每行一项）', lines(field.choices, (value) => { field.choices = value; if (field.value !== null && !value.includes(field.value)) field.value = null; rerender(); })));
        const control = el('select');
        control.append(el('option', { value: '', text: '未填写' }));
        for (const value of field.choices) control.append(el('option', { value, text: value }));
        control.value = field.value ?? '';
        on(control, 'change', () => { field.value = control.value || null; });
        box.append(labelled('答案', control)); break;
      }
    }
    const policy = el('select');
    for (const [value, label] of [['confirm', '每次确认'], ['auto', '允许自动填写'], ['manual', '仅手动']]) policy.append(el('option', { value, text: label }));
    policy.value = field.fillPolicy;
    on(policy, 'change', () => { field.fillPolicy = policy.value as CustomField['fillPolicy']; });
    box.append(labelled('填写策略', policy));
    box.append(labelled('适用网站（留空表示全部，仅填域名）', lines(field.applicableDomains, (value) => { field.applicableDomains = value; })));
    box.append(checkbox('包含敏感资料', field.sensitive, (value) => { field.sensitive = value; }));
    box.append(checkbox('涉及薪资、资格或求职决策', field.decisionField, (value) => { field.decisionField = value; }));
    box.append(el('p', { class: 'hint', text: field.confirmedAt ? '当前保存版本的事实已核对；修改问题或答案后需重新核对。' : '当前答案尚未核对。' }));
    const review = el('input', { type: 'checkbox', checked:reviewed.has(field.id), 'data-fact-review': 'custom', 'data-field-id': field.id });
    on(review, 'change', () => { if (review.checked) reviewed.add(field.id); else reviewed.delete(field.id);onReview?.(field.id,review.checked); });
    box.append(labelled('我已核对这个问题及答案', review));
    const remove = el('button', { type: 'button', class: 'tiny', text: '删除此字段' });
    on(remove, 'click', () => { data.customFields = data.customFields.filter((item) => item.id !== field.id); reviewed.delete(field.id); rerender(); });
    box.append(remove); host.append(box);
  }

  const actions = el('div', { class: 'actions', id: 'custom-fields-actions' });
  const templateSelect = el('select', { id: 'custom-field-template', 'aria-label': '添加常见题目' });
  templateSelect.append(el('option', { value: '', text: '添加常见题目…' }));
  for (const group of customFieldTemplateGroups()) {
    const optgroup = document.createElement('optgroup');
    optgroup.label = group;
    for (const template of templatesInGroup(group)) {
      optgroup.append(el('option', { value: template.id, text: template.label }));
    }
    templateSelect.append(optgroup);
  }
  on(templateSelect, 'change', () => {
    const template = CUSTOM_FIELD_TEMPLATES.find((item) => item.id === templateSelect.value);
    templateSelect.value = '';
    if (!template) return;
    if (data.customFields.length >= 100) { toast('自定义字段已达上限', 'error'); return; }
    if (customFieldLabelExists(data.customFields.filter(field=>questionScopeIdentity(field)===questionScopeIdentity({scope:applicationScope ?? {kind:'unbound'}})), template.label)) {
      toast('已有同名或同别名题目，未重复添加', 'info');
      return;
    }
    data.customFields.push({...customFieldFromTemplate(template),scope:applicationScope ?? {kind:'unbound'}});
    rerender();
    toast(`已添加「${template.label}」`, 'success');
  });
  const add = el('button', { type: 'button', class: 'ghost', id: 'btn-add-custom-field', text: '新增空白题目', disabled: data.customFields.length >= 100 });
  on(add, 'click', () => {
    data.customFields.push({ scope: applicationScope ?? {kind:'unbound'}, id: `custom-${crypto.randomUUID()}`, label: '', aliases: [], type: 'text', value: null, fillPolicy: 'confirm', confirmedAt: null, sensitive: false, decisionField: false, applicableDomains: [] });
    rerender();
  });
  actions.append(templateSelect, add);
  host.append(actions);
  return host;
}
