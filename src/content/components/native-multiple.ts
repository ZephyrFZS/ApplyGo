import { normalizeLabel } from '../../shared/normalize';
import { dispatchInputEvents, nextFrames } from '../dom-utils';
import { failResult, okResult, revalidateTarget } from '../verify';
import type { ComponentDriver } from './types';
const key=(value:string)=>normalizeLabel(value).toLowerCase();
const selected=(node:HTMLElement)=>[...(node as HTMLSelectElement).selectedOptions].map(o=>o.label.trim());

/** Native DOM semantics only. No site names, option inference or implicit overwrite. */
export const nativeMultipleDriver:ComponentDriver={resolve(element){
 if(!(element instanceof HTMLSelectElement)||!element.multiple)return null;
 return {id:'native-html-multi-select-v1',kind:'combobox',isDisabled:node=>node.matches(':disabled'),readValues:selected,readValue:node=>selected(node).join('、'),
  fill:async(entry,values,_overwrite,shouldStop=()=>false)=>{
   const allowed=()=>!shouldStop()&&revalidateTarget(entry).ok;
   if(!allowed())return failResult('USER_CANCELLED','多选操作已停止或页面已变化');
   const wanted=[...new Map(values.map(v=>[key(v),v.trim()])).values()].filter(Boolean);
   if(!wanted.length)return failResult('SOURCE_MISSING','缺少完整多选列表');
   if(wanted.length>200||element.options.length>1000)return failResult('UNSUPPORTED_WIDGET','多选列表过大，请在网页处理');
   const prior=selected(element);
   if(prior.some(v=>!wanted.some(w=>key(w)===key(v))))return failResult('EXISTING_VALUE','多选已有不同内容，已保留原值');
   // Resolve the complete set before changing any selection. A disabled group is
   // not selectable even when its child option's disabled property is false.
   const options=[...element.options];const targets:HTMLOptionElement[]=[];
   for(const value of wanted){
    const hits=options.filter(o=>key(o.label)===key(value)&&!o.disabled&&!(o.parentElement instanceof HTMLOptGroupElement&&o.parentElement.disabled));
    if(hits.length!==1)return failResult('AMBIGUOUS_OPTION','列表中没有唯一可选的对应项',{code:hits.length?'option_multiple':'option_missing',stage:'execute'});
    targets.push(hits[0]!);
   }
   const matches=()=>{const actual=selected(element);return actual.length===wanted.length&&wanted.every(w=>actual.some(v=>key(v)===key(w)));};
   if(matches())return okResult('VALUE_ALREADY_EQUAL');
   if(!allowed()||targets.some(o=>!o.isConnected||!element.contains(o)))return failResult('STALE_PAGE','多选选项已变化');
   element.focus({preventScroll:true});for(const option of options)option.selected=targets.includes(option);
   dispatchInputEvents(element);await nextFrames(2);
   if(!allowed())return failResult('USER_CANCELLED','多选操作已停止，请核对网页');
   return matches()?okResult('FILLED_VERIFIED'):failResult('VALIDATION_FAILED','网页未保留完整多选集合',{code:'readback_mismatch',stage:'verify'});
  },
 };
}};
