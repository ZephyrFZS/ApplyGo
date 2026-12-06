import { normalizeLabel } from '../../shared/normalize';
import { degreeFromText } from '../sections';
import { fillText } from '../controls/text';
import { elementUiComponent } from '../components/element-ui';
import type { SectionHint, SiteAdapter } from './types';

function title(element: Element): string | null {
  const node = element.closest('.info_box')?.querySelector(':scope > .subtitle');
  if (!node) return null;
  const clone = node.cloneNode(true) as Element;
  clone.querySelectorAll('.verify-tip-no-data, .verify-tip, button, input, textarea').forEach(child => child.remove());
  return clone.textContent?.trim().slice(0, 300) || null;
}

/** join.qq.com campus resume only; selectors verified in its public resumeedit Vue bundle. */
export const tencentCampusAdapter: SiteAdapter = {
  id: 'tencent-campus', version: 1,
  matches: context => context.origin === 'https://join.qq.com' && context.pathname === '/resumeedit.html' &&
    Boolean(context.document.querySelector('.send_list > #page-resume-sections2.send_box .info_box .subtitle')) &&
    Boolean(context.document.querySelector('.send_list > #page-resume-sections4.educationBox')),
  scanRoot: document => document.querySelector('.send_list'),
  sectionHints: document => {
    const hints: SectionHint[] = [];
    for (const [id, section] of [[2, 'personal'], [3, 'preferences'], [10, 'languages'], [11, 'unknown'], [12, 'unknown'], [13, 'unknown']] as const) {
      const root = document.querySelector(`#page-resume-sections${id}`);
      if (root) hints.push({ root, section });
    }
    for (const [id, section, selector] of [
      [4, 'education', ':scope > .send_content > .experience_box'],
      [5, 'internships', ':scope > .send_content > .experience_box > .info_list'],
      [6, 'projects', ':scope > .send_content > .experience_box > .info_list'],
    ] as const) {
      const sectionRoot = document.querySelector(`#page-resume-sections${id}`);
      for (const root of sectionRoot?.querySelectorAll(selector) ?? []) {
        const degreeRow = [...root.querySelectorAll('.info_box')].find(row => normalizeLabel(title(row.querySelector('input') ?? row) ?? '') === '学历');
        const degree = degreeFromText(degreeRow?.querySelector<HTMLInputElement>('input')?.value ?? '');
        hints.push({ root, section, isRecord: true, ...(degree ? { degree } : {}) });
      }
    }
    return hints;
  },
  labelFor: element => {
    if (element.closest('.my-selent-phone')) return '电话区号';
    const label = title(element);
    const row = element.closest('.info_box');
    const dates = [...(row?.querySelectorAll('.el-date-editor--date input.el-input__inner') ?? [])];
    if (dates.length === 2 && dates.includes(element)) return dates.indexOf(element) === 0 ? '开始时间' : '结束时间';
    return label;
  },
  componentFor: (element) => {
    // NameSearch.vue emits the exact input string through v-model; suggestions are optional.
    if (element.matches('input.inp.el-input__inner[maxlength="100"]') && element.parentElement?.matches('.select') &&
        element.closest('#page-resume-sections4, #page-resume-sections5, #page-resume-sections6')) {
      return { id: 'tencent-name-search-text', kind: 'text', readValue: node => (node as HTMLInputElement).value,
        fill: (entry, values, overwrite) => fillText(entry, values[0] ?? '', overwrite) };
    }
    return elementUiComponent(element);
  },
  // Never bind by record order or auto-add application records.
  orderFallbackSections: () => [],
};
