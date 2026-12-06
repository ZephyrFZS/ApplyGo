import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchExtension, appUrl, importDemoProfile, getState, DEMO_ORIGIN, findDemoTab, runFill } from './helpers';

// Shape captured from the live Formily school input; no account data or full page copied.
const school = (attrs = '') => `<div class="ud-formily-item" data-form-field-id="school"><div class="ud-formily-item-label">学校名称</div><div class="ud-formily-item-control"><div class="ud__select"><div><div class="ud__input"><label><input id="school" class="ud__native-input" options="" data-form-field-id="school" ${attrs}></label></div></div></div><div id="feedback">学校名称为必填</div></div></div>`;

test('UD free-text school commits through input/blur; existing major and actual select remain protected', async () => {
  const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-ud-free-')), false);
  try {
    const app = await f.context.newPage(); await app.goto(appUrl(f.extensionId)); await importDemoProfile(app);
    const state = await getState(app); const profile = state.profiles.find(p => p.profileVersionId === state.activeProfileVersionId)!;
    const site = await f.context.newPage(); await site.goto(DEMO_ORIGIN + '/edge-cases.html');
    await site.setContent(`<main><form><section><h2>教育经历</h2>${school()}
      <div class="ud-formily-item"><div class="ud-formily-item-label">专业名称</div><div class="ud__select"><div class="ud__input"><input id="major" class="ud__native-input" value="网页原专业"></div></div></div>
      <div class="ud-formily-item"><div class="ud-formily-item-label">学历</div><div class="ud__select"><div class="ud__select__selector"><input id="degree" role="combobox" readonly></div></div></div>
      </section></form></main>`);
    await site.evaluate(() => {
      const input = document.querySelector<HTMLInputElement>('#school')!;
      let committed = '';
      input.addEventListener('input', () => { committed = input.value; });
      input.addEventListener('blur', () => { input.value = committed; document.querySelector('#feedback')!.textContent = committed ? '' : '学校名称为必填'; });
    });
    const tab = await findDemoTab(app, 'edge-cases.html');
    const { snapshot } = await runFill(app, tab.tabId, profile.profileVersionId, 'fill');
    expect(snapshot.descriptors.find(d => d.label === '学校名称')?.controlKind).toBe('text');
    expect(snapshot.report.fields.find(d => d.label === '学校名称')).toMatchObject({ outcome: 'filled', source: { section: 'education', field: 'school' } });
    await expect(site.locator('#school')).toHaveValue(profile.data.education[0]!.school);
    await expect(site.locator('#feedback')).toHaveText('');
    await expect(site.locator('#major')).toHaveValue('网页原专业');
    expect(snapshot.report.fields.find(d => d.label === '专业名称')?.outcome).toBe('preserved');
    expect(snapshot.descriptors.find(d => d.label === '学历')?.controlKind).toBe('combobox');
  } finally { await f.context.close(); }
});

test('UD readonly school is not downgraded to writable free text', async () => {
  const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-ud-locked-')), false);
  try {
    const app = await f.context.newPage(); await app.goto(appUrl(f.extensionId)); await importDemoProfile(app);
    const state = await getState(app);
    const site = await f.context.newPage(); await site.goto(DEMO_ORIGIN + '/edge-cases.html');
    await site.setContent(`<main><form><section><h2>教育经历</h2>${school('readonly value="只读学校"')}</section></form></main>`);
    const tab = await findDemoTab(app, 'edge-cases.html');
    const { snapshot } = await runFill(app, tab.tabId, state.activeProfileVersionId!, 'fill');
    await expect(site.locator('#school')).toHaveValue('只读学校');
    expect(snapshot.report.fields.find(d => d.label === '学校名称')?.outcome).not.toBe('filled');
  } finally { await f.context.close(); }
});
