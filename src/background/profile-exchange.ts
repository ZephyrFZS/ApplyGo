import { profileExportSchema, profileFileImportSchema, MAX_IMPORT_BYTES } from '../shared/schemas';
import { resetImportedFacts } from '../shared/profile-draft';
import { encryptVault, decryptVault, isEncryptedVault } from '../shared/applygo/vault-format';
import { assertVaultSession, vaultSessionId, getState } from './storage';
import { findProfile } from './profiles';
export async function exportProfile(versionId: string, encrypted: boolean, passphrase?: string) {
  const session = vaultSessionId(), state = await getState();
  const profile = findProfile(state, versionId); if (!profile) throw new Error('履历已删除或不可用，请刷新。');
  const result = encrypted ? await encryptVault(JSON.stringify({ kind: 'applygo-profile-export', schemaVersion: 1, exportedAt: new Date().toISOString(), profile }), passphrase ?? '', 'profile') : structuredClone(profile);
  assertVaultSession(session); return result;
}
export async function previewProfileImport(file: unknown, passphrase?: string) {
  const session = vaultSessionId();
  const encrypted = isEncryptedVault(file);
  const raw = encrypted ? JSON.parse(await decryptVault(file, passphrase ?? '', 'profile')) : file;
  if (new TextEncoder().encode(JSON.stringify(raw)).length > MAX_IMPORT_BYTES + 2048) throw new Error('单份履历超过导入大小上限。');
  const profile = encrypted ? profileExportSchema.parse(raw).profile : profileFileImportSchema.parse(raw);
  const copy = structuredClone(profile); resetImportedFacts(copy.data);
  assertVaultSession(session); return { profile: copy, encrypted, scope: 'single-profile' as const };
}
