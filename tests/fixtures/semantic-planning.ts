import { readFileSync } from 'node:fs';
import { profileFileImportSchema } from '../../src/shared/schemas';
import { synchronizeStandardPolicies } from '../../src/shared/profile-draft';
import { fieldDescriptorSchema, scanResultSchema } from '../../src/shared/protocol';
import type { FieldDescriptor, ProfileFile } from '../../src/shared/types';
import type { PlanOptions } from '../../src/background/planner';
import type { SemanticBinding } from '../../src/shared/semantic-plan';

export function semanticField(patch: Partial<FieldDescriptor> = {}): FieldDescriptor {
 return fieldDescriptorSchema.parse({fieldId:'phone',section:'personal',sectionInstanceId:'personal',recordInstanceId:null,
  label:'联系手机',normalizedLabel:'联系手机',nameHint:null,placeholderHint:null,controlKind:'text',required:false,
  disabled:false,readOnly:false,visible:true,empty:true,maxLength:null,options:[],semanticFingerprint:'semantic-phone',datePart:null,
  datePrecision:null,datePresentValue:null,degreeHint:null,recordIdentityHint:null,unsupportedReason:null,sensitive:false,
  observation:{labelCandidates:['联系手机'],headingCandidates:['基本信息'],owner:'applicant'},...patch});
}
export function semanticOptions(fields: FieldDescriptor[] = [semanticField()]): PlanOptions {
 const profile=profileFileImportSchema.parse(JSON.parse(readFileSync(new URL('../../fixtures/profile.demo.json',import.meta.url),'utf8'))) as ProfileFile;
 synchronizeStandardPolicies(profile.data);
 for(const policy of profile.data.fieldAuthorizations)policy.confirmedAt=profile.createdAt;
 const scan=scanResultSchema.parse({origin:'http://127.0.0.1:4173',routeKey:'/semantic.html',pageTitle:'虚构语义样本',descriptors:fields,
  recordInstances:[],addActions:[],adapterBindings:[],orderFallbackSections:[],jobCandidate:null,adapterId:'generic',adapterVersion:1,
  truncated:false,truncationReason:null,formFingerprint:'semantic-fixture'});
 return {scan,profile,rules:[]};
}
export function semanticBinding(field: FieldDescriptor, source: SemanticBinding['source'] = {section:'personal',field:'phone'}): SemanticBinding {
 return {source,expectedFingerprint:field.semanticFingerprint,pageGroupId:field.recordInstanceId};
}
export const phoneSuggestion = (patch: Record<string, unknown> = {}) => ({targetId:'phone',status:'suggested',source:{section:'personal',field:'phone'},pageGroupId:null,explanation:'模拟语义结果，非质量证据',...patch});
