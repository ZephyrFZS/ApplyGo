import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  appUrl, DEMO_ORIGIN, findDemoTab, getState, importDemoProfile, launchExtension, runFill,
} from './helpers';

test.describe.configure({ mode: 'serial' });

let context: BrowserContext;
let appPage: Page;
let feishuPage: Page;
let profileVersionId: string;

test.beforeAll(async () => {
  const fixture = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-e2e-feishu-')));
  context = fixture.context;
  appPage = await context.newPage();
  await appPage.goto(appUrl(fixture.extensionId));
  await importDemoProfile(appPage);
  profileVersionId = (await getState(appPage)).activeProfileVersionId!;
  feishuPage = await context.newPage();
  await feishuPage.goto(`${DEMO_ORIGIN}/feishu-style.html`);
});

test.afterAll(async () => {
  await context?.close();
});

test('飞书招聘适配器识别 atsx 下拉、地区树、年月区间、单月与年份控件', async () => {
  const tab = await findDemoTab(appPage, 'feishu-style.html');
  const { run, snapshot } = await runFill(appPage, tab.tabId, profileVersionId, 'scan');

  expect(run.scan.adapterId).toBe('feishu-jobs-atsx');
  expect(snapshot.descriptors.filter((field) => field.label === '开始时间')).not.toHaveLength(0);
  expect(snapshot.descriptors.filter((field) => field.label === '结束时间')).not.toHaveLength(0);
  expect(snapshot.descriptors.some((field) => field.label === '获奖时间' && field.datePrecision === 'year')).toBe(true);
  expect(snapshot.descriptors.some((field) => field.label === '出生日期' && field.datePrecision === 'month' && field.controlKind === 'date-picker')).toBe(true);
  expect(snapshot.descriptors.some((field) => field.label === '所在地' && field.controlKind === 'combobox')).toBe(true);
  expect(snapshot.report.fields.some((field) => field.label === '请选择')).toBe(false);
  expect(snapshot.report.fields.some((field) => field.label === '噪声标签')).toBe(false);
  // 预览副本里的「姓名*／姓名」成对标签不得压过主表；Formily 内层 label 也不应再成对 orphan。
  const nameFields = snapshot.descriptors.filter((field) => field.label === '姓名' || field.label === '姓名*');
  expect(nameFields).toHaveLength(1);
  expect(nameFields[0]?.controlKind).toBe('text');
  expect(nameFields[0]?.evidence?.formItemRoot).toBe('ud-formily-item');
  expect(snapshot.descriptors.filter((field) => field.controlKind === 'unsupported' && /^姓名\*?$/.test(field.label))).toHaveLength(0);
  // Formily / atsx 标签行不应再被孤儿逻辑打成「自定义控件」；透明下拉仍应识别为 combobox。
  expect(snapshot.descriptors.filter((field) => field.controlKind === 'unsupported' && field.label === '性别')).toHaveLength(0);
  expect(snapshot.descriptors.find((field) => field.label === '性别')?.controlKind).toBe('combobox');
});

test('飞书招聘适配器新增履历记录并通过网页控件完整回读', async () => {
  const tab = await findDemoTab(appPage, 'feishu-style.html');
  const { snapshot } = await runFill(appPage, tab.tabId, profileVersionId);

  expect(snapshot.report.phase).toBe('completed');
  expect(snapshot.report.fields.filter((field) => field.outcome === 'failed')).toHaveLength(0);
  await expect(feishuPage.locator('[id="name"]')).toHaveValue('林示例');
  await expect(feishuPage.locator('[id="email"]')).toHaveValue('lin@example.com');
  await expect(feishuPage.locator('[id="age"]')).toHaveValue(/\d+/);
  await expect(feishuPage.locator('[name="birthDate"]')).toHaveValue('2002-04');
  await expect(feishuPage.locator('.atsx-select[id="gender"]')).toHaveAttribute('data-selected-value', '男');
  await expect(feishuPage.locator('.atsx-select[id="application_preferred_city_list"]')).toHaveAttribute('data-selected-value', '上海');
  await expect(feishuPage.locator('.atsx-select[id="current_city_code"]')).toHaveAttribute('data-selected-value', '杭州');
  await expect(feishuPage.locator('.atsx-select[id="hometown_city_code"]')).toHaveAttribute('data-selected-value', '吴中区');

  await expect(feishuPage.locator('[data-section="education"] .resumeEditForm-item')).toHaveCount(2);
  await expect(feishuPage.locator('.atsx-select[id="education[1].school"]')).toHaveAttribute('data-selected-value', '示例理工大学');
  await expect(feishuPage.locator('.atsx-select[id="education[1].degree"]')).toHaveAttribute('data-selected-value', '硕士研究生');
  await expect(feishuPage.locator('[id="education[2].fieldOfStudy"]')).toHaveValue('计算机科学与技术');
  await expect(feishuPage.locator('[data-name="education[1].date"] .ud__picker-input').first()).toHaveValue('2024-09');
  await expect(feishuPage.locator('[data-name="education[1].date"] .ud__picker-input').nth(1)).toHaveValue('2027-06');

  await expect(feishuPage.locator('[data-section="internship"] .resumeEditForm-item')).toHaveCount(1);
  await expect(feishuPage.locator('[id="internship[1].company"]')).toHaveValue('云笺科技（虚构）');
  await expect(feishuPage.locator('[data-section="project"] .resumeEditForm-item')).toHaveCount(2);
  await expect(feishuPage.locator('[id="project[2].name"]')).toHaveValue('示例任务管理平台');
  await expect(feishuPage.locator('[data-name="project[1].date"] .ud__picker-input').nth(1)).toHaveValue('至今');
  await expect(feishuPage.locator('[data-name="project[2].date"] .ud__picker-input').first()).toHaveValue('2026-01');
  await expect(feishuPage.locator('[data-name="project[2].date"] .ud__picker-input').nth(1)).toHaveValue('2026-03');
  await expect(feishuPage.locator('[name="award[1].date"]')).toHaveValue('2025');
  await expect(feishuPage.locator('.atsx-select[id="language[1].language"]')).toHaveAttribute('data-selected-value', '英语');
  await expect(feishuPage.locator('.atsx-select[id="language[1].proficiency"]')).toHaveAttribute('data-selected-value', '熟练');
  await expect(feishuPage.locator('[id="selfEvaluation"]')).toHaveValue(/AI 应用与后端开发/);

  const received = await feishuPage.evaluate(() =>
    (window as unknown as { __feishuReceived: () => Record<string, string> }).__feishuReceived());
  expect(received['education[1].date.start']).toBe('2024-09');
  expect(received['education[1].date.end']).toBe('2027-06');
  expect(received['current_city_code']).toBe('杭州');
  expect(received['hometown_city_code']).toBe('吴中区');
  // Formily 嵌套下 execCommand(insertText) 可能回退到原生 value + input 事件。
  expect(['insertText', 'plain-event']).toContain(received.__emailInputType);
  expect(received['project[2].date.start']).toBe('2026-01');
  expect(received['project[2].date.end']).toBe('2026-03');
  expect(received['project[1].date.end']).toBe('至今');
  expect(snapshot.report.fields.find((field) => field.label === '没有工作经历')?.reasonCode)
    .toBe('VALUE_ALREADY_EQUAL');

  const second = await runFill(appPage, tab.tabId, profileVersionId);
  expect(second.snapshot.report.fields.filter((field) => field.outcome === 'failed')).toHaveLength(0);
  await expect(feishuPage.locator('[data-section="education"] .resumeEditForm-item')).toHaveCount(2);
  await expect(feishuPage.locator('[data-section="internship"] .resumeEditForm-item')).toHaveCount(1);
  await expect(feishuPage.locator('[data-section="project"] .resumeEditForm-item')).toHaveCount(2);
});

test('精简表单的基本信息与教育经历均进入扫描，未识别标题不缩窄范围', async () => {
  await feishuPage.reload();
  await feishuPage.evaluate(() => {
    const personal = document.querySelector<HTMLElement>('[data-section="personal"]')!;
    personal.querySelector('.createFormSection-title')!.textContent = '基本信息';
    const city = personal.querySelector('[id="current_city_code"]')!.closest('.atsx-form-item')!;
    city.querySelector('.atsx-form-item-label')!.textContent = '所在地点';
    for (const control of personal.querySelectorAll('[id="current_city_code"], [id="hometown_city_code"]')) control.removeAttribute('id');
    const preference = document.querySelector('[id="application_preferred_city_list"]')!.closest('.atsx-form-item')!;
    personal.querySelector('.atsx-row-flex')!.append(preference);
    preference.querySelector('.atsx-form-item-label')!.textContent = '期望工作地点';
    for (const control of preference.querySelectorAll('[id]')) control.removeAttribute('id');
    preference.querySelector('input')!.setAttribute('aria-label', 'filter select');
    for (const section of document.querySelectorAll('[data-section]')) {
      if (!['personal', 'education'].includes(section.getAttribute('data-section')!)) section.remove();
    }
    // 模拟租户自定义、尚未支持语义的业务分区，仍需列出其控件。
    const extra = document.createElement('section');
    extra.innerHTML = '<div class="createFormSection-left"><div class="createFormSection-title">补充问题</div></div><label for="additional-note">补充说明</label><input id="additional-note">';
    document.querySelector('#feishu-form')!.append(extra);
  });
  const tab = await findDemoTab(appPage, 'feishu-style.html');
  const { snapshot } = await runFill(appPage, tab.tabId, profileVersionId, 'scan');
  for (const label of ['所在地点', '家乡', '期望工作地点', '补充说明']) {
    expect(snapshot.descriptors.some((field) => field.label === label), label).toBe(true);
  }
  expect(
    snapshot.descriptors.some((field) => field.label === '学校' || field.label === '学校*'),
    '学校',
  ).toBe(true);
  expect(
    snapshot.descriptors.some((field) => field.label === '姓名' || field.label === '姓名*'),
    '姓名',
  ).toBe(true);
  expect(
    snapshot.descriptors.some((field) => field.label === '邮箱' || field.label === '邮箱*'),
    '邮箱',
  ).toBe(true);
  for (const [label, field] of [['所在地点', 'currentCity'], ['家乡', 'nativePlace']]) {
    const descriptor = snapshot.descriptors.find((item) => item.label === label)!;
    expect(snapshot.report.fields.find((item) => item.fieldId === descriptor.fieldId)?.source)
      .toMatchObject({ section: 'personal', field });
  }
  const preferred = snapshot.descriptors.find((field) => field.label === '期望工作地点')!;
  expect(snapshot.report.fields.find((field) => field.fieldId === preferred.fieldId)?.source)
    .toMatchObject({ section: 'preferences', field: 'preferredCities' });
});
