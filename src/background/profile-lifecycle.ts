import type { AppState, ProfileTrashEntry } from '../shared/types';
import { availableProfiles, isProfileAvailable, profileMetadata } from '../shared/profile-metadata';
export type ProfileDeleteTarget = { kind: 'profile' | 'version'; id: string };
export type TrashInput = { target: ProfileDeleteTarget; replacementVersionId: string | null; expectedDraftRevision: number | null; expectedDrafts?: Record<string, number>; draftDisposition: 'detach' | 'discard' };
function fail(message: string, code = 'PROFILE_CONFLICT'): never { throw Object.assign(new Error(message), { code }); }
export function deletionImpact(state: AppState, target: ProfileDeleteTarget) {
  const visible = availableProfiles(state);
  const selected = target.kind === 'profile' ? visible.filter((p) => p.profileId === target.id) : visible.filter((p) => p.profileVersionId === target.id);
  if (!selected.length) fail('这份履历已变化或已被删除，请刷新后重试。');
  const first = selected.at(-1)!;
  const kind = target.kind === 'profile' || visible.filter((p) => p.profileId === first.profileId).length === 1 ? 'profile' : 'version';
  const versionIds = selected.map((p) => p.profileVersionId);
  const affectedDrafts = state.editorDrafts.filter((held) => (kind === 'profile' && held.profileId === first.profileId) || (held.baseVersionId && versionIds.includes(held.baseVersionId)) || (held.sourceVersionId && versionIds.includes(held.sourceVersionId)));
  return { profileId: first.profileId, name: first.name, kind: kind as 'profile' | 'version', versionIds, versionCount: selected.length,
    currentAffected: Boolean(state.activeProfileVersionId && versionIds.includes(state.activeProfileVersionId)), draftAffected: affectedDrafts.length > 0,
    draftRevision: affectedDrafts[0]?.revision ?? null, draftRevisions: Object.fromEntries(affectedDrafts.map((draft) => [draft.id, draft.revision])), draftCount: affectedDrafts.length,
    applicationCount: state.applications.filter((app) => app.profileVersionId && versionIds.includes(app.profileVersionId)).length,
  };
}
export function moveProfileToTrash(state: AppState, input: TrashInput, now = new Date().toISOString(), requestId?: string) {
  const impact = deletionImpact(state, input.target);
  if (input.expectedDrafts ? Object.keys(input.expectedDrafts).length !== impact.draftCount || Object.entries(impact.draftRevisions).some(([id, revision]) => input.expectedDrafts![id] !== revision) : impact.draftCount > 1 || (impact.draftAffected && impact.draftRevision !== input.expectedDraftRevision)) fail('关联草稿已变化，请重新查看删除影响。', 'DRAFT_CONFLICT');
  let active = state.activeProfileVersionId;
  if (impact.currentAffected) {
    const replacement = input.replacementVersionId;
    if (replacement && (impact.versionIds.includes(replacement) || !availableProfiles(state).some((p) => p.profileVersionId === replacement))) fail('替代履历已变化，请重新选择。');
    active = replacement;
  }
  const next = structuredClone(state);
  next.editorDrafts = next.editorDrafts.flatMap((held) => {
    if (!(held.id in impact.draftRevisions)) return [held];
    if (input.draftDisposition === 'discard') return [];
    const origin = state.profiles.find((p) => p.profileVersionId === held.baseVersionId || p.profileVersionId === held.sourceVersionId);
    const { sourceVersionId: _, ...rest } = held;
    return [{ ...rest, id: `draft-${crypto.randomUUID()}`, revision: 1, name: `${held.name.slice(0, 180)} · 独立草稿`, profileId: null, baseVersionId: null, updatedAt: now,
      fictional: held.fictional || origin?.source.status === 'fictional' || origin?.source.type === 'demo' }];
  });
  const entry: ProfileTrashEntry = { ...(requestId ? { requestId } : {}), id: `trash-${crypto.randomUUID()}`, profileId: impact.profileId, kind: impact.kind, versionIds: impact.versionIds, deletedAt: now,
    previousActiveVersionId: state.activeProfileVersionId, activeAfterDeletion: active,
    undoSelectionEpoch: state.selectionEpoch + (active !== state.activeProfileVersionId ? 1 : 0),
  };
  next.trash.push(entry); next.activeProfileVersionId = active;
  return { state: next, entry, impact };
}
export function restoreProfileTrash(state: AppState, trashId: string, useVersionId: string | null, undo: boolean, allowUndoSelection = true, now = Date.now()) {
  const entry = state.trash.find((item) => item.id === trashId); if (!entry) fail('这项资料已经恢复或被彻底删除，请刷新。');
  const next = structuredClone(state); next.trash = next.trash.filter((item) => item.id !== trashId);
  if (useVersionId) {
    if (!entry.versionIds.includes(useVersionId)) fail('只能选择本次恢复的版本。');
    next.activeProfileVersionId = useVersionId;
  } else if (undo && allowUndoSelection && now - Date.parse(entry.deletedAt) <= 10_000 && state.selectionEpoch === entry.undoSelectionEpoch && state.activeProfileVersionId === entry.activeAfterDeletion && entry.previousActiveVersionId &&
    !state.recentRuns.some((run) => Date.parse(run.startedAt) >= Date.parse(entry.deletedAt))) next.activeProfileVersionId = entry.previousActiveVersionId;
  return { state: next, entry };
}
export function purgeProfileTrash(state: AppState, trashId: string | null) {
  const entries = trashId ? state.trash.filter((item) => item.id === trashId) : state.trash;
  if (!entries.length) fail('回收站内容已变化，请刷新。');
  const ids = new Set(entries.flatMap((item) => item.versionIds));
  if (state.editorDrafts.some((draft) => [draft.baseVersionId, draft.sourceVersionId].some((id) => id && ids.has(id)))) fail('还有草稿引用这些版本，请先将草稿另存或放弃。');
  const affectedProfiles = new Set(state.profiles.filter((p) => ids.has(p.profileVersionId)).map((p) => p.profileId));
  const remaining = state.profiles.filter((p) => !ids.has(p.profileVersionId));
  const next: AppState = { ...state, ...profileMetadata(state), profiles: remaining, trash: state.trash.filter((item) => !entries.some((entry) => entry.id === item.id)),
    mappings: state.mappings.filter((rule) => rule.recordSelector.kind !== 'record' || !affectedProfiles.has(rule.recordSelector.profileId) || remaining.some((p) => p.profileId === (rule.recordSelector.kind === 'record' ? rule.recordSelector.profileId : '') &&
      (p.data[rule.section as keyof typeof p.data] instanceof Array) && (p.data[rule.section as keyof typeof p.data] as Array<{ id: string }>).some((record) => record.id === (rule.recordSelector.kind === 'record' ? rule.recordSelector.recordId : '')))),
  };
  // Only IDs/sequences survive: never retain a second copy of the deleted personal facts.
  return { state: next, removed: ids.size };
}
export function trashSummaries(state: AppState) {
  return state.trash.map((entry) => { const profile = state.profiles.find((p) => p.profileVersionId === entry.versionIds.at(-1))!; return { ...entry, name: profile.name,
    versions: entry.versionIds.map((id) => ({ id, number: profileMetadata(state).versionNumbers[id]! })),
    applicationCount: state.applications.filter((app) => app.profileVersionId && entry.versionIds.includes(app.profileVersionId)).length,
  }; });
}
/** Explicit capacity-recovery path: no intermediate trash blob is ever persisted. */
export function permanentlyDeleteProfile(state: AppState, input: TrashInput) {
  const moved = moveProfileToTrash(state, input);
  const purged = purgeProfileTrash(moved.state, moved.entry.id);
  return { ...purged, impact: moved.impact };
}
