import { isEncryptedVault, decryptWithSession, createVaultSession, encryptWithSession, unlockVault, vaultEnvelopeSchema, type VaultSession } from '../shared/applygo/vault-format';
import { appStateSchema, appStateImportSchema } from '../shared/schemas';
import type { ActiveRunMeta, AppState } from '../shared/types';
import { createEmptyState, fillDefaults, migrateState } from './migrations';

/**
 * 唯一持久化写入口。写操作串行排队，读最新状态 → 校验 revision → 生成副本 → 一次 set。
 */

/** Stable historical key. The embedded schemaVersion determines the format. */
export const STATE_KEY = 'applykit.state.v1';
export const AI_CREDENTIALS_KEY = 'applygo.ai.remembered.v1';
export const ACTIVE_RUNS_KEY = 'applykit.active-runs.v1';

export const MAX_PROCESSED_MUTATIONS = 100;
export const MAX_RECENT_RUNS = 50;
/** 接近该阈值时拒绝继续增长并提示导出整理。 */
export const SOFT_QUOTA_BYTES = 7 * 1024 * 1024;

export class StorageError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'StorageError';
  }
}

export interface UnreadableState {
  reason: string;
  details: Array<{ path: string; message: string }>;
  raw: unknown;
}

let cachedState: AppState | null = null;
let unreadable: UnreadableState | null = null;
let initPromise: Promise<void> | null = null;
let migrationWritePending = false;
let writesBlocked = false;
let writeChain: Promise<unknown> = Promise.resolve();
let vaultSession: VaultSession | null = null;
let configured = false;
let protectionTransition: Promise<void> | null = null;
let legacyPresent = false;
let locking = false;
let sessionId: string | null = null;
let idleDeadline = 0;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
const IDLE_MS = 15 * 60_000;
let onLock: (() => Promise<void>) | null = null;
let onStatus: ((type: 'VAULT_LOCKED' | 'VAULT_UNLOCKED') => void) | null = null;

export function setVaultHooks(hooks: { lock: () => Promise<void>; status: (type: 'VAULT_LOCKED' | 'VAULT_UNLOCKED') => void }): void {
  onLock = hooks.lock; onStatus = hooks.status;
}
export function assertVaultUnlocked(): void {
  if (!locking && vaultSession && Date.now() >= idleDeadline) {
    void lockVault();
    throw new StorageError('VAULT_LOCKED', '资料已锁定，请先解锁');
  }
  if (locking || (configured && !vaultSession) || !cachedState || !sessionId) throw new StorageError(configured ? 'VAULT_LOCKED' : 'VAULT_SETUP_REQUIRED', configured ? '资料已锁定，请先解锁' : '本地资料无法读取，请检查数据或恢复备份');
}
export function vaultSessionId(): string { assertVaultUnlocked(); return sessionId!; }
export function assertVaultSession(id: string): void {
  assertVaultUnlocked();
  if (sessionId !== id) throw new StorageError('VAULT_LOCKED', '解锁会话已变化，请重新操作');
}
export function touchVault(): void {
  assertVaultUnlocked();
  if (!configured) return;
  idleDeadline = Date.now() + IDLE_MS;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { void lockVault(); }, IDLE_MS);
}
export async function vaultStatus(): Promise<{ enabled: boolean; configured: boolean; legacy: boolean; unlocked: boolean; sessionId: string | null }> {
  await ensureInitialized();
  const expired = Boolean(vaultSession && Date.now() >= idleDeadline);
  if (expired) void lockVault();
  return { enabled: configured, configured, legacy: legacyPresent, unlocked: Boolean(cachedState && sessionId && (!configured || vaultSession) && !locking && !expired), sessionId: locking || expired ? null : sessionId };
}

export async function lockVault(): Promise<void> {
  if (protectionTransition) await protectionTransition;
  if (!configured) return;
  if (locking) { await writeChain; return; }
  locking = true;
  sessionId = null; cachedState = null; vaultSession = null; idleDeadline = 0;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  onStatus?.('VAULT_LOCKED');
  try { await onLock?.(); } catch { /* Cancellation failure cannot keep the vault open. */ }
  await writeChain;
  cachedState = null; vaultSession = null; idleDeadline = 0;
  locking = false;
}

function assertWritable(): void { if (writesBlocked) throw new StorageError('STATE_UNREADABLE', '写入后的回读校验未通过，已进入只读保护。请导出已验证资料，重新解锁或恢复备份。'); }
function stableStored(value: unknown): string | undefined { return JSON.stringify(value, (_key, item: unknown) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b))) : item); }
async function verifyMigrationWrite(stored: unknown): Promise<void> {
  if (!migrationWritePending) return;
  try { if (stableStored(await readRaw(STATE_KEY)) !== stableStored(stored)) throw new Error('回读不一致'); }
  catch { writesBlocked = true; unreadable = { reason: '升级写入后的回读校验失败，已停止后续修改；此前已验证资料仍可导出备份。', details: [], raw: null }; throw new StorageError('STATE_UNREADABLE', unreadable.reason); }
  migrationWritePending = false;
}

/** In-memory round trip before replacing the same key avoids duplicate storage quota. */
export async function setupVault(passphrase: string): Promise<void> {
  await ensureInitialized();
  const run = writeChain.then(async () => {
    if (locking) throw new StorageError('VAULT_LOCKED', '正在锁定，请稍后重试');
    assertWritable();
    const raw = await readRaw(STATE_KEY);
    if (isEncryptedVault(raw)) throw new StorageError('VAULT_EXISTS', '资料已加密，请使用解锁入口');
    const migrated = migrateState(raw);
    if (migrated.status === 'unreadable') {
      unreadable = { reason: migrated.reason, details: migrated.details, raw: null };
      throw new StorageError('STATE_UNREADABLE', migrated.reason);
    }
    const next = fillDefaults(migrated.state);
    const serialized = JSON.stringify(next);
    if (new TextEncoder().encode(serialized).length > SOFT_QUOTA_BYTES) throw new StorageError('QUOTA_SOFT_LIMIT', '旧资料超过安全容量，请先在旧版本导出整理');
    const session = await createVaultSession(passphrase, 'local');
    const envelope = await encryptWithSession(serialized, session);
    const verified = await unlockVault(envelope, passphrase, 'local');
    if (verified.plaintext !== serialized) throw new StorageError('INVALID_STATE', '加密校验失败，旧资料未改变');
    if (locking) throw new StorageError('VAULT_LOCKED', '设置期间资料已锁定');
    const remembered = await readRaw(AI_CREDENTIALS_KEY);
    if (isEncryptedVault(remembered)) throw new StorageError('INVALID_STATE', '已保存AI配置与当前保护状态不符，请先删除配置');
    const protectedAi = remembered == null ? null : await encryptWithSession(JSON.stringify(remembered), session);
    try { await chrome.storage.local.set({ [STATE_KEY]: envelope, [AI_CREDENTIALS_KEY]: protectedAi }); }
    catch { throw new StorageError('QUOTA_EXCEEDED', '加密写入失败，旧资料未改变'); }
    configured = true; legacyPresent = false;
    const stored = await readRaw(STATE_KEY);
    const readback = vaultEnvelopeSchema.safeParse(stored);
    if (!readback.success || Object.keys(envelope).some((key) => readback.data[key as keyof typeof envelope] !== envelope[key as keyof typeof envelope])) throw new StorageError('STATE_UNREADABLE', '加密写入后回读异常，请重新解锁检查；未开放资料访问');
    if (locking) throw new StorageError('VAULT_LOCKED', '设置期间资料已锁定');
    migrationWritePending = false; writesBlocked = false; cachedState = next; vaultSession = verified.session; sessionId = crypto.randomUUID(); idleDeadline = Date.now() + IDLE_MS; unreadable = null;
    try { await onLock?.(); } catch { /* The new session invalidates old grants. */ }
    touchVault(); onStatus?.('VAULT_UNLOCKED');
  });
  writeChain = run.catch(() => undefined);
  return run;
}

export async function unlockStoredVault(passphrase: string): Promise<void> {
  await ensureInitialized();
  const run = writeChain.then(async () => {
    if (locking) throw new StorageError('VAULT_LOCKED', '正在锁定，请稍后重试');
    const envelope = await readRaw(STATE_KEY);
    const opened = await unlockVault(envelope, passphrase, 'local');
    const decoded = JSON.parse(opened.plaintext);
    const migrated = migrateState(decoded);
    if (migrated.status === 'unreadable') throw new StorageError('STATE_UNREADABLE', migrated.reason);
    if (locking) throw new StorageError('VAULT_LOCKED', '解锁操作已取消');
    migrationWritePending = decoded.schemaVersion < 5; writesBlocked = false; cachedState = fillDefaults(migrated.state); vaultSession = opened.session; configured = true; legacyPresent = false;
    sessionId = crypto.randomUUID(); idleDeadline = Date.now() + IDLE_MS; unreadable = null; touchVault(); onStatus?.('VAULT_UNLOCKED');
  });
  writeChain = run.catch(() => undefined);
  return run;
}

/** Disable only after this session has unlocked the existing ciphertext. Keep the same key and all records. */
export async function disableVault(): Promise<void> {
  await ensureInitialized();
  const run = writeChain.then(async () => {
    assertVaultUnlocked();
    if (!configured) return;
    assertWritable();
    const id = vaultSessionId();
    const next = appStateSchema.parse(cachedState);
    assertVaultSession(id);
    const remembered = await readRememberedAiSettings();
    assertVaultSession(id);
    try { await chrome.storage.local.set({ [STATE_KEY]: next, [AI_CREDENTIALS_KEY]: remembered }); }
    catch { throw new StorageError('QUOTA_EXCEEDED', '关闭保护失败，已保留原有加密资料'); }
    await verifyMigrationWrite(next);
    configured = false; legacyPresent = true; vaultSession = null; cachedState = next;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null; idleDeadline = 0; sessionId = crypto.randomUUID();
    try { await onLock?.(); } catch { /* Session rotation still invalidates old grants. */ }
    onStatus?.('VAULT_UNLOCKED');
  });
  writeChain = run.catch(() => undefined);
  const settled = run.then(() => undefined, () => undefined);
  protectionTransition = settled;
  try { await run; } finally { if (protectionTransition === settled) protectionTransition = null; }
}

/** Private sidecar: excluded from AppState, GET_STATE, backups and profile exports. */
export async function readRememberedAiSettings():Promise<unknown>{
 await ensureInitialized();const id=vaultSessionId(),raw=await readRaw(AI_CREDENTIALS_KEY);
 if(raw==null)return null;
 if(configured&&!isEncryptedVault(raw))throw new StorageError('INVALID_STATE','已保存AI配置未受资料保护，请删除后重新配置');
 const value=isEncryptedVault(raw)?JSON.parse(await decryptWithSession(raw,vaultSession!)):raw;
 assertVaultSession(id);return value;
}
export async function writeRememberedAiSettings(value:unknown):Promise<void>{
 await ensureInitialized();const id=vaultSessionId();
 const run=writeChain.then(async()=>{
  assertVaultSession(id);assertWritable();
  const stored=value==null?null:configured?await encryptWithSession(JSON.stringify(value),vaultSession!):value;
  assertVaultSession(id);await chrome.storage.local.set({[AI_CREDENTIALS_KEY]:stored});assertVaultSession(id);
 });writeChain=run.catch(()=>undefined);return run;
}

async function persistState(next: AppState, id: string): Promise<void> {
  assertVaultSession(id);
  const stored = configured ? await encryptWithSession(JSON.stringify(next), vaultSession!) : next;
  assertVaultSession(id);
  await chrome.storage.local.set({ [STATE_KEY]: stored });
  await verifyMigrationWrite(stored);
  assertVaultSession(id);
}

async function readRaw(key: string): Promise<unknown> {
  const result = await chrome.storage.local.get(key);
  return result[key];
}

/** 所有消息处理都等待同一个初始化 Promise。 */
export function ensureInitialized(): Promise<void> {
  if (!initPromise) initPromise = initialize();
  return initPromise;
}

async function initialize(): Promise<void> {
  try {
    // 限制内容脚本直接读存储；旧版本 Chrome 没有这个 API 时忽略。
    const storage = chrome.storage.local as chrome.storage.LocalStorageArea & {
      setAccessLevel?: (options: { accessLevel: string }) => Promise<void>;
    };
    await storage.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
  } catch {
    /* 该 API 不可用时继续，后台仍是唯一写入口。 */
  }

  const raw = await readRaw(STATE_KEY);
  configured = Boolean(isEncryptedVault(raw));
  legacyPresent = raw !== undefined && raw !== null && !configured;
  await onLock?.();
  if (configured) {
    // Existing ciphertext stays protected until its owner unlocks and explicitly disables protection.
    onStatus?.('VAULT_LOCKED');
    return;
  }
  const migrated = migrateState(raw);
  if (migrated.status === 'unreadable') {
    unreadable = { reason: migrated.reason, details: migrated.details, raw: null };
    return;
  }
  migrationWritePending = Boolean(raw && typeof raw === 'object' && Number((raw as { schemaVersion?: number }).schemaVersion) < 5);
  cachedState = fillDefaults(migrated.state); sessionId = crypto.randomUUID();
  onStatus?.('VAULT_UNLOCKED');

}

export function getUnreadable(): UnreadableState | null {
  return unreadable;
}

export async function getState(): Promise<AppState> {
  await ensureInitialized();
  assertVaultUnlocked();
  return cachedState!;
}

export interface MutationContext {
  state: AppState;
}

export interface MutationOutcome<T> {
  state: AppState;
  data: T;
}

export type Mutator<T> = (context: MutationContext) => MutationOutcome<T> | Promise<MutationOutcome<T>>;

export interface MutateOptions {
  requestId: string;
  expectedRevision?: number;
  /**
   * 后台自身的记账（例如运行报告）不算用户编辑，不推进 revision，
   * 否则打开着的工作台页面会因为一次填写就全部失效。
   */
  bumpRevision?: boolean;
}

/** 写操作：串行、校验 revision、requestId 去重、一次 set。 */
export async function mutate<T>(options: MutateOptions, mutator: Mutator<T>): Promise<T> {
  await ensureInitialized();
  assertWritable();
  const run = writeChain.then(async () => {
    assertWritable();
    const id = vaultSessionId();
    if (!cachedState) throw new StorageError('VAULT_LOCKED', '资料已锁定');

    const done = cachedState.processedMutations.find((entry) => entry.requestId === options.requestId);
    if (done) {
      // 重试同一个 mutation 直接回应成功，不重复写入。
      return { duplicated: true as const, value: undefined as unknown as T };
    }
    if (options.expectedRevision !== undefined && options.expectedRevision !== cachedState.revision) {
      throw new StorageError(
        'REVISION_CONFLICT',
        `数据已被其他页面修改（当前版本 ${cachedState.revision}，你的页面是 ${options.expectedRevision}），请重新载入后再试`,
      );
    }

    const outcome = await mutator({ state: structuredClone(cachedState) });
    const bump = options.bumpRevision !== false;
    assertVaultSession(id);
    const nextRevision = bump ? cachedState.revision + 1 : cachedState.revision;
    const processed = [
      ...outcome.state.processedMutations.filter((entry) => entry.requestId !== options.requestId),
      { requestId: options.requestId, revision: nextRevision },
    ].slice(-MAX_PROCESSED_MUTATIONS);

    const nextState: AppState = {
      ...outcome.state,
      revision: nextRevision,
      selectionEpoch: cachedState.selectionEpoch + (outcome.state.activeProfileVersionId !== cachedState.activeProfileVersionId ? 1 : 0),
      recentRuns: outcome.state.recentRuns.slice(-MAX_RECENT_RUNS),
      processedMutations: processed,
    };

    const validated = appStateSchema.safeParse(nextState);
    if (!validated.success) {
      const first = validated.error.issues[0];
      throw new StorageError(
        'INVALID_STATE',
        `写入前校验失败：${first ? `${first.path.join('.')} ${first.message}` : '未知错误'}`,
      );
    }

    const canonicalState = validated.data as AppState;
    const serialized = JSON.stringify(canonicalState);
    const size = new TextEncoder().encode(serialized).length;
    if (size > SOFT_QUOTA_BYTES && size > new TextEncoder().encode(JSON.stringify(cachedState)).length) {
      throw new StorageError(
        'QUOTA_SOFT_LIMIT',
        `本地数据已达 ${(size / 1024 / 1024).toFixed(2)} MiB，接近上限。请先导出备份并清理回收站；移入回收站不会释放全部空间。`,
      );
    }

    try {
      await persistState(canonicalState, id);
    } catch (error) {
      if (error instanceof StorageError) throw error;
      // 配额错误时保持上次成功状态。
      throw new StorageError('QUOTA_EXCEEDED', `写入本地存储失败：${(error as Error).message}。已保留上一次成功的数据。`);
    }
    cachedState = canonicalState;
    return { duplicated: false as const, value: outcome.data };
  });

  writeChain = run.catch(() => undefined);
  const result = await run;
  if (result.duplicated) {
    // 幂等重试：返回当前状态派生的空结果由调用方处理。
    return undefined as unknown as T;
  }
  return result.value;
}

/** 活动运行元数据独立保存，不进入 AppState 或备份。 */
export async function getActiveRuns(): Promise<ActiveRunMeta[]> {
  const raw = await readRaw(ACTIVE_RUNS_KEY);
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry): entry is ActiveRunMeta =>
    !!entry && typeof entry === 'object' && typeof (entry as ActiveRunMeta).runId === 'string');
}

export async function setActiveRuns(runs: ActiveRunMeta[]): Promise<void> {
  await chrome.storage.local.set({ [ACTIVE_RUNS_KEY]: runs.slice(-20) });
}

export async function upsertActiveRun(meta: ActiveRunMeta): Promise<void> {
  const runs = await getActiveRuns();
  const next = runs.filter((entry) => entry.runId !== meta.runId);
  next.push(meta);
  await setActiveRuns(next);
}

export async function removeActiveRun(runId: string): Promise<void> {
  const runs = await getActiveRuns();
  await setActiveRuns(runs.filter((entry) => entry.runId !== runId));
}

const RUN_META_TTL_MS = 30 * 60 * 1000;

export async function cleanupExpiredRuns(): Promise<void> {
  const runs = await getActiveRuns();
  const now = Date.now();
  const alive = runs.filter((entry) => now - Date.parse(entry.lastSeenAt) < RUN_META_TTL_MS);
  if (alive.length !== runs.length) await setActiveRuns(alive);
}

export async function usageBytes(): Promise<number> {
  try {
    return await chrome.storage.local.getBytesInUse(null);
  } catch {
    return 0;
  }
}

/** Restore shares the mutation queue, revision guard and version gate. Failure preserves disk AND memory. */
export async function replaceState(nextState: unknown, requestId: string, expectedRevision?: number, expectedDrafts?: Record<string, number>): Promise<AppState> {
  await ensureInitialized();
  const run = writeChain.then(async () => {
    const id = vaultSessionId();
    if (cachedState?.processedMutations.some((entry) => entry.requestId === requestId)) return cachedState;
    const revision = cachedState?.revision ?? 0;
    if (expectedRevision !== undefined && expectedRevision !== revision) {
      throw new StorageError('REVISION_CONFLICT', '数据已被其他页面修改，请重新载入后再恢复备份');
    }
    if (expectedDrafts && (Object.keys(expectedDrafts).length !== (cachedState?.editorDrafts.length ?? 0) || cachedState?.editorDrafts.some((draft) => expectedDrafts[draft.id] !== draft.revision))) throw new StorageError('DRAFT_CONFLICT', '预览后草稿已变化，请重新预览并确认恢复范围。');
    const validated = appStateImportSchema.safeParse(nextState);
    if (!validated.success) throw new StorageError('INVALID_STATE', '备份文件未通过校验，已保留现有数据');
    const restored: AppState = {
      ...fillDefaults(validated.data),
      revision: revision + 1,
      processedMutations: [
        ...(cachedState?.processedMutations ?? []),
        { requestId, revision: revision + 1 },
      ].slice(-MAX_PROCESSED_MUTATIONS),
    };
    const size = new TextEncoder().encode(JSON.stringify(restored)).length;
    if (size > SOFT_QUOTA_BYTES) throw new StorageError('QUOTA_SOFT_LIMIT', '备份超过本地数据上限，已保留现有数据');
    try {
      await persistState(restored, id);
    } catch (error) {
      if (error instanceof StorageError) throw error;
      throw new StorageError('QUOTA_EXCEEDED', '恢复写入失败，已保留上一次成功的数据');
    }
    cachedState = restored;
    writesBlocked = false; unreadable = null;
    return restored;
  });
  writeChain = run.catch(() => undefined);
  return run;
}

/** 仅供测试重置模块内缓存。 */
export function __resetForTests(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null; vaultSession = null; configured = false; legacyPresent = false; protectionTransition = null;
  locking = false; sessionId = null; idleDeadline = 0;
  cachedState = null;
  unreadable = null;
  initPromise = null; migrationWritePending = false; writesBlocked = false;
  writeChain = Promise.resolve();
}

export { createEmptyState };
