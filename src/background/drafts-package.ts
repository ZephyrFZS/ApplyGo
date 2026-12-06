import { sanitizeImportedDraft, mergeDrafts, draftMergeSummary, type DraftsMergeStrategy } from '../shared/drafts-merge';
import { draftsExportSchema } from '../shared/schemas';
import { decryptVault, encryptVault, isEncryptedVault } from '../shared/applygo/vault-format';
import type { EditorDraft } from '../shared/types';
import { assertVaultSession, getState, mutate, vaultSessionId } from './storage';

export type { DraftsMergeStrategy } from '../shared/drafts-merge';

const previews = new Map<string, {
  drafts: EditorDraft[];
  session: string;
  revision: number;
  expiresAt: number;
  draftRevisions: Record<string, number>;
}>();

export function clearDraftPackagePreviews(): void {
  previews.clear();
}

export async function exportDraftsPackage(passphrase: string) {
  const session = vaultSessionId();
  const state = await getState();
  if (!state.editorDrafts.length) throw new Error('当前没有未完成草稿可导出。');
  const payload = {
    kind: 'applygo-drafts-export' as const,
    schemaVersion: 1 as const,
    exportedAt: new Date().toISOString(),
    drafts: structuredClone(state.editorDrafts),
  };
  const result = await encryptVault(JSON.stringify(payload), passphrase, 'drafts');
  assertVaultSession(session);
  return result;
}

export async function previewDraftsPackage(file: unknown, passphrase: string) {
  const session = vaultSessionId();
  const current = await getState();
  if (!isEncryptedVault(file)) throw new Error('草稿包须为加密文件。');
  const raw = JSON.parse(await decryptVault(file, passphrase, 'drafts'));
  const packageFile = draftsExportSchema.parse(raw);
  assertVaultSession(session);
  for (const [id, preview] of previews) if (preview.expiresAt <= Date.now()) previews.delete(id);
  if (previews.size >= 3) throw new Error('待合并预览过多，请关闭旧预览后重新操作');
  const previewId = crypto.randomUUID();
  const drafts = packageFile.drafts.map(sanitizeImportedDraft);
  previews.set(previewId, {
    drafts,
    session,
    revision: current.revision,
    expiresAt: Date.now() + 60_000,
    draftRevisions: Object.fromEntries(current.editorDrafts.map((draft) => [draft.id, draft.revision])),
  });
  const existingIds = new Set(current.editorDrafts.map((draft) => draft.id));
  const conflicts = drafts.filter((draft) => existingIds.has(draft.id)).length;
  return {
    previewId,
    revision: current.revision,
    exportedAt: packageFile.exportedAt,
    packageDrafts: drafts.length,
    currentDrafts: current.editorDrafts.length,
    conflictingIds: conflicts,
    currentNames: current.editorDrafts.map(draft=>draft.name),
    rows: draftMergeSummary(current.editorDrafts, packageFile.drafts, 'save-as-new').rows,
    strategies: Object.fromEntries((['save-as-new','skip-existing','replace-all'] as const).map(strategy=>[strategy,draftMergeSummary(current.editorDrafts, packageFile.drafts,strategy)])),
    expiresAt: previews.get(previewId)!.expiresAt,
  };
}

export async function importDraftsPackage(previewId: string, requestId: string, expectedRevision: number, strategy: DraftsMergeStrategy) {
  const preview = previews.get(previewId);
  previews.delete(previewId);
  if (!preview || preview.expiresAt <= Date.now()) throw new Error('草稿包预览已过期，请重新预览');
  assertVaultSession(preview.session);
  if (preview.revision !== expectedRevision) throw new Error('资料版本已变化，请重新预览草稿包');
  const current = await getState();
  if (
    Object.keys(preview.draftRevisions).length !== current.editorDrafts.length
    || current.editorDrafts.some((draft) => preview.draftRevisions[draft.id] !== draft.revision)
  ) {
    throw new Error('预览后草稿已变化，请重新预览并确认合并范围。');
  }
  return mutate({ requestId, expectedRevision }, ({ state }) => {
    const merged = mergeDrafts(state.editorDrafts, preview.drafts, strategy);
    state.editorDrafts = merged.drafts;
    return { state, data: { drafts: state.editorDrafts.length, strategy, added: merged.added, renamed: merged.renamed, skipped: merged.skipped, replaced: merged.replaced } };
  });
}
