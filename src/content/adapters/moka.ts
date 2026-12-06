import { normalizeText } from '../../shared/normalize';
import type { JobCandidate, SectionKind } from '../../shared/types';
import { isVisible } from '../dom-utils';
import { jobCandidateFromHeuristic, jobCandidateFromJsonLd } from '../job-posting';
import type { AdapterContext, SectionHint, SiteAdapter, VerifiedAddAction } from './types';

/**
 * Moka 校招简历页适配器。
 *
 * 只使用经过实页验证的结构特征：`apply-block-*` 分区、
 * `blockTitle-*` 标题、分区内唯一的 type=button 「添加」，以及
 * `day_info` 日期选择器（出生到日；其它场景到月）。页面结构不符合时宁可不操作。
 */

const BIRTH_DAY_LABEL = /出生|生日/;

const MOKA_ORIGINS = new Set(['https://app.mokahr.com']);
const DEMO_ORIGINS = new Set(['http://127.0.0.1:4173', 'http://localhost:4173']);
const REPEATED: SectionKind[] = [
  'education', 'workExperiences', 'internships', 'projects', 'languages', 'awards',
];

const BLOCK_SECTION: Array<{ section: SectionKind; title: RegExp }> = [
  { section: 'education', title: /^教育(?:背景|经历|信息)$/ },
  { section: 'workExperiences', title: /^工作经历$/ },
  { section: 'internships', title: /^实习(?:经历|经验)$/ },
  { section: 'projects', title: /^项目(?:经历|经验)$/ },
  { section: 'languages', title: /^语言能力$/ },
  { section: 'awards', title: /^获奖(?:情况|经历)$/ },
];

function exactlyOneAddButton(root: Element): HTMLButtonElement | null {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('button[type="button"]')]
    .filter((button) => isVisible(button) && !button.disabled)
    .filter((button) => /^(?:)?\s*(?:新增|添加)$/.test(normalizeText(button.textContent ?? '')));
  return buttons.length === 1 ? buttons[0]! : null;
}

function blockTitleText(block: Element): string {
  const title = block.querySelector('[class*="blockTitle"], [class*="block-title"]');
  if (!title) return '';
  const clone = title.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('button, a, input').forEach((node) => node.remove());
  return normalizeText(clone.textContent ?? '');
}

function controlCount(root: Element): number {
  return root.querySelectorAll('input, textarea, select').length;
}

/** 一条经历卡片：显式 data 标记，或含学校／公司等身份字段的直属子块。 */
function recordRootsInBlock(block: Element, section: SectionKind): Element[] {
  const marked = [...block.querySelectorAll<HTMLElement>('[data-record-section]')]
    .filter((node) => node.getAttribute('data-record-section') === section)
    .filter((node) => isVisible(node) && controlCount(node) >= 2);
  if (marked.length > 0) return marked;

  const identity = section === 'education'
    ? /学校名称|就读学校|专业名称/
    : section === 'workExperiences' || section === 'internships'
      ? /公司名称|职位名称/
      : section === 'projects'
        ? /项目名称/
        : section === 'languages'
          ? /语言类型|语种/
          : /获奖|奖项名称/;

  const children = [...block.children].filter((child) => {
    if (!isVisible(child) || controlCount(child) < 2) return false;
    if (String(child.className || '').includes('blockTitle')) return false;
    return identity.test(child.textContent ?? '');
  });
  return children;
}

function sectionHints(document: Document): SectionHint[] {
  const hints: SectionHint[] = [];
  for (const block of document.querySelectorAll<HTMLElement>('[class*="apply-block-"]')) {
    if (!isVisible(block)) continue;
    const title = blockTitleText(block);
    const matched = BLOCK_SECTION.find((entry) => entry.title.test(title));
    if (!matched) continue;
    // 分区根始终提供，供「添加」按钮定位；避免与结构根各挂一次添加。
    hints.push({ root: block, section: matched.section });
    const roots = recordRootsInBlock(block, matched.section);
    // 仅当页面已有多条卡片时强制按卡片切分，防止两段槽位共用一条履历。
    // 单条时仍交给通用结构识别，以便按履历条数正确请求「添加」。
    if (roots.length >= 2) {
      for (const root of roots) hints.push({ root, section: matched.section, isRecord: true });
    }
  }
  return hints;
}

const SCHOOL_FIELD_TITLE = /^(学校|学校名称|就读学校|毕业院校|就读院校)$/;
const MAJOR_FIELD_TITLE = /^(专业|专业名称|就读专业)$/;
const IDLE_SELECT_PLACEHOLDER = /^(请选择|请选取|请选)$/;

/** 实站学校空闲常是「请选择」，聚焦后才变成「请输入就读学校」；搜狐同行标题是 `title-*`，夹具是 filed-title。 */
export function mokaFieldTitleNear(element: Element): string {
  const row = element.closest('.apply-field-row, [class*="apply-field"], [class*="form-item"]');
  if (row) {
    const title = row.querySelector(
      '[class^="title-"], [class*=" title-"], [class*="filed-title"], [class*="field-title"], [class*="form-label"], [class*="Form-label"]',
    );
    if (title) return normalizeText(title.textContent ?? '');
  }
  const dropdown = element.closest('[class*="Dropdown-container"], [class*="sd-Dropdown"]');
  // 实站结构常是 title + ctrl(Dropdown)，不是 title 紧挨 Dropdown。
  const ctrl = dropdown?.parentElement;
  const titled = ctrl?.previousElementSibling ?? dropdown?.previousElementSibling;
  if (titled) return normalizeText(titled.textContent ?? '');
  return '';
}

/**
 * 分类学校／专业可搜索 Select，供全称自填分支使用。
 * 依据：实站 remaining-structure（学校 idle「请选择」+ label 含 select；专业「请输入专业名称」）
 * 与 school/major-custom 面板文案。
 */
export function resolveMokaCustomSelectFallback(element: Element): 'moka-school' | 'moka-major' | null {
  if (!(element instanceof HTMLInputElement)) return null;
  if (!element.closest('[class*="sd-Select-container"], [class*="Select-container"]')) return null;

  const placeholder = normalizeText(element.placeholder);
  if (placeholder === '请输入就读学校' || placeholder === '请输入学校名称') return 'moka-school';
  if (placeholder === '请输入专业名称' || placeholder === '请输入就读专业') return 'moka-major';

  const title = mokaFieldTitleNear(element);
  if (IDLE_SELECT_PLACEHOLDER.test(placeholder) || placeholder === '') {
    if (SCHOOL_FIELD_TITLE.test(title)) return 'moka-school';
    if (MAJOR_FIELD_TITLE.test(title)) return 'moka-major';
  }
  return null;
}

/** 下拉层常挂到 portal；只取唯一可见且含全称入口／全称框的滚动层。 */
export function resolveMokaSelectPopup(element: Element): Element | null {
  if (!(element instanceof HTMLInputElement)) return null;
  if (!element.closest('[class*="sd-Select-container"], [class*="Select-container"]')) return null;
  const kind = resolveMokaCustomSelectFallback(element);
  const panels = [...element.ownerDocument.querySelectorAll<HTMLElement>(
    '[class*="sd-Select-scrollable"], [class*="Select-scrollable"], [class*="sd-Dropdown-dropdown"], [class*="Dropdown-dropdown"]',
  )].filter(isVisible);
  if (panels.length === 0) return null;

  const schoolHint = /添加学校全称|请输入就读学校全称|请输入学校全称/;
  const majorHint = /添加专业全称|请输入就读专业全称|请输入专业全称/;
  const hint = kind === 'moka-major'
    ? majorHint
    : kind === 'moka-school'
      ? schoolHint
      : /添加(?:学校|专业)全称|请输入(?:就读)?(?:学校|专业)全称/;
  const matched = panels.filter((panel) => {
    if (hint.test(panel.textContent ?? '')) return true;
    return [...panel.querySelectorAll('input')].some((input) => hint.test(input.placeholder || ''));
  });
  if (matched.length === 1) return matched[0]!;
  if (panels.length === 1) return panels[0]!;
  return null;
}

export const mokaAdapter: SiteAdapter = {
  id: 'moka-campus-resume',
  version: 3,
  matches(context: AdapterContext): boolean {
    const isFixture = DEMO_ORIGINS.has(context.origin) &&
      context.document.querySelector('meta[name="applygo-moka-fixture"][content="true"]') !== null;
    if (!MOKA_ORIGINS.has(context.origin) && !isFixture) return false;
    if (isFixture) return true;
    return /\/(?:campus_)?apply\//.test(context.pathname) || /candidateHome\/resume/.test(context.document.location.hash);
  },
  sectionHints,
  orderFallbackSections(): SectionKind[] {
    // Moka 的「添加」只在分区末尾追加空白记录，所以履历顺序是可验证的绑定依据。
    return [...REPEATED];
  },
  getAddRecordAction(section: SectionKind, root: Element): VerifiedAddAction | null {
    if (!REPEATED.includes(section)) return null;
    if (!String(root.className || '').includes('apply-block-')) return null;
    const button = exactlyOneAddButton(root);
    if (!button) return null;
    return { section, sectionInstanceId: '', label: normalizeText(button.textContent ?? ''), button };
  },
  datePickerKind(element: Element): 'moka-month' | 'moka-day' | null {
    if (!(element instanceof HTMLInputElement) || !element.readOnly) return null;
    const label = element.closest('label');
    const dropdown = element.closest('[class*="Dropdown-container"]');
    if (!label?.classList.contains('day_info') || !dropdown) return null;
    const hint = `${element.placeholder ?? ''} ${label.textContent ?? ''}`;
    return BIRTH_DAY_LABEL.test(normalizeText(hint)) ? 'moka-day' : 'moka-month';
  },
  customSelectFallback(element: Element): 'moka-school' | 'moka-major' | null {
    return resolveMokaCustomSelectFallback(element);
  },
  getSelectPopup(element: Element): Element | null {
    return resolveMokaSelectPopup(element);
  },
  getJobCandidate(document: Document): JobCandidate | null {
    return jobCandidateFromJsonLd(document) ?? jobCandidateFromHeuristic(document);
  },
};
