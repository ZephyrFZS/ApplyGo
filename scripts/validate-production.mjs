import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const manifest = JSON.parse(await readFile(path.join(dist, 'manifest.json'), 'utf8'));
assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage']);
assert.equal(manifest.host_permissions, undefined);
assert.equal(manifest.name, '简投 ApplyGo');
assert.equal(manifest.version, JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version);
assert.deepEqual(manifest.optional_host_permissions, ['https://*/*']);
const dir = await mkdtemp(path.join(tmpdir(), 'applygo-production-'));
let context;
try {
  context = await chromium.launchPersistentContext(dir, {
    channel: 'chromium',
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run'],
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  const errors = []; const remote = [];
  context.on('request', (request) => { if (/^https?:/.test(request.url())) remote.push(request.url()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`chrome-extension://${id}/app.html#profiles`);
  await page.locator('#btn-new-profile').waitFor();
  const defaultStatus = await page.evaluate(async () => (await chrome.runtime.sendMessage({ protocolVersion: 1, requestId: crypto.randomUUID(), type: 'GET_VAULT_STATUS', payload: {} })).data);
  assert.equal(defaultStatus.enabled, false); assert.equal(defaultStatus.unlocked, true);
  assert.equal(await page.locator('#vault-passphrase').count(), 0);
  await page.locator('#tab-settings').click();
  await page.locator('#local-protection-toggle').check();
  await page.locator('#protection-passphrase').fill('production-fictional-vault-pass');
  await page.locator('#protection-passphrase-confirm').fill('production-fictional-vault-pass');
  await page.locator('#btn-enable-protection').click();
  await page.locator('#btn-lock-vault').waitFor();
  await page.locator('#tab-profiles').click();
  await page.locator('#view-profiles').waitFor({ state: 'visible' });
  await page.locator('#profile-file').setInputFiles(path.join(root, 'fixtures/profile.demo.json'));
  await page.getByRole('button', { name: '校验并导入' }).click();
  if (process.env.APPLYGO_VALIDATION_DIR) await page.locator('.preview').screenshot({ path: path.join(process.env.APPLYGO_VALIDATION_DIR, 'import-fact-review.png') });
  await page.locator('#btn-confirm-import').click();
  await page.getByText('当前用于填写', { exact: true }).waitFor();
  const state = await page.evaluate(async () => {
    const reply = await chrome.runtime.sendMessage({ protocolVersion: 1, requestId: crypto.randomUUID(), type: 'GET_STATE', payload: {} });
    if (!reply.ok) throw new Error(JSON.stringify(reply.error));
    return reply.data;
  });
  assert.equal(state.profiles.length, 1);
  assert.equal(state.profiles[0].source.status, 'fictional');
  assert.equal(state.profiles[0].schemaVersion, 2);
  assert.deepEqual(state.profiles[0].data.customFields, []);
  assert.ok(state.profiles[0].data.fieldAuthorizations.length > 0);
  assert.ok(state.profiles[0].data.fieldAuthorizations.every((policy) => policy.confirmedAt === null));
  assert.ok(state.activeProfileVersionId);
  await page.reload();
  await page.getByText('当前用于填写', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  await page.locator('#btn-new-profile').click();
  const name = page.getByLabel('姓名', { exact: true });
  await name.waitFor();
  assert.equal(await name.inputValue(), '');
  assert.equal(await page.title(), '简投 ApplyGo · 工作台');
  await page.locator('#advanced-fill-settings > summary').click();
  await page.locator('#standard-policies-editor details[data-section="personal"] > summary').click();
  const policy = page.locator('.standard-policy-row[data-field="fullName"]');
  await policy.getByLabel('填写策略', { exact: true }).selectOption('manual');
  if (process.env.APPLYGO_VALIDATION_DIR) await policy.screenshot({ path: path.join(process.env.APPLYGO_VALIDATION_DIR, 'standard-field-policy.png') });
  await page.locator('#btn-save-profile').click();
  await page.locator('#editor-errors .error').first().waitFor();
  const count = await page.evaluate(async () => (await chrome.runtime.sendMessage({ protocolVersion: 1, requestId: crypto.randomUUID(), type: 'GET_STATE', payload: {} })).data.profiles.length);
  assert.equal(count, 1);
  await page.locator('#btn-discard-draft').click();
  await page.locator('#dialog-confirm').click();
  await page.locator('#view-profiles').waitFor({ state: 'visible' });
  await page.locator('#resume-document-file').setInputFiles(path.join(root, 'tests/fixtures/documents/resume.docx'));
  await page.locator('#btn-continue-resume').click({timeout:60000});
  await page.getByLabel('姓名', { exact: true }).waitFor();
  assert.ok((await page.locator('#resume-source-reference').inputValue()).includes('虚构文档用户'));
  if (process.env.APPLYGO_VALIDATION_DIR) await page.locator('.resume-import-summary').screenshot({ path: path.join(process.env.APPLYGO_VALIDATION_DIR, 'document-auto-draft.png') });
  assert.equal(await page.getByLabel('姓名', { exact: true }).inputValue(), '虚构文档用户');
  await page.locator('#btn-save-profile').click();
  await page.locator('#view-profiles').waitFor();
  const documents = await page.evaluate(async () => (await chrome.runtime.sendMessage({ protocolVersion: 1, requestId: crypto.randomUUID(), type: 'GET_STATE', payload: {} })).data.profiles);
  assert.equal(documents.length, 2);
  const noDraft = await page.evaluate(async () => (await chrome.runtime.sendMessage({ protocolVersion: 1, requestId: crypto.randomUUID(), type: 'GET_STATE', payload: {} })).data.editorDraft);
  assert.equal(noDraft, undefined);
  assert.equal(documents[1].source.type, 'import');
  // Formal save grants non-sensitive auto facts; sensitive/confirm stay unconfirmed (same as e2e/21).
  assert.ok(documents[1].data.fieldAuthorizations.filter((policy) => policy.sensitive || policy.fillPolicy === 'confirm').every((policy) => policy.confirmedAt === null));
  assert.ok(documents[1].data.fieldAuthorizations.some((policy) => policy.fillPolicy === 'auto' && !policy.sensitive && policy.confirmedAt));
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 1400;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 1600, 1400); ctx.fillStyle = 'black'; ctx.font = '42px Arial, "PingFang SC", sans-serif';
    ['Name: Production OCR User', 'Email: production-ocr@example.com', '教育背景', 'School: Demo University', 'Degree: Master', 'Start date: 2024-09', 'End date: 2026-10'].forEach((text, index) => ctx.fillText(text, 90, 120 + index * 125));
    return Array.from(Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), (char) => char.charCodeAt(0)));
  });
  await page.locator('#resume-document-file').setInputFiles({ name: 'fictional-production.png', mimeType: 'image/png', buffer: Buffer.from(png) });
  await page.locator('#btn-continue-resume').click({timeout:60000});
  await page.getByLabel('姓名', { exact: true }).waitFor({ timeout: 60000 });
  assert.equal(await page.getByLabel('姓名', { exact: true }).inputValue(), 'Production OCR User');
  assert.equal(await page.getByLabel('学校', { exact: true }).inputValue(), 'Demo University');
  await page.waitForFunction(() => document.getElementById('draft-save-status')?.textContent.includes('已自动保存'));
  if (process.env.APPLYGO_VALIDATION_DIR) await page.locator('.resume-import-summary').screenshot({ path: path.join(process.env.APPLYGO_VALIDATION_DIR, 'ocr-draft.png') });
  await page.reload(); await page.getByLabel('姓名', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('姓名', { exact: true }).inputValue(), 'Production OCR User');
  assert.equal(await page.locator('#resume-source-reference').count(), 0);
  await page.locator('#btn-save-profile').click(); await page.locator('#view-profiles').waitFor({ state: 'visible' });
  await page.locator('#resume-document-file').setInputFiles(path.join(root, 'tests/fixtures/documents/resume-spaced.pdf'));
  await page.locator('#btn-continue-resume').click({timeout:60000});
  await page.getByLabel('姓名', { exact: true }).waitFor();
  assert.ok((await page.locator('#resume-source-reference').inputValue()).replace(/\s+/g, '').includes('教育背景'));
  assert.equal(await page.getByLabel('手机号', { exact: true }).inputValue(), '+86 139 1234 5678');
  assert.equal(await page.getByLabel('邮箱', { exact: true }).inputValue(), 'layout-spaced@example.com');
  assert.ok((await page.locator('.resume-import-summary').textContent()).includes('教育 2 条，工作 1 条，实习 1 条，项目 1 条'));
  const stored = await worker.evaluate(async () => (await chrome.storage.local.get('applykit.state.v1'))['applykit.state.v1']);
  assert.equal(stored.kind, 'applygo-vault');
  assert.equal(stored.purpose, 'local');
  assert.equal(JSON.stringify(stored).includes('lin@example.com'), false);
  await page.locator('#btn-lock-vault').click();
  await page.locator('#vault-passphrase').waitFor();
  assert.equal(await page.locator('#view-editor input').count(), 0);
  assert.equal(await page.locator('#resume-source-reference').count(), 0);
  const denied = await page.evaluate(async () => chrome.runtime.sendMessage({ protocolVersion: 1, requestId: crypto.randomUUID(), type: 'GET_STATE', payload: {} }));
  assert.equal(denied.ok, false); assert.equal(denied.error.code, 'VAULT_LOCKED');
  assert.deepEqual(errors, []); assert.deepEqual(remote, []);
  const output = process.env.APPLYGO_VALIDATION_DIR;
  if (output) {
    await page.locator('#vault-gate').screenshot({ path: path.join(output, 'production-profile.png') });
    await writeFile(path.join(output, 'production-smoke.json'), JSON.stringify({
      passed: true, artifact: 'dist', browser: context.browser()?.version(),
      permissions: manifest.permissions, hostPermissions: [],
      checks: ['fresh install usable with protection off by default', 'settings switch explicitly enables encryption', 'service worker loaded', 'production workbench opened', 'V1 fictional profile imported as V2 without implicit fact confirmation', 'active profile survived page reload', 'no page errors', 'blank draft opened without JSON', 'invalid blank draft did not create a formal profile', 'local state is ciphertext', 'lock clears draft and denies GET_STATE', `ApplyGo ${manifest.version} product identity`, 'standard field policy controls available in production', 'DOCX upload automatically populates unconfirmed profile draft', 'Chinese PDF local worker/CMap extraction with spaced headings and split job headers', 'lock clears document preview', 'offline local Chinese/English OCR assets', 'structured draft auto-save and reload recovery', 'raw source text excluded from saved draft'],
    }, null, 2));
  }
  console.log('PASS: production dist loaded; JSON and DOCX import, Chinese PDF extraction, unconfirmed facts, encryption and lock verified; no page errors.');
} finally {
  await context?.close();
  await rm(dir, { recursive: true, force: true });
}
