import { expect, it } from 'vitest';
import { createEmptyState, migrateState } from '../../src/background/migrations';
import { saveEditorDraft, finishEditorDraft } from '../../src/background/drafts';
import { profileDataSchema, editorDraftInputSchema } from '../../src/shared/schemas';
import { createProfileDraft, synchronizeStandardPolicies } from '../../src/shared/profile-draft';
import { createProfile } from '../../src/background/profiles';
import { deletionImpact, moveProfileToTrash } from '../../src/background/profile-lifecycle';
const input = (id: string) => ({ id, name: id, data: createProfileDraft(), profileId: null, baseVersionId: null, expectedDraftRevision: null });
it('V3 single draft migrates without changing facts, revisions, IDs, deletion metadata or selection', () => {
 const current = createEmptyState(); const draft = saveEditorDraft(current, input('legacy'));
 const { editorDrafts: _, applicationTrash: _apps, ...old } = current;
 const result = migrateState({ ...old, schemaVersion: 3, editorDraft: draft });
 expect(result.status).toBe('ok'); if (result.status !== 'ok') return;
 expect(result.state.editorDrafts).toEqual([draft]); expect(result.state.schemaVersion).toBe(5); expect(result.migratedFrom).toBe(3);
});
it('independent revisions do not conflict, consuming one draft preserves the other', () => {
 const state = createEmptyState(); saveEditorDraft(state, input('a')); saveEditorDraft(state, input('b'));
 saveEditorDraft(state, { ...input('a'), name: 'a updated', expectedDraftRevision: 1 });
 expect(state.editorDrafts.map((draft) => [draft.id, draft.revision])).toEqual([['a',2],['b',1]]);
 expect(() => finishEditorDraft(state, 'a', undefined, undefined, 1)).toThrow();
 finishEditorDraft(state, 'a', undefined, undefined, 2); expect(state.editorDrafts.map((draft) => draft.id)).toEqual(['b']);
});
it('20-draft limit preserves existing content and permits updating existing draft', () => {
 const state = createEmptyState(); for (let i=0;i<20;i++) saveEditorDraft(state, input(`draft-${i}`));
 expect(() => saveEditorDraft(state,input('overflow'))).toThrow(/20/); expect(state.editorDrafts).toHaveLength(20);
 expect(saveEditorDraft(state,{ ...input('draft-0'),name:'updated',expectedDraftRevision:1 }).revision).toBe(2);
});
it('deletion protects every affected draft with per-ID revision checks and preserves unrelated draft', () => {
 const data = createProfileDraft(); data.personal.fullName = '虚构验收'; const { state,profileVersionId } = createProfile(createEmptyState(),'履历',data);
 const profileId = state.profiles[0]!.profileId;
 for (const id of ['a','b']) saveEditorDraft(state,{...input(id),profileId,baseVersionId:profileVersionId});
 saveEditorDraft(state,input('unrelated'));
 const target = {kind:'profile' as const,id:profileId}; const impact=deletionImpact(state,target);
 const payload={target,replacementVersionId:null,expectedDraftRevision:impact.draftRevision,expectedDrafts:impact.draftRevisions,draftDisposition:'detach' as const};
 saveEditorDraft(state,{...input('a'),name:'updated',profileId,baseVersionId:profileVersionId,expectedDraftRevision:1});
 expect(()=>moveProfileToTrash(state,payload)).toThrow(/草稿已变化/);
 const moved=moveProfileToTrash(state,{...payload,expectedDrafts:deletionImpact(state,target).draftRevisions});
 expect(moved.state.editorDrafts).toHaveLength(3); expect(moved.state.editorDrafts.every((draft)=>draft.profileId===null)).toBe(true);
 expect(moved.state.editorDrafts.find((draft)=>draft.id==='unrelated')).toEqual(state.editorDrafts.find((draft)=>draft.id==='unrelated'));
 expect(moved.state.editorDrafts.some((draft)=>draft.id==='a'||draft.id==='b')).toBe(false);
});

it('incomplete email, URL, numeric preference and domain stay exactly in drafts but cannot become formal facts', () => {
 const state=createEmptyState();const pending=input('incomplete');pending.data.personal.email='half@';pending.data.personal.phone='1';pending.data.personal.homepage='https:';pending.data.preferences.daysPerWeek=9;
 synchronizeStandardPolicies(pending.data); pending.data.fieldAuthorizations[0]!.applicableDomains=['https://unfinished'];expect(editorDraftInputSchema.safeParse(pending).success).toBe(true);const saved=saveEditorDraft(state,pending);
 expect(saved.data.personal.email).toBe('half@');expect(saved.data.personal.phone).toBe('1');expect(saved.data.personal.homepage).toBe('https:');expect(saved.data.preferences.daysPerWeek).toBe(9);expect(saved.data.fieldAuthorizations[0]!.applicableDomains).toEqual(['https://unfinished']);expect(profileDataSchema.safeParse(saved.data).success).toBe(false);
});
