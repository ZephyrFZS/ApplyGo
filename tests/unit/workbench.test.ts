import { describe, expect, it } from 'vitest';
import { unfinishedRuns, dueApplications, defaultReviewRun, recentRunsNewestFirst } from '../../src/shared/workbench';
import { applicationRecordSchema } from '../../src/shared/schemas';
import type { RunReport, ApplicationRecord } from '../../src/shared/types';
const run = (id:string, date:string, pending=true, extra:Partial<RunReport>={}): RunReport => ({homePageKey:'a'.repeat(64),id,profileVersionId:'profile-a',applicationId:null,origin:'https://example.com',routeKey:'/resume/edit',phase:'planned',startedAt:date,finishedAt:null,modelCalls:0,fields:pending?[{fieldId:'a',outcome:'pending',reasonCode:'SOURCE_MISSING'} as RunReport['fields'][number]]:[],...extra});
describe('首页续办',()=>{
 it('最新一轮已完成时不让旧待办复活，并保留不同岗位',()=>{
  const old=run('old','2026-11-20T00:00:00Z'); const done=run('new','2026-11-21T00:00:00Z',false);
  expect(unfinishedRuns([old,done])).toEqual([]);
  expect(unfinishedRuns([old,done,run('other','2026-11-22T00:00:00Z',true,{applicationId:'another-job'})]).map(r=>r.id)).toEqual(['other']);
 });
 it('身份不明的详情页不按截断URL误合并；停止续办不删历史',()=>{
  const a=run('a','2026-11-20T00:00:00Z',true,{routeKey:'/apply',homePageKey:undefined}),b=run('b','2026-11-21T00:00:00Z',true,{routeKey:'/apply',homePageKey:undefined});
  expect(unfinishedRuns([a,b])).toHaveLength(2);
  const dismissed=run('new','2026-11-22T00:00:00Z',true,{homeDismissed:true});
  expect(unfinishedRuns([run('old','2026-11-21T00:00:00Z'),dismissed])).toEqual([]);
 });
 it('本人已在网页完成的项不继续催办',()=>{const r=run('r','2026-11-21T00:00:00Z');r.fields[0]!.userResolved='page-done';expect(unfinishedRuns([r])).toEqual([])});
});
describe('填写结果默认与以往列表',()=>{
 it('有未结时默认打开最近未结，而不是已完成的更新一轮',()=>{
  const done=run('done','2026-11-22T00:00:00Z',false,{applicationId:'job-a',homePageKey:'b'.repeat(64)});
  const open=run('open','2026-11-21T00:00:00Z',true,{applicationId:'job-b',homePageKey:'c'.repeat(64)});
  expect(defaultReviewRun([open,done])?.id).toBe('open');
 });
 it('无未结时打开时间最近的一轮；列表按新到旧',()=>{
  const a=run('a','2026-11-20T00:00:00Z',false);
  const b=run('b','2026-11-21T00:00:00Z',false,{homePageKey:'d'.repeat(64)});
  expect(defaultReviewRun([a,b])?.id).toBe('b');
  expect(recentRunsNewestFirst([a,b]).map((item)=>item.id)).toEqual(['b','a']);
  expect(defaultReviewRun([])).toBeNull();
 });
});
const app=(extra:Partial<ApplicationRecord>={}):ApplicationRecord=>({id:'app',status:'applied',followUpDate:'2026-11-23',submissionEvidence:{kind:'user-confirmed',confirmedAt:'2026-11-20T00:00:00Z',successSeen:true,note:null},...extra} as ApplicationRecord);
it('跟进只使用本人提交证据及明确日期，忽略未来/取消/结束',()=>{
 expect(dueApplications([app(),app({id:'future',followUpDate:'2026-11-24'}),app({id:'cancel',followUpDate:null}),app({id:'closed',status:'closed'}),app({id:'imported',submissionEvidence:{kind:'imported',confirmedAt:'2026-11-20T00:00:00Z',successSeen:true,note:null}})],'2026-11-23').map(a=>a.id)).toEqual(['app']);
});
it('跟进日期合同拒绝不存在的日期',()=>{expect(applicationRecordSchema.shape.followUpDate.safeParse('2026-02-30').success).toBe(false)});
