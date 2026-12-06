import { clear, describeError, el, on, send } from './common';
export interface VaultStatus { enabled: boolean; configured: boolean; legacy: boolean; unlocked: boolean; sessionId: string | null }
export const getVaultStatus = () => send<VaultStatus>('GET_VAULT_STATUS');
export function renderVaultGate(status: VaultStatus, unlocked: () => void): void {
  const host = document.getElementById('vault-gate')!;
  host.hidden = false; clear(host);
  if (!status.enabled) { host.append(el('p', { class: 'error', text: '本地资料无法读取，已保留原数据，请检查数据或恢复备份。' })); return; }
  const card = el('section', { class: 'card' }, [
    el('h2', { text: status.configured ? '解锁本地资料' : status.legacy ? '加密现有本地资料' : '设置本地加密口令' }),
    el('p', { text: status.configured ? '解锁后才能读取和填写资料。口令不会保存；后台重启或长时间无操作后会锁定。' : '口令至少 12 个字符。忘记口令无法找回，请保管加密备份；可在新环境设置口令后恢复备份。' }),
  ]);
  if (status.legacy) card.append(el('p', { class: 'note', text: '旧资料只会在加密及校验成功后替换；设置完成前不会开放资料访问。' }));
  const pass = el('input', { type: 'password', id: 'vault-passphrase', autocomplete: status.configured ? 'current-password' : 'new-password' });
  const confirmation = el('input', { type: 'password', id: 'vault-passphrase-confirm', autocomplete: 'new-password' });
  card.append(el('label', { for: pass.id, text: '本地口令' }), pass);
  if (!status.configured) card.append(el('label', { for: confirmation.id, text: '再次输入口令' }), confirmation);
  const error = el('p', { class: 'error', id: 'vault-error', role: 'alert' });
  const button = el('button', { type: 'button', class: 'primary', id: 'btn-unlock-vault', text: status.configured ? '解锁资料' : '加密并开始' });
  on(button, 'click', () => {
    button.disabled = true; error.textContent = '';
    const payload = status.configured ? { passphrase: pass.value } : { passphrase: pass.value, confirmation: confirmation.value };
    pass.value = ''; confirmation.value = '';
    void send(status.configured ? 'UNLOCK_VAULT' : 'SETUP_VAULT', payload)
      .then(() => unlocked())
      .catch((reason: unknown) => { error.textContent = describeError(reason); })
      .finally(() => { button.disabled = false; });
  });
  card.append(error, button); host.append(card);
}


export function renderProtectionSettings(host: HTMLElement, status: VaultStatus): void {
  clear(host);
  host.append(el('h2', { text: '设置' }));
  const toggle = el('input', { type: 'checkbox', role: 'switch', id: 'local-protection-toggle', checked: status.enabled });
  const description = el('p', { text: status.enabled ? '保护已开启：本地履历加密保存，重新启动或闲置 15 分钟后需口令解锁。关闭后改为本地明文保存，原有资料保留。' : '默认关闭：直接使用履历，无需口令或解锁。开启后才加密保存并启用自动锁定。' });
  const form = el('div', { id: 'protection-enable-form', hidden: true });
  const pass = el('input', { type: 'password', autocomplete: 'new-password', id: 'protection-passphrase' });
  const confirm = el('input', { type: 'password', autocomplete: 'new-password', id: 'protection-passphrase-confirm' });
  const error = el('p', { class: 'error', role: 'alert', id: 'protection-error' });
  const enable = el('button', { type: 'button', class: 'primary', id: 'btn-enable-protection', text: '设置口令并开启保护' });
  const cancel = el('button', { type: 'button', class: 'ghost', text: '取消开启' });
  const reload = () => window.dispatchEvent(new CustomEvent('applygo-reload'));
  on(toggle, 'change', () => {
    error.textContent = '';
    if (!status.enabled) { form.hidden = !toggle.checked; if (!toggle.checked) { pass.value = ''; confirm.value = ''; } return; }
    toggle.disabled = true;
    void send('DISABLE_VAULT').then(reload).catch((reason: unknown) => { toggle.checked = true; error.textContent = describeError(reason); }).finally(() => { toggle.disabled = false; });
  });
  on(enable, 'click', () => {
    const payload = { passphrase: pass.value, confirmation: confirm.value };
    pass.value = ''; confirm.value = ''; toggle.disabled = true; enable.disabled = true; cancel.disabled = true; error.textContent = '';
    void send('SETUP_VAULT', payload).then(reload).catch((reason: unknown) => { error.textContent = describeError(reason); }).finally(() => { toggle.disabled = false; enable.disabled = false; cancel.disabled = false; });
  });
  on(cancel, 'click', () => { pass.value = ''; confirm.value = ''; toggle.checked = false; form.hidden = true; error.textContent = ''; });
  form.append(el('p', { text: '设置口令后才生效。口令至少 12 个字符，忘记后无法找回，请妥善保管。' }), el('label', { for: pass.id, text: '本地保护口令' }), pass, el('label', { for: confirm.id, text: '再次输入保护口令' }), confirm, enable, cancel);
  host.append(el('section', { class: 'card' }, [el('label', { for: toggle.id }, [toggle, ' 本地资料加密保护']), description, form, error, el('p', { text: '导出备份仍可使用独立口令加密，与此开关分开。' })]));
}
