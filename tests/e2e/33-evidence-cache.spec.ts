import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProfileDraft } from '../../src/shared/profile-draft';
import type { RunSnapshot } from '../../src/background/coordinator';
import { appUrl, callBackground, DEMO_ORIGIN, findDemoTab, getState, launchExtension, runFill, TEST_PASSPHRASE } from './helpers';

test('后台停止后诊断证据仍可导出，旧执行计划仍然失效',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-evidence-cache-')));
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));const data=createProfileDraft();data.personal.fullName='虚构缓存验收';await callBackground(app,'CREATE_PROFILE',{name:'虚构缓存资料',data,expectedRevision:(await getState(app)).revision});
  const page=await f.context.newPage();await page.goto(`${DEMO_ORIGIN}/basic.html`);const tab=await findDemoTab(app,'basic.html');const {run}=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'scan');
  const before=await callBackground<RunSnapshot>(app,'GET_RUN',{runId:run.runId});expect(before.diagnosticContext).not.toBeNull();
  const cdp=await f.context.newCDPSession(app);await cdp.send('ServiceWorker.enable');await cdp.send('ServiceWorker.stopAllWorkers');await cdp.detach();
  await expect(callBackground(app,'GET_RUN',{runId:run.runId})).rejects.toThrow(/VAULT_LOCKED/);
  await callBackground(app,'UNLOCK_VAULT',{passphrase:TEST_PASSPHRASE});
  const restored=await callBackground<RunSnapshot>(app,'GET_RUN',{runId:run.runId});expect(restored.needsRescan).toBe(true);expect(restored.descriptors).toEqual([]);expect(restored.archivedEvidence?.descriptors.length).toBe(before.descriptors.length);
  await app.goto(appUrl(f.extensionId,`review/${run.runId}`));await app.locator('.review-tools > summary').click();await app.locator('#btn-run-diagnostic').click();const value=JSON.parse(await app.locator('#diagnostic-preview').inputValue());expect(value.evidenceAvailable).toBe(true);expect(value.needsRescan).toBe(true);expect(value.adapter).toEqual({id:before.diagnosticContext!.adapterId,version:before.diagnosticContext!.adapterVersion});expect(value.fields.some((field:{control:unknown})=>field.control!==null)).toBe(true);
  expect(JSON.stringify(value)).not.toContain('虚构缓存验收');await expect(page.locator('#fullname')).toHaveValue('');
 }finally{await f.context.close();}
});
