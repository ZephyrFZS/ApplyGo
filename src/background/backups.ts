import { prepareLegacyQuestionCopy } from '../shared/rollback-compat';
import { resetImportedFacts } from '../shared/profile-draft';
import { backupFileImportSchema } from '../shared/schemas';
import { isEncryptedVault, decryptVault, encryptVault } from '../shared/applygo/vault-format';
import { getState, vaultSessionId, assertVaultSession, replaceState } from './storage';
import type { BackupFile } from '../shared/types';

const previews = new Map<string, { backup: BackupFile; session: string; revision: number; expiresAt: number; drafts: Record<string, number> }>();
export function clearBackupPreviews(): void { previews.clear(); }
export async function exportEncryptedBackup(passphrase: string, options: { includeDrafts?: boolean; legacyQuestions?: boolean } = {}) {
  const session = vaultSessionId();
  const state = structuredClone(await getState());
  if (!options.includeDrafts) state.editorDrafts = [];
  const result = await encryptVault(JSON.stringify({ kind: 'applygo-backup', schemaVersion: 5, exportedAt: new Date().toISOString(), state: options.legacyQuestions ? prepareLegacyQuestionCopy(state) : state }), passphrase, 'backup');
  assertVaultSession(session);
  return result;
}
export async function previewBackup(file: unknown, passphrase?: string) {
  const session = vaultSessionId();
  const current = await getState(), revision = current.revision;
  const encrypted = isEncryptedVault(file);
  const raw = encrypted ? JSON.parse(await decryptVault(file, passphrase ?? '', 'backup')) : file;
  const backup = backupFileImportSchema.parse(raw);
  if (!encrypted) for (const profile of backup.state.profiles) resetImportedFacts(profile.data);
  assertVaultSession(session);
  for (const [id, preview] of previews) if (preview.expiresAt <= Date.now()) previews.delete(id);
  if (previews.size >= 3) throw new Error('待恢复预览过多，请关闭旧预览后重新操作');
  const previewId = crypto.randomUUID();
  previews.set(previewId, { backup, session, revision, expiresAt: Date.now() + 60_000, drafts: Object.fromEntries(current.editorDrafts.map((draft) => [draft.id, draft.revision])) });
  return { previewId, revision, currentDrafts: current.editorDrafts.length, encrypted, exportedAt: backup.exportedAt, profiles: backup.state.profiles.length, applications: backup.state.applications.length - backup.state.applicationTrash.length, applicationTrash: backup.state.applicationTrash.length, trashVersions: backup.state.trash.reduce((sum, entry) => sum + entry.versionIds.length, 0), drafts: backup.state.editorDrafts.length, mappings: backup.state.mappings.length };
}
export async function restoreBackup(previewId: string, requestId: string, expectedRevision: number) {
  const preview = previews.get(previewId); previews.delete(previewId);
  if (!preview || preview.expiresAt <= Date.now()) throw new Error('备份预览已过期，请重新预览');
  assertVaultSession(preview.session);
  if (preview.revision !== expectedRevision) throw new Error('资料版本已变化，请重新预览备份');
  return replaceState(preview.backup.state, requestId, expectedRevision, preview.drafts);
}

export async function restoreLegacyBackup(state: unknown, requestId: string, expectedRevision: number) {
  const copy = structuredClone(state) as BackupFile['state'];
  for (const profile of copy.profiles) resetImportedFacts(profile.data);
  return replaceState(copy, requestId, expectedRevision, {});
}
