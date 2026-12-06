import { expect, it, vi } from 'vitest';
import { createEmptyState, migrateState } from '../../src/background/migrations';
import { trashApplication, restoreApplication, purgeApplication } from '../../src/background/application-lifecycle';
import { availableApplications, findApplication } from '../../src/shared/application-metadata';
import { buildRecord, putRecord, applyImport } from '../../src/background/applications';
import { appStateSchema, backupFileImportSchema } from '../../src/shared/schemas';
import { encryptVault, decryptVault } from '../../src/shared/applygo/vault-format';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { saveEditorDraft } from '../../src/background/drafts';
import { createProfile } from '../../src/background/profiles';
const now='2026-11-19T00:00:00.000Z';
async function seed(){const state=createEmptyState();const built=await buildRecord(state,{id:null,company:'虚构公司',role:'产品经理',location:null,sourceUrl:null,canonicalUrl:null,externalJobId:null,profileVersionId:null,status:'planned',blocker:'none',nextAction:'补资料',notes:null},now);return putRecord(state,built.record);}
it('record soft delete/restore preserves exact facts, evidence, timeline and profile data',async()=>{
 const state=await seed(),id=state.applications[0]!.id, before=structuredClone(state); const deleted=trashApplication(state,id,now);
 expect(state).toEqual(before);expect(availableApplications(deleted)).toEqual([]);expect(findApplication(deleted,id)).toBeNull();expect(deleted.applications).toEqual(state.applications);expect(deleted.profiles).toEqual(state.profiles);
 expect(restoreApplication(deleted,id)).toEqual(state);expect(purgeApplication(deleted,id).applications).toEqual([]);expect(purgeApplication(deleted,id).recentRuns).toEqual(state.recentRuns);
});
it('deleted records cannot be edited or silently resurrected via CSV replacement',async()=>{
 const state=await seed(),record=state.applications[0]!, deleted=trashApplication(state,record.id,now);
 expect(()=>putRecord(deleted,{...record,notes:'old editor'})).toThrow(/回收站/);
 const replace=applyImport(deleted,[{...record,notes:'CSV'}],'replace-by-id');expect(replace.skipped).toBe(1);expect(replace.state.applications).toEqual(deleted.applications);expect(availableApplications(replace.state)).toHaveLength(0);
 const copy=applyImport(deleted,[record],'append-as-new');expect(copy.added).toBe(1);expect(availableApplications(copy.state)).toHaveLength(1);expect(availableApplications(copy.state)[0]!.id).not.toBe(record.id);
});
it('V4 migration preserves drafts and all existing data; invalid application trash references fail closed',async()=>{
 const state=await seed();saveEditorDraft(state,{id:'kept-draft',name:'草稿',data:createProfileDraft(),profileId:null,baseVersionId:null,expectedDraftRevision:null});
 const {applicationTrash:_,...old}=state;const result=migrateState({...old,schemaVersion:4});expect(result.status).toBe('ok');if(result.status!=='ok')return;
 expect(result.state).toEqual(state);expect(result.migratedFrom).toBe(4);
 expect(appStateSchema.safeParse({...state,applicationTrash:[{recordId:'missing',deletedAt:now}]}).success).toBe(false);
 expect(appStateSchema.safeParse({...state,applications:[...state.applications,...state.applications]}).success).toBe(false);
 const deleted=trashApplication(state,state.applications[0]!.id,now);expect(backupFileImportSchema.parse({kind:'applygo-backup',schemaVersion:5,exportedAt:now,state:deleted}).state.applicationTrash).toEqual(deleted.applicationTrash);
});
it('profile-purpose ciphertext is authenticated and rejected by backup/local purposes',async()=>{
 const pass='fictional-single-profile-pass';const file=await encryptVault('single profile',pass,'profile');expect(file.purpose).toBe('profile');expect(await decryptVault(file,pass,'profile')).toBe('single profile');
 await expect(decryptVault(file,pass,'backup')).rejects.toThrow(/用途/);await expect(decryptVault(file,pass,'local')).rejects.toThrow(/用途/);await expect(decryptVault(file,'wrong-password-long','profile')).rejects.toThrow(/口令/);
 await expect(decryptVault({...file,purpose:'backup'},pass,'backup')).rejects.toThrow(/口令|损坏/);
});
it('single export contains one version only; imported ciphertext never grants fact confirmation',async()=>{
 vi.resetModules();const data=createProfileDraft();data.personal.fullName='单份验收';const first=createProfile(createEmptyState(),'一份履历',data,undefined,[{section:'personal',field:'fullName'}]);let disk:unknown=first.state;
 vi.stubGlobal('chrome',{storage:{local:{setAccessLevel:async()=>undefined,get:async(key:string)=>({[key]:key==='applykit.state.v1'?disk:undefined}),set:async(values:Record<string,unknown>)=>{if('applykit.state.v1'in values)disk=values['applykit.state.v1'];}}}});
 const storage=await import('../../src/background/storage');await storage.ensureInitialized();try{
  const exchange=await import('../../src/background/profile-exchange');expect(await exchange.exportProfile(first.profileVersionId,false)).toEqual(first.state.profiles[0]);const pass='fictional-profile-export-pass';const file=await exchange.exportProfile(first.profileVersionId,true,pass);const preview=await exchange.previewProfileImport(file,pass);expect(preview.profile.profileVersionId).toBe(first.profileVersionId);expect(preview.scope).toBe('single-profile');expect(preview.profile.data.fieldAuthorizations.every(field=>field.confirmedAt===null)).toBe(true);
  const raw=JSON.parse(await decryptVault(file,pass,'profile'));expect(Object.keys(raw).sort()).toEqual(['exportedAt','kind','profile','schemaVersion']);expect(raw.kind).toBe('applygo-profile-export');expect(raw.profile).toEqual(first.state.profiles[0]);
 }finally{storage.__resetForTests();vi.unstubAllGlobals();}
});
it('restore preview detects a later draft-only change even when state revision is unchanged',async()=>{
 vi.resetModules();let disk:unknown=createEmptyState();vi.stubGlobal('chrome',{storage:{local:{setAccessLevel:async()=>undefined,get:async(key:string)=>({[key]:key==='applykit.state.v1'?structuredClone(disk):undefined}),set:async(values:Record<string,unknown>)=>{if('applykit.state.v1'in values)disk=structuredClone(values['applykit.state.v1']);}}}});
 const storage=await import('../../src/background/storage');await storage.ensureInitialized();try{
  const backups=await import('../../src/background/backups');const pass='fictional-entire-backup-pass';const file=await backups.exportEncryptedBackup(pass);const preview=await backups.previewBackup(file,pass);
  await storage.mutate({requestId:'draft-only',bumpRevision:false},({state})=>{saveEditorDraft(state,{id:'late-draft',name:'迟到输入',data:createProfileDraft(),profileId:null,baseVersionId:null,expectedDraftRevision:null});return{state,data:null};});
  expect((await storage.getState()).revision).toBe(preview.revision);await expect(backups.restoreBackup(preview.previewId,'restore',preview.revision)).rejects.toThrow(/草稿已变化/);expect((await storage.getState()).editorDrafts).toHaveLength(1);
 }finally{storage.__resetForTests();vi.unstubAllGlobals();}
});

it('unchanged autosave preserves revision and timestamp so a restore preview is not invalidated without edits',()=>{const state=createEmptyState();const input={id:'unchanged',name:'原草稿',data:createProfileDraft(),profileId:null,baseVersionId:null,expectedDraftRevision:null};const first=saveEditorDraft(state,input);const second=saveEditorDraft(state,{...input,expectedDraftRevision:first.revision});expect(second).toEqual(first);expect(state.editorDrafts).toHaveLength(1);});
