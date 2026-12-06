import { availableProfiles, isProfileAvailable } from '../shared/profile-metadata';
import { DraftConflictError } from '../shared/draft-errors';
import type { AppState, EditorDraft } from '../shared/types';
import { resetImportedFacts } from '../shared/profile-draft';
export function saveEditorDraft(state: AppState, input: Omit<EditorDraft, 'revision' | 'updatedAt'> & { expectedDraftRevision: number | null }): EditorDraft {
  const current = state.editorDrafts.find((draft) => draft.id === input.id);
  if (!current && state.editorDrafts.length >= 20) throw new Error('最多保留 20 份草稿，请先保存为正式履历或放弃不需要的草稿。');
  for (const id of [input.baseVersionId, input.sourceVersionId]) if (id && (!state.profiles.some((p) => p.profileVersionId === id) || !isProfileAvailable(state, id))) throw new DraftConflictError('草稿所依据的版本已删除，请保留为独立草稿或放弃本页。');
  if (input.profileId && !availableProfiles(state).some((p) => p.profileId === input.profileId)) throw new DraftConflictError('所属履历已删除，请处理本页草稿。');
  if (current ? current.revision !== input.expectedDraftRevision : input.expectedDraftRevision !== null) throw new DraftConflictError('草稿已被其他页面修改或删除，请重新打开履历页；不会覆盖其他草稿。');
  const { expectedDraftRevision: _, ...snapshot } = input;
  const data = structuredClone(snapshot.data); resetImportedFacts(data);
  const origin = state.profiles.find((p) => p.profileVersionId === input.sourceVersionId || p.profileVersionId === input.baseVersionId);
  const draft: EditorDraft = { ...snapshot, fictional: snapshot.fictional || current?.fictional || origin?.source.status === 'fictional' || origin?.source.type === 'demo', data, revision: (current?.revision ?? 0) + 1, updatedAt: new Date().toISOString() };
  const comparable = (item: EditorDraft) => JSON.stringify([item.name,item.data,item.profileId,item.baseVersionId,item.sourceVersionId ?? null,item.documentSource ?? null,item.importReview??null,Boolean(item.fictional)]);
  if (current && comparable(current) === comparable(draft)) return current;
  state.editorDrafts = [draft, ...state.editorDrafts.filter((item) => item.id !== draft.id)]; return draft;
}
export function deleteEditorDraft(state: AppState, id: string, revision: number): void {
  const current = state.editorDrafts.find((draft) => draft.id === id);
  if (!current || current.revision !== revision) throw new DraftConflictError('草稿已变化，请重新打开履历页后再放弃。');
  state.editorDrafts = state.editorDrafts.filter((draft) => draft.id !== id);
}
export function finishEditorDraft(state: AppState, id?: string, baseVersionId?: string, profileId?: string, expectedRevision?: number): void {
  if (!id) return;
  const current = state.editorDrafts.find((draft) => draft.id === id);
  if (!current || current.revision !== expectedRevision) throw new DraftConflictError('草稿已被其他页面保存或放弃，请重新加载。');
  if (profileId) {
    const latest = availableProfiles(state).filter((profile) => profile.profileId === profileId).at(-1);
    if (!baseVersionId || latest?.profileVersionId !== baseVersionId) throw new Error('原档案已更新，请对照新版本处理此草稿，未覆盖任何资料。');
  }
  if(current.importReview&&(current.importReview.records.length||current.importReview.unresolvedBlocks.length)){const {sourceVersionId:_,...saved}=current;state.editorDrafts=state.editorDrafts.map(draft=>draft.id===id?{...saved,profileId:null,baseVersionId:null,name:current.name.startsWith('待补全 · ')?current.name:`待补全 · ${current.name.slice(0,194)}`,revision:current.revision+1,updatedAt:new Date().toISOString()}:draft);return;}
  state.editorDrafts = state.editorDrafts.filter((draft) => draft.id !== id);
}
/** Retained pending work continues the saved profile, rather than creating duplicate profiles. */
export function linkPendingDraft(state:AppState,id:string|undefined,versionId:string):void{
 const pending=state.editorDrafts.find(draft=>draft.id===id),profile=state.profiles.find(profile=>profile.profileVersionId===versionId);
 if(pending?.importReview&&profile)Object.assign(pending,{profileId:profile.profileId,baseVersionId:profile.profileVersionId,sourceVersionId:profile.profileVersionId,name:profile.name});
}
