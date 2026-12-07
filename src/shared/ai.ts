import { z } from 'zod';
import { CATALOG, getCatalogField } from './field-catalog';
import { knownSectionSchema } from './schemas';
import type { FieldDescriptor, FieldResult, FieldRef } from './types';

export const pageObservationSchema = z.object({
  labelCandidates: z.array(z.string().max(120)).max(8),
  headingCandidates: z.array(z.string().max(120)).max(6),
  owner: z.enum(['applicant', 'third-party', 'unknown']),
  inputType: z.string().max(30).nullable().optional(),
  autocomplete: z.string().max(80).nullable().optional(),
  placeholder: z.string().max(120).nullable().optional(),
}).strict();
export type PageObservation = z.infer<typeof pageObservationSchema>;

export function parseAiEndpoint(raw: string) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.hostname.length>253 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i.test(url.hostname) || url.port || url.username || url.password || url.search || url.hash || !url.pathname.endsWith('/chat/completions')) {
    throw new Error('首版需要HTTPS默认端口的完整chat/completions接口地址，不能包含账号、查询参数或片段');
  }
  return { endpoint: url.href, origin: url.origin, permission: `${url.origin}/*` };
}
export const aiConfigureSchema = z.object({
  remember: z.boolean().optional(), enabled: z.boolean(), endpoint: z.string().max(2048), model: z.string().trim().min(1).max(120).regex(/^[^\r\n]+$/),
  apiKey: z.string().trim().min(8).max(2048).regex(/^[\x21-\x7E]+$/),
}).strict().superRefine((value, context) => { try { parseAiEndpoint(value.endpoint); } catch { context.addIssue({code:'custom',path:['endpoint'],message:'请填写有效HTTPS chat/completions完整地址'}); } });
export type AiConfigure = z.infer<typeof aiConfigureSchema>;
export interface AiStatus { remembered: boolean; enabled: boolean; endpoint: string; model: string; hasKey: boolean; attempts: number; cacheEntries: number }

export const abstractSourceSchema = z.object({ section: knownSectionSchema.exclude(['customFields']), field: z.string().min(1).max(60).regex(/^[A-Za-z][A-Za-z0-9]*$/) }).strict();
export const aiSuggestionSchema = z.object({
  targetId: z.string().min(1).max(120), status: z.enum(['suggested','ambiguous','no_match']),
  source: abstractSourceSchema.nullable(), pageGroupId: z.string().max(120).nullable(), explanation: z.string().max(160),
}).strict().superRefine((value, context)=>{if((value.status==='suggested') !== (value.source!==null)) context.addIssue({code:'custom',message:'只有确定建议可以带来源'});});
export type AiSuggestion = z.infer<typeof aiSuggestionSchema>;
export interface AiTarget { targetId:string; label:string; section:string; kind:string; required:boolean; pageGroupId:string|null; observation:PageObservation|null }
export interface AiUsage { inputTokens:number|null; outputTokens:number|null }
export interface AiBatch { id:string; runId:string; items:AiSuggestion[]; usage:AiUsage; attempts:number }
export const aiResultSchema = z.object({suggestions:z.array(aiSuggestionSchema).max(25)}).strict();
export const aiApplySchema = z.object({ batchId:z.string().max(120), targetId:z.string().max(120), recordId:z.string().max(120).optional(), remember:z.boolean().default(false) }).strict();

export function eligibleAiFields(fields: FieldDescriptor[], results: FieldResult[], emptyOnly = true): FieldDescriptor[] {
  const unresolved = new Set(results.filter(result => ['NO_MATCH','AMBIGUOUS_FIELD'].includes(result.reasonCode)).map(result=>result.fieldId));
  return fields.filter(field => unresolved.has(field.fieldId) && (!emptyOnly || field.empty) && field.visible && !field.disabled && !field.readOnly && !field.sensitive &&
    !['unsupported','checkbox','radio'].includes(field.controlKind) && field.normalizedLabel.length>0 && field.label!=='(未命名字段)');
}
export function aiTarget(field:FieldDescriptor):AiTarget {
  return {targetId:field.fieldId,label:field.label,section:field.section,kind:field.controlKind,required:field.required,pageGroupId:field.recordInstanceId,observation:field.observation??null};
}
export function aiCatalog() {
  return CATALOG.filter(section=>section.section!=='customFields').map(section=>({section:section.section,label:section.label,repeated:section.repeated,
    fields:section.fields.filter(field=>!field.sensitiveAutofill).map(field=>({field:field.field,label:field.label,type:field.valueKind}))}));
}
export function validateAiResult(raw:unknown, targets:AiTarget[]):AiSuggestion[] {
  const result=aiResultSchema.parse(raw), seen=new Set<string>(), byId=new Map(targets.map(target=>[target.targetId,target]));
  const suggestions=result.suggestions.map(item=>{
    const target=byId.get(item.targetId);
    if(!target||seen.has(item.targetId))throw new Error('模型返回了未知或重复字段');
    seen.add(item.targetId);
    if(item.pageGroupId!==null && item.pageGroupId!==target.pageGroupId)throw new Error('模型引用了不属于此字段的经历组');
    if(!item.source)return item;
    const field=getCatalogField(item.source.section,item.source.field);
    if(!field||field.sensitiveAutofill)throw new Error('模型引用了未开放的履历来源');
    const contact=item.source.section==='personal'&&['fullName','phone','email'].includes(item.source.field);
    if((target.section!=='unknown'&&target.section!==item.source.section) || (contact&&target.observation?.owner!=='applicant')) {
      return {...item,status:'ambiguous' as const,source:null,explanation:'本地校验无法确认字段归属，请手动选择资料来源'};
    }
    return item;
  });
  for(const target of targets)if(!seen.has(target.targetId))suggestions.push({targetId:target.targetId,status:'no_match',source:null,pageGroupId:target.pageGroupId,explanation:'模型没有提供此项建议'});
  return suggestions;
}
export function sourceAllowedForTarget(field:FieldDescriptor,source:FieldRef):boolean {
  if(field.sensitive||field.disabled||field.readOnly||!field.visible||field.controlKind==='unsupported')return false;
  if(!getCatalogField(source.section,source.field)||getCatalogField(source.section,source.field)?.sensitiveAutofill)return false;
  if(field.section!=='unknown'&&field.section!==source.section)return false;
  if(source.section==='personal'&&['fullName','phone','email'].includes(source.field)&&field.observation?.owner!=='applicant')return false;
  return true;
}
