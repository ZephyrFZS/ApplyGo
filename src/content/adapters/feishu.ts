import { normalizeLabel, normalizeText } from '../../shared/normalize';
import type { FieldDescriptor, JobCandidate, KnownSection, SectionKind } from '../../shared/types';
import { extractJobId, sanitizeUrl } from '../../shared/urls';
import { isVisible } from '../dom-utils';
import { FORM_ITEM_LABEL_SELECTOR, formItemRootOf } from '../form-item';
import { isFeishuUdRangeMonthElement } from './feishu-ud-range';
import type { AdapterContext, FieldBinding, SectionHint, SiteAdapter, VerifiedAddAction } from './types';

/**
 * 飞书招聘 ATS（`*.jobs.feishu.cn`）。
 * 适配器只做扫描根、稳定 field id、已验证日期/地区变体；控件发现在 scanner／form-item。
 * 校招长表可为 Formily（ud-formily-item），勿按小鹏／蔚来／微派等租户域名再开适配器。
 */

const FIXTURE_ORIGINS = new Set(['http://127.0.0.1:4173', 'http://localhost:4173']);
const SECTION_NAMES = new Map<string, SectionKind>([
  ['申请信息', 'preferences'],
  ['基础信息', 'personal'],
  ['基本信息', 'personal'],
  ['教育经历', 'education'],
  ['工作经历', 'workExperiences'],
  ['实习经历', 'internships'],
  ['项目经历', 'projects'],
  ['获奖', 'awards'],
  ['语言能力', 'languages'],
  ['自我评价', 'selfIntroduction'],
]);
const REPEATED = new Set<SectionKind>([
  'education', 'workExperiences', 'internships', 'projects', 'awards', 'languages',
]);

function sectionRoots(scope: ParentNode): Array<{ root: Element; section: SectionKind }> {
  const roots: Array<{ root: Element; section: SectionKind }> = [];
  for (const title of scope.querySelectorAll<HTMLElement>('.createFormSection-title, .applyFormModuleWrapper-title')) {
    if (!isVisible(title)) continue;
    const section = SECTION_NAMES.get(normalizeText(title.textContent ?? ''));
    const left = title.closest('.createFormSection-left, .applyFormModuleWrapper-left');
    const root = left?.parentElement ?? null;
    if (!section || !root) continue;
    if (scope instanceof Element && !scope.contains(root)) continue;
    // Formily has sibling title/content columns; never promote the whole form.
    if (title.classList.contains('applyFormModuleWrapper-title') &&
        !root.querySelector(':scope > .applyFormModuleWrapper-right')) continue;
    if (roots.some(item => item.root === root)) continue;
    roots.push({ root, section });
  }
  return roots;
}

function recordRoots(root: Element): Element[] {
  const legacy = [...root.querySelectorAll<HTMLElement>('.createFormSection-formList > .resumeEditForm-item')]
    .filter((record) => record.querySelector('input, textarea, select, [role="combobox"]'));
  if (legacy.length > 0) return legacy;
  // The CSS-module suffix varies by build; card-content/operate are not cards.
  const cards = [...root.querySelectorAll<HTMLElement>('[class*="apply-form-array-card__"]')]
    .filter(record => [...record.classList].some(name => name.startsWith('apply-form-array-card__')))
    .filter(record => isVisible(record) && record.querySelector('input, textarea, select, [role="combobox"]'));
  return cards.filter(record => !cards.some(other => other !== record && other.contains(record)));
}

/** 校招页文案常为「+ 添加」；normalizeLabel 不会去掉 +，旧逻辑 `=== '添加'` 会漏掉入口。 */
function isAddButtonLabel(text: string): boolean {
  return /^\+?\s*(?:添加|新增)$/u.test(normalizeText(text));
}

/**
 * 分区内唯一可见「添加」：先认历史 atsx 类名，再回退到 button/a/[role=button]。
 * 不按租户域名特判；工作经历若勾了「没有工作经历」则通常没有添加入口（另需先取消勾选）。
 */
function exactlyOneAddButton(root: Element): HTMLElement | null {
  const preferred = [...root.querySelectorAll<HTMLElement>('.formOperate-addBtn, .createFormSection-addBtn')]
    .filter((button) => isVisible(button) && isAddButtonLabel(button.textContent ?? ''));
  if (preferred.length === 1) return preferred[0]!;
  if (preferred.length > 1) return null;
  const fallback = [...root.querySelectorAll<HTMLElement>('button, a, [role="button"]')]
    .filter((button) => isVisible(button) && !(button instanceof HTMLButtonElement && button.disabled))
    .filter((button) => button.getAttribute('aria-disabled') !== 'true')
    .filter((button) => isAddButtonLabel(button.textContent ?? ''));
  return fallback.length === 1 ? fallback[0]! : null;
}

function fieldIdOf(element: Element): string {
  return element.getAttribute('data-form-field-id')
    || element.closest<HTMLElement>('[data-form-field-id]')?.getAttribute('data-form-field-id')
    || element.id
    || element.closest<HTMLElement>('.atsx-select[id], .ud__select[id]')?.id
    || '';
}

function fieldLabelOf(element: Element): string | null {
  const label = normalizeText(
    formItemRootOf(element)?.querySelector(FORM_ITEM_LABEL_SELECTOR)?.textContent ?? '',
  );
  return label || null;
}

function repeatedBinding(section: SectionKind, id: string): FieldBinding | null {
  const patterns: Array<[RegExp, KnownSection, string]> = [
    [/^education\[\d+\]\.school$/, 'education', 'school'],
    [/^education\[\d+\]\.degree$/, 'education', 'degreeLevel'],
    [/^education\[\d+\]\.fieldOfStudy$/, 'education', 'major'],
    [/^career\[\d+\]\.company$/, 'workExperiences', 'company'],
    [/^career\[\d+\]\.title$/, 'workExperiences', 'title'],
    [/^career\[\d+\]\.desc$/, 'workExperiences', 'description'],
    [/^internship\[\d+\]\.company$/, 'internships', 'company'],
    [/^internship\[\d+\]\.title$/, 'internships', 'title'],
    [/^internship\[\d+\]\.desc$/, 'internships', 'description'],
    [/^project\[\d+\]\.name$/, 'projects', 'name'],
    [/^project\[\d+\]\.role$/, 'projects', 'role'],
    [/^project\[\d+\]\.link$/, 'projects', 'url'],
    [/^project\[\d+\]\.desc$/, 'projects', 'description'],
    [/^award\[\d+\]\.title$/, 'awards', 'name'],
    [/^award\[\d+\]\.desc$/, 'awards', 'description'],
    [/^language\[\d+\]\.language$/, 'languages', 'language'],
    [/^language\[\d+\]\.proficiency$/, 'languages', 'proficiency'],
  ];
  for (const [pattern, expectedSection, field] of patterns) {
    if (section === expectedSection && pattern.test(id)) return { section: expectedSection, field };
  }
  return null;
}

/** 飞书旧 atsx 下拉层。 */
const ATSX_SELECT_DROPDOWN = '.atsx-select-dropdown';

/** 校招 Formily UD 下拉 portal（小鹏实站：`.ud__select__dropdown`）。 */
const UD_SELECT_DROPDOWN = '.ud__select__dropdown';

/**
 * 打开中的 UD 层：排除 hidden，以及 Esc 后卡在 leave、未再 enter 的残留层。
 * 小鹏实站两套「学历类型」关闭后常无 hidden、仅 leave；若仍当打开，会按离屏坐标误绑另一段。
 * enter-prepare 仍视为打开，不要求 isVisible（portal 可在视口外）。
 */
function isOpenUdSelectDropdown(node: HTMLElement): boolean {
  const className = String(node.className || '');
  if (!/(?:^|\s)ud__select__dropdown(?:\s|$)/.test(className)) return false;
  if (className.includes('ud__select__dropdown-hidden')) return false;
  const leaving = /\b(?:ud-slide-up-leave|ud-slide-down-leave|slide-up-leave|slide-down-leave)\b/.test(className);
  const entering = /\b(?:ud-slide-up-enter|ud-slide-down-enter|slide-up-enter|slide-down-enter)\b/.test(className);
  if (leaving && !entering) return false;
  return true;
}

function distanceToAnchor(node: Element, anchor: DOMRect): number {
  const rect = node.getBoundingClientRect();
  const dx = rect.left + rect.width / 2 - (anchor.left + anchor.width / 2);
  const dy = rect.top - anchor.bottom;
  return Math.hypot(dx, Math.max(0, dy));
}

function visiblePopupFor(element: Element): Element | null {
  const combobox = element.matches('[role="combobox"]')
    ? element
    : element.closest('[role="combobox"]');
  const controls = combobox?.getAttribute('aria-controls') ?? combobox?.getAttribute('aria-owns');
  if (controls) {
    const ids = controls.split(/\s+/).filter(Boolean);
    if (ids.length === 1) {
      const target = element.ownerDocument.getElementById(ids[0]!);
      const popup = target?.closest(`${ATSX_SELECT_DROPDOWN}, ${UD_SELECT_DROPDOWN}`) ?? target;
      if (popup instanceof HTMLElement &&
          (popup.matches(ATSX_SELECT_DROPDOWN) ? isVisible(popup) : isOpenUdSelectDropdown(popup))) {
        return popup;
      }
    }
  }

  const udRoot = element.closest('.ud__select');
  if (udRoot) {
    const open = [...element.ownerDocument.querySelectorAll<HTMLElement>(UD_SELECT_DROPDOWN)]
      .filter(isOpenUdSelectDropdown);
    if (open.length === 0) return null;
    if (open.length === 1) return open[0]!;
    // 无 aria-controls：多个打开层时取距离当前 selector 最近的一层（实站常见一开一关残留）。
    const anchor = (udRoot.querySelector('.ud__select__selector') ?? udRoot).getBoundingClientRect();
    return open.sort((left, right) => distanceToAnchor(left, anchor) - distanceToAnchor(right, anchor))[0]!;
  }

  const atsx = [...element.ownerDocument.querySelectorAll<HTMLElement>(ATSX_SELECT_DROPDOWN)]
    .filter(isVisible)
    .filter((node) => !node.closest('.ud__picker-dropdown, .atsx-date-picker-dropdown'));
  return atsx.length === 1 ? atsx[0]! : null;
}

function candidate(document: Document): JobCandidate | null {
  const role = normalizeText(document.querySelector('.resumeEditForm-header')?.textContent ?? '');
  if (!role) return null;
  const titleCompany = normalizeText(document.title)
    .replace(/^投递简历\s*[-–—]\s*/u, '')
    .replace(/内推$/u, '')
    .trim();
  return {
    company: titleCompany || null,
    role: role.slice(0, 200),
    location: null,
    externalJobId: extractJobId(document.location.href),
    sourceUrl: sanitizeUrl(document.location.href),
    evidence: 'adapter',
  };
}

export const feishuAdapter: SiteAdapter = {
  id: 'feishu-jobs-atsx',
  version: 16,
  matches(context: AdapterContext): boolean {
    const fixture = FIXTURE_ORIGINS.has(context.origin) &&
      context.document.querySelector('meta[name="applygo-feishu-fixture"][content="true"]') !== null;
    if (fixture) return true;
    return /^https:\/\/([a-z0-9-]+\.)*jobs\.feishu\.cn$/i.test(context.origin) &&
      context.document.querySelector(
        '.resumeEditForm-wrapper .atsx-form-item, .resumeEditForm-wrapper .ud-formily-item',
      ) !== null;
  },
  scanRoot(document: Document): ParentNode | null {
    // 分区语义只用于匹配，不能决定扫描范围：精简表单可能仅有一个已知标题。
    // 多个 wrapper 时优先取「可交互控件」最多的业务容器。校招长表常有预览／侧栏
    // 副本：表单项标签很多但 input／下拉壳很少；若只按表单项计数会扫到空壳，
    // 结果是姓名等全部变成孤儿「自定义控件」、可填为 0。
    const wrappers = [...document.querySelectorAll('.resumeEditForm-wrapper')]
      .filter((wrapper) => wrapper.querySelector('.atsx-form-item, .ud-formily-item'));
    if (wrappers.length === 0) return null;
    if (wrappers.length === 1) return wrappers[0]!;
    const score = (wrapper: Element): [number, number] => [
      wrapper.querySelectorAll(
        'input:not([type="hidden"]):not([type="password"]), textarea, select, [role="combobox"], .atsx-select, .ud__select, .atsx-date-picker, .ud__picker',
      ).length,
      wrapper.querySelectorAll('.atsx-form-item, .ud-formily-item').length,
    ];
    return wrappers.sort((left, right) => {
      const [leftControls, leftItems] = score(left);
      const [rightControls, rightItems] = score(right);
      return rightControls - leftControls || rightItems - leftItems;
    })[0]!;
  },
  sectionHints(document: Document): SectionHint[] {
    const hints: SectionHint[] = [];
    const scope = feishuAdapter.scanRoot?.(document) ?? document;
    for (const item of sectionRoots(scope)) {
      hints.push({ root: item.root, section: item.section });
      if (!REPEATED.has(item.section)) continue;
      for (const root of recordRoots(item.root)) hints.push({ root, section: item.section, isRecord: true });
    }
    return hints;
  },
  labelFor(element: Element): string | null {
    // 下拉中的 filter select 是搜索框的辅助名称，不是业务问题。
    return fieldLabelOf(element);
  },
  bindField(descriptor: FieldDescriptor, element: Element): FieldBinding | null {
    const id = fieldIdOf(element);
    const direct = new Map<string, FieldBinding>([
      ['application_preferred_city_list', { section: 'preferences', field: 'preferredCities' }],
      ['accept_transfer_preferred_city', { section: 'preferences', field: 'acceptsRelocation' }],
      ['name', { section: 'personal', field: 'fullName' }],
      ['email', { section: 'personal', field: 'email' }],
      ['age', { section: 'personal', field: 'age' }],
      ['gender', { section: 'personal', field: 'gender' }],
      ['nationality', { section: 'personal', field: 'nationality' }],
      ['marital_status', { section: 'personal', field: 'maritalStatus' }],
      ['maritalStatus', { section: 'personal', field: 'maritalStatus' }],
      ['birth_date', { section: 'personal', field: 'birthDate' }],
      ['birthDate', { section: 'personal', field: 'birthDate' }],
      ['current_city_code', { section: 'personal', field: 'currentCity' }],
      ['hometown_city_code', { section: 'personal', field: 'nativePlace' }],
    ]).get(id);
    // 部分租户将意向城市放在基本信息区，业务归属仍为求职意向。
    if (direct && (direct.section === descriptor.section ||
        (direct.section === 'preferences' && descriptor.section === 'personal'))) return direct;
    if (descriptor.section === 'personal' || descriptor.section === 'preferences') {
      const byLabel = new Map<string, FieldBinding>([
        ['所在地点', { section: 'personal', field: 'currentCity' }],
        ['所在地', { section: 'personal', field: 'currentCity' }],
        ['家乡', { section: 'personal', field: 'nativePlace' }],
        ['籍贯', { section: 'personal', field: 'nativePlace' }],
        ['期望工作地点', { section: 'preferences', field: 'preferredCities' }],
        ['意向城市', { section: 'preferences', field: 'preferredCities' }],
        ['国籍', { section: 'personal', field: 'nationality' }],
        ['国籍（地区）', { section: 'personal', field: 'nationality' }],
        ['国籍(地区)', { section: 'personal', field: 'nationality' }],
        ['婚姻状况', { section: 'personal', field: 'maritalStatus' }],
        ['出生日期', { section: 'personal', field: 'birthDate' }],
        ['性别', { section: 'personal', field: 'gender' }],
      ]).get(descriptor.normalizedLabel);
      if (byLabel && (byLabel.section === descriptor.section ||
          (byLabel.section === 'preferences' && descriptor.section === 'personal') ||
          (byLabel.section === 'personal' && descriptor.section === 'preferences'))) return byLabel;
    }
    const repeated = repeatedBinding(descriptor.section, id);
    if (repeated) return repeated;
    // 该开关视觉上位于“工作经历”区，但它表达的是个人层面的派生值。
    if (descriptor.normalizedLabel === '没有工作经历') {
      return { section: 'personal', field: 'noWorkExperience' };
    }
    if (descriptor.datePart && ['education', 'workExperiences', 'internships', 'projects'].includes(descriptor.section)) {
      return {
        section: descriptor.section as 'education' | 'workExperiences' | 'internships' | 'projects',
        field: descriptor.datePart.edge === 'start' ? 'startDate' : 'endDate',
      };
    }
    if (descriptor.section === 'education') {
      const educationByLabel = new Map<string, FieldBinding>([
        ['学校', { section: 'education', field: 'school' }],
        ['学校名称', { section: 'education', field: 'school' }],
        ['毕业院校', { section: 'education', field: 'school' }],
        ['学历', { section: 'education', field: 'degreeLevel' }],
        ['学历类型', { section: 'education', field: 'educationType' }],
        ['培养方式', { section: 'education', field: 'educationType' }],
        ['专业', { section: 'education', field: 'major' }],
      ]).get(descriptor.normalizedLabel);
      if (educationByLabel) return educationByLabel;
    }
    if (descriptor.section === 'workExperiences') {
      const workByLabel = new Map<string, FieldBinding>([
        ['公司名称', { section: 'workExperiences', field: 'company' }],
        ['公司', { section: 'workExperiences', field: 'company' }],
        ['职位名称', { section: 'workExperiences', field: 'title' }],
        ['职位', { section: 'workExperiences', field: 'title' }],
        ['描述', { section: 'workExperiences', field: 'description' }],
        ['工作描述', { section: 'workExperiences', field: 'description' }],
      ]).get(descriptor.normalizedLabel);
      if (workByLabel) return workByLabel;
    }
    if (descriptor.section === 'internships') {
      const internByLabel = new Map<string, FieldBinding>([
        ['公司名称', { section: 'internships', field: 'company' }],
        ['公司', { section: 'internships', field: 'company' }],
        ['职位名称', { section: 'internships', field: 'title' }],
        ['职位', { section: 'internships', field: 'title' }],
        ['描述', { section: 'internships', field: 'description' }],
      ]).get(descriptor.normalizedLabel);
      if (internByLabel) return internByLabel;
    }
    if (descriptor.section === 'projects') {
      const projectByLabel = new Map<string, FieldBinding>([
        ['项目名称', { section: 'projects', field: 'name' }],
        ['项目角色', { section: 'projects', field: 'role' }],
        ['角色', { section: 'projects', field: 'role' }],
        ['项目链接', { section: 'projects', field: 'url' }],
        ['链接', { section: 'projects', field: 'url' }],
        ['描述', { section: 'projects', field: 'description' }],
        ['项目描述', { section: 'projects', field: 'description' }],
      ]).get(descriptor.normalizedLabel);
      if (projectByLabel) return projectByLabel;
    }
    if (descriptor.section === 'awards' && descriptor.normalizedLabel === '获奖时间') {
      return { section: 'awards', field: 'date' };
    }
    return null;
  },
  orderFallbackSections(): SectionKind[] {
    return [...REPEATED];
  },
  getAddRecordAction(section: SectionKind, root: Element): VerifiedAddAction | null {
    if (!REPEATED.has(section) && section !== 'selfIntroduction') return null;
    const button = exactlyOneAddButton(root);
    if (!button) return null;
    return { section, sectionInstanceId: '', label: '添加', button };
  },
  datePickerKind(element: Element): 'feishu-period-month' | 'feishu-ud-range-month' | 'feishu-year' | 'feishu-month' | null {
    // 旧 atsx：隐藏 input + 两端 label。
    if (element.closest('.atsx-date-picker-period-month')) return 'feishu-period-month';
    // 校招 Formily：UD 区间（类名可能只有 .ud__picker + 双 input／分隔，见 feishu-ud-range.ts）。
    if (isFeishuUdRangeMonthElement(element)) return 'feishu-ud-range-month';
    const udPicker = element.closest('.ud__picker');
    if (element instanceof HTMLInputElement && udPicker) {
      const placeholder = element.placeholder.trim();
      if (placeholder === 'YYYY') return 'feishu-year';
      if (placeholder === 'YYYY-MM' || placeholder === 'YYYY/MM' ||
          /^(开始时间|结束时间|开始月份|结束月份)$/.test(normalizeLabel(placeholder))) {
        return 'feishu-month';
      }
      if (udPicker.querySelector('.ud__picker-dateInput, .ud__picker-input')) return 'feishu-month';
    }
    if (!(element instanceof HTMLInputElement) || !element.closest('.atsx-date-picker')) return null;
    const placeholder = element.placeholder.trim();
    if (placeholder === 'YYYY') return 'feishu-year';
    // 出生日期等单月选择器：占位 YYYY-MM，或明确月选择模式。
    if (placeholder === 'YYYY-MM' || placeholder === 'YYYY/MM' ||
        element.closest('.atsx-date-picker')?.getAttribute('data-mode') === 'month') {
      return 'feishu-month';
    }
    return null;
  },
  areaPickerKind(element: Element): 'feishu-tree-area' | 'feishu-ud-tree-area' | 'feishu-ud-tree-area-multi' | null {
    const id = fieldIdOf(element);
    // Job-specific city options are a separate flat Select component, not the standard CityMultiSelect tree.
    if (id === 'application_preferred_city_list') return null;
    const ud = element.closest('.ud__select');
    const label = normalizeLabel(fieldLabelOf(element) ?? '');
    if (ud && (/^(所在地点|所在地|家乡|籍贯|期望工作地点|意向城市)$/.test(label) ||
        ['current_city_code','hometown_city_code','preferred_city_list'].includes(id))) {
      return ud.querySelector('.ud__select__selector-multiple')
        ? 'feishu-ud-tree-area-multi' : 'feishu-ud-tree-area';
    }
    if (id === 'current_city_code' || id === 'hometown_city_code') return 'feishu-tree-area';
    if (!label) return null;
    if (!element.closest('.atsx-select, .ud__select') && !element.matches('[role="combobox"]') &&
        !element.closest('[role="combobox"]')) return null;
    // 多选意向城市不是树形单选，不走地区树驱动。
    if (element.closest('.atsx-select, .ud__select')?.getAttribute('data-multiple') === 'true') return null;
    if (/^(所在地点|所在地|家乡|籍贯)$/.test(label)) return 'feishu-tree-area';
    return null;
  },
  getSelectPopup(element: Element): Element | null {
    if (!element.closest('.atsx-select, .ud__select') &&
        !element.matches('.atsx-select, .ud__select, [role="combobox"]')) return null;
    return visiblePopupFor(element);
  },
  getJobCandidate(document: Document): JobCandidate | null {
    return candidate(document);
  },
};
