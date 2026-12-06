import {expect,it} from 'vitest';
import {customFieldSchema,profileDataSchema} from '../../src/shared/schemas';
import {createProfileDraft} from '../../src/shared/profile-draft';
import {questionScopeAllowed,questionScopeIdentity} from '../../src/shared/question-scope';
import {prepareLegacyQuestionCopy} from '../../src/shared/rollback-compat';
import type {CustomField} from '../../src/shared/types';
const scoped:CustomField={id:'c1',label:'动机',aliases:[],type:'text',value:'虚构A单位',fillPolicy:'auto',confirmedAt:'2026-12-02T00:00:00.000Z',sensitive:false,decisionField:false,applicableDomains:[],scope:{kind:'application',key:'a'.repeat(64),label:'A单位'}};
it('scope survives schema/export data and missing context never permits reuse',()=>{
 const data=createProfileDraft();data.personal.fullName='虚构范围用户';data.customFields=[scoped];
 expect(profileDataSchema.parse(data).customFields[0]!.scope).toEqual(scoped.scope);
 expect(questionScopeAllowed(scoped)).toBe(false);
 expect(questionScopeAllowed(scoped,['a'.repeat(64)])).toBe(true);
 expect(questionScopeAllowed(scoped,['b'.repeat(64)])).toBe(false);
 expect(customFieldSchema.safeParse({...scoped,scope:{kind:'application',key:'host.invalid',label:'假标识'}}).success).toBe(false);
 expect(questionScopeIdentity(scoped)).toBe(questionScopeIdentity({...scoped,scope:{kind:'application',key:'a'.repeat(64),label:'不同显示文字'}}));
});
it('legacy recovery copy removes new scope only on copy, forcing affected answers manual',()=>{
 const data=createProfileDraft();data.customFields=[scoped,{...scoped,id:'legacy',scope:undefined}];
 const copy=prepareLegacyQuestionCopy({profiles:[{data}],editorDrafts:[{data}]});
 for(const entry of [...copy.profiles,...copy.editorDrafts]){
  expect(entry.data.customFields[0]).not.toHaveProperty('scope');
  expect(entry.data.customFields[0]).toMatchObject({fillPolicy:'manual',confirmedAt:null,value:'虚构A单位'});
  expect(entry.data.customFields[1]!.fillPolicy).toBe('auto');
 }
 expect(data.customFields[0]!.scope).toBeDefined();expect(data.customFields[0]!.fillPolicy).toBe('auto');
});
