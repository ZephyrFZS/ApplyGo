import { isIntentTaxonomyLabel } from './intent-taxonomy';
import type { FieldResult } from './types';
export type ResultState = 'ready' | 'attention' | 'verified' | 'confirmed' | 'skipped';
export type ResultGroup = 'ready' | 'profile' | 'mapping' | 'retry' | 'page';
export function resultState(field: FieldResult): ResultState {
  if (field.reviewDecision === 'skip') return 'skipped';
  if (field.reviewDecision === 'keep-web' || field.userResolved === 'page-done') return 'confirmed';
  if (field.outcome === 'filled' || field.outcome === 'unchanged') return 'verified';
  if (field.outcome === 'ready') return 'ready';
  return 'attention';
}
export const resultLabels: Record<ResultState,string> = {ready:'可自动填写',attention:'需要你处理',verified:'已核验',confirmed:'你已确认',skipped:'本次已略过'};
export function resultCounts(fields: FieldResult[]) {
  const counts = {ready:0,attention:0,verified:0,confirmed:0,skipped:0};
  for (const field of fields) counts[resultState(field)]++;
  return {...counts,todo:counts.ready+counts.attention,done:counts.verified+counts.confirmed+counts.skipped,total:fields.length};
}
export const resultGroupLabels:Record<ResultGroup,string>={ready:'可自动填写',profile:'补充或核对履历',mapping:'选择对应资料',retry:'检查网页填写结果',page:'在网页处理或确认'};
export const resultGroupOrder:ResultGroup[]=['ready','profile','mapping','retry','page'];
export function resultGroup(field: FieldResult): ResultGroup {
  if(resultState(field)==='ready')return 'ready';
  if(field.outcome==='preserved')return 'page';
  if(field.detail?.code==='source_unavailable')return 'mapping';
  if(field.detail?.code==='score_system_mismatch')return 'profile';
  if(field.authorizationReason==='UNCONFIRMED'||field.authorizationReason==='SOURCE_MISSING'||['SOURCE_MISSING','PRECISION_MISMATCH','TEXT_TOO_LONG'].includes(field.reasonCode))return 'profile';
  if(field.reasonCode==='NO_MATCH' && isIntentTaxonomyLabel(field.label))return 'page';
  if(['NO_MATCH','AMBIGUOUS_FIELD','AMBIGUOUS_RECORD','RULE_STALE'].includes(field.reasonCode))return 'mapping';
  if(['TIMEOUT','VALIDATION_FAILED','AMBIGUOUS_OPTION','STALE_PAGE'].includes(field.reasonCode))return 'retry';
  return 'page';
}
export function resultHeadline(phase:string,fields:FieldResult[],needsRescan:boolean):string {
  const c=resultCounts(fields);
  if(needsRescan)return '历史结果，需重新扫描';
  if(phase==='scanning')return '正在扫描，尚未写入';
  if(phase==='filling')return '正在填写，结果仍在更新';
  if(phase==='planned')return '已扫描，尚未填写';
  if(phase==='cancelled')return '本轮已停止，已写入的内容不会撤回';
  if(phase==='interrupted'||phase==='failed')return '本轮未完成，请查看原因';
  return c.todo?'本轮填写已结束，仍有待处理项':'本轮没有待处理项，请回网页核对';
}

/** 无显式 filter 时：有待办→需处理；否则已处理；再否则全部（避免空待办首屏）。 */
export function defaultResultFilter(
  fields: FieldResult[],
  requestedFilter?: string | null,
): 'todo' | 'done' | 'all' {
  if (requestedFilter === 'pending' || requestedFilter === 'todo') return 'todo';
  if (requestedFilter === 'done' || requestedFilter === 'completed') return 'done';
  if (requestedFilter === 'all') return 'all';
  const counts = resultCounts(fields);
  if (counts.todo > 0) return 'todo';
  if (counts.done > 0) return 'done';
  return 'all';
}
