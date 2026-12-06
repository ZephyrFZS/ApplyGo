import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { legacyEmptyState } from '../legacy-state';
import { decryptVault } from '../../src/shared/applygo/vault-format';
import { createProfileDraft } from '../../src/shared/profile-draft';

const pass = 'fictional-local-vault-pass';
const packPass = 'fictional-drafts-pack';

function fake() {
  const legacy = JSON.parse(readFileSync(path.resolve(__dirname, '../../fixtures/profile.demo.json'), 'utf8'));
  const data: Record<string, unknown> = { 'applykit.state.v1': { ...legacyEmptyState(), schemaVersion: 1, profiles: [legacy], activeProfileVersionId: legacy.profileVersionId } };
  vi.stubGlobal('chrome', { storage: { local: { get: async (key: string) => ({ [key]: structuredClone(data[key]) }), set: async (next: Record<string, unknown>) => { for (const [key, value] of Object.entries(structuredClone(next))) data[key] = value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value; }, setAccessLevel: async () => undefined } } });
  return { data };
}

beforeEach(() => { vi.resetModules(); fake(); });
afterEach(async () => { (await import('../../src/background/storage')).__resetForTests(); vi.unstubAllGlobals(); });

it('exports drafts-only package without profiles or AI keys, and merge strategies work', async () => {
  const storage = await import('../../src/background/storage');
  await storage.setupVault(pass);
  await storage.writeRememberedAiSettings({ kind: 'private-ai-test', apiKey: 'fictional-drafts-ai-key' });
  const drafts = await import('../../src/background/drafts');
  await storage.mutate({ requestId: 'seed-draft', bumpRevision: false }, ({ state }) => {
    drafts.saveEditorDraft(state, {
      id: 'shared-draft',
      name: '共享草稿',
      data: { ...createProfileDraft(), personal: { ...createProfileDraft().personal, fullName: '虚构草稿用户' } },
      profileId: null,
      baseVersionId: null,
      expectedDraftRevision: null,
    });
    return { state, data: null };
  });
  const pack = await import('../../src/background/drafts-package');
  const encrypted = await pack.exportDraftsPackage(packPass);
  expect(encrypted.purpose).toBe('drafts');
  const plain = JSON.parse(await decryptVault(encrypted, packPass, 'drafts'));
  expect(plain.kind).toBe('applygo-drafts-export');
  expect(plain.drafts).toHaveLength(1);
  expect(plain).not.toHaveProperty('state');
  expect(JSON.stringify(plain)).not.toContain('fictional-drafts-ai-key');

  await storage.mutate({ requestId: 'local-only', bumpRevision: false }, ({ state }) => {
    drafts.saveEditorDraft(state, {
      id: 'local-only',
      name: '本机草稿',
      data: createProfileDraft(),
      profileId: null,
      baseVersionId: null,
      expectedDraftRevision: null,
    });
    state.editorDrafts.find((item) => item.id === 'shared-draft')!.data.personal.fullName = '本机已改名';
    return { state, data: null };
  });

  const skipPreview = await pack.previewDraftsPackage(encrypted, packPass);
  expect(skipPreview.conflictingIds).toBe(1);
  await pack.importDraftsPackage(skipPreview.previewId, 'skip', skipPreview.revision, 'skip-existing');
  let state = await storage.getState();
  expect(state.editorDrafts).toHaveLength(2);
  expect(state.editorDrafts.find((item) => item.id === 'shared-draft')!.data.personal.fullName).toBe('本机已改名');

  const savePreview = await pack.previewDraftsPackage(encrypted, packPass);
  await pack.importDraftsPackage(savePreview.previewId, 'save-new', savePreview.revision, 'save-as-new');
  state = await storage.getState();
  expect(state.editorDrafts.some((item) => item.name.includes('导入'))).toBe(true);
  expect(state.editorDrafts.find((item) => item.name.includes('导入'))!.data.fieldAuthorizations.every((policy) => policy.confirmedAt === null)).toBe(true);

  const replacePreview = await pack.previewDraftsPackage(encrypted, packPass);
  const profileCount = state.profiles.length;
  await pack.importDraftsPackage(replacePreview.previewId, 'replace', replacePreview.revision, 'replace-all');
  state = await storage.getState();
  expect(state.editorDrafts).toHaveLength(1);
  expect(state.editorDrafts[0]!.id).toBe('shared-draft');
  expect(state.profiles).toHaveLength(profileCount);
});
