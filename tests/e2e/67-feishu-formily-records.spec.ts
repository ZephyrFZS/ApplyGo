import { test, expect, type Page } from '@playwright/test';
import { buildSync } from 'esbuild';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROOT, appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, importDemoProfile, launchExtension, runFill } from './helpers';

const fixture = JSON.parse(readFileSync(path.join(ROOT, 'fixtures/feishu-formily-arrays.json'), 'utf8')) as { sections: Array<{ section: string; html: string }> };

const inspectBundle = buildSync({
  stdin: { contents: `import {scanPage} from './src/content/scanner'; import {feishuAdapter} from './src/content/adapters/feishu'; export function inspect(){const {result}=scanPage({document,adapter:feishuAdapter,adapterFallbackReason:null});return {addActions:result.addActions,recordInstances:result.recordInstances};}`, resolveDir: ROOT },
  bundle: true, format: 'iife', globalName: 'FormilyRecordHarness', write: false,
}).outputFiles[0]!.text;
async function inspect(site: Page) {
  await site.addScriptTag({ content: inspectBundle });
  return site.evaluate(() => (window as unknown as { FormilyRecordHarness: { inspect(): { addActions: Array<{ section: string }>; recordInstances: Array<{ section: string }> } } }).FormilyRecordHarness.inspect());
}

async function mount(site: Page, minimal = false) {
  await site.goto(DEMO_ORIGIN + '/edge-cases.html');
  await site.setContent(`<meta name="applygo-feishu-fixture" content="true"><main><div class="resumeEditForm-wrapper">${fixture.sections.map(s => s.html).join('')}</div></main>`);
  if (!minimal) return;
  await site.evaluate(() => {
    for (const module of document.querySelectorAll('[class^="applyFormModuleWrapper__"]')) {
      const school = module.querySelector('.applyFormModuleWrapper-title')!.textContent!.trim() === '教育经历';
      const allowed = school ? ['school', 'field_of_study'] : ['name', 'role'];
      for (const item of module.querySelectorAll('.ud-formily-item[data-form-field-id]')) {
        if (!allowed.includes(item.getAttribute('data-form-field-id')!)) item.remove();
      }
      module.addEventListener('click', e => {
        const button = (e.target as Element).closest('button');
        if (button?.textContent?.trim() !== '添加' || button.disabled) return;
        const card = button.closest('[class^="apply-form-array-card__"]')!;
        // The live UI keeps one Add button on the final card after 1→2 records.
        const copy = card.cloneNode(true) as HTMLElement;
        copy.querySelectorAll<HTMLInputElement>('input').forEach(input => { input.value = ''; input.setAttribute('value', ''); });
        button.remove();
        setTimeout(() => card.after(copy), 25);
      });
    }
  });
}

async function seed(app: Page, manual = false) {
  await importDemoProfile(app);
  const state = await getState(app);
  const original = state.profiles.find(p => p.profileVersionId === state.activeProfileVersionId)!;
  const data = structuredClone(original.data);
  const allowed = (section: string, field: string) => !manual && ((section === 'education' && ['school', 'major'].includes(field)) || (section === 'projects' && ['name', 'role'].includes(field)));
  data.fieldAuthorizations = data.fieldAuthorizations.map((policy): typeof policy => ({
    ...policy, fillPolicy: allowed(policy.source.section, policy.source.field) ? 'auto' : 'manual',
    confirmedAt: allowed(policy.source.section, policy.source.field) ? policy.confirmedAt : null,
  }));
  const reviewedSources = data.fieldAuthorizations.filter(p => p.fillPolicy === 'auto').map(p => p.source);
  const made = await callBackground<{ profileVersionId: string }>(app, 'CREATE_PROFILE', { name: 'Formily数组·独立虚构测试', data, reviewedSources, expectedRevision: state.revision });
  return { id: made.profileVersionId, data };
}

for (const scenario of ['scan', 'fill', 'ambiguous', 'manual'] as const) {
  test(`真实Formily数组：${scenario}`, async () => {
    const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-formily-array-')), false);
    try {
      const app = await f.context.newPage(); await app.goto(appUrl(f.extensionId));
      const source = await seed(app, scenario === 'manual');
      const site = await f.context.newPage(); await mount(site, scenario !== 'scan');
      const modules = site.locator('[class^="applyFormModuleWrapper__"]');
      const education = modules.filter({ has: site.locator('.applyFormModuleWrapper-title', { hasText: '教育经历' }) });
      const projects = modules.filter({ has: site.locator('.applyFormModuleWrapper-title', { hasText: '项目经历' }) });
      if (scenario === 'ambiguous') {
        await education.evaluate(root => { const b = [...root.querySelectorAll('button')].find(b => b.textContent!.trim() === '添加')!; b.after(b.cloneNode(true)); });
      }
      const tab = await findDemoTab(app, 'edge-cases.html');
      const { snapshot } = await runFill(app, tab.tabId, source.id, scenario === 'fill' || scenario === 'manual' ? 'fill' : 'scan');
      const metadata = await inspect(site);
      if (scenario === 'scan') {
        expect(metadata.addActions.map(a => a.section).sort()).toEqual(['education', 'projects']);
        expect(metadata.recordInstances.filter(r => r.section === 'education')).toHaveLength(1);
        expect(metadata.recordInstances.filter(r => r.section === 'projects')).toHaveLength(1);
      } else if (scenario === 'ambiguous') {
        expect(metadata.addActions.some(a => a.section === 'education')).toBe(false);
        expect(metadata.addActions.some(a => a.section === 'projects')).toBe(true);
      } else if (scenario === 'manual') {
        await expect(education.locator('[class^="apply-form-array-card__"]')).toHaveCount(1);
        await expect(projects.locator('[class^="apply-form-array-card__"]')).toHaveCount(1);
        expect(snapshot.report.fields.some(f => f.outcome === 'filled')).toBe(false);
      } else {
        await expect(education.locator('[class^="apply-form-array-card__"]')).toHaveCount(2);
        await expect(projects.locator('[class^="apply-form-array-card__"]')).toHaveCount(2);
        for (let i = 0; i < 2; i++) {
          const ec = education.locator('[class^="apply-form-array-card__"]').nth(i);
          const pc = projects.locator('[class^="apply-form-array-card__"]').nth(i);
          await expect(ec.locator('input[data-form-field-id="school"]')).toHaveValue(source.data.education[i]!.school);
          await expect(ec.locator('input[data-form-field-id="field_of_study"]')).toHaveValue(source.data.education[i]!.major!);
          await expect(pc.locator('input[data-form-field-id="name"]')).toHaveValue(source.data.projects[i]!.name);
          await expect(pc.locator('input[data-form-field-id="role"]')).toHaveValue(source.data.projects[i]!.role!);
        }
        expect(snapshot.summary.filled).toBe(8);
      }
    } finally { await f.context.close(); }
  });
}
