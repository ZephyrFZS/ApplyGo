import {expect,it} from 'vitest';
import {createProfileDraft} from '../../src/shared/profile-draft';
import {draftMergeSummary,mergeDrafts,sameDraftContent} from '../../src/shared/drafts-merge';
import type {EditorDraft} from '../../src/shared/types';
function draft(id='d1'):EditorDraft { return {id,name:'虚构草稿',data:createProfileDraft(),revision:1,updatedAt:'2026-12-02T00:00:00.000Z',profileId:null,baseVersionId:null}; }
it('same content skips, different content saves a copy and original is untouched',()=>{
 const local=draft();const same=structuredClone(local);same.revision=9;same.updatedAt='2026-12-02T01:00:00.000Z';
 expect(sameDraftContent(local,same)).toBe(true);
 expect(mergeDrafts([local],[same],'save-as-new')).toMatchObject({added:0,renamed:0,skipped:1});
 same.data.personal.fullName='来自另一台电脑';
 const result=mergeDrafts([local],[same,draft('d2')],'save-as-new');
 expect(result).toMatchObject({added:1,renamed:1,skipped:0});
 expect(result.drafts[0]).toBe(local);expect(local.data.personal.fullName).toBe('');
 expect(result.drafts[1]!.name).toContain('导入副本');expect(result.drafts[1]!.id).not.toBe(local.id);
 expect(mergeDrafts([local],[same],'skip-existing')).toMatchObject({added:0,renamed:0,skipped:1});
});
it('capacity is checked before any import, including preserve-conflict copies',()=>{
 const current=Array.from({length:20},(_,i)=>draft('d'+i));const incoming=draft('d1');incoming.name='不同内容';
 expect(draftMergeSummary(current,[incoming],'save-as-new').capacityExceeded).toBe(true);
 expect(()=>mergeDrafts(current,[incoming],'save-as-new')).toThrow('超过20份');
 expect(current).toHaveLength(20);
 expect(mergeDrafts(current,[incoming],'skip-existing').drafts).toHaveLength(20);
});
it('fact timestamps and version links are not mistaken for business differences',()=>{
 const a=draft();const b=structuredClone(a);b.profileId='old-profile';b.baseVersionId='old-version';
 expect(sameDraftContent(a,b)).toBe(true);
 b.data.customFields=[{id:'c1',type:'text',label:'问卷',aliases:[],value:'答案',fillPolicy:'confirm',confirmedAt:null,applicableDomains:[],sensitive:false,decisionField:false,scope:{kind:'unbound'}}];
 expect(sameDraftContent(a,b)).toBe(false);
});
