import {it,expect} from 'vitest';
import {feedbackDetailSchema,coverageNoticeSchema} from '../../src/shared/feedback-detail';
import {fieldResultSchema,profileFileImportSchema,backupFileImportSchema} from '../../src/shared/schemas';
import {fieldDescriptorSchema,scanResultSchema,executionOutcomeSchema} from '../../src/shared/protocol';
import {projectValue} from '../../src/shared/projection';
import {getCatalogField,readFieldValue} from '../../src/shared/field-catalog';
import {userFieldReason,coverageMessages} from '../../src/shared/user-feedback';
import {createEmptyState} from '../../src/background/migrations';
import {planRun} from '../../src/background/planner';
import {readFileSync} from 'node:fs';
import type {ProfileFile} from '../../src/shared/types';
const profile=profileFileImportSchema.parse(JSON.parse(readFileSync('fixtures/profile.demo.json','utf8'))) as ProfileFile;
const descriptor=fieldDescriptorSchema.parse({fieldId:'f',section:'personal',sectionInstanceId:'s',recordInstanceId:null,label:'姓名',normalizedLabel:'姓名',nameHint:null,placeholderHint:null,controlKind:'text',required:false,disabled:false,readOnly:false,visible:true,empty:true,maxLength:1,options:[],semanticFingerprint:'f',datePart:null,datePrecision:null,datePresentValue:null,degreeHint:null,recordIdentityHint:null,unsupportedReason:null,sensitive:false});
const scan=(field=descriptor)=>scanResultSchema.parse({routeKey:'/form',origin:'https://example.test',pageTitle:'fixture',descriptors:[field],recordInstances:[],addActions:[],adapterBindings:[],orderFallbackSections:[],jobCandidate:null,adapterId:'generic',truncated:false,truncationReason:null,formFingerprint:'f'});
it('schema仅允许安全细因、精度和长度，不接纳网页正文/账号或任意参数',()=>{
 const detail={code:'date_precision',stage:'plan',required:'day',available:'month'};
 expect(feedbackDetailSchema.safeParse(detail).success).toBe(true);
 for(const bad of [{...detail,currentValue:'PRIVATE'},{...detail,code:'raw_page_message'},{code:'text_length',stage:'plan',length:-1,limit:10}])expect(feedbackDetailSchema.safeParse(bad).success).toBe(false);
 const field={fieldId:'f',section:'education',source:null,outcome:'pending',reasonCode:'PRECISION_MISMATCH',label:'毕业时间',elapsedMs:0};
 expect(fieldResultSchema.parse(field).detail).toBeUndefined();expect(fieldResultSchema.parse({...field,detail}).detail).toEqual(detail);
 expect(executionOutcomeSchema.parse({fieldId:'f',outcome:'failed',reasonCode:'VALIDATION_FAILED',elapsedMs:1,message:'transient',detail:{code:'readback_mismatch',stage:'verify'}}).detail?.stage).toBe('verify');
});
it('投影在产生原因处附精度/长度，不从调试串推测',()=>{
 const date=projectValue({kind:'date',value:{year:2026}}, {...descriptor,controlKind:'date'},getCatalogField('education','endDate')!);
 expect(date).toMatchObject({ok:false,detail:{code:'date_precision',required:'day',available:'year',stage:'plan'}});
 const month=projectValue({kind:'date',value:{year:2026}}, {...descriptor,controlKind:'month'},getCatalogField('education','endDate')!);
 expect(month).toMatchObject({ok:false,detail:{required:'month',available:'year'}});
 const length=projectValue(readFieldValue(profile.data,{section:'personal',field:'fullName'}),descriptor,getCatalogField('personal','fullName')!);
 expect(length).toMatchObject({ok:false,detail:{code:'text_length',length:3,limit:1}});
});
it('计划分清禁用/只读/不可见，保留投影细因而不保存原文',()=>{
 for(const [code,patch] of [['readonly',{readOnly:true}],['disabled',{disabled:true}],['not_visible',{visible:false}]] as const){const result=planRun({scan:scan({...descriptor,...patch}),profile,rules:[]});expect(result.results[0]?.detail).toEqual({code,stage:'plan'});}
});
it('细因只解释匹配的粗码，授权优先且旧报告保守',()=>{
 expect(userFieldReason({reasonCode:'PRECISION_MISMATCH',detail:{code:'date_precision',stage:'plan',required:'month',available:'year'}})).toContain('补充月份');
 expect(userFieldReason({reasonCode:'REQUIRES_USER_ACTION',detail:{code:'readonly',stage:'execute'}})).toContain('只读');
 expect(userFieldReason({reasonCode:'VALIDATION_FAILED',detail:{code:'page_validation',stage:'verify'}})).toContain('校验提示');
 expect(userFieldReason({reasonCode:'NO_MATCH',detail:{code:'readonly',stage:'execute'}})).not.toContain('只读');
 expect(userFieldReason({reasonCode:'REQUIRES_USER_ACTION',authorizationReason:'MANUAL_ONLY',detail:{code:'readonly',stage:'plan'}})).toContain('设为手动');
});
it('扫描范围提示有明确范围且不添加字段数，未知历史不声称全覆盖',()=>{
 expect(coverageNoticeSchema.safeParse({code:'unexpanded_section',section:'education',heading:'PRIVATE'}).success).toBe(false);
 expect(coverageMessages(undefined)).toHaveLength(1);
 const messages=coverageMessages([{code:'embedded_form'},{code:'scan_limit'},{code:'unexpanded_section',section:'awards'}]);
 expect(messages.join('')).toContain('未扫描其中内容');expect(messages.join('')).toContain('达到处理上限');expect(messages.join('')).toContain('获奖');
});

it('新细因随完整备份往返，旧报告不要求新字段，记录中没有原始网页值',()=>{
 const state=createEmptyState();state.recentRuns=[{id:'run-fixture',profileVersionId:'version-fixture',applicationId:null,origin:'https://example.test',routeKey:'/form',phase:'completed',startedAt:'2026-11-23T00:00:00Z',finishedAt:'2026-11-23T00:00:01Z',modelCalls:0,fields:[{fieldId:'f',section:'personal',source:null,outcome:'failed',reasonCode:'VALIDATION_FAILED',label:'姓名',elapsedMs:1,stage:'verify',detail:{code:'readback_mismatch',stage:'verify'}}]}];
 const file={kind:'applygo-backup',schemaVersion:5,exportedAt:'2026-11-23T00:00:01Z',state};const parsed=backupFileImportSchema.parse(JSON.parse(JSON.stringify(file)));expect(parsed.state.recentRuns[0]?.fields[0]?.detail).toEqual({code:'readback_mismatch',stage:'verify'});
 const field=state.recentRuns[0]!.fields[0]!;delete field.detail;delete field.stage;expect(backupFileImportSchema.safeParse(file).success).toBe(true);
});
