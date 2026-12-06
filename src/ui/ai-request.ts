import {planResumeMerge,applyResumeConflicts} from '../shared/resume/merge';
import {proposeResume} from '../shared/resume/candidates';
import type {ProfileData} from '../shared/types';
import { normalizeResumeParagraphs } from '../shared/resume/paragraphs';
import { baselineHasSkills, isUnassignedCoveredBySkills } from '../shared/resume/skill-coverage';
import { actionDialog } from './dialog';
import { clear, describeError, el, on, send, toast } from './common';
import type { AiUsage } from '../shared/ai';
import { appendResumeBlock, buildResumeAi, type ResumeUnassignedBlock, type ResumeAiEntry } from '../shared/resume/ai';
import { getCatalogField, getSection } from '../shared/field-catalog';
export async function requestExtraAi(kind:'connection'|'resume',text=''){
 const preview=await send<{previewId:string;endpoint:string;model:string;request:unknown}>('AI_EXTRA_PREPARE',{kind,...(kind==='resume'?{text}:{})});
 let disable:(enabled:boolean)=>void=()=>{},cancel:HTMLButtonElement;
 return actionDialog<{kind:'connection'|'resume';usage:AiUsage;entries?:ResumeAiEntry[];warnings?:string[];unassignedBlocks?:ResumeUnassignedBlock[]}>({
  title:kind==='connection'?'测试已保存的AI配置':'使用AI整理这份简历',
  description:`服务：${new URL(preview.endpoint).host}；模型：${preview.model}。${kind==='connection'?'仅发送固定测试文本，不发送履历，用于验证密钥、模型和JSON输出。':'将发送下方完整提取原文（可能包含姓名、电话等个人信息）及字段目录，不发送原文件。结果只生成待核对草稿。'}一次请求可能计费，无自动重试。${kind==='resume'?'取消后保留当前内容。':''}`,
  confirmLabel:kind==='connection'?'发送测试一次':'确认发送并整理',
  body:(host,setEnabled)=>{
   disable=setEnabled;
   if(kind==='resume'){const source=el('textarea',{readonly:true,rows:10,'aria-label':'将发送的简历原文',id:'resume-ai-source'});source.value=text;host.append(source);}
   else host.append(el('p',{text:'测试内容：要求模型返回 JSON：{"ok":true}'}));
   const payload=el('textarea',{readonly:true,rows:10,'aria-label':'完整AI请求'});payload.value=JSON.stringify(preview.request,null,2);
   host.append(el('details',{},[el('summary',{text:'技术详情：查看完整请求'}),payload]));
   cancel=el('button',{type:'button',id:'btn-ai-cancel',text:'取消模型请求',disabled:true});on(cancel,'click',()=>{cancel.disabled=true;void send('AI_CANCEL');});host.append(cancel);
  },
  submit:async()=>{disable(false);cancel.disabled=false;try{return await send('AI_EXTRA_ANALYZE',{previewId:preview.previewId});}finally{cancel.disabled=true;}},
 });
}
export async function organizeResumeWithAi(text:string,base?:ProfileData){
 const baseline=structuredClone(base??proposeResume(text).data);
 const skillsKept=baselineHasSkills(baseline);
 const result=await requestExtraAi('resume',text);if(!result)return null;
 if(result.kind!=='resume'||!result.entries)throw new Error('简历整理结果格式不兼容');
 let entries=[...result.entries];
 const unassigned=result.unassignedBlocks??[];
 const preservedBlocks=new Set(unassigned.map((block,index)=>isUnassignedCoveredBySkills(block.text,baseline)?index:-1).filter((index)=>index>=0));
 const pendingBlocks=new Set(unassigned.map((_,index)=>index).filter((index)=>!preservedBlocks.has(index)));
 const selected=new Set(entries.map((_,index)=>index));
 const accepted=await actionDialog({title:'核对AI整理结果',description:`选择要采用的AI建议；未选建议保留原有内容，AI遗漏的资料也会保留。冲突项下一步逐项选择。请对照原文勾选。长篇职责保留全文，可展开查看。遗漏的大段原文会单独列出；已在「专业技能」保留的段落不会催你重复补入。输入 ${result.usage.inputTokens??'未知'}、输出 ${result.usage.outputTokens??'未知'} token，以服务商账单为准。取消后保留当前内容。`,confirmLabel:'采用选中内容',
  body:(host,setEnabled)=>{
   const count=el('p',{id:'resume-ai-selected-count'}),remaining=el('p',{id:'resume-ai-unassigned-count',class:'hint'}),skillsNote=el('p',{id:'resume-ai-skills-kept',class:'hint'}),candidates=el('div'),missing=el('section',{id:'resume-ai-unassigned'});
   const refresh=()=>{
    count.textContent=`已选择 ${selected.size} 项`;
    if(pendingBlocks.size)remaining.textContent=`还有 ${pendingBlocks.size} 段较长经历原文未纳入，请选择对应经历补充；也可暂不采用，稍后对照原文编辑。遗漏提醒针对经历职责；技能见自定义字段。`;
    else remaining.textContent='未发现较长经历原文遗漏，请继续核对经历归属和细节。';
    skillsNote.textContent=skillsKept||preservedBlocks.size?'本地已保留：专业技能（自定义字段），无需因 AI 未提取而重复补入。':'';
    skillsNote.hidden=!(skillsKept||preservedBlocks.size);
    setEnabled(selected.size>0);
   };
   const openCustom=el('button',{type:'button',class:'link',id:'btn-ai-open-custom-fields',text:'打开自定义字段',hidden:!(skillsKept||preservedBlocks.size)});
   on(openCustom,'click',()=>{
    toast('采用或取消本对话框后，可在履历编辑「网申问卷与补充题」查看专业技能；采用且已保留技能时会自动滚到该区。','info');
   });
   const refreshSkillsLink=()=>{openCustom.hidden=!(skillsKept||preservedBlocks.size);};
   const renderCandidates=()=>{clear(candidates);entries.forEach((entry,index)=>{
    const check=el('input',{type:'checkbox',checked:selected.has(index),'aria-label':`采用候选${index+1}`});on(check,'change',()=>{if(check.checked)selected.add(index);else selected.delete(index);refresh();});
    const formatted=entry.field==='description'||entry.section==='selfIntroduction'?normalizeResumeParagraphs(entry.value):entry.value;
    const value=formatted.length>160?formatted.slice(0,160)+'…':formatted;
    const row=el('div',{class:'resume-ai-candidate'},[el('label',{},[check,` ${getSection(entry.section)?.label??entry.section}${entry.record?` / ${entry.record}`:''} / ${getCatalogField(entry.section,entry.field)?.label??entry.field}：${value}`])]);
    if(formatted.length>160||formatted!==entry.value)row.append(el('details',{},[el('summary',{text:`展开完整内容与原文依据（${formatted.length}字）`}),el('p',{class:'hint',text:'将写入的内容（已整理多余断行）'}),el('p',{class:'resume-formatted-text',text:formatted}),el('details',{},[el('summary',{text:'对照原文（保留原始换行）'}),el('blockquote',{text:entry.quote})])]));else row.append(el('blockquote',{text:`原文：${entry.quote}`}));
    candidates.append(row);
   });refresh();};
   host.append(count,remaining,skillsNote,openCustom);refreshSkillsLink();for(const warning of result.warnings??[])if(!/^还有\d+段较长原文/.test(warning))host.append(el('p',{class:'hint',text:warning}));host.append(missing,candidates);
   if(pendingBlocks.size||preservedBlocks.size)missing.append(el('h3',{text:'这些原文未进入AI候选（原有已识别内容会保留）'}));
   unassigned.forEach((block,index)=>{
    const row=el('div',{class:'resume-unassigned-block'});
    if(preservedBlocks.has(index)){
     row.append(
      el('p',{text:`AI 未提取此段；已在「专业技能」保留原文，无需重复补入。（第 ${block.startLine}–${block.endLine} 行）`}),
      el('details',{},[el('summary',{text:block.text.slice(0,100)+(block.text.length>100?'…':'')}),el('blockquote',{text:block.text})]),
     );
     missing.append(row);
     return;
    }
    const record=el('select',{'aria-label':`原文段落${index+1}对应经历`});record.append(el('option',{value:'',text:'请选择这段内容所属的经历…'}));
    const groups=new Map<string,string>();for(const entry of entries){if(!['workExperiences','internships','projects','education'].includes(entry.section)||!entry.record)continue;const key=JSON.stringify([entry.section,entry.record]);const title=entries.find(candidate=>candidate.section===entry.section&&candidate.record===entry.record&&['company','school','name'].includes(candidate.field))?.value??entry.record;groups.set(key,`${getSection(entry.section)?.label} / ${title}`);}
    for(const[key,title]of groups)record.append(el('option',{value:key,text:title}));
    const add=el('button',{type:'button',class:'ghost','data-action':'append-resume-block',text:'补入该经历的完整描述',disabled:true});on(record,'change',()=>{add.disabled=!record.value;});
    on(add,'click',()=>{try{const[section,id]=JSON.parse(record.value) as [ResumeAiEntry['section'],string];entries=appendResumeBlock(entries,block,section,id);const adopted=entries.findIndex(entry=>entry.section===section&&entry.record===id&&entry.field==='description');if(adopted>=0)selected.add(adopted);pendingBlocks.delete(index);row.remove();renderCandidates();}catch(error){toast(describeError(error),'error');}});
    row.append(el('p',{text:`未纳入原文：第 ${block.startLine}–${block.endLine} 行，${block.text.length} 字`}),el('details',{},[el('summary',{text:block.text.slice(0,100)+(block.text.length>100?'…':'')}),el('blockquote',{text:block.text})]),record,add);missing.append(row);
   });renderCandidates();
  },submit:async()=>buildResumeAi(entries.filter((_,index)=>selected.has(index))),
 });
 if(!accepted)return null;
 const merged=planResumeMerge(baseline,accepted.data);let data=merged.data;
 if(merged.conflicts.length){const chosen=new Set<number>();const resolved=await actionDialog({title:'选择如何合并不同内容',description:'原有资料与AI建议存在差异。默认保留原有内容，可逐项改选AI；未识别的字段不会被清空。取消则保留原草稿。',confirmLabel:'确认合并为独立草稿',body:host=>{merged.conflicts.forEach((item,index)=>{const select=el('select',{'aria-label':item.label+' 采用来源'});select.append(el('option',{value:'existing',text:'保留原有内容'}),el('option',{value:'ai',text:'采用AI建议'}));on(select,'change',()=>{if(select.value==='ai')chosen.add(index);else chosen.delete(index);});const show=(value:unknown)=>typeof value==='string'?value:JSON.stringify(value);host.append(el('div',{class:'card'},[el('h3',{text:item.label}),el('p',{text:'原有内容：'+show(item.existing)}),el('p',{text:'AI建议：'+show(item.incoming)}),select]));});},submit:async()=>applyResumeConflicts(data,merged.conflicts,chosen)});if(!resolved)return null;data=resolved;}
 const warnings=[
  ...merged.warnings,
  ...(result.warnings??[]).filter(warning=>!/^还有\d+段较长原文/.test(warning)),
  ...(pendingBlocks.size?[`仍有${pendingBlocks.size}段较长经历原文未采用，请在编辑器中对照原文补全。`]:[]),
  ...(skillsKept||preservedBlocks.size?['本地识别的专业技能已保留在自定义字段，无需因 AI 未提取而重复补入。']:[]),
  '已使用AI整理；AI遗漏及未选择的资料保留原有内容，合并后为待核对草稿。',
  ...accepted.warnings,
 ];
 return {data,warnings,skillsPreserved:Boolean(skillsKept||preservedBlocks.size)};
}
