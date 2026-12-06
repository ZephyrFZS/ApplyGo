import type { ProfileFile } from '../shared/types';
import type { VaultEnvelope } from '../shared/applygo/vault-format';
import { actionDialog } from './dialog';
import { downloadFile, el, on, send, toast } from './common';
export async function exportSingleProfile(profile: ProfileFile, number: number): Promise<void> {
  const encrypted = el('input', { type: 'checkbox', id: 'single-export-encrypted', checked: true });
  const pass = el('input', { type: 'password', id: 'single-export-pass', autocomplete: 'new-password' });
  const again = el('input', { type: 'password', id: 'single-export-confirm', autocomplete: 'new-password' });
  const fields = el('div', {}, [el('label', { for: pass.id, text: '文件口令（至少 12 个字符）' }), pass, el('label', { for: again.id, text: '再次输入文件口令' }), again]);
  const warning = el('p', { class: 'warn', hidden: true, text: '明文文件含此版本的个人资料，请妥善保管。' });
  on(encrypted, 'change', () => { fields.hidden = !encrypted.checked; warning.hidden = encrypted.checked; pass.value = ''; again.value = ''; });
  await actionDialog({ title: `导出“${profile.name}” · V${number}`, description: '仅导出此正式版本，不含其他版本、投递记录、规则、回收站或草稿。导入采用合并，不替换资料库；导入的事实仍需核对。', confirmLabel: '导出此履历', body: (host) => { host.append(el('label', { class: 'inline', for: encrypted.id }, [encrypted, '加密文件（推荐，口令独立于本地保护）']), fields, warning); }, submit: async () => {
    try {
      const file = await send<ProfileFile | VaultEnvelope>('EXPORT_PROFILE', { profileVersionId: profile.profileVersionId, encrypted: encrypted.checked, ...(encrypted.checked ? { passphrase: pass.value, confirmation: again.value } : {}) });
      downloadFile(`applygo-${encrypted.checked ? 'encrypted-' : ''}profile-${Date.now()}.json`, JSON.stringify(file)); toast('此履历已导出', 'success'); return true;
    } finally { pass.value = ''; again.value = ''; }
  } });
  pass.value = ''; again.value = '';
}
