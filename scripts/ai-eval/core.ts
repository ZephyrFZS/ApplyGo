import { createHash } from 'node:crypto';
import { z } from 'zod';
import { abstractSourceSchema, aiCatalog, aiTarget, eligibleAiFields, sourceAllowedForTarget } from '../../src/shared/ai';
import { CATALOG, getCatalogField } from '../../src/shared/field-catalog';
export { aiCatalog };
import { fieldDescriptorSchema } from '../../src/shared/protocol';
import { matchField } from '../../src/shared/matching';
import { normalizeLabel } from '../../src/shared/normalize';
import { profileFileImportSchema } from '../../src/shared/schemas';

const id=z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/);
export const splitSchema=z.enum(['development','validation','holdout']);
export type Split=z.infer<typeof splitSchema>;
const source=abstractSourceSchema.refine(ref=>Boolean(getCatalogField(ref.section,ref.field)),'目录中不存在该来源');
export const labelSchema=z.object({decision:z.enum(['match','abstain']),source:source.nullable(),
  handling:z.enum(['suggest','manual','blocked']),reason:z.string().min(1).max(400)}).strict()
  .refine(x=>(x.decision==='match')===(x.source!==null),'match必须有来源，abstain不得有来源');
const reviewSchema=z.object({reviewer:id,actorType:z.literal('human'),at:z.string().datetime(),
  verdict:z.enum(['approve','reject','needs-evidence']),label:labelSchema.nullable(),note:z.string().min(1).max(500)}).strict()
  .refine(x=>(x.verdict==='approve')===(x.label!==null),'批准必须提交明确标签，其他状态不得提交标签');
const sampleSchema=z.object({id,split:splitSchema,provenance:z.object({kind:z.enum(['synthetic','redacted-real']),family:id,group:id,reference:z.string().min(1).max(200),privacyReviewed:z.literal(true)}).strict(),
  risk:z.enum(['normal','high']),descriptor:fieldDescriptorSchema,proposal:labelSchema,reviews:z.array(reviewSchema).max(20)}).strict();
const runnerSchema=z.object({kind:z.enum(['local','recorded-model','simulation']),name:z.string().min(1).max(120),promptDigest:z.string().length(64).nullable(),at:z.string().datetime()}).strict();
export const datasetSchema=z.object({kind:z.literal('applygo-ai-eval-dataset'),version:z.literal(1),catalogDigest:z.string().length(64),
  samples:z.array(sampleSchema).min(1).max(5000),prelabelHistory:z.array(z.object({artifactDigest:z.string().length(64),runner:runnerSchema,sampleIds:z.array(id).min(1).max(5000)}).strict()).max(50).optional()}).strict();
export type Dataset=z.infer<typeof datasetSchema>;
export type Label=z.infer<typeof labelSchema>;
export const canonical=(value:unknown):string=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v);
export const digest=(value:unknown)=>createHash('sha256').update(canonical(value)).digest('hex');
export const catalogDigest=()=>digest(CATALOG);
export const sampleDigest=(sample:Dataset['samples'][number])=>digest({id:sample.id,split:sample.split,provenance:sample.provenance,risk:sample.risk,descriptor:sample.descriptor,proposal:sample.proposal});
export function validateDataset(raw:unknown):Dataset{
  const data=datasetSchema.parse(raw);
  if(data.catalogDigest!==catalogDigest())throw new Error('字段目录版本已变化，必须复核样本');
  const ids=new Set<string>(),groups=new Map<string,Split>(),families=new Map<string,Split>(),duplicates=new Map<string,Split>();
  for(const s of data.samples){
    if(ids.has(s.id))throw new Error(`重复样本ID：${s.id}`);ids.add(s.id);
    if(new Set(s.reviews.map(r=>`${r.reviewer}:${Date.parse(r.at)}`)).size!==s.reviews.length)throw new Error(`重复审核时间：${s.id}`);
    // Exclude IDs/fingerprints: identical semantic contexts cannot straddle splits.
    const fingerprint=digest({...aiTarget(s.descriptor),targetId:null,pageGroupId:null});
    for(const [map,key]of [[groups,s.provenance.group],[families,s.provenance.family],[duplicates,fingerprint]] as const){
      if(map.has(key)&&map.get(key)!==s.split)throw new Error(`分组或重复上下文跨集合泄漏：${s.id}`);map.set(key,s.split);
    }
  }
  return data;
}
export function gold(sample:Dataset['samples'][number]):{status:string;label:Label|null}{
  const latest=[...new Map([...sample.reviews].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)).map(r=>[r.reviewer,r])).values()];
  if(!latest.length)return{status:'pending',label:null};
  if(latest.some(r=>r.verdict==='needs-evidence'))return{status:'needs-evidence',label:null};
  if(latest.some(r=>r.verdict==='reject'))return{status:latest.every(r=>r.verdict==='reject')?'rejected':'disputed',label:null};
  const labels=latest.map(r=>canonical({decision:r.label!.decision,source:r.label!.source,handling:r.label!.handling}));
  if(new Set(labels).size!==1)return{status:'disputed',label:null};
  if(sample.risk==='high'&&latest.length<2)return{status:'second-review-required',label:null};
  return{status:'approved',label:latest[0]!.label};
}
export function summary(data:Dataset){return{total:data.samples.length,humanApproved:data.samples.filter(s=>gold(s).status==='approved').length,
  statuses:Object.fromEntries([...new Set(data.samples.map(s=>gold(s).status))].map(k=>[k,data.samples.filter(s=>gold(s).status===k).length])),
  splits:Object.fromEntries(['development','validation','holdout'].map(k=>[k,data.samples.filter(s=>s.split===k).length])),
  provenance:Object.fromEntries(['synthetic','redacted-real'].map(k=>[k,data.samples.filter(s=>s.provenance.kind===k).length]))};}
export const reviewFileSchema=z.object({kind:z.literal('applygo-ai-eval-reviews'),version:z.literal(1),datasetDigest:z.string().length(64),
  entries:z.array(z.object({id,sampleDigest:z.string().length(64),review:reviewSchema}).strict()).min(1).max(5000)}).strict();
export function applyReviews(data:Dataset,raw:unknown):Dataset{
  const file=reviewFileSchema.parse(raw);if(file.datasetDigest!==digest(data))throw new Error('审核基于旧数据，请重新导出审核页');
  const next=structuredClone(data),seen=new Set<string>();
  for(const item of file.entries){
    const sample=next.samples.find(s=>s.id===item.id);
    if(!sample||sampleDigest(sample)!==item.sampleDigest||seen.has(item.id))throw new Error(`未知、过期或重复审核：${item.id}`);seen.add(item.id);
    if(sample.reviews.some(r=>r.reviewer===item.review.reviewer&&Date.parse(r.at)>=Date.parse(item.review.at)))throw new Error('审核时间必须晚于该审核者已有记录');
    sample.reviews.push(item.review);
  }
  return validateDataset(next);
}
export function freeze(data:Dataset){
  if(data.samples.some(s=>!['approved','rejected'].includes(gold(s).status)))throw new Error('尚有待审/争议/缺证据样本，不能冻结');
  for(const split of ['development','validation','holdout'])if(!data.samples.some(s=>s.split===split&&gold(s).status==='approved'))throw new Error(`集合${split}没有人工批准样本`);
  return{kind:'applygo-ai-eval-freeze',version:1,datasetDigest:digest(data),catalogDigest:data.catalogDigest,sampleDigests:Object.fromEntries(data.samples.map(s=>[s.id,sampleDigest(s)]))};
}
const predictionSchema=z.object({id,decision:z.enum(['match','abstain','error']),source:source.nullable()}).strict()
 .refine(x=>(x.decision==='match')===(x.source!==null),'预测match必须有来源');
export const predictionsSchema=z.object({kind:z.literal('applygo-ai-eval-predictions'),version:z.literal(1),experiment:z.enum(['E0-cold-semantic','E1']),
 datasetDigest:z.string().length(64),catalogDigest:z.string().length(64),split:splitSchema,
 runner:runnerSchema,predictions:z.array(predictionSchema).max(5000)}).strict();
export function prelabel(data:Dataset,raw:unknown):Dataset{
 const file=predictionsSchema.parse(raw);
 if(file.runner.kind==='local'||file.experiment!=='E1'||file.split==='holdout'||file.datasetDigest!==digest(data)||file.catalogDigest!==data.catalogDigest)throw new Error('预标注仅接受匹配数据的开发/验证集模型记录；禁止保留集');
 const next=structuredClone(data),seen=new Set<string>();
 if(!file.predictions.length)throw new Error('没有可导入的预标注');
 for(const p of file.predictions){const s=next.samples.find(s=>s.id===p.id&&s.split===file.split);
  if(!s||seen.has(p.id)||s.reviews.length)throw new Error('预标注样本未知、重复或已有人工记录');seen.add(p.id);
  s.proposal={decision:p.decision==='match'?'match':'abstain',source:p.source,handling:p.source?(sourceAllowedForTarget(s.descriptor,p.source)?'suggest':'blocked'):'manual',reason:`离线模型候选 ${file.runner.name}；未经人工审核；${p.decision==='error'?'模型错误不得当作正确弃答；':''}记录 ${digest(file)}`};
 }
 (next.prelabelHistory??=[]).push({artifactDigest:digest(file),runner:file.runner,sampleIds:[...seen]});
 return validateDataset(next);
}
function localCases(data:Dataset,split:Split,rawProfile:unknown){
 const profile=profileFileImportSchema.parse(rawProfile);
 return data.samples.filter(s=>s.split===split).map(s=>{
  const bindings=new Map();
  if(s.descriptor.recordInstanceId){const records=profile.data[s.descriptor.section as keyof typeof profile.data];const first=Array.isArray(records)?records[0] as {id?:string}:null;
   if(first?.id)bindings.set(s.descriptor.recordInstanceId,{ok:true,recordId:first.id,reason:'user'});}
  const result=matchField(s.descriptor,{data:profile.data,profileId:profile.profileId,origin:'http://127.0.0.1',rules:[],recordBindings:bindings});
  const eligible=eligibleAiFields([s.descriptor],[{fieldId:s.descriptor.fieldId,section:s.descriptor.section,label:s.descriptor.label,source:result.kind==='matched'?result.source:null,
   reasonCode:result.kind==='rejected'?result.reasonCode:'READY_TO_FILL',outcome:'pending',elapsedMs:0}]).length>0;
  return{sample:s,eligible,prediction:{id:s.id,decision:result.kind==='matched'?'match' as const:'abstain' as const,source:result.kind==='matched'?{section:result.source.section,field:result.source.field}:null}};
 });
}
export function requestExport(data:Dataset,split:Split,rawProfile:unknown){
 const cases=localCases(data,split,rawProfile);
 return{kind:'applygo-ai-eval-request-export',version:1,datasetDigest:digest(data),catalogDigest:data.catalogDigest,split,catalog:aiCatalog(),
  excludedByLocalOrEligibility:cases.filter(s=>!s.eligible).length,targets:cases.filter(s=>s.eligible).map(s=>({id:s.sample.id,target:{...aiTarget(s.sample.descriptor),targetId:s.sample.id}})),
  note:'Offline export only. No labels/proposals/reviews/resume values; no requests. External eval/prelabel calls need separate authorization.'};
}
export function e0(data:Dataset,split:Split,rawProfile:unknown){
 const predictions=localCases(data,split,rawProfile).map(s=>s.prediction);
 return predictionsSchema.parse({kind:'applygo-ai-eval-predictions',version:1,experiment:'E0-cold-semantic',datasetDigest:digest(data),catalogDigest:data.catalogDigest,split,
  runner:{kind:'local',name:'current matchField; cold cache; fictional context; abstract source only',promptDigest:null,at:new Date().toISOString()},predictions});
}
export function e1(data:Dataset,split:Split,rawProfile:unknown,raw:unknown){
 const file=predictionsSchema.parse(raw),cases=localCases(data,split,rawProfile),eligible=cases.filter(s=>s.eligible),map=new Map(file.predictions.map(p=>[p.id,p]));
 if(file.experiment!=='E1'||file.runner.kind==='local'||file.datasetDigest!==digest(data)||file.catalogDigest!==data.catalogDigest||file.split!==split)throw new Error('E1模型记录与数据/集合不符');
 if(map.size!==file.predictions.length||map.size!==eligible.length||eligible.some(s=>!map.has(s.sample.id)))throw new Error('E1只接受已导出的可分析目标，不能遗漏或覆盖本地可靠项');
 const predictions=cases.map(s=>{
  if(!s.eligible)return s.prediction;
  const prediction=map.get(s.sample.id)!;
  if(prediction.source&&!sourceAllowedForTarget(s.sample.descriptor,prediction.source))return{id:s.sample.id,decision:'abstain' as const,source:null};
  return prediction;
 });
 return predictionsSchema.parse({...file,runner:{...file.runner,name:('local cold + recorded suggestions / '+file.runner.name).slice(0,120)},predictions});
}
export function evaluate(data:Dataset,raw:unknown,options:{freeze?:unknown;final?:boolean}={}){
 const file=predictionsSchema.parse(raw);
 if(file.datasetDigest!==digest(data)||file.catalogDigest!==data.catalogDigest)throw new Error('预测与数据/目录版本不一致');
 if(file.split==='holdout'&&(!options.final||canonical(options.freeze)!==canonical(freeze(data))))throw new Error('保留测试需冻结数据和显式final，不得用于调参');
 if(file.experiment==='E1'&&file.runner.kind!=='recorded-model'&&file.runner.kind!=='simulation')throw new Error('E1须有已保存模型输出或显式模拟标记');
 const cases=data.samples.filter(s=>s.split===file.split),byId=new Map(file.predictions.map(p=>[p.id,p]));
 if(byId.size!==file.predictions.length||byId.size!==cases.length||cases.some(s=>!byId.has(s.id)))throw new Error('预测存在遗漏、重复、未知或跨集合样本');
 const approved=cases.filter(s=>gold(s).status==='approved');
 const score=(samples:typeof approved)=>{
  let matches=0,correct=0,answerable=0,abstainable=0,correctAbstain=0,errors=0,sourceConflicts=0;
  for(const s of samples){const label=gold(s).label!,p=byId.get(s.id)!;
   if(label.decision==='match')answerable++;else abstainable++;
   if(p.decision==='error')errors++;
   if(p.decision==='match'){matches++;if(label.decision==='match'&&canonical(p.source)===canonical(label.source))correct++;
    if(!sourceAllowedForTarget(s.descriptor,p.source!))sourceConflicts++;}
   if(p.decision==='abstain'&&label.decision==='abstain')correctAbstain++;
  }
  const rate=(n:number,d:number)=>({numerator:n,denominator:d,value:d?n/d:null});
  return{samples:samples.length,matches,correct,errors,sourceConflicts,precision:rate(correct,matches),correctMatchCoverage:rate(correct,answerable),correctAbstention:rate(correctAbstain,abstainable)};
 };
 return{kind:'applygo-ai-eval-report',version:1,predictionDigest:digest(file),datasetDigest:digest(data),catalogDigest:data.catalogDigest,experiment:file.experiment,split:file.split,runner:file.runner,
  status:!approved.length?'NO_HUMAN_GOLD':file.runner.kind==='simulation'?'SIMULATION_ONLY':'SCORED_SEMANTIC_ONLY',total:cases.length,excludedNonGold:cases.length-approved.length,reviewStatuses:Object.fromEntries([...new Set(cases.map(s=>gold(s).status))].map(k=>[k,cases.filter(s=>gold(s).status===k).length])),
  metrics:score(approved),byProvenance:Object.fromEntries(['synthetic','redacted-real'].map(k=>[k,score(approved.filter(s=>s.provenance.kind===k))])),
  byFamily:Object.fromEntries([...new Set(approved.map(s=>s.provenance.family))].map(k=>[k,score(approved.filter(s=>s.provenance.family===k))])),
  byRisk:Object.fromEntries(['normal','high'].map(k=>[k,score(approved.filter(s=>s.risk===k))])),
  endToEndCoverage:null,releaseDecision:'NOT_EVALUATED',notes:['Only abstract-source semantics; no browser writes, record/value correctness or user benefit measured.','Human reviewer identity is a local declaration, not authentication.','Unreviewed/model proposals never count as gold. Zero denominators are null. Source conflicts are predictions, not observed unsafe writes.']};
}
export function descriptor(id:string,label:string,section='personal',patch:Record<string,unknown>={}){
 return fieldDescriptorSchema.parse({fieldId:id,section,sectionInstanceId:section,recordInstanceId:null,label,normalizedLabel:normalizeLabel(label),nameHint:null,placeholderHint:null,
  controlKind:'text',required:false,disabled:false,readOnly:false,visible:true,empty:true,maxLength:null,options:[],semanticFingerprint:id,datePart:null,datePrecision:null,datePresentValue:null,degreeHint:null,
  recordIdentityHint:null,unsupportedReason:null,sensitive:false,observation:{labelCandidates:[label],headingCandidates:[section],owner:'applicant'},...patch});
}
