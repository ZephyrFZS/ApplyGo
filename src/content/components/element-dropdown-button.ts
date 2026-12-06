import {normalizeLabel} from '../../shared/normalize';
import {isVisible,waitFor,delay,fieldRowTitle} from '../dom-utils';
import {readDropdownFeature} from '../controls/generic-dropdown';
import {failResult,okResult,revalidateTarget} from '../verify';
import type {ComponentBinding} from './types';
const selector='.el-dropdown > [role="button"][aria-haspopup="list"][aria-controls]';
const key=(s:string)=>normalizeLabel(s).toLowerCase();
function read(element:HTMLElement){const text=(element.textContent??'').trim();return /^(?:请选择|选择|please select)$/i.test(text)?'':text;}
export function elementDropdownButton(element:HTMLElement,revision:string):ComponentBinding|null{
 if(!element.matches(selector)||!fieldRowTitle(element)||element.querySelector('input,textarea,select'))return null;
 const id=element.getAttribute('aria-controls')!;
 const menu=()=>{const hits=[...element.ownerDocument.querySelectorAll<HTMLElement>('[id]')].filter(n=>n.id===id&&n.matches('ul.el-dropdown-menu'));return hits.length===1?hits[0]!:null;};
 return {id:'generic-element-dropdown-button-v1',kind:'combobox',readValue:read,
  fill:async(entry,values,overwrite,stop=()=>false)=>{
   const allowed=async()=>!stop()&&revalidateTarget(entry).ok&&(await readDropdownFeature())?.revision===revision&&!stop();
   if(!await allowed())return failResult('USER_CANCELLED','下拉增强已停止');
   const current=read(element);if(values.some(v=>key(v)===key(current)))return okResult('VALUE_ALREADY_EQUAL');
   if(current&&!overwrite)return failResult('EXISTING_VALUE','下拉已有不同内容，已保留');
   if(!menu()||element.ownerDocument.querySelectorAll(`[aria-controls="${CSS.escape(id)}"]`).length!==1)return failResult('UNSUPPORTED_WIDGET','下拉菜单归属不唯一');
   element.scrollIntoView({block:'center'});if(!await allowed())return failResult('USER_CANCELLED','操作已停止');
   if(!isVisible(menu()!))element.click();await waitFor(()=>Boolean(menu()&&isVisible(menu()!)),1200);
   const popup=menu();if(!popup||!isVisible(popup))return failResult('UNSUPPORTED_WIDGET','下拉没有展开');
   try{
    const items=[...popup.querySelectorAll<HTMLElement>(':scope > .el-dropdown-menu__item')].filter(n=>isVisible(n)&&!n.matches('.is-disabled,[aria-disabled="true"]'));
    let target:HTMLElement|undefined;
    for(const value of values){const hits=items.filter(n=>key(n.textContent??'')===key(value));if(hits.length>1)return failResult('AMBIGUOUS_OPTION','下拉有多个同名选项');if(hits.length===1){target=hits[0];break;}}
    if(!target)return failResult('AMBIGUOUS_OPTION','下拉没有精确匹配项');
    target.scrollIntoView({block:'nearest'});const rect=target.getBoundingClientRect();const hit=element.ownerDocument.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
    if(!hit||!target.contains(hit)||!await allowed()||menu()!==popup||!target.isConnected)return failResult('STALE_PAGE','选项已变化或被遮挡');
    target.click();await waitFor(()=>!isVisible(popup),1000);element.blur();await delay(150);
    if(!await allowed())return failResult('USER_CANCELLED','操作已停止，请核对网页');
    return !isVisible(popup)&&values.some(v=>key(v)===key(read(element)))?okResult():failResult('VALIDATION_FAILED','关闭后未保留所选项');
   }finally{if(popup.isConnected&&isVisible(popup)&&await allowed()){element.click();element.blur();}}
  }};
}
export const elementDropdownButtonSelector=selector;
