import { makeEnvelope, type Reply } from '../shared/protocol';
import type { ApplicationRecord, AppSettings, ProfileFile, RunReport, SavedMapping } from '../shared/types';

/** UI 公共工具：消息发送与安全 DOM 构建（只用 textContent，不拼 HTML）。 */

export interface StateView {
  revision: number;
  versionNumbers: Record<string, number>;
  trash: ReturnType<typeof import('../background/profile-lifecycle').trashSummaries>;
  totalVersionCount: number;
  activeProfileVersionId: string | null;
  profiles: ProfileFile[];
  applications: ApplicationRecord[];
  applicationTrash: Array<{ recordId: string; deletedAt: string; record: ApplicationRecord }>;
  mappings: SavedMapping[];
  recentRuns: RunReport[];
  settings: AppSettings;
  editorDrafts: import('../shared/types').EditorDraft[];
  editorDraft?: import('../shared/types').EditorDraft;
  sessionId: string;
  usageBytes: number;
  unreadable: { reason: string; details: Array<{ path: string; message: string }> } | null;
}

export class RequestError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'RequestError';
  }
}

let privacyGeneration = 0;
let privacyLocked = false;
const PUBLIC_MESSAGES = new Set(['GET_VAULT_STATUS', 'SETUP_VAULT', 'UNLOCK_VAULT', 'LOCK_VAULT']);
chrome.runtime.onMessage.addListener((message: { type?: string }, sender) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return;
  if (message.type === 'VAULT_LOCKED') {
    privacyLocked = true; privacyGeneration++;
    window.dispatchEvent(new Event('applygo-lock'));
  } else if (message.type === 'VAULT_UNLOCKED') {
    privacyLocked = false; privacyGeneration++;
    window.dispatchEvent(new Event('applygo-unlock'));
  }
});

export async function send<T>(type: string, payload: unknown = {}): Promise<T> {
  const generation = privacyGeneration;
  const publicMessage = PUBLIC_MESSAGES.has(type);
  if (!publicMessage && privacyLocked) throw new RequestError('VAULT_LOCKED', '资料已锁定，请先解锁');
  const reply = (await chrome.runtime.sendMessage(makeEnvelope(type, payload))) as Reply<T> | undefined;
  if (!publicMessage && (privacyLocked || generation !== privacyGeneration)) throw new RequestError('VAULT_LOCKED', '解锁状态已变化，请重新操作');
  if (!reply) throw new RequestError('NO_REPLY', '后台没有回应，请重新打开扩展页面');
  if (!reply.ok) throw new RequestError(reply.error.code, reply.error.message);
  if (type === 'SETUP_VAULT' || type === 'UNLOCK_VAULT') privacyLocked = false;
  // 保护关闭或已解锁时，清掉过期的本地锁定标记，避免弹窗误显示「解锁资料」。
  if (type === 'GET_VAULT_STATUS' && reply.data && typeof reply.data === 'object') {
    const status = reply.data as { enabled?: boolean; unlocked?: boolean };
    if (privacyLocked && (status.unlocked === true || status.enabled === false)) {
      privacyLocked = false;
      privacyGeneration++;
      window.dispatchEvent(new Event('applygo-unlock'));
    }
  }
  return reply.data;
}

export function getState(): Promise<StateView> {
  return send<StateView>('GET_STATE');
}

type Attrs = Record<string, string | number | boolean | undefined | null>;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  children: Array<Node | string | null | undefined> = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = String(value);
    else if (key === 'text') node.textContent = String(value);
    else if (key === 'value' && node instanceof HTMLInputElement) node.value = String(value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export function clear(node: Element): void {
  while (node.firstChild) node.firstChild.remove();
}

export function on<K extends keyof HTMLElementEventMap>(
  node: Element,
  type: K,
  handler: (event: HTMLElementEventMap[K]) => void,
): void {
  node.addEventListener(type, handler as EventListener);
}

export function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`找不到界面元素 #${id}`);
  return node as T;
}

export function toast(
  message: string,
  kind: 'info' | 'error' | 'success' = 'info',
  action?: { label: string; onClick: () => void; ttlMs?: number },
): void {
  const host = document.getElementById('toast-host') ?? document.body;
  const node = el('div', { class: `toast toast-${kind}`, role: 'status' }, [message]);
  if (action) {
    const button = el('button', { type: 'button', class: 'toast-action', text: action.label });
    on(button, 'click', () => { action.onClick(); node.remove(); });
    node.append(button);
  }
  host.append(node);
  setTimeout(() => node.remove(), action?.ttlMs ?? (action ? 10000 : 6000));
}

export function describeError(error: unknown): string {
  if (error instanceof RequestError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

/** 导出文件：使用扩展页面内的 Blob 与带 download 属性的链接。 */
export function downloadFile(filename: string, content: string, mime = 'application/json'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
}
