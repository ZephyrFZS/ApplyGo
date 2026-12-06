import { formatTimestamp } from '../shared/dates';
import type { DraftsMergeStrategy } from '../shared/drafts-merge';
import { actionDialog } from './dialog';
import { byId, clear, describeError, downloadFile, el, formatBytes, on, send, toast, type StateView } from './common';
import type { VaultEnvelope } from '../shared/applygo/vault-format';

let lastMergeMessage = '';
function password(id: string) { return el('input', { type: 'password', id, autocomplete: 'new-password' }); }
function labelled(label: string, input: HTMLInputElement) { return el('div', { class: 'form-field' }, [el('label', { for: input.id, text: label }), input]); }

export function renderBackup(state: StateView, reload: () => void): void {
  const host = byId('view-backup'); clear(host);
  const focusDrafts = new URLSearchParams(location.hash.split('?')[1] ?? '').get('focus') === 'drafts-export';
  host.append(el('h2', { text: '加密备份与恢复' }), el('p', { text: '默认备份正式版本、投递记录与两类回收站；不含草稿、原文件与 AI 密钥。需要换机带走未写完的待补时，可勾选同时备份草稿。使用独立口令加密，不上传服务器；忘记口令无法恢复。' }));
  const info = el('section', { class: 'card' }, [el('h3', { text: '备份资料' }), el('p', { text: `履历 ${new Set(state.profiles.map((p) => p.profileId)).size} 份 · 可用版本 ${state.profiles.length} 个 · 回收站 ${state.trash.reduce((sum, entry) => sum + entry.versionIds.length, 0)} 个版本 · 投递记录 ${state.applications.length} 条 · 记录回收站 ${state.applicationTrash.length} 条 · 草稿 ${state.editorDrafts.length} 份 · 本地占用 ${formatBytes(state.usageBytes)}` })]);
  const pass = password('backup-passphrase'), confirm = password('backup-passphrase-confirm');
  info.append(labelled('备份口令（至少 12 字符）', pass), labelled('再次输入备份口令', confirm));
  const includeLabel = el('label', { class: 'checkbox-row', for: 'backup-include-drafts' });
  const includeDrafts = el('input', { type: 'checkbox', id: 'backup-include-drafts' });
  includeLabel.append(includeDrafts, document.createTextNode(' 同时备份草稿与待补片段（可能含原文摘录；仍不含原文件与 AI 密钥）'));
  info.append(includeLabel);
  on(includeDrafts, 'change', () => { exportButton.textContent = includeDrafts.checked ? '备份资料与草稿' : '备份资料'; });
  const legacy = el('input',{type:'checkbox',id:'backup-legacy-questions'});
  info.append(labelled('导出兼容0.16.81的恢复副本（限定范围答案改为仅手动，当前资料不变）',legacy));
  const exportButton = el('button', { type: 'button', class: 'primary', id: 'btn-export-backup', text: '备份资料' });
  on(exportButton, 'click', () => {
    if (pass.value.length < 12 || pass.value !== confirm.value) { toast('口令至少12字符，且两次输入须一致', 'error'); return; }
    exportButton.disabled = true;
    const payload = { passphrase: pass.value, confirmation: confirm.value, includeDrafts: includeDrafts.checked, legacyQuestions: legacy.checked };
    pass.value = ''; confirm.value = '';
    void send<VaultEnvelope>('EXPORT_BACKUP', payload).then((backup) => {
      downloadFile(`applygo-encrypted-backup-${Date.now()}.json`, JSON.stringify(backup));
      toast(payload.legacyQuestions ? '兼容恢复副本已导出；其中限定答案仅手动。请另留完整备份以保留适用范围。' : payload.includeDrafts ? '加密备份已导出（含草稿与待补）' : '加密备份已导出（不含草稿）', 'success');
    }).catch((error: unknown) => toast(describeError(error), 'error')).finally(() => { exportButton.disabled = false; });
  });
  info.append(exportButton); host.append(info);
  const restore = el('section', { class: 'card' }, [el('h3', { text: '恢复备份' }), el('p', { class: 'warn', text: '恢复会替换当前资料。支持加密备份及旧版明文备份；请先导出当前备份。' })]);
  const file = el('input', { type: 'file', accept: '.json,application/json', id: 'backup-file' });
  const restorePass = password('restore-backup-passphrase');
  const check = el('button', { type: 'button', id: 'btn-check-backup', text: '校验并预览' });
  const preview = el('div', { class: 'preview', id: 'backup-preview' });
  let previewGeneration = 0; const invalidate = () => { previewGeneration++; clear(preview); check.disabled = false; }; on(file, 'change', invalidate); on(restorePass, 'input', invalidate);
  on(check, 'click', () => {
    const generation = ++previewGeneration;
    const selected = file.files?.[0];
    if (!selected) { toast('请先选择备份文件', 'error'); return; }
    if (selected.size > 10 * 1024 * 1024) { toast('备份文件超过 10 MiB 上限', 'error'); return; }
    check.disabled = true; clear(preview);
    const passphrase = restorePass.value; restorePass.value = '';
    void selected.text().then((raw) => send<{ previewId: string; revision: number; encrypted: boolean; exportedAt: string; profiles: number; applications: number; mappings: number; applicationTrash: number; trashVersions: number; drafts: number; currentDrafts: number }>('PREVIEW_BACKUP', { file: JSON.parse(raw), passphrase }))
      .then((result) => {
        if (generation !== previewGeneration || !preview.isConnected) return;
        preview.append(el('p', { text: `${result.encrypted ? '加密备份' : '旧版明文备份（按当前本地保护设置保存；事实需重新核对）'} · 履历版本 ${result.profiles} 个 · 记录 ${result.applications} 条 · 履历回收站 ${result.trashVersions} 个版本 · 记录回收站 ${result.applicationTrash} 条 · 草稿 ${result.drafts} 份 · 规则 ${result.mappings} 条` }));
        const button = el('button', { type: 'button', class: 'primary', id: 'btn-restore-backup', text: '确认整库替换' });
        on(button, 'click', () => {
          void actionDialog({ title: '替换全部本地数据？', description: `将以此备份替换当前履历、投递记录、规则和两类回收站。当前 ${result.currentDrafts} 份草稿也将被替换；本备份包含 ${result.drafts} 份草稿。恢复后的草稿与待补仍须核对，不能直接用于填写。此操作不能通过回收站撤销，请先备份现有数据。`, danger: true, confirmLabel: '确认替换全部数据', submit: async () => {
            await send('RESTORE_BACKUP', { previewId: result.previewId, expectedRevision: result.revision }); return true;
          } }).then((done) => { if (done) { toast(result.drafts ? '备份已恢复；其中草稿仍须核对后才能用于填写' : '备份已恢复，并按当前本地保护设置保存', 'success'); reload(); } });
        });
        preview.append(button);
      }).catch((error: unknown) => { if (generation === previewGeneration && preview.isConnected) preview.append(el('p', { class: 'error', text: describeError(error) })); })
      .finally(() => { if (generation === previewGeneration) check.disabled = false; });
  });
  restore.append(file, labelled('备份口令（旧版明文备份可留空）', restorePass), check, preview); host.append(restore);

  const draftsCard = el('section', { class: 'card', id: 'drafts-package-card' }, [
    el('h3', { text: '仅导出 / 合并未完成草稿' }),
    el('p', { text: '只含未完成草稿与待补片段；不含正式履历、投递记录、规则、回收站、原文件与 AI 密钥。导入后须重新核对，不能直接用于填写。' }),
  ]);
  const draftPass = password('drafts-package-passphrase');
  const draftConfirm = password('drafts-package-passphrase-confirm');
  const exportDrafts = el('button', { type: 'button', class: 'ghost', id: 'btn-export-drafts-package', text: '导出草稿包', disabled: !state.editorDrafts.length });
  on(exportDrafts, 'click', () => {
    if (draftPass.value.length < 12 || draftPass.value !== draftConfirm.value) { toast('口令至少12字符，且两次输入须一致', 'error'); return; }
    exportDrafts.disabled = true;
    const payload = { passphrase: draftPass.value, confirmation: draftConfirm.value };
    draftPass.value = ''; draftConfirm.value = '';
    void send<VaultEnvelope>('EXPORT_DRAFTS_PACKAGE', payload).then((pack) => {
      downloadFile(`applygo-drafts-package-${Date.now()}.json`, JSON.stringify(pack));
      toast('草稿包已导出（不含正式履历与 AI 密钥）', 'success');
    }).catch((error: unknown) => toast(describeError(error), 'error')).finally(() => { exportDrafts.disabled = !state.editorDrafts.length; });
  });
  draftsCard.append(labelled('草稿包口令（至少 12 字符）', draftPass), labelled('再次输入草稿包口令', draftConfirm), exportDrafts);

  const draftFile = el('input', { type: 'file', accept: '.json,application/json', id: 'drafts-package-file' });
  const draftRestorePass = password('drafts-package-restore-passphrase');
  const draftCheck = el('button', { type: 'button', id: 'btn-check-drafts-package', text: '校验草稿包并预览' });
  const draftPreview = el('div', { class: 'preview', id: 'drafts-package-preview' });
  let draftPreviewGeneration = 0;
  const invalidateDrafts = () => { draftPreviewGeneration++; clear(draftPreview); draftCheck.disabled = false; };
  on(draftFile, 'change', invalidateDrafts); on(draftRestorePass, 'input', invalidateDrafts);
  on(draftCheck, 'click', () => {
    const generation = ++draftPreviewGeneration;
    const selected = draftFile.files?.[0];
    if (!selected) { toast('请先选择草稿包文件', 'error'); return; }
    if (selected.size > 10 * 1024 * 1024) { toast('草稿包超过 10 MiB 上限', 'error'); return; }
    draftCheck.disabled = true; clear(draftPreview);
    const passphrase = draftRestorePass.value; draftRestorePass.value = '';
    void selected.text().then((raw) => send<{
      previewId: string; revision: number; exportedAt: string; packageDrafts: number; currentDrafts: number; conflictingIds: number; expiresAt: number; currentNames: string[];
      rows: Array<{name:string; updatedAt:string; currentUpdatedAt:string|null;relation:'new'|'same'|'different'}>;
      strategies: Record<DraftsMergeStrategy, {added:number;renamed:number;skipped:number;replaced:number;total:number;capacityExceeded:boolean}>;
    }>('PREVIEW_DRAFTS_PACKAGE', { file: JSON.parse(raw), passphrase }))
      .then((result) => {
        if (generation !== draftPreviewGeneration || !draftPreview.isConnected) return;
        draftPreview.append(el('p', { text: `草稿包${result.packageDrafts}份 · 本机${result.currentDrafts}份。相同内容跳过，不同内容默认另存副本；不会覆盖本机原稿。` }));
        const strategy = el('select', { id: 'drafts-merge-strategy', 'aria-label': '草稿合并策略' });
        strategy.append(
          el('option', { value: 'save-as-new', text: '保留两边不同内容（推荐）' }),
          el('option', { value: 'skip-existing', text: '只导入新草稿，已有的跳过' }),
          el('option', { value: 'replace-all', text: '仅替换全部草稿（危险）' }),
        );
        const button = el('button', { type: 'button', class: 'primary', id: 'btn-import-drafts-package', text: '确认合并草稿' });
        const details = el('details', {}, [el('summary', { text: '查看草稿名称与内容差异' }), ...result.rows.map(row=>el('p',{text:`${row.name}：${{new:'新增',same:'内容相同，跳过',different:'内容不同，另存副本'}[row.relation]}；包内${formatTimestamp(row.updatedAt,state.settings.timezone)}${row.currentUpdatedAt ? `；本机${formatTimestamp(row.currentUpdatedAt,state.settings.timezone)}` : ''}`}))]);
        const status = el('p', { role: 'status' });
        const update = () => {
          const mode = strategy.value as DraftsMergeStrategy; const summary = result.strategies[mode];
          const count = summary.added+summary.renamed;
          const expired = Date.now() >= result.expiresAt;
          button.disabled = expired || summary.capacityExceeded || (!count && mode!=='replace-all');
          button.textContent = mode==='replace-all' ? '预览替换全部草稿' : count ? `导入${count}份草稿${summary.renamed ? `，其中${summary.renamed}份另存副本` : ''}` : '没有新内容需要导入';
          status.textContent = expired ? '预览已过期，请重新校验草稿包。' : summary.capacityExceeded ? `导入后${summary.total}份，超过20份上限；请先管理草稿或改为只导入新草稿。` : `将新增${summary.added}份、另存${summary.renamed}份、跳过${summary.skipped}份。正式履历与投递不变。`;
        };
        on(strategy,'change',update); update();
        setTimeout(()=>{if(button.isConnected) update();},Math.max(0,result.expiresAt-Date.now())+10);
        draftPreview.append(details,status);
        on(button, 'click', () => {
          const mode = strategy.value as 'replace-all' | 'skip-existing' | 'save-as-new';
          const danger = mode === 'replace-all';
          let blockRetry = () => {};
          void actionDialog({
            body: (_host,setCanSubmit) => { blockRetry = () => setCanSubmit(false); },
            onError: () => { blockRetry(); button.disabled = true; status.textContent = '本次预览已停用，请关闭对话框并重新校验草稿包。'; },
            title: danger ? '替换本机全部草稿？' : '合并草稿到本机？',
            description: danger
              ? `将用包内 ${result.packageDrafts} 份草稿替换当前 ${result.currentDrafts} 份草稿，删除后无法从回收站恢复。当前：${result.currentNames.join('、')}。正式履历与投递不变。`
              : `将按「${strategy.selectedOptions[0]?.text ?? mode}」合并 ${result.packageDrafts} 份草稿。正式履历与投递不变。导入后草稿仍须核对，不能直接用于填写。`,
            danger,
            confirmLabel: danger ? '确认替换全部草稿' : '确认合并草稿',
            submit: async () => {
              const actual = await send<{added:number;renamed:number;skipped:number;replaced:number}>('IMPORT_DRAFTS_PACKAGE', { previewId: result.previewId, expectedRevision: result.revision, strategy: mode });
              lastMergeMessage = actual.added+actual.renamed ? `新增${actual.added}份、另存${actual.renamed}份、跳过${actual.skipped}份${actual.replaced ? `；替换原草稿${actual.replaced}份` : ''}。正式履历与投递未改动。` : '没有导入新草稿，本机内容保持不变。';
              return true;
            },
          }).then((done) => {
            if (done) {
              toast(lastMergeMessage, 'success');
              reload();
            }
          });
        });
        draftPreview.append(el('div', { class: 'form-field' }, [el('label', { for: strategy.id, text: '合并策略' }), strategy]), button);
      }).catch((error: unknown) => {
        if (generation === draftPreviewGeneration && draftPreview.isConnected) draftPreview.append(el('p', { class: 'error', text: describeError(error) }));
      }).finally(() => { if (generation === draftPreviewGeneration) draftCheck.disabled = false; });
  });
  draftsCard.append(el('hr'), el('p', { text: '合并草稿到本机' }), draftFile, labelled('草稿包口令', draftRestorePass), draftCheck, draftPreview);
  if (lastMergeMessage) draftsCard.append(el('p', { role: 'status', text: `上次导入结果：${lastMergeMessage}` }), el('a', { href: '#profiles', text: '查看导入后的草稿' }));
  host.append(draftsCard);
  if (focusDrafts) {
    draftsCard.scrollIntoView({ block: 'start', behavior: 'instant' });
    draftPass.focus();
  }
}
