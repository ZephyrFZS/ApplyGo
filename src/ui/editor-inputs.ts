import { citiesOf, formatRegion, parseRegion, CHINA_PROVINCES } from '../shared/china-regions';
import { SALARY_MONTH_CHOICES } from '../shared/profile-enums';
import { formatSalaryBossPreview, suggestAnnualFromMonthly } from '../shared/salary-bands';
import { el, on } from './common';

/** Shared profile-editor controls: region cascade, preset+custom, tag lists. */

export function selectInput(value: string | null, options: string[][], update: (value: string | null) => void): HTMLSelectElement {
  const input = el('select');
  input.append(el('option', { value: '', text: '未填写' }));
  const keys = new Set(options.map(([key]) => key));
  if (value && !keys.has(value)) input.append(el('option', { value, text: `${value}（原填写，请改选标准项）` }));
  for (const [key, text] of options) input.append(el('option', { value: key!, text: text! }));
  input.value = value ?? '';
  on(input, 'change', () => update(input.value || null));
  return input;
}

/** 省 → 市；无法识别的旧自由文本保留为「原填写」提示，可清空后重选。 */
export function regionInput(value: string | null, onChange: (next: string | null) => void, path?: string): HTMLElement {
  const parsed = parseRegion(value);
  const host = el('div', { class: 'region-input', ...(path ? { 'data-path': path } : {}) });
  const province = el('select', { class: 'region-province', 'aria-label': '省／直辖市' });
  const city = el('select', { class: 'region-city', 'aria-label': '城市' });
  province.append(el('option', { value: '', text: '省／直辖市' }));
  for (const name of CHINA_PROVINCES) province.append(el('option', { value: name, text: name }));

  const fillCities = (provinceName: string | null, selectedCity: string | null) => {
    city.replaceChildren(el('option', { value: '', text: '城市' }));
    for (const name of citiesOf(provinceName)) city.append(el('option', { value: name, text: name }));
    if (selectedCity && ![...city.options].some((option) => option.value === selectedCity)) {
      city.append(el('option', { value: selectedCity, text: `${selectedCity}（原填写）` }));
    }
    city.value = selectedCity ?? '';
  };

  if (parsed.unmatched && parsed.raw) {
    province.append(el('option', { value: '__legacy__', text: '原填写（请重选）' }));
    province.value = '__legacy__';
    city.replaceChildren(el('option', { value: parsed.raw, text: parsed.raw }));
    city.value = parsed.raw;
  } else {
    province.value = parsed.province ?? '';
    fillCities(parsed.province, parsed.city);
  }

  const emit = () => {
    if (province.value === '__legacy__') return;
    onChange(formatRegion(province.value || null, city.value || null));
  };
  on(province, 'change', () => {
    if (province.value === '__legacy__') return;
    fillCities(province.value || null, null);
    emit();
  });
  on(city, 'change', emit);

  const clear = el('button', { type: 'button', class: 'ghost region-clear', text: '清空' });
  on(clear, 'click', () => {
    province.value = '';
    fillCities(null, null);
    onChange(null);
  });

  host.append(province, city, clear);
  if (parsed.unmatched && parsed.raw) {
    host.append(el('span', { class: 'hint', text: `原值「${parsed.raw}」不在标准地区表，请重新选择` }));
  }
  return host;
}

/** 固定选项 +「自定义…」；自定义时显示文本框。 */
export function presetOrCustomInput(
  value: string | null,
  presets: readonly string[],
  onChange: (next: string | null) => void,
  path?: string,
): HTMLElement {
  const host = el('div', { class: 'preset-custom', ...(path ? { 'data-path': path } : {}) });
  const known = value !== null && presets.includes(value as typeof presets[number]);
  const custom = el('input', {
    type: 'text',
    class: 'preset-custom-text',
    placeholder: '自定义内容',
    value: known || value === null ? '' : value,
  }) as HTMLInputElement;
  custom.hidden = value === null || known;
  const syncCustom = (show: boolean) => {
    custom.hidden = !show;
    host.classList.toggle('is-custom', show);
  };
  const select = selectInput(
    value === null ? null : known ? value : '__custom__',
    [...presets.map((item) => [item, item] as string[]), ['__custom__', '自定义…']],
    (next) => {
      if (next === null) {
        custom.value = '';
        syncCustom(false);
        onChange(null);
        return;
      }
      if (next === '__custom__') {
        syncCustom(true);
        custom.focus();
        onChange(custom.value.trim() || null);
        return;
      }
      custom.value = '';
      syncCustom(false);
      onChange(next);
    },
  );
  on(custom, 'input', () => onChange(custom.value.trim() || null));
  host.append(select, custom);
  host.classList.toggle('is-custom', !custom.hidden);
  return host;
}

/**
 * 月薪档位 + 可选发放月数 + Boss 观感预览（C 方案）。
 * 月数可空，不默认 12；预览仅展示，不是存储源。
 */
export function salaryPackageInput(
  monthly: string | null,
  months: number | null | undefined,
  presets: readonly string[],
  onMonthly: (next: string | null) => void,
  onMonths: (next: number | null) => void,
  path: string,
): HTMLElement {
  const host = el('div', { class: 'salary-package', 'data-path': path });
  const monthlyPath = path;
  const monthsPath = `${path}Months`;
  const monthlyControl = presetOrCustomInput(monthly, presets, (next) => {
    onMonthly(next);
    refreshPreview();
  }, monthlyPath);
  const monthSelect = selectInput(
    months == null ? null : String(months),
    SALARY_MONTH_CHOICES.map((item) => [String(item), `${item} 月`]),
    (next) => {
      onMonths(next === null ? null : Number(next));
      refreshPreview();
    },
  );
  monthSelect.setAttribute('data-path', monthsPath);
  monthSelect.setAttribute('aria-label', '发放月数');
  const monthsRow = el('div', { class: 'salary-package-months' }, [
    el('span', { class: 'hint', text: '发放月数（可选）' }),
    monthSelect,
  ]);
  const preview = el('p', { class: 'hint salary-package-preview' });
  const refreshPreview = () => {
    const select = monthlyControl.querySelector('select') as HTMLSelectElement | null;
    const custom = monthlyControl.querySelector('input.preset-custom-text') as HTMLInputElement | null;
    let current = monthly;
    if (select) {
      if (select.value === '__custom__') current = custom?.value.trim() || null;
      else if (select.value === '') current = null;
      else current = select.value;
    }
    const monthValue = monthSelect.value ? Number(monthSelect.value) : null;
    const text = formatSalaryBossPreview(current, monthValue);
    preview.textContent = text ? `预览：${text}` : '预览：填写月薪后可加月数，显示如 15k-20k × 13月';
    preview.hidden = false;
  };
  refreshPreview();
  host.append(monthlyControl, monthsRow, preview);
  return host;
}

/** 期望年收入：预置／自定义 + 可选「用期望月薪×月数填入」（读最新期望月薪／月数）。 */
export function annualSalaryWithSuggestInput(
  annual: string | null,
  getExpectedMonthly: () => string | null,
  getExpectedMonths: () => number | null,
  presets: readonly string[],
  onAnnual: (next: string | null) => void,
  path: string,
): HTMLElement {
  const host = el('div', { class: 'salary-annual', 'data-path': path });
  const control = presetOrCustomInput(annual, presets, onAnnual, path);
  const adopt = el('button', {
    type: 'button',
    class: 'ghost tiny',
    text: '采用推算（需先填期望月薪与月数）',
  }) as HTMLButtonElement;
  const syncAdopt = () => {
    const suggest = suggestAnnualFromMonthly(getExpectedMonthly(), getExpectedMonths());
    adopt.disabled = !suggest;
    adopt.textContent = suggest ? `采用推算 ${suggest}` : '采用推算（需先填期望月薪与月数）';
  };
  on(adopt, 'click', () => {
    const next = suggestAnnualFromMonthly(getExpectedMonthly(), getExpectedMonths());
    if (!next) return;
    onAnnual(next);
    const select = control.querySelector('select') as HTMLSelectElement | null;
    const custom = control.querySelector('input.preset-custom-text') as HTMLInputElement | null;
    if (!select || !custom) return;
    if (presets.includes(next as typeof presets[number])) {
      select.value = next;
      custom.value = '';
      custom.hidden = true;
      control.classList.remove('is-custom');
    } else {
      select.value = '__custom__';
      custom.value = next;
      custom.hidden = false;
      control.classList.add('is-custom');
    }
  });
  on(host, 'pointerenter', syncAdopt);
  syncAdopt();
  host.append(
    control,
    el('p', { class: 'hint', text: '年收入可手填；有期望月薪与发放月数时可一键写入推算（仍须核对后才用于填写）。' }),
    adopt,
  );
  return host;
}

/** 标签多选：预置勾选 + 自定义添加。 */
export function tagListInput(
  values: string[],
  presets: readonly string[],
  onChange: (next: string[]) => void,
  path?: string,
): HTMLElement {
  const selected = [...values];
  const host = el('div', { class: 'tag-list', ...(path ? { 'data-path': path } : {}) });
  const chips = el('div', { class: 'tag-chips' });
  const presetBox = el('div', { class: 'tag-presets' });

  const sync = () => {
    chips.replaceChildren();
    for (const item of selected) {
      const chip = el('button', { type: 'button', class: 'tag-chip', text: `${item} ×` });
      on(chip, 'click', () => {
        const index = selected.indexOf(item);
        if (index >= 0) selected.splice(index, 1);
        onChange([...selected]);
        sync();
        refreshPresets();
      });
      chips.append(chip);
    }
    if (!selected.length) chips.append(el('span', { class: 'hint', text: '未添加' }));
  };

  const refreshPresets = () => {
    presetBox.replaceChildren();
    for (const item of presets) {
      if (item === '其他') continue;
      const button = el('button', {
        type: 'button',
        class: selected.includes(item) ? 'ghost tag-preset is-on' : 'ghost tag-preset',
        text: item,
      });
      on(button, 'click', () => {
        if (selected.includes(item)) selected.splice(selected.indexOf(item), 1);
        else selected.push(item);
        onChange([...selected]);
        sync();
        refreshPresets();
      });
      presetBox.append(button);
    }
  };

  const custom = el('input', { type: 'text', placeholder: '自定义后回车添加' });
  on(custom, 'keydown', (event) => {
    if ((event as KeyboardEvent).key !== 'Enter') return;
    event.preventDefault();
    const text = custom.value.trim();
    if (!text) return;
    if (!selected.includes(text)) selected.push(text);
    custom.value = '';
    onChange([...selected]);
    sync();
    refreshPresets();
  });

  sync();
  refreshPresets();
  host.append(chips, presetBox, custom);
  return host;
}

/** 意向城市：地区选择添加 + 芯片列表；可点选默认城市。 */
export function preferredCitiesInput(
  cities: string[],
  primary: string | null,
  onChange: (cities: string[], primary: string | null) => void,
  path?: string,
): HTMLElement {
  const list = [...cities];
  let primaryCity = primary && list.includes(primary) ? primary : list[0] ?? null;
  const host = el('div', { class: 'preferred-cities', ...(path ? { 'data-path': path } : {}) });
  const chips = el('div', { class: 'tag-chips' });
  const addHost = el('div', { class: 'preferred-cities-add' });
  let pending: string | null = null;

  const emit = () => {
    if (primaryCity && !list.includes(primaryCity)) primaryCity = list[0] ?? null;
    onChange([...list], primaryCity);
  };

  const render = () => {
    chips.replaceChildren();
    if (!list.length) chips.append(el('span', { class: 'hint', text: '尚未添加意向城市' }));
    for (const city of list) {
      const row = el('div', { class: 'preferred-city-row' });
      const pick = el('button', {
        type: 'button',
        class: city === primaryCity ? 'tag-chip is-primary' : 'tag-chip',
        text: city === primaryCity ? `${city}（默认）` : `设为默认：${city}`,
      });
      on(pick, 'click', () => {
        primaryCity = city;
        emit();
        render();
      });
      const remove = el('button', { type: 'button', class: 'ghost', text: '移除' });
      on(remove, 'click', () => {
        const index = list.indexOf(city);
        if (index >= 0) list.splice(index, 1);
        if (primaryCity === city) primaryCity = list[0] ?? null;
        emit();
        render();
      });
      row.append(pick, remove);
      chips.append(row);
    }
  };

  const addButton = el('button', { type: 'button', class: 'secondary', text: '添加城市' });
  const mountAdder = () => {
    pending = null;
    addHost.replaceChildren(
      regionInput(null, (next) => {
        pending = next;
      }),
      addButton,
    );
  };
  on(addButton, 'click', () => {
    if (!pending) return;
    if (!list.includes(pending)) list.push(pending);
    if (!primaryCity) primaryCity = pending;
    mountAdder();
    emit();
    render();
  });
  mountAdder();

  render();
  host.append(el('p', { class: 'hint', text: '用省／市选择添加；点击城市可设为默认意向城市。' }), chips, addHost);
  return host;
}
