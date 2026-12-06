import type {FeedbackDetail,CoverageNotice} from './feedback-detail';
import {getSection} from './field-catalog';
import type {FieldResult,ReasonCode} from './types';
/** Only evidence-backed statements. Unknown subcauses use conservative copy. */
export const reasonLabels:Record<ReasonCode,string>={
 READY_TO_FILL:'已找到对应资料，尚未填写。',FILLED_VERIFIED:'已填写并核验。',VALUE_ALREADY_EQUAL:'网页已有相同内容，本次未重复填写。',EXISTING_VALUE:'网页已有不同内容，已保留。请比较后决定是否替换。',
 SOURCE_MISSING:'对应资料暂不可用，请检查履历内容和资料来源。',AMBIGUOUS_FIELD:'暂时无法确定对应哪项履历资料，请选择一下。',AMBIGUOUS_RECORD:'请选择这组内容对应哪一段经历。',AMBIGUOUS_OPTION:'暂时无法确定对应选项，请到网页核对并选择。',UNSUPPORTED_WIDGET:'这项暂时无法自动填写，请在网页中查看并处理。',PRECISION_MISMATCH:'履历中的日期不够完整，暂时无法按网页要求填写。请查看并补充。',TEXT_TOO_LONG:'这段内容超过网页允许的长度，请调整后再填写。',REQUIRES_USER_ACTION:'这项需要你检查处理，请先查看网页内容和要求。',STALE_PAGE:'当前页面或连接已变化，请重新扫描后继续。',VALIDATION_FAILED:'暂时无法确认这项是否填写正确，请先检查网页内容。',TIMEOUT:'未在规定时间内确认完成，请先检查网页，避免重复填写。',USER_CANCELLED:'本轮已停止，已经写入的内容会保留。',NO_MATCH:'暂时没找到可靠的对应关系，请选择履历资料。',RULE_STALE:'之前保存的对应关系已不适用，请重新选择资料。',
};
export const authorizationLabels:Record<NonNullable<FieldResult['authorizationReason']>,string>={
 CONFIRMATION_REQUIRED:'这项需要你确认后才能填写，请先查看拟填写内容。',MANUAL_ONLY:'这项已设为手动填写，请在网页中完成。',UNCONFIRMED:'这项资料尚未确认，请检查内容是否正确。',DOMAIN_MISMATCH:'这项资料尚未获准用于当前网站，请检查填写授权。',SOURCE_MISSING:reasonLabels.SOURCE_MISSING,BLOCKED_TARGET:'此项不能自动填写，请在网页中查看要求。',
};
export function userFieldReason(field:Pick<FieldResult,'reasonCode'|'authorizationReason'> & {detail?:FeedbackDetail}):string {
 const d=field.detail;
 // Authorization cannot be bypassed or contradicted by an unrelated detail.
 if(field.authorizationReason && field.authorizationReason!=='SOURCE_MISSING')return authorizationLabels[field.authorizationReason];
 if(d){
  if(d.code==='date_precision'&&field.reasonCode==='PRECISION_MISMATCH')return d.required==='month'?'网页需要填写年月，履历中只有年份。请补充月份。':d.available==='year'?'网页需要具体日期，履历中只有年份。请补充月份和日期。':'网页需要具体日期，履历中只有年月。请补充日期。';
  if(d.code==='text_length'&&field.reasonCode==='TEXT_TOO_LONG')return `内容长度为${d.length}，超过网页上限${d.limit}。请调整后再填写。`;
  if(field.reasonCode==='REQUIRES_USER_ACTION'){
   if(d.code==='readonly')return '网页将这项设为只读，暂时不能直接编辑。请在网页查看相关要求。';
   if(d.code==='disabled')return '网页暂时禁用了这项内容，请在网页检查是否需要先完成其他步骤。';
   if(d.code==='not_visible')return '这项内容当前不可见，请在网页展开相关区域后重新扫描。';
   if(d.code==='score_system_mismatch')return '网页要求的成绩类型或满分与履历不一致，请核对后手动填写。';
   if(d.code==='present_date')return '履历记录为“至今”，请在网页中选择对应选项。';
  }
  if(field.reasonCode==='SOURCE_MISSING'){
   if(d.code==='value_missing')return '对应履历资料还未填写。如需填写，请先补充；没有相关经历可本次不填。';
   if(d.code==='source_unavailable')return '对应的资料来源暂不可用，请重新选择。';
  }
  if(field.reasonCode==='AMBIGUOUS_OPTION'){
   if(d.code==='option_missing')return '没有找到与履历对应的选项，请在网页核对并选择。';
   if(d.code==='option_multiple')return '有多个选项可能对应，请在网页核对并选择。';
  }
  if(field.reasonCode==='VALIDATION_FAILED'){
   if(d.code==='readback_mismatch')return '填写后读到的内容与预期不一致，请先在网页核对，避免重复填写。';
   if(d.code==='page_validation')return '网页显示了校验提示，请在网页查看并处理。';
  }
 }
 return field.authorizationReason?authorizationLabels[field.authorizationReason]:reasonLabels[field.reasonCode];
}
export function coverageMessages(notices:CoverageNotice[]|undefined):string[]{
 const messages=['仅统计本次发现的字段，请检查网页是否还有其他分区或步骤。'];
 for(const n of notices??[]){
  if(n.code==='embedded_form')messages.push('发现内嵌表单，本次未扫描其中内容，请在网页手动核对。');
  else if(n.code==='scan_limit')messages.push('本次扫描已达到处理上限，结果不包含全部字段，请分步处理并核对。');
  else if(n.code==='unexpanded_section')messages.push(`${getSection(n.section)?.label??'相关分区'}尚未展开字段。请在网页添加需要的经历后重新扫描；没有相关经历可保持不填。`);
 }
 return [...new Set(messages)];
}
