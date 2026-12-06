import { describeError, el, on } from './common';
/** Native dialog supplies focus trapping; every cancel path resolves without calling submit. */
export function actionDialog<T>(options: { title: string; description?: string; confirmLabel: string | (() => string); onError?: (error: unknown) => void; danger?: boolean; cancelLabel?: string; body?: (host: HTMLElement, setCanSubmit: (enabled: boolean) => void) => void; submit: () => Promise<T> }): Promise<T | null> {
  return new Promise((resolve) => {
    const label = () => typeof options.confirmLabel === 'function' ? options.confirmLabel() : options.confirmLabel;
    const trigger = document.activeElement as HTMLElement | null;
    const dialog = el('dialog', { class: 'action-dialog', id: 'action-dialog', 'aria-labelledby': 'action-dialog-title' });
    const title = el('h2', { id: 'action-dialog-title', text: options.title });
    const close = el('button', { type: 'button', class: 'dialog-close', 'aria-label': '关闭对话框', text: '×' });
    const body = el('div', { class: 'dialog-body' });
    const error = el('p', { class: 'error', role: 'alert', id: 'dialog-error' });
    const cancel = el('button', { type: 'button', text: options.cancelLabel ?? '取消', id: 'dialog-cancel' });
    const confirm = el('button', { type: 'button', class: options.danger ? 'danger' : 'primary', text: label(), id: 'dialog-confirm' });
    let pending = false, done = false, enabled = true;
    const finish = (value: T | null) => {
      if (done) return; done = true; dialog.close(); dialog.remove();
      window.removeEventListener('applygo-lock', cancelOnLock); window.removeEventListener('pagehide', cancelOnLock);
      if (trigger?.isConnected) trigger.focus(); resolve(value);
    };
    const cancelOnLock = () => finish(null);
    const cancelNow = () => { if (!pending) finish(null); };
    window.addEventListener('applygo-lock', cancelOnLock); window.addEventListener('pagehide', cancelOnLock);
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); cancelNow(); });
    on(cancel, 'click', cancelNow); on(close, 'click', cancelNow);
    on(confirm, 'click', () => { if (pending || !enabled) return; pending = true; confirm.disabled = true; cancel.disabled = true; close.disabled = true; error.textContent = ''; confirm.textContent = '正在处理…';
      void options.submit().then((result) => finish(result)).catch((cause: unknown) => { if (!done) { error.textContent = describeError(cause); options.onError?.(cause); } }).finally(() => { pending = false; if (!done) { confirm.disabled = !enabled; cancel.disabled = false; close.disabled = false; confirm.textContent = label(); } });
    });
    dialog.append(el('div', { class: 'dialog-heading' }, [title, close]));
    if (options.description) dialog.append(el('p', { class: 'dialog-description', text: options.description }));
    dialog.append(body, error, el('div', { class: 'dialog-actions' }, [cancel, confirm]));
    options.body?.(body, (value) => { enabled = value; confirm.disabled = pending || !enabled; });
    document.body.append(dialog); dialog.showModal(); title.tabIndex=-1; (options.danger ? cancel : title).focus({preventScroll:true}); dialog.scrollTop=0;
  });
}
