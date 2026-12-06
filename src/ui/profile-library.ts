import { exportSingleProfile } from './profile-exchange';
import type { ProfileFile } from '../shared/types';
import { CATALOG } from '../shared/field-catalog';
import { countNeedsSaveForAutofill, profileCardStatus } from '../shared/fill-readiness';
import { formatPartialDate, formatTimestamp } from '../shared/dates';
import { actionDialog } from './dialog';
import { el, on, send, toast, getState, describeError, type StateView } from './common';
type Target = { kind: 'profile' | 'version'; id: string };
type Impact = ReturnType<typeof import('../background/profile-lifecycle').deletionImpact> & { revision: number; preparing: boolean; activeRunIds: string[] };
let undo: { trashId: string; expires: number } | null = null;
window.addEventListener('applygo-lock', () => { undo = null; });
function versionLabel(state: StateView, id: string) { return `V${state.versionNumbers[id] ?? '?'}`; }
function showValue(value: unknown): string {
  if (value == null || value === '') return '未填写';
  if (Array.isArray(value)) return value.map(showValue).join('、');
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'object') { if ('present' in value) return '至今'; if ('year' in value) return formatPartialDate(value as { year: number; month?: number; day?: number }); return Object.values(value).map(showValue).join(' · '); }
  const labels: Record<string, string> = { master: '硕士', bachelor: '本科', doctor: '博士', associate: '专科', other: '其他' };
  return labels[String(value)] ?? String(value);
}
function preview(profile: ProfileFile, label: string): void {
  void actionDialog({ title: `${profile.name} · ${label}`, description: '只读预览，不会改变当前用于填写的履历。', confirmLabel: '完成查看', body: (host) => {
    host.classList.add('profile-preview');
    for (const section of CATALOG) {
      const value = (profile.data as unknown as Record<string, unknown>)[section.section];
      if (value == null) continue;
      const records = Array.isArray(value) ? value : [value];
      for (const [index, record] of records.entries()) {
        if (!record || (typeof record === 'object' && !Object.values(record).some((item) => item !== null && item !== ''))) continue;
        const dl = el('dl');
        for (const field of section.fields) {
          const raw = typeof record === 'object' ? (record as Record<string, unknown>)[field.field] : record;
          if (raw == null || raw === '' || Array.isArray(raw) && !raw.length) continue;
          dl.append(el('dt', { text: field.label }), el('dd', { text: showValue(raw) }));
        }
        if (dl.childElementCount) host.append(el('h3', { text: `${section.label}${records.length > 1 ? ` ${index + 1}` : ''}` }), dl);
      }
    }
    if (profile.data.customFields.length) { const dl = el('dl'); for (const field of profile.data.customFields) dl.append(el('dt', { text: field.label }), el('dd', { text: showValue(field.value) })); host.append(el('h3', { text: '补充资料' }), dl); }
  }, submit: async () => true });
}
export async function removeProfile(target: Target, reload: () => void): Promise<void> {
  let impact = await send<Impact>('PREVIEW_PROFILE_DELETE', { target });
  const state = await getState();
  const replacement = el('select', { id: 'delete-replacement' });
  replacement.append(el('option', { value: '', text: '请选择删除后使用的履历' }), el('option', { value: '__none__', text: '暂不选择履历' }));
  for (const profile of state.profiles.filter((p) => !impact.versionIds.includes(p.profileVersionId))) replacement.append(el('option', { value: profile.profileVersionId, text: `${profile.name} · ${versionLabel(state, profile.profileVersionId)}` }));
  if (replacement.options.length === 2) replacement.value = '__none__';
  const draftChoice = el('select', { id: 'delete-draft-choice' });
  draftChoice.append(el('option', { value: 'detach', text: '保留为独立草稿' }), el('option', { value: 'discard', text: '一并放弃关联草稿' }));
  const initialDescription = `将移入回收站 ${impact.versionCount} 个版本，可以恢复。${impact.applicationCount} 条关联投递记录将保留。${impact.kind === 'profile' && target.kind === 'version' ? '这是最后一个可用版本，删除后这份履历将从列表移除。' : ''}`;
  const permanent = el('input', { type: 'checkbox', id: 'delete-permanent-fallback' });
  const fallback = el('div', { class: 'warn', hidden: true }, [el('p', { text: '无法写入回收站时，可在备份后明确选择直接彻底删除。此操作不可撤销，保留的独立草稿仍占空间。' }), el('label', { class: 'inline' }, [permanent, '直接彻底删除这些资料，不进入回收站'])]);
  on(permanent, 'change', () => { const button = document.getElementById('dialog-confirm'); if (button) button.textContent = permanent.checked ? '确认彻底删除' : '移入回收站'; const description = document.querySelector('#action-dialog .dialog-description'); if (description) description.textContent = permanent.checked ? `将彻底删除 ${impact.versionCount} 个版本的本地正文，无法从回收站恢复。${impact.applicationCount} 条关联投递记录保留。` : initialDescription; });
  const result = await actionDialog({ title: impact.kind === 'profile' ? `删除“${impact.name}”？` : `删除“${impact.name}”的这个版本？`, danger: true, confirmLabel: () => permanent.checked ? '确认彻底删除' : '移入回收站', onError: (error) => { if (error && typeof error === 'object' && 'code' in error && ['QUOTA_SOFT_LIMIT', 'QUOTA_EXCEEDED'].includes(String(error.code))) fallback.hidden = false; },
    description: `将移入回收站 ${impact.versionCount} 个版本，可以恢复。${impact.applicationCount} 条关联投递记录将保留。${impact.kind === 'profile' && target.kind === 'version' ? '这是最后一个可用版本，删除后这份履历将从列表移除。' : ''}`,
    body: (host, setCanSubmit) => {
      if (impact.currentAffected) host.append(el('label', { for: replacement.id, text: '它正在用于填写。删除后使用：' }), replacement);
      if (impact.draftAffected) host.append(el('label', { for: draftChoice.id, text: `还有 ${impact.draftCount} 份草稿依据这些资料，请选择：` }), draftChoice);
      if (impact.preparing || impact.activeRunIds.length) {
        setCanSubmit(false);
        const status = el('p', { role: 'status', text: '仍有扫描或填写使用这些资料。请先停止，等待当前动作结束。' });
        const stop = el('button', { type: 'button', id: 'delete-stop-runs', text: '停止填写并重新检查' });
        on(stop, 'click', () => { stop.disabled = true; status.textContent = '正在等待当前动作结束…'; void send('STOP_PROFILE_RUNS', { target }).then(async () => {
          impact = await send<Impact>('PREVIEW_PROFILE_DELETE', { target }); const busy = impact.preparing || impact.activeRunIds.length > 0;
          setCanSubmit(!busy); status.textContent = busy ? '仍在处理中，请稍后重新检查。' : '已停止，可以移入回收站。';
        }).catch((error: unknown) => { status.textContent = describeError(error); }).finally(() => { stop.disabled = false; }); }); host.append(status, stop);
      }
      host.append(el('p', { class: 'hint', text: '移入回收站不会释放全部空间。彻底删除需另行明确确认。' }), fallback);
    }, submit: async () => {
      if (impact.currentAffected && !replacement.value) throw new Error('请明确选择替代履历，或选择暂不使用履历。');
      return send<{ trashId?: string; removed?: number }>(permanent.checked ? 'PURGE_PROFILE_DIRECT' : 'TRASH_PROFILE', { ...(permanent.checked ? { permanentConfirmed: true } : {}), target, expectedRevision: impact.revision, replacementVersionId: impact.currentAffected && replacement.value !== '__none__' ? replacement.value : null,
        expectedDraftRevision: impact.draftRevision, expectedDrafts: impact.draftRevisions, draftDisposition: draftChoice.value });
    },
  });
  if (result?.removed) { toast('已按你的明确选择彻底删除本地正文，投递记录保留', 'success'); reload(); }
  if (result?.trashId) { undo = { trashId: result.trashId, expires: Date.now() + 10_000 }; toast('已移入回收站，可以恢复。', 'success'); reload(); }
}
async function restoreEntry(entry: StateView['trash'][number], reload: () => void) {
  const use = el('input', { type: 'checkbox', id: 'restore-use-version' });
  const version = el('select', { id: 'restore-version' });
  for (const item of [...entry.versions].reverse()) version.append(el('option', { value: item.id, text: `V${item.number}` }));
  version.disabled = true; on(use, 'change', () => { version.disabled = !use.checked; });
  const result = await actionDialog({ title: `恢复“${entry.name}”`, description: `恢复本次删除的 ${entry.versionIds.length} 个版本，不会复活其他批次删除的版本。`, confirmLabel: '恢复资料',
    body: (host) => { host.append(el('label', { class: 'inline' }, [use, '恢复后用于填写']), el('label', { for: version.id, text: '如选择用于填写，使用这个版本：' }), version, el('p', { class: 'hint', text: '保留原有核对状态；恢复不会新增事实确认或恢复一次性许可。' })); },
    submit: async () => { const fresh = await getState(); return send('RESTORE_PROFILE_TRASH', { trashId: entry.id, useVersionId: use.checked ? version.value : null, undo: false, expectedRevision: fresh.revision }); },
  });
  if (result !== null) { toast(use.checked ? '已恢复并设为填写履历' : '已恢复资料，当前填写选择保持不变', 'success'); reload(); }
}
async function purge(entry: StateView['trash'][number] | null, state: StateView, reload: () => void) {
  const count = entry ? entry.versionIds.length : state.trash.reduce((sum, item) => sum + item.versionIds.length, 0);
  const result = await actionDialog({ title: entry ? `彻底删除“${entry.name}”？` : '清空回收站？', description: `将彻底删除 ${count} 个版本的本地正文，无法在回收站恢复。关联投递记录保留，已导出到其他位置的备份不受影响。`, danger: true, confirmLabel: '确认彻底删除',
    submit: () => send('PURGE_PROFILE_TRASH', { trashId: entry?.id ?? null, expectedRevision: state.revision }),
  }); if (result !== null) { toast('已彻底删除本地正文，投递记录保留', 'success'); reload(); }
}
export async function chooseFillingProfile(profile: ProfileFile, state: StateView, reload: () => void): Promise<void> {
  const done = await actionDialog({ title: '切换网页填写履历？', description: '仅影响之后的扫描与填写，不改已有网页或历史结果。', confirmLabel: '确认切换', body: host => {
    host.append(el('h3', { text: profile.name }), el('p', { text: `${versionLabel(state, profile.profileVersionId)} · 教育 ${profile.data.education.length} 条 · 工作 ${profile.data.workExperiences?.length ?? 0} 条` }), el('p', { class: 'hint', text: profileCardStatus(profile.data) }));
  }, submit: () => send('SET_ACTIVE_PROFILE', { profileVersionId: profile.profileVersionId, expectedRevision: state.revision }) });
  if (done !== null) { toast('已切换填写履历；已有网页和历史结果保持不变。', 'success'); reload(); }
}

export function renderProfileLibrary(
  state: StateView,
  onEdit: (profile: ProfileFile, copy: boolean) => void,
  occupied: boolean,
  reload: () => void,
  options: { excludeActiveProfileId?: string | null; trashOpen?: boolean; hideActiveCard?: boolean } = {},
): HTMLElement {
  const host = el('section', { class: 'profile-library', id: 'profile-library' });
  if (undo && undo.expires > Date.now() && state.trash.some((entry) => entry.id === undo!.trashId)) {
    const note = el('div', { class: 'undo-notice', role: 'status' }, [el('span', { text: '已移至回收站，资料仍可恢复。' })]);
    const button = el('button', { type: 'button', id: 'btn-undo-profile-delete', text: '撤销删除' });
    on(button, 'click', () => { const entry = undo; if (!entry) return; button.disabled = true; void getState().then((fresh) => send('RESTORE_PROFILE_TRASH', { trashId: entry.trashId, useVersionId: null, undo: true, expectedRevision: fresh.revision })).then(() => { undo = null; toast('资料已恢复；如有后续选择，将保留该选择', 'success'); reload(); }).catch((error: unknown) => { toast(describeError(error), 'error'); button.disabled = false; }); });
    note.append(button); host.append(note);
    const expiry = undo.expires; setTimeout(() => { if (undo?.expires === expiry) { button.remove(); note.querySelector('span')!.textContent = '撤销时间已过，仍可从回收站恢复资料。'; } }, Math.max(0, expiry - Date.now()));
  }
  const groups = new Map<string, ProfileFile[]>();
  for (const profile of state.profiles) { const series = groups.get(profile.profileId) ?? []; series.push(profile); groups.set(profile.profileId, series); }
  const visibleGroups = [...groups.entries()].filter(([id]) => !(options.hideActiveCard && options.excludeActiveProfileId === id));
  if (!groups.size) host.append(el('p', { class: 'empty', text: '还没有可用履历。导入简历、手动新建，或从回收站恢复。' }));
  else if (!visibleGroups.length) { /* 仅当前履历在主卡，库区留空 */ }
  for (const [id, series] of visibleGroups) {
    const latest = series.at(-1)!, selected = series.find((p) => p.profileVersionId === state.activeProfileVersionId);
    const card = el('article', { class: `record profile-record ${selected ? 'record-active' : ''}`, 'data-profile-id': id });
    const heading = el('div', { class: 'profile-title' }, [el('strong', { text: latest.name })]);
    if (selected) heading.append(el('span', { class: 'badge badge-filled', text: '当前用于填写' }));
    card.append(heading, el('p', { class: 'muted', text: `最新 ${versionLabel(state, latest.profileVersionId)} · ${series.length} 个版本 · 更新于 ${formatTimestamp(latest.createdAt, state.settings.timezone)}${selected ? ` · 填写使用 ${versionLabel(state, selected.profileVersionId)}` : ''}` }));
    const statusHint = profileCardStatus(latest.data);
    card.append(el('p', { class: 'hint', text: `${latest.source.status === 'fictional' ? '虚构演示资料，仅用于本地演示。' : ''}${statusHint}` }));
    const buttons = el('div', { class: 'record-buttons' });
    const edit = el('button', { type: 'button', text: '编辑', disabled: occupied }); on(edit, 'click', () => onEdit(latest, false)); buttons.append(edit);
    const select = (profile: ProfileFile, text: string) => { const button = el('button', { type: 'button', text, disabled: Boolean(state.unreadable) }); on(button, 'click', () => { button.disabled = true; void chooseFillingProfile(profile, state, reload).catch((error: unknown) => { toast(describeError(error), 'error'); button.disabled = false; }); }); return button; };
    if (!selected) buttons.append(select(latest, '设为当前填写履历'));
    else if (countNeedsSaveForAutofill(latest.data) > 0) {
      const saveBtn = el('button', { type: 'button', class: 'primary', text: '编辑并保存', disabled: occupied });
      on(saveBtn, 'click', () => onEdit(latest, false));
      buttons.append(saveBtn);
    }
    const more = el('details', { class: 'profile-more' }, [el('summary', { text: '更多' })]);
    const copy = el('button', { type: 'button', text: '复制为新履历', disabled: occupied }); on(copy, 'click', () => onEdit(latest, true));
    const exportButton = el('button', { type: 'button', text: '导出此履历' }); on(exportButton, 'click', () => { void exportSingleProfile(latest, state.versionNumbers[latest.profileVersionId]!).catch((error: unknown) => toast(describeError(error), 'error')); }); more.append(exportButton);
    const remove = el('button', { type: 'button', class: 'ghost', text: '删除履历', disabled: Boolean(state.unreadable), 'data-action': 'delete-profile' }); on(remove, 'click', () => { void removeProfile({ kind: 'profile', id }, reload).catch((error: unknown) => toast(describeError(error), 'error')); }); more.append(copy, remove); buttons.append(more); card.append(buttons);
    const history = el('details', { class: 'profile-history' }, [el('summary', { text: `历史版本（${series.length}）` })]);
    for (const profile of [...series].reverse()) {
      const row = el('div', { class: 'version-row', 'data-version-id': profile.profileVersionId });
      row.append(el('p', { text: `${versionLabel(state, profile.profileVersionId)} · ${formatTimestamp(profile.createdAt, state.settings.timezone)}${profile.profileVersionId === state.activeProfileVersionId ? ' · 正在用于填写' : ''}` }));
      const previewButton = el('button', { type: 'button', text: '预览' }); on(previewButton, 'click', () => preview(profile, versionLabel(state, profile.profileVersionId))); row.append(previewButton);
      if (profile.profileVersionId !== state.activeProfileVersionId) row.append(select(profile, '设为填写版本'));
      if (profile !== latest) { const based = el('button', { type: 'button', text: '基于此版本编辑', disabled: occupied }); on(based, 'click', () => onEdit(profile, false)); row.append(based); }
      const exportVersion = el('button', { type: 'button', text: '导出此版本' }); on(exportVersion, 'click', () => { void exportSingleProfile(profile, state.versionNumbers[profile.profileVersionId]!).catch((error: unknown) => toast(describeError(error), 'error')); }); row.append(exportVersion);
      const removeVersion = el('button', { type: 'button', text: '删除版本', disabled: Boolean(state.unreadable), 'data-action': 'delete-version' }); on(removeVersion, 'click', () => { void removeProfile({ kind: 'version', id: profile.profileVersionId }, reload).catch((error: unknown) => toast(describeError(error), 'error')); }); row.append(removeVersion); history.append(row);
    }
    more.append(history); host.append(card);
  }
  const trashCount = state.trash.reduce((sum, entry) => sum + entry.versionIds.length, 0);
  const trash = el('details', { class: 'profile-trash', id: 'profile-trash', ...(options.trashOpen ? { open: true } : {}) }, [el('summary', { text: `回收站（${trashCount} 个版本）` }), el('p', { class: 'hint', text: '不会自动清空。回收站仍占本地空间，彻底删除后才释放正文占用。完整备份包含回收站，不包含草稿。' })]);
  if (state.trash.length) {
    const clear = el('button', { type: 'button', id: 'btn-empty-profile-trash', text: '清空回收站', disabled: Boolean(state.unreadable) }); on(clear, 'click', () => { void purge(null, state, reload); }); trash.append(clear);
    for (const entry of state.trash) {
      const row = el('div', { class: 'version-row', 'data-trash-id': entry.id }, [el('strong', { text: entry.name }), el('p', { class: 'muted', text: `${entry.versions.map((v) => `V${v.number}`).join('、')} · 删除于 ${formatTimestamp(entry.deletedAt, state.settings.timezone)} · ${entry.applicationCount} 条关联投递记录` })]);
      const restore = el('button', { type: 'button', text: '恢复', disabled: Boolean(state.unreadable), 'data-action': 'restore-trash' }); on(restore, 'click', () => { void restoreEntry(entry, reload); });
      const view = el('button', { type: 'button', text: '预览删除的资料' }); on(view, 'click', () => { void send<ProfileFile>('GET_TRASH_PROFILE', { versionId: entry.versionIds.at(-1)! }).then((p) => preview(p, '回收站 · 不可用于填写')).catch((error: unknown) => toast(describeError(error), 'error')); });
      const permanent = el('button', { type: 'button', text: '彻底删除', disabled: Boolean(state.unreadable), 'data-action': 'purge-trash' }); on(permanent, 'click', () => { void purge(entry, state, reload); }); row.append(restore, view, permanent); trash.append(row);
    }
  } else trash.append(el('p', { text: '回收站为空。' }));
  host.append(trash); return host;
}
