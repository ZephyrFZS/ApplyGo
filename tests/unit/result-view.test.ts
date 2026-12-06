import {expect,it} from 'vitest';
import {defaultResultFilter,resultCounts,resultState,resultGroup,resultHeadline} from '../../src/shared/result-view';
import {isOpenTodo} from '../../src/shared/run-feedback';
import {fieldResultSchema} from '../../src/shared/schemas';
import type {FieldResult} from '../../src/shared/types';
const field=(outcome:FieldResult['outcome'],extra:Partial<FieldResult>={}):FieldResult=>({fieldId:'f',section:'personal',source:null,label:'示例',elapsedMs:0,outcome,reasonCode:'NO_MATCH',...extra});
it('所有字段可加和，扫描可填项不消失，保留原值未决定仍需处理',()=>{
 const fields=[...Array.from({length:6},()=>field('ready')),...Array.from({length:11},()=>field('pending'))];expect(resultCounts(fields)).toMatchObject({ready:6,attention:11,todo:17,done:0,total:17});
 expect(resultState(field('preserved'))).toBe('attention');expect(isOpenTodo(field('preserved'))).toBe(true);
});
it('本人决定不伪装执行回读，略过和保留可撤销',()=>{
 const retained=field('preserved',{reviewDecision:'keep-web'}),skip=field('failed',{reviewDecision:'skip'}),manual=field('pending',{userResolved:'page-done'});
 expect(resultCounts([retained,skip,manual,field('filled'),field('unchanged')])).toMatchObject({confirmed:2,skipped:1,verified:2,todo:0,total:5});
 expect(isOpenTodo(retained)).toBe(false);delete retained.reviewDecision;expect(isOpenTodo(retained)).toBe(true);expect(skip.outcome).toBe('failed');
});
it('日期和长文有资料修复分组，缺来源不能伪装为可填',()=>{
 expect(resultGroup(field('pending',{reasonCode:'PRECISION_MISMATCH'}))).toBe('profile');expect(resultGroup(field('pending',{reasonCode:'TEXT_TOO_LONG'}))).toBe('profile');expect(resultGroup(field('failed',{reasonCode:'TIMEOUT'}))).toBe('retry');
});
it('执行结束和待办清零都不承诺网页填完或可提交',()=>{
 expect(resultHeadline('completed',[field('failed')],false)).toContain('仍有待处理');expect(resultHeadline('completed',[field('filled')],false)).toContain('回网页核对');expect(resultHeadline('planned',[],false)).toContain('尚未填写');expect(resultHeadline('completed',[],true)).toContain('历史结果');
});
it('决策元数据兼容旧字段并只接受明确枚举',()=>{
 expect(fieldResultSchema.safeParse(field('pending')).success).toBe(true);expect(fieldResultSchema.safeParse(field('preserved',{reviewDecision:'keep-web'})).success).toBe(true);expect(fieldResultSchema.safeParse({...field('pending'),reviewDecision:'verified'}).success).toBe(false);
});
it('无显式筛选时有待办进需处理，无待办进已处理避免空首屏',()=>{
 expect(defaultResultFilter([field('pending')])).toBe('todo');
 expect(defaultResultFilter([field('filled')])).toBe('done');
 expect(defaultResultFilter([])).toBe('all');
 expect(defaultResultFilter([field('filled')],'todo')).toBe('todo');
});
