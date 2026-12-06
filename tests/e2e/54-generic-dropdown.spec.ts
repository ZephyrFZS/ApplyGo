import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchExtension, appUrl, importDemoProfile, getState, DEMO_ORIGIN, findDemoTab, runFill, callBackground } from './helpers';

function pageHtml(scenario: string) {
  const search = scenario === 'search' || scenario === 'stop' || scenario === 'stop-reenable';
  return `<!doctype html><html><head><style>[role=combobox]{min-height:32px;width:300px;border:1px solid}</style></head><body><h2>基本信息</h2><label for="gender">性别</label><div class="${scenario === 'legacy-shell' ? 'ud__select' : ''}">
  ${search ? '<input id="gender" role="combobox" aria-expanded="false">' : '<div tabindex="0" id="gender" role="combobox" aria-expanded="false"><span data-select-display>' + (scenario === 'existing' ? '女' : '') + '</span></div>'}
  </div><script>
  window.picks=0;
  const input=document.getElementById('gender');let popup;
  function rows(query){
    popup.replaceChildren();
    for(const name of query?['男']:['女','男']) {
      const row=document.createElement('div');row.setAttribute('role','option');row.textContent=name;
      row.onclick=()=>{window.picks++;row.setAttribute('aria-selected','true');
        if(input.tagName==='INPUT')input.value=name;else input.querySelector('span').textContent=name;
        popup.hidden=true;input.setAttribute('aria-expanded','false');
        if(${JSON.stringify(scenario)}==='rollback')setTimeout(()=>{input.querySelector('span').textContent=''},100);
      };popup.append(row);
      if(${JSON.stringify(scenario)}==='duplicate'&&name==='男')popup.append(row.cloneNode(true));
    }
  }
  input.onclick=()=>{
    if(popup){popup.hidden=false;input.setAttribute('aria-expanded','true');return;}
    popup=document.createElement('div');popup.setAttribute('role','listbox');document.body.append(popup);
    if(${JSON.stringify(scenario)}==='multi')popup.setAttribute('aria-multiselectable','true');
    rows('');if(${search})popup.lastElementChild.remove();
    if(${JSON.stringify(scenario)}==='ambiguous'){const other=popup.cloneNode(true);document.body.append(other);}
    input.setAttribute('aria-expanded','true');
  };
  input.oninput=()=>setTimeout(()=>rows(input.value),350);
  input.onkeydown=e=>{if(e.key==='Escape'&&popup){popup.hidden=true;input.setAttribute('aria-expanded','false')}};
  </script></body></html>`;
}

for (const scenario of ['off', 'normal', 'search', 'ambiguous', 'duplicate', 'multi', 'rollback', 'stop', 'stop-reenable', 'existing', 'legacy-shell']) {
  test(`通用下拉 ${scenario}，独立入口与回读`, async () => {
    const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-generic-')), false);
    try {
      const app = await f.context.newPage(); await app.goto(appUrl(f.extensionId)); await importDemoProfile(app);
      const gate = await callBackground<{enabled: boolean}>(app, 'GET_DROPDOWN_FEATURE', {});
      expect(gate.enabled).toBe(false);
      if (scenario !== 'off') await callBackground(app, 'SET_DROPDOWN_FEATURE', { enabled: true });
      const site = await f.context.newPage(); await site.goto(DEMO_ORIGIN + '/edge-cases.html');
      await site.setContent(pageHtml(scenario));
      const tab = await findDemoTab(app, 'edge-cases.html');
      const filling = runFill(app, tab.tabId, (await getState(app)).activeProfileVersionId!, 'fill');
      if (scenario.startsWith('stop')) {
        await expect(site.locator('#gender')).toHaveValue('男');
        await callBackground(app, 'SET_DROPDOWN_FEATURE', { enabled: false });
        if (scenario === 'stop-reenable') await callBackground(app, 'SET_DROPDOWN_FEATURE', { enabled: true });
      }
      const { run, snapshot } = await filling;
      expect(run.scan.adapterId).toBe('generic');
      expect(snapshot.descriptors).toHaveLength(1);
      const field = snapshot.report.fields.find(item => item.label === '性别')!;
      if (scenario === 'normal' || scenario === 'search') {
        expect(field.outcome).toBe('filled');
        expect(await site.evaluate(() => (window as any).picks)).toBe(1);
      } else {
        expect(field.outcome).not.toBe('filled');
        expect(await site.evaluate(() => (window as any).picks)).toBe(scenario === 'rollback' ? 2 : 0);
        if (scenario === 'rollback') expect(field.reasonCode, JSON.stringify(snapshot.report)).toBe('VALIDATION_FAILED');
        if (scenario.startsWith('stop')) expect(field.reasonCode).toBe('USER_CANCELLED');
      }
      // Settings provides the supported user-facing emergency stop.
      await app.goto(appUrl(f.extensionId, 'settings'));
      await expect(app.locator('#generic-dropdown-feature')).toBeVisible();
      if (scenario === 'normal') {
        await app.locator('#generic-dropdown-feature').uncheck();
        await expect.poll(async () => (await callBackground<{enabled: boolean}>(app, 'GET_DROPDOWN_FEATURE', {})).enabled).toBe(false);
      }
    } finally { await f.context.close(); }
  });
}

test('开启增强仍优先使用既有飞书 UD 单选和多选驱动', async () => {
  const { feishuUdTreePage } = await import('../../fixtures/feishu-ud-tree-page');
  const f = await launchExtension(mkdtempSync(path.join(tmpdir(), 'applygo-dedicated-')), false);
  try {
    const app = await f.context.newPage(); await app.goto(appUrl(f.extensionId)); await importDemoProfile(app);
    await callBackground(app, 'SET_DROPDOWN_FEATURE', {enabled: true});
    const site = await f.context.newPage(); await site.goto(DEMO_ORIGIN + '/edge-cases.html');
    await site.setContent(feishuUdTreePage());
    const tab = await findDemoTab(app, 'edge-cases.html');
    const {snapshot} = await runFill(app, tab.tabId, (await getState(app)).activeProfileVersionId!);
    expect(snapshot.report.fields.filter(field => field.outcome === 'filled')).toHaveLength(2);
    expect(await site.evaluate(() => (window as any).udCommitted)).toEqual({current_city:['hz'],preferred_city_list:['hz','sh']});
  } finally { await f.context.close(); }
});
