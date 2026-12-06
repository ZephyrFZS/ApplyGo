import {derivationVersionFor} from '../../src/shared/fact-resolution';
import {test,expect} from '@playwright/test';
import {mkdtempSync,mkdirSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {createProfileDraft} from '../../src/shared/profile-draft';
import {appUrl,callBackground,getState,launchExtension,ROOT} from './helpers';
import type {ProfileData} from '../../src/shared/types';
const recordId=(name:string)=>'r-'+Buffer.from(name).toString('hex');
const work=(id:string,start:number,end:number)=>({id:recordId(id),company:id,department:null,title:'产品经理',city:null,startDate:{year:start},endDate:{year:end},description:null});
const edu=(id:string,end:number)=>({id:recordId(id),school:id,department:null,degreeLevel:'master' as const,enrollmentStatus:'enrolled' as const,major:null,startDate:{year:2025},endDate:{year:end},gpa:null,gpaScale:null,description:null});
async function setup(data:ProfileData){const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-facts-ui-')),false);const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await callBackground(app,'CREATE_PROFILE',{name:'虚构规则验收',data,reviewedSources:[],expectedRevision:(await getState(app)).revision});await app.reload();await app.getByRole('button',{name:'编辑',exact:true}).click();return {f,app};}
function base(){const d=createProfileDraft();d.personal.fullName='虚构规则用户';d.personal.email='old@example.com';return d;}
const derivedSelector=(field:string)=>`.editor-derived-review[data-source-key='${JSON.stringify(['personal',null,field])}']`;
test('最近公司按正式工作时间，学历和英语来源选择后即时更新，推导确认单独保存',async()=>{
 const d=base();d.workExperiences=[{...work('旧正式公司',2020,2022),primary:true},work('新正式公司',2023,2025)];d.internships=[work('新实习公司',2025,2026)];d.education=[edu('硕士甲校',2027),{...edu('硕士乙校',2028),primary:true}];d.languages=[{id:'four',language:'英语',certificate:'CET-4',score:'480',examDate:{year:2021}},{id:'six',language:'英语',certificate:'CET-6',score:'550',examDate:{year:2024}}];
 const {f,app}=await setup(d);try{
  await expect(app.locator('#fact-resolution-notes')).toContainText('最高学历详情没有唯一来源');await expect(app.locator(derivedSelector('highestEducationEndDate'))).toHaveCount(0);
  await app.locator('#fact-source-bindings > summary').click();await app.locator('[data-path="personal.highestEducationRecordId"]').selectOption(recordId('硕士乙校'));await app.locator('[data-path="personal.englishLanguageRecordId"]').selectOption('six');
  await expect(app.locator('#fact-resolution-notes')).not.toContainText('没有唯一来源');await app.locator('#derived-review-options > summary').click();
  await expect(app.locator('#derived-review-checks label').filter({hasText:'最近公司 = 新正式公司'})).toHaveCount(1);await expect(app.locator('#derived-review-checks label').filter({hasText:'最近实习单位 = 新实习公司'})).toHaveCount(1);
  await expect(app.locator('#derived-review-checks label').filter({hasText:'英语等级成绩 = 550'})).toHaveCount(1);await expect(app.locator('#derived-review-checks label').filter({hasText:'最高学历毕业时间 = 2028'})).toHaveCount(1);
  await app.locator(derivedSelector('highestEducationEndDate')).check();await app.locator(derivedSelector('englishScore')).check();await app.locator('#btn-save-profile').click();await expect(app.locator('#view-profiles')).toBeVisible();const saved=(await getState(app)).profiles.at(-1)!;
  expect(saved.data.personal.highestEducationRecordId).toBe(recordId('硕士乙校'));expect(saved.data.personal.englishLanguageRecordId).toBe('six');for(const field of ['englishScore','highestEducationEndDate'])expect(saved.data.fieldAuthorizations.find(p=>p.source.field===field)).toMatchObject({derivationVersion:derivationVersionFor({section:'personal',field}),confirmedAt:expect.any(String)});
 }finally{await f.context.close();}
});
test('改履历名称保留核对，改邮箱只使邮箱失效，界面重绘不清空无关核对',async()=>{
 const {f,app}=await setup(base());try{
  await app.locator('#review-standard-facts').check();await expect(app.locator('#review-standard-facts')).toBeChecked();await app.locator('[data-path="name"]').fill('重命名不改事实');await expect(app.locator('#review-standard-facts')).toBeChecked();
  await app.getByLabel('邮箱',{exact:true}).fill('changed@example.com');await expect(app.locator('#review-standard-facts')).toHaveJSProperty('indeterminate',true);await expect(app.locator('#review-selection-status')).toContainText('1/2');
  await app.getByRole('button',{name:'新增项目经历',exact:true}).click();await app.getByLabel('项目名称',{exact:true}).fill('虚构项目');await expect(app.locator('#review-selection-status')).toContainText('1/3');
  await app.locator('#btn-save-profile').click();await expect(app.locator('#view-profiles')).toBeVisible();const data=(await getState(app)).profiles.at(-1)!.data;expect(data.fieldAuthorizations.find(p=>p.source.field==='fullName')?.confirmedAt).not.toBeNull();expect(data.fieldAuthorizations.find(p=>p.source.field==='email')?.confirmedAt).toBeNull();
 }finally{await f.context.close();}
});
test('未知工作状态不等于没有工作；冲突明确提示；不同日期精度可保存',async()=>{
 const d=base();d.workExperiences=[{...work('日期精度公司',2026,2026),startDate:{year:2026,month:9}}];const {f,app}=await setup(d);try{
  await app.locator('[data-path="personal.noWorkExperience"]').selectOption('true');await expect(app.locator('#fact-resolution-notes')).toContainText('冲突');await expect(app.locator(derivedSelector('noWorkExperience'))).toHaveCount(0);
  await expect(app.locator('#fact-resolution-notes')).toContainText('日期精度不同');const out=path.resolve(ROOT,'../../outputs/validation');mkdirSync(out,{recursive:true});await app.locator('#fact-resolution-notes').screenshot({path:path.join(out,'ApplyGo-0.16.0-fact-conflicts.png')});
  await app.locator('[data-path="personal.noWorkExperience"]').selectOption('');await expect(app.locator('#fact-resolution-notes')).not.toContainText('冲突');await app.locator('#btn-save-profile').click();await expect(app.locator('#view-profiles')).toBeVisible();expect((await getState(app)).profiles.at(-1)!.data.workExperiences?.[0]?.endDate).toEqual({year:2026});
 }finally{await f.context.close();}
});
