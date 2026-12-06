import {pendingImportReview,type ResumeImportReview} from '../shared/resume/structure';
import type {ResumeProposal} from '../shared/resume/candidates';
import { organizeResumeWithAi } from './ai-request';
import { extractResumeDocument, checkDocumentFile } from '../shared/resume/document';
import { proposeResume } from '../shared/resume/candidates';
import type { ProfileData } from '../shared/types';
import { clear, describeError, el, on } from './common';
export interface DocumentSource { name: string; format: 'pdf' | 'docx' | 'image' }
let generation=0,controller:AbortController|null=null;
export function cancelDocumentImport():void{generation++;controller?.abort();controller=null;}
window.addEventListener('applygo-lock',cancelDocumentImport);
window.addEventListener('pagehide',cancelDocumentImport);
window.addEventListener('hashchange',()=>{if(location.hash&&!location.hash.startsWith('#profiles'))cancelDocumentImport();});
export function renderDocumentImport(adopt:(data:ProfileData,source:DocumentSource,reference:string,warnings:string[],review?:ResumeImportReview)=>void|Promise<void>):HTMLElement{
 cancelDocumentImport();
 const host=el('section',{class:'card import-card',id:'resume-document-import'},[
  el('span',{class:'eyebrow',text:'1 选择文件 → 2 查看识别结果 → 3 编辑并保存'}),
  el('h3',{text:'从简历建立履历'}),el('p',{text:'选择文件后先在本机解析，留在这里查看结果。确认“继续编辑”后才建立草稿。支持PDF、DOCX及PNG／JPEG，最大10MiB；旧DOC请另存为DOCX。'}),
 ]);
 const file=el('input',{type:'file',accept:'.pdf,.docx,.doc,.png,.jpg,.jpeg',id:'resume-document-file','aria-label':'选择 PDF、Word 或简历图片'});
 const parse=el('button',{type:'button',id:'btn-parse-resume',text:'重新解析所选文件'});
 const cancel=el('button',{type:'button',class:'ghost',text:'取消并清空'});
 const forceOcr=el('input',{type:'checkbox',id:'force-resume-ocr'});
 const status=el('p',{role:'status',id:'resume-import-status'}),preview=el('section',{id:'resume-import-preview','aria-label':'简历识别结果',hidden:true});
 let prepared:{data:ProfileData;source:DocumentSource;reference:string;warnings:string[];proposal?:ResumeProposal}|null=null;
 const reset=()=>{cancelDocumentImport();prepared=null;clear(preview);preview.hidden=true;status.textContent='';parse.disabled=false;};
 const show=()=>{
  if(!prepared)return;clear(preview);preview.hidden=false;
  const value=prepared,data=value.data;
  preview.append(el('h3',{text:'识别完成，请选择下一步'}),el('p',{text:`文件：${value.source.name}；姓名：${data.personal.fullName||'尚未识别'}；教育 ${data.education.length} 条、工作 ${data.workExperiences?.length??0} 条、实习 ${data.internships.length} 条、项目 ${data.projects.length} 条${data.customFields.length?`；自定义字段（含专业技能） ${data.customFields.length} 项`:''}。`}),el('p',{class:'hint',text:'现在还没有创建履历或草稿。你可以直接继续编辑，也可以先用AI整理；编辑时仍可使用AI。'}));
  const reference=el('textarea',{readonly:true,rows:8,id:'resume-import-reference','aria-label':'提取原文预览'});reference.value=value.reference;
  preview.append(el('details',{},[el('summary',{text:'查看提取原文与识别提示'}),reference,...value.warnings.map(text=>el('p',{class:'hint',text}))]));
  const partial=value.proposal?.records.filter(record=>record.issues.length)??[];
  if(partial.length)preview.append(el('details',{id:'resume-partial-records'},[el('summary',{text:`待补全经历（${partial.length}条，已识别信息保留）`}),...partial.map(record=>el('section',{},[el('strong',{text:record.label}),el('pre',{text:JSON.stringify(record.fields,null,2)}),el('p',{text:record.issues.join('、')}),...(record.conflicts&&Object.keys(record.conflicts).length?[el('pre',{text:JSON.stringify(record.conflicts,null,2)})]:[])]))]));
  if(value.proposal?.unresolvedBlocks.length)preview.append(el('details',{id:'resume-unresolved-sections'},[el('summary',{text:'暂未归类的分区（保留原文）'}),el('pre',{text:value.proposal.unresolvedBlocks.map(block=>block.text).join('\n')})]));
  const proceed=el('button',{type:'button',class:'primary',id:'btn-continue-resume',text:'继续编辑履历'});
  const ai=el('button',{type:'button',class:'ghost',id:'btn-import-ai',text:'用AI进一步整理'});
  on(proceed,'click',()=>{const current=generation;proceed.disabled=ai.disabled=true;void Promise.resolve().then(()=>adopt(value.data,value.source,value.reference,value.warnings,value.proposal?pendingImportReview(value.proposal):undefined)).catch(error=>{if(current===generation&&host.isConnected){status.textContent=`未创建草稿：${describeError(error)}`;proceed.disabled=ai.disabled=false;}});});
  on(ai,'click',()=>{const current=generation;proceed.disabled=ai.disabled=true;void organizeResumeWithAi(value.reference,value.data).then(result=>{if(current!==generation||!host.isConnected)return;if(result){prepared={...value,data:result.data,warnings:result.warnings};show();status.textContent=result.skillsPreserved?'AI结果已准备好；专业技能已保留在自定义字段，继续编辑后仍可核对修改。':'AI结果已准备好；继续编辑后仍可核对修改。';}else{status.textContent='已保留原识别结果，可以继续编辑。';proceed.disabled=ai.disabled=false;}}).catch(error=>{if(current===generation&&host.isConnected){status.textContent=`AI暂未完成：${describeError(error)}。原识别结果仍保留，可继续编辑。`;proceed.disabled=ai.disabled=false;}});});
  preview.append(el('div',{class:'actions'},[proceed,ai]),el('a',{href:chrome.runtime.getURL('app.html#settings'),target:'_blank',rel:'noopener',text:'在新页配置或测试AI（保留识别结果）'}));
 };
 const start=()=>{
  const parent=host.closest('details');if(parent)parent.open=true;reset();const document=file.files?.[0];
  if(!document){status.textContent='请先选择简历文件。';return;}
  try{checkDocumentFile(document.name,document.size);}catch(error){status.textContent=describeError(error);return;}
  const current=generation;controller=new AbortController();parse.disabled=true;status.textContent='正在本机提取并识别，请稍候…';
  void extractResumeDocument(document,controller.signal,{forceOcr:forceOcr.checked,progress:text=>{if(current===generation&&host.isConnected)status.textContent=text;}}).then(result=>{
   if(current!==generation||!host.isConnected)return;const proposal=proposeResume(result.text,result.blocks);const warnings=[...result.warnings,...proposal.warnings];if(!proposal.candidates.length)warnings.unshift('未能可靠识别字段，请查看原文或尝试AI整理。');
   prepared={data:proposal.data,source:{name:document.name.slice(0,200),format:result.format},reference:result.text,warnings,proposal};show();status.textContent='识别完成，尚未创建履历。';
  }).catch(error=>{if(current===generation&&host.isConnected)status.textContent=`未导入：${describeError(error)}`;}).finally(()=>{if(current===generation){parse.disabled=false;controller=null;}});
 };
 on(file,'change',start);on(parse,'click',start);on(cancel,'click',()=>{reset();file.value='';});
 const options=el('details',{class:'import-options'},[el('summary',{text:'文字乱码或扫描件？调整识别方式'}),el('label',{class:'check-row'},[forceOcr,el('span',{text:'强制图片识别（本机OCR，最多10页）'})])]);
 host.append(el('div',{class:'import-dropzone'},[el('div',{class:'upload-symbol','aria-hidden':'true',text:'↑'}),el('strong',{text:'选择文件，或将简历拖到这里'}),file,el('span',{class:'hint',text:'PDF · Word · PNG / JPEG，最大10MiB'})]),options,el('div',{class:'import-actions'},[parse,cancel]),status,preview);
 host.addEventListener('dragover',event=>{if(!file.disabled){event.preventDefault();host.classList.add('is-dragover');}});
 host.addEventListener('dragleave',event=>{if(!host.contains(event.relatedTarget as Node))host.classList.remove('is-dragover');});
 host.addEventListener('drop',event=>{event.preventDefault();host.classList.remove('is-dragover');if(file.disabled)return;if(event.dataTransfer?.files.length!==1){status.textContent='请一次选择一个简历文件。';return;}const transfer=new DataTransfer();transfer.items.add(event.dataTransfer.files[0]!);file.files=transfer.files;file.dispatchEvent(new Event('change',{bubbles:true}));});
 return host;
}
