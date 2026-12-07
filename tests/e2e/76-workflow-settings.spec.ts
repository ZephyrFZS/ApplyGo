import { test, expect, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { appUrl, callBackground, getState, launchExtension } from './helpers';

test('configurable limits save/reopen without a Key or model call; stale edits, reset and locking are safe',async()=>{
 const directory=mkdtempSync(path.join(tmpdir(),'applygo-workflow-settings-'));
 const f=await launchExtension(directory);
 try {
  await f.worker.evaluate(()=>{
   (self as any).settingsNetworkCalls=0;
   globalThis.fetch=async()=>{(self as any).settingsNetworkCalls++;throw new Error('No model permitted');};
  });
  async function open(page:Page) {
   await page.goto(appUrl(f.extensionId,'settings'));
   await page.locator('#ai-workflow-limits > summary').click();
   await expect(page.locator('#btn-ai-limits-save')).toBeEnabled();
  }
  const app=await f.context.newPage();await open(app);
  const readState=()=>callBackground<Awaited<ReturnType<typeof getState>>&{usageBytes:number}>(app,'GET_STATE');
  const original=await readState();
  await expect(app.locator('#ai-limit-requests')).toHaveValue('1');
  await app.locator('#ai-limit-requests').fill('4');await app.locator('#ai-limit-batch').fill('7');
  await app.locator('#ai-limit-timeout').fill('5');await app.locator('#ai-limit-total').fill('30');
  await app.locator('#btn-ai-limits-save').click();await expect(app.locator('#ai-limits-status')).toContainText('限制已保存');
  expect(await callBackground(app,'AI_WORKFLOW_LIMITS_GET')).toMatchObject({revision:1,limits:{maxRequests:4,batchSize:7,timeoutMs:5_000,totalMs:30_000}});
  expect(await callBackground(app,'AI_STATUS')).toMatchObject({enabled:false,hasKey:false,attempts:0});
  const second=await f.context.newPage();await open(second);await expect(second.locator('#ai-limit-batch')).toHaveValue('7');
  await app.locator('#ai-limit-requests').fill('5');await app.locator('#btn-ai-limits-save').click();await expect(app.locator('#ai-limits-status')).toContainText('限制已保存');
  await second.locator('#ai-limit-requests').fill('6');await second.locator('#btn-ai-limits-save').click();await expect(second.locator('#ai-limits-status')).toContainText('其他窗口更新');
  await second.locator('#btn-ai-limits-reload').click();await expect(second.locator('#ai-limit-requests')).toHaveValue('5');
  await second.locator('#ai-limit-total').fill('2');await second.locator('#btn-ai-limits-save').click();await expect(second.locator('#ai-limits-status')).toContainText('总分析时限不能短于单批时限');
  await second.locator('#btn-ai-limits-defaults').click();await expect(second.locator('#ai-limit-requests')).toHaveValue('1');
  expect(await callBackground(app,'AI_WORKFLOW_LIMITS_GET')).toMatchObject({limits:{maxRequests:5}});
  await second.locator('#btn-ai-limits-save').click();await expect(second.locator('#ai-limits-status')).toContainText('限制已保存');
  // Storage usage includes the new numeric preference record; profile/state content is unchanged.
  const {usageBytes:beforeBytes,...beforeData}=original;
  const {usageBytes:afterBytes,...afterData}=await readState();
  expect(afterData).toEqual(beforeData);expect(afterBytes-beforeBytes).toBeGreaterThan(0);
  expect(afterBytes-beforeBytes).toBeLessThan(1024);
  expect(await f.worker.evaluate(()=>(self as any).settingsNetworkCalls)).toBe(0);
  await callBackground(app,'LOCK_VAULT');await expect(callBackground(app,'AI_WORKFLOW_LIMITS_GET')).rejects.toThrow();
 } finally {await f.context.close();rmSync(directory,{recursive:true,force:true});}
});
