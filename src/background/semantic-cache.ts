import { z } from 'zod';
import { getCatalogField } from '../shared/field-catalog';
import { eligibleAiFields, sourceAllowedForTarget } from '../shared/ai';
import { knownSectionSchema } from '../shared/schemas';
import type { FieldDescriptor, FieldRef } from '../shared/types';
import type { ScanResult } from '../shared/protocol';
import { planRun, type PlanOptions } from './planner';
const KEY='applygo.semantic-plan.v1';
const sourceSchema=z.object({section:knownSectionSchema.exclude(['customFields']),field:z.string().max(60)}).strict();
const entrySchema=z.object({scope:z.string().regex(/^[a-f0-9]{64}$/),target:z.string().regex(/^[a-f0-9]{64}$/),source:sourceSchema,verifiedAt:z.number().int().min(0)}).strict();
const fileSchema=z.array(entrySchema).max(500);
type Entry=z.infer<typeof entrySchema>;
let queue:Promise<void>=Promise.resolve();
export async function digest(value:unknown):Promise<string>{const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));return [...new Uint8Array(bytes)].map(byte=>byte.toString(16).padStart(2,'0')).join('');}
function material(field:FieldDescriptor){return [field.semanticFingerprint,field.section,field.normalizedLabel,field.controlKind,field.required,field.disabled,field.readOnly,field.observation??null,field.evidence?.componentId??null,field.options.map(option=>option.label).sort()];}
export async function structureSignature(scan:ScanResult){return digest(['semantic-plan-v1',scan.origin,scan.routeKey,scan.adapterId,scan.adapterVersion??null,scan.descriptors.map(material).map(value=>JSON.stringify(value)).sort(),scan.recordInstances.map(record=>[record.section,record.degreeHint,record.order])]);}
async function keys(scan:ScanResult){const scope=await structureSignature(scan);const hashes=await Promise.all(scan.descriptors.map(field=>digest(material(field))));const counts=new Map<string,number>();for(const hash of hashes)counts.set(hash,(counts.get(hash)??0)+1);return{scope,targets:new Map(scan.descriptors.map((field,index)=>[field.fieldId,counts.get(hashes[index]!)===1?hashes[index]!:null]))};}
async function read():Promise<Entry[]>{try{const data=await chrome.storage.local.get(KEY);const parsed=fileSchema.safeParse(data[KEY]);return parsed.success?parsed.data:[];}catch{return[];}}
export async function semanticCacheCount(){return(await read()).length;}
export async function clearSemanticCache(){queue=queue.catch(()=>undefined).then(()=>chrome.storage.local.remove(KEY));await queue;}
export async function saveVerifiedSemantic(scan:ScanResult,targetId:string,source:FieldRef){
 if(scan.truncated)return false;
 const field=scan.descriptors.find(candidate=>candidate.fieldId===targetId);
 if(!field||source.section==='customFields'||!sourceAllowedForTarget(field,source))return false;
 const ids=await keys(scan),target=ids.targets.get(targetId);if(!target)return false;
 const entry=entrySchema.parse({scope:ids.scope,target,source:{section:source.section,field:source.field},verifiedAt:Date.now()});
 queue=queue.catch(()=>undefined).then(async()=>{const previous=await read();const next=previous.filter(item=>item.scope!==entry.scope||item.target!==entry.target);next.push(entry);await chrome.storage.local.set({[KEY]:next.slice(-500)});});
 await queue;return true;
}
export async function cachedPlanRun(options:PlanOptions){
 const baseline=planRun({...options,semanticBindings:undefined});if(options.scan.truncated)return baseline;
 const finish=()=>options.semanticBindings?.size?planRun(options):baseline;
 const entries=await read();if(entries.length===0)return finish();
 const eligible=eligibleAiFields(options.scan.descriptors,baseline.results,false);if(!eligible.length)return finish();
 const ids=await keys(options.scan),bindings=new Map(options.manualBindings??[]);
 for(const field of eligible){const target=ids.targets.get(field.fieldId);if(!target||bindings.has(field.fieldId))continue;const matches=entries.filter(entry=>entry.scope===ids.scope&&entry.target===target);if(matches.length!==1)continue;const source=matches[0]!.source;if(!getCatalogField(source.section,source.field)||!sourceAllowedForTarget(field,source))continue;bindings.set(field.fieldId,source);}
 if(bindings.size===(options.manualBindings?.size??0))return finish();
 const plan=planRun({...options,manualBindings:bindings});plan.recordBindingNotes.push(`复用 ${bindings.size-(options.manualBindings?.size??0)} 项已验证对应关系；资料、经历归属及授权仍需通过检查。`);return plan;
}
