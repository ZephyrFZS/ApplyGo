import {CATALOG,readFieldValue} from '../src/shared/field-catalog';
import type {ProfileFile,FieldRef} from '../src/shared/types';
const escape=(value:unknown)=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
/** A deterministic local form, not a replica or acceptance claim for an ATS. */
export function fullCoveragePage(profile:ProfileFile){
 let count=0;const sections=CATALOG.map(section=>{
  const raw=(profile.data as any)[section.section];const records=section.section==='customFields'?profile.data.customFields:section.repeated?raw:[raw];
  const groups=(records??[]).map((record:any,index:number)=>{
   const fields=section.section==='customFields'?[{field:'value',label:record.label,valueKind:record.type==='choice'?'enum':record.type,enumEquivalents:record.choices?Object.fromEntries(record.choices.map((v:string)=>[v,[v]])):undefined}]:section.fields;
   const controls=fields.map((field:any)=>{const ref:FieldRef={section:section.section,field:field.field,...(record?.id?{recordId:record.id}:{})};const value=readFieldValue(profile.data,ref);const id=`full-test-${count++}`;
    const options=field.enumEquivalents??{};let input:string;
    if(field.valueKind==='boolean')input=`<select id="${id}"><option value="">请选择</option><option value="true">是</option><option value="false">否</option></select>`;
    else if(field.valueKind==='enum')input=`<select id="${id}"><option value="">请选择</option>${Object.entries(options).map(([key,labels]:[string,any])=>`<option value="${escape(key)}">${escape(labels[0]??key)}</option>`).join('')}</select>`;
    else if(field.valueKind==='date'||field.valueKind==='endDate')input=`<input id="${id}" type="date">`;
    else if(field.valueKind==='longText')input=`<textarea id="${id}" rows="3"></textarea>`;
    else input=`<input id="${id}" type="${field.valueKind==='number'?'number':'text'}">`;
    return `<div class="field" data-source="${escape(JSON.stringify(ref))}" data-expected-kind="${value.kind}"><label for="${id}">${escape(field.label)}</label>${input}</div>`;
   }).join('');
   return `<fieldset class="record"><legend>${escape(record?.school??record?.company??record?.name??record?.language??record?.organization??section.label)}${section.repeated?' · '+(index+1):''}</legend>${controls}</fieldset>`;
  }).join('');return `<section><h2>${escape(section.label)}</h2>${groups}</section>`;
 }).join('');
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>全字段本地验证（虚构）</title><style>body{font:16px system-ui;max-width:1000px;margin:24px auto;padding:16px;background:#f7f8fb}header,section{background:white;border:1px solid #ddd;padding:20px;margin-bottom:20px}fieldset{border:1px solid #ddd;margin:12px 0}.field{display:grid;grid-template-columns:240px 1fr;gap:12px;padding:8px}input,select,textarea{font:inherit;min-width:0;padding:8px}@media(max-width:600px){.field{grid-template-columns:1fr}}</style><header><h1>全字段本地验证</h1><p>全部虚构，仅用于本地；本页没有提交按钮，不会发送资料。</p><p>${count}个字段位置，涵盖160类目录字段及5种自定义类型。空白为待填写状态；不能自动填写、需确认和不适用项应保留并解释。</p><p>日期默认要求完整年月日；缺月/至今/成绩体系不符等异常请切换对应测试履历验证。本页是通用合成表单，不能证明真实招聘站适配度。</p></header><form onsubmit="return false">${sections}</form></html>`;
}
