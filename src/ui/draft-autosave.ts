import { DraftConflictError, isDraftConflict } from '../shared/draft-errors';
import type { EditorDraft } from '../shared/types';
import { send, describeError } from './common';
export type DraftSnapshot = Omit<EditorDraft, 'id' | 'revision' | 'updatedAt'>;
/** One revision-controlled queue per editor. A closing page can finish its last snapshot; locking cancels queued work. */
export class DraftAutosave {
  readonly id: string;
  revision: number | null;
  private pending: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private cancelled = false;
  private discarding = false;
  private discardOperation: Promise<void> | null = null;
  private latest: { value: DraftSnapshot; serial: number } | null = null;
  private serial = 0;
  private savedSerial = 0;
  get hasUnsavedChanges(): boolean { return !this.cancelled && (this.latest !== null || this.savedSerial < this.serial); }
  private conflict = false;
  get sessionIdValue(): string { return this.sessionId; }
  get conflicted(): boolean { return this.conflict; }
  handleConflict(error: unknown): void { if (!this.cancelled && isDraftConflict(error)) this.markConflict(); }
  private markConflict(): void {
    this.conflict = true; if (this.timer) clearTimeout(this.timer); this.timer = null;
    this.status('草稿未保存：发生版本冲突，本页内容仍保留，请选择恢复方式。'); this.onConflict?.();
  }
  constructor(saved: EditorDraft | undefined, private readonly sessionId: string, private readonly status: (text: string) => void, private readonly onConflict?: () => void) { this.id = saved?.id ?? crypto.randomUUID(); this.revision = saved?.revision ?? null; }
  schedule(snapshot: DraftSnapshot): void {
    if (this.cancelled) return;
    if (this.conflict) { this.markConflict(); return; }
    this.latest = { value: structuredClone(snapshot), serial: ++this.serial }; this.status('草稿待保存…');
    if (this.timer) clearTimeout(this.timer);
    if (this.discarding) return;
    this.timer = setTimeout(() => { void this.flush().catch(() => undefined); }, 350);
  }
  flush(snapshot?: DraftSnapshot): Promise<void> {
    if (this.conflict) return Promise.reject(new DraftConflictError('草稿发生冲突，请先选择恢复方式。'));
    if (snapshot) this.latest = { value: structuredClone(snapshot), serial: ++this.serial };
    if (this.timer) clearTimeout(this.timer); this.timer = null;
    if (this.discarding) return this.pending;
    const value = this.latest; this.latest = null;
    if (!value || this.cancelled) return this.pending;
    const operation = this.pending.catch(() => undefined).then(async () => {
      if (this.cancelled) return;
      if (this.conflict) throw new DraftConflictError('草稿发生冲突，请先选择恢复方式。');
      this.status('正在自动保存草稿…');
      const saved = await send<EditorDraft>('SAVE_EDITOR_DRAFT', { ...value.value, sessionId: this.sessionId, id: this.id, expectedDraftRevision: this.revision });
      this.revision = saved.revision; this.savedSerial = value.serial;
      if (!this.cancelled) this.status(value.serial === this.serial && !this.latest ? '草稿已自动保存到本机' : '草稿待保存…');
    }).catch((error: unknown) => { if (!this.cancelled) { if (isDraftConflict(error)) this.markConflict(); else this.status(`草稿未保存：${describeError(error)}`); } throw error; });
    this.pending = operation; void operation.catch(() => undefined); return operation;
  }
  cancel(): void { this.cancelled = true; this.latest = null; if (this.timer) clearTimeout(this.timer); this.timer = null; }
  discard(): Promise<void> {
    if (this.discardOperation) return this.discardOperation;
    const operation = this.performDiscard(); this.discardOperation = operation;
    void operation.finally(() => { if (this.discardOperation === operation) this.discardOperation = null; }).catch(() => undefined);
    return operation;
  }
  private async performDiscard(): Promise<void> {
    if (this.cancelled || this.discarding) return;
    this.discarding = true;
    if (this.timer) clearTimeout(this.timer); this.timer = null;
    this.status('正在放弃草稿…');
    try {
      await this.pending.catch(() => undefined);
      if (this.cancelled) throw new Error('会话已变化，请重新打开工作台。');
      if (this.revision !== null) await send('DELETE_EDITOR_DRAFT', { sessionId: this.sessionId, id: this.id, expectedDraftRevision: this.revision });
      this.cancel();
    } catch (error) {
      if (!this.cancelled) { if (isDraftConflict(error)) this.markConflict(); else this.status(`放弃失败，草稿仍保留；继续修改会自动保存：${describeError(error)}`); }
      throw error;
    } finally { this.discarding = false; }
  }
}
