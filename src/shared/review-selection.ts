import {factSignature,readFieldValue} from './field-catalog';
import type {FieldRef,ProfileData} from './types';
/** UI-only review intent, bound to exact values and source identities, never to list order. */
export class ReviewSelection{
 private readonly facts=new Map<string,{source:FieldRef;signature:string}>();
 clear(){this.facts.clear();}
 set(data:ProfileData,sources:FieldRef[],checked:boolean){for(const source of sources){const key=JSON.stringify([source.section,source.recordId??null,source.field]);if(!checked)this.facts.delete(key);else if(readFieldValue(data,source).kind!=='missing')this.facts.set(key,{source:{...source},signature:factSignature(data,source)});}}
 valid(data:ProfileData):FieldRef[]{for(const[key,item]of this.facts)if(readFieldValue(data,item.source).kind==='missing'||factSignature(data,item.source)!==item.signature)this.facts.delete(key);return [...this.facts.values()].map(item=>item.source);}
}
