import { isActiveRun } from '../shared/workflow';
import { renderWorkflowSettings } from './workflow-settings';
import { renderWorkflowConsent } from './workflow-consent';
import { requestExtraAi } from './ai-request';
import { AI_PROVIDERS, inferAiProvider } from '../shared/ai-providers';
import type { RunSnapshot } from '../background/coordinator';
import { getCatalogField, getSection, readFieldValue } from '../shared/field-catalog';
import { parseAiEndpoint, type AiBatch, type AiStatus } from '../shared/ai';
import { actionDialog } from './dialog';
import { describeError, el, on, send, toast, type StateView } from './common';
const visibleBatches=new Map<string,AiBatch>();
window.addEventListener('applygo-lock',()=>visibleBatches.clear());

function field(label:string,node:HTMLElement){return el('label',{class:'form-field'},[el('span',{text:label}),node]);}
export async function renderAiSettings(host:HTMLElement){
 const card=el('section',{class:'card',id:'ai-settings'},[el('h3',{text:'AI服务（可选）'}),el('p',{class:'hint',text:'默认关闭。使用你自己的密钥，支持通义千问、DeepSeek，以及OpenAI兼容的Chat Completions接口与JSON模式。可用于网页字段匹配及上传简历整理；任务内网页分析需另行用途授权，简历整理仍逐次预览确认。简历整理会发送提取原文，网页匹配只发送受限页面描述。'})]);host.append(card);
 const provider=el('select',{id:'ai-provider'});for(const item of AI_PROVIDERS)provider.append(el('option',{value:item.id,text:item.label}));
 const providerHint=el('p',{class:'hint',id:'ai-provider-hint'});
 const statusText=el('p',{class:'hint',id:'ai-status',text:'正在读取会话状态…'});
 const endpoint=el('input',{type:'url',id:'ai-endpoint',placeholder:'https://api.example.com/v1/chat/completions',autocomplete:'off'});
 const model=el('input',{type:'text',id:'ai-model',placeholder:'服务商提供的模型ID',autocomplete:'off'});
 const key=el('input',{type:'password',id:'ai-key',autocomplete:'off',spellcheck:false});
 const remember=el('input',{type:'checkbox',id:'ai-remember'});
 const save=el('button',{type:'button',class:'primary',id:'btn-ai-configure',text:'保存并授权服务'});
 const stop=el('button',{type:'button',class:'ghost',id:'btn-ai-clear',text:'关闭AI并删除已保存密钥'});
 const test=el('button',{type:'button',class:'ghost',id:'btn-ai-test',text:'测试已保存配置'});
 const clear=el('button',{type:'button',class:'ghost',id:'btn-ai-clear-cache',text:'清空已验证计划缓存'});
 const status=await send<AiStatus>('AI_STATUS').catch(()=>null);if(!card.isConnected)return;
 function show(value:AiStatus){card.dispatchEvent(new Event('applygo-workflow-changed'));statusText.textContent=`${value.enabled&&value.hasKey?(value.remembered?'AI服务已配置，配置已记住':'AI服务已配置，仅本次会话有效'):'AI服务未配置'}；手动分析需逐次确认，任务内AI状态见下方；请求尝试 ${value.attempts} 次；已验证缓存 ${value.cacheEntries} 项。${value.remembered?'重启后自动恢复；开启资料保护时需先解锁，无需重填密钥。':'会话结束或锁定后需重新配置；可勾选记住配置。'}`;}
 if(status){endpoint.value=status.endpoint;model.value=status.model;provider.value=inferAiProvider(status.endpoint);remember.checked=status.remembered;show(status);}else statusText.textContent='AI状态读取失败，请重新打开设置。';
 const updateHint=()=>{providerHint.textContent=AI_PROVIDERS.find(item=>item.id===provider.value)!.hint;};updateHint();
 on(provider,'change',()=>{const preset=AI_PROVIDERS.find(item=>item.id===provider.value)!;endpoint.value=preset.endpoint;model.value=preset.model;key.value='';updateHint();});
 on(endpoint,'input',()=>{provider.value=inferAiProvider(endpoint.value);key.value='';updateHint();});
 card.append(statusText,field('AI服务',provider),providerHint,field('完整接口地址（HTTPS，不自动补路径）',endpoint),field('模型ID',model),field('API密钥',key),el('label',{},[remember,' 记住配置和密钥，下次打开自动恢复']),el('p',{class:'hint',text:'未勾选时仅本次会话有效。记住后保存在此浏览器：开启资料保护时加密，未开启时为本机明文；不进入导出或备份。锁定只暂停使用，解锁后恢复。'}),el('p',{class:'hint',text:'保存不调用模型、不扣API额度。修改地址需重新输入密钥并授权。关闭AI不删除已验证对应关系，可另行清空缓存。'}),el('div',{class:'actions'},[save,test,stop,clear]));
 on(save,'click',()=>{
  let address:ReturnType<typeof parseAiEndpoint>;try{address=parseAiEndpoint(endpoint.value.trim());if(!model.value.trim()||key.value.trim().length<8)throw new Error('请填写模型ID及有效密钥');}catch(error){toast(describeError(error),'error');return;}
  save.disabled=true;
  // Permission request starts directly in the user's click, before any await.
  const permission=chrome.permissions.request({origins:[address.permission]});
  void permission.then(async granted=>{if(!granted)throw new Error('未授权该服务，AI保持原配置');const result=await send<AiStatus>('AI_CONFIGURE',{enabled:true,remember:remember.checked,endpoint:address.endpoint,model:model.value.trim(),apiKey:key.value.trim()});key.value='';show(result);toast('AI服务已保存；任务内分析仍须另行用途授权','success');}).catch((error:unknown)=>toast(describeError(error),'error')).finally(()=>{save.disabled=false;});
 });
 on(test,'click',()=>{test.disabled=true;void requestExtraAi('connection').then(result=>{if(result)toast('连接成功：密钥、模型与JSON输出可用','success');}).catch((error:unknown)=>toast(describeError(error),'error')).finally(()=>{test.disabled=false;});});
 on(stop,'click',()=>{stop.disabled=true;void send<AiStatus>('AI_CLEAR').then(value=>{key.value='';visibleBatches.clear();show(value);}).catch((error:unknown)=>toast(describeError(error),'error')).finally(()=>{stop.disabled=false;});});
 on(clear,'click',()=>{void actionDialog({title:'清空已验证计划缓存',description:'只清除AI填写成功后记住的抽象对应关系，不影响履历、投递记录及手工保存的规则。',confirmLabel:'清空缓存',submit:()=>send<AiStatus>('AI_CLEAR_CACHE')}).then(value=>{if(value)show(value);});});
 await renderWorkflowConsent(card);
 await renderWorkflowSettings(card);
}

export async function renderAiReview(host:HTMLElement,snapshot:RunSnapshot,state:StateView,reload:()=>void){
 const workflowItems=snapshot.semanticAnalysis?.items.filter(item=>item.disposition==='review'&&item.source&&snapshot.report.fields.some(field=>field.fieldId===item.fieldId&&['NO_MATCH','AMBIGUOUS_FIELD','AMBIGUOUS_RECORD'].includes(field.reasonCode)))??[];
 const workflowBatch:AiBatch|undefined=workflowItems.length?{id:'workflow',runId:snapshot.report.id,attempts:snapshot.report.modelCalls,usage:{inputTokens:snapshot.report.modelUsage?.knownInputTokens??null,outputTokens:snapshot.report.modelUsage?.knownOutputTokens??null},items:workflowItems.map(item=>({targetId:item.fieldId,status:'suggested',source:item.source,pageGroupId:item.pageGroupId??null,explanation:'本轮填写前的AI来源建议，请预览本地资料后确认。'}))}:undefined;
 const batch=visibleBatches.get(snapshot.report.id)??workflowBatch;
 const workflow=Boolean(batch&&batch===workflowBatch);
 const usage=snapshot.report.modelUsage,unknownUsage=usage?.unreportedRequests??snapshot.report.modelCalls;
 host.append(el('p',{id:'workflow-model-usage',class:'hint',text:`本次AI用量：${snapshot.report.modelCalls}次请求；已知输入${usage?.knownInputTokens??0}、输出${usage?.knownOutputTokens??0} Token${unknownUsage?`，另有${unknownUsage}次用量未知`:''}。费用以服务商账单为准。`}));
 if(snapshot.semanticAnalysis?.status==='failed')host.append(el('p',{class:'hint',text:'本次自动分析未全部完成，已保留本地结果和有效建议；没有自动重试。'}));
 const status=await send<AiStatus>('AI_STATUS').catch(()=>null);
 const hasActiveBatch=Boolean(batch?.items.length);
 // 未使用时收进 details，避免挡在「还需处理」列表前面像主流程。
 const card=hasActiveBatch
  ? el('section',{class:'card',id:'ai-review'},[el('h3',{text:'AI 建议（可选）'}),el('p',{class:'hint',text:'只帮还没对上的空白字段找对应；缺资料、待核对或不支持的控件仍按列表处理。'})])
  : el('details',{class:'card',id:'ai-review'},[el('summary',{text:'可选：用 AI 帮未匹配字段找对应'}),el('p',{class:'hint',text:'只分析空白、未匹配且可操作的字段，每次最多 25 项。不会自动提交申请。'})]);
 host.append(card);
 if(!card.isConnected)return;
 const settings=el('button',{type:'button',class:'ghost',text:'配置我的 AI 服务'});on(settings,'click',()=>{location.hash='settings';});
 if(!status?.enabled||!status.hasKey){card.append(el('p',{class:'hint',text:'默认关闭。用你自己的密钥启用后，才会发送页面字段描述。'}),settings);return;}
 const eligibleCount=snapshot.aiEligibleCount??0;
 const analyze=el('button',{type:'button',class:'primary',id:'btn-ai-preview',text:eligibleCount?`预览分析这 ${Math.min(eligibleCount,25)} 项`:'当前没有适合AI分析的字段',disabled:!eligibleCount||snapshot.needsRescan||isActiveRun(snapshot.report.phase,snapshot.report.finishedAt)});
 if(!eligibleCount&&!snapshot.needsRescan)card.append(el('p',{class:'hint',text:'剩余问题请按待办提示补充资料、确认经历或在网页处理控件；本次不会发送模型请求。'}));
 if(snapshot.needsRescan)card.append(el('p',{text:'请先重新扫描，再使用 AI。'}));
 const tech=el('details',{},[el('summary',{text:'服务与用量'}),el('p',{class:'hint',text:`${new URL(status.endpoint).host} · ${status.model} · 本轮已请求 ${snapshot.report.modelCalls} 次`})]);
 card.append(tech,el('div',{class:'actions'},[analyze,settings]));
 on(analyze,'click',()=>{
  analyze.disabled=true;
  void (async()=>{
   const preview=await send<{previewId:string;endpoint:string;model:string;included:number;remaining:number;request:unknown}>('AI_PREPARE',{runId:snapshot.report.id});
   let disableSubmit:(value:boolean)=>void=()=>{},cancel:HTMLButtonElement;
   const next=await actionDialog<AiBatch>({title:'确认发送页面描述',description:`将${preview.included}项描述发送至 ${new URL(preview.endpoint).host}，模型 ${preview.model}。不含履历正文、控件值和密钥；标签文字也可能含个人信息，请检查。一次请求可能计费，无自动重试。${preview.remaining?`另有${preview.remaining}项超出本批上限。`:''}`,confirmLabel:'发送并分析一次',body:(body,setEnabled)=>{disableSubmit=setEnabled;cancel=el('button',{type:'button',id:'btn-ai-cancel',text:'取消模型请求',disabled:true});on(cancel,'click',()=>{cancel.disabled=true;void send('AI_CANCEL').catch((error:unknown)=>toast(describeError(error),'error'));});const payload=el('textarea',{id:'ai-payload-preview',readonly:true,rows:14,'aria-label':'待发送的页面描述'});payload.value=JSON.stringify(preview.request,null,2);body.append(el('p',{text:`本次分析 ${preview.included} 个字段，只发送标签、所属分区、控件描述和标准字段目录。`}),el('details',{},[el('summary',{text:'技术详情：查看完整请求'}),payload]),cancel);},submit:async()=>{disableSubmit(false);cancel.disabled=false;try{return await send<AiBatch>('AI_ANALYZE',{previewId:preview.previewId});}finally{cancel.disabled=true;}}});
   if(next){visibleBatches.set(snapshot.report.id,next);reload();}
  })().catch((error:unknown)=>toast(describeError(error),'error')).finally(()=>{analyze.disabled=false;});
 });
 if(!batch)return;
 if(!workflow)card.append(el('p',{class:'hint',text:`本次计费量：输入 ${batch.usage.inputTokens??'未知'} token，输出 ${batch.usage.outputTokens??'未知'} token。以服务商账单为准。建议未经采用不会写入。`}));
 const profile=state.profiles.find(candidate=>candidate.profileVersionId===snapshot.report.profileVersionId);
 for(const item of batch.items){
  const row=el('div',{class:'ai-suggestion','data-target-id':item.targetId});
  const target=snapshot.report.fields.find(field=>field.fieldId===item.targetId);
  row.append(el('strong',{text:target?.label??item.targetId}),el('p',{text:item.explanation}));
  if(item.status!=='suggested'||!item.source){row.append(el('p',{class:'hint',text:item.status==='ambiguous'?'归属不明确，请手动处理':'未找到可用建议'}));card.append(row);continue;}
  const source=item.source,section=getSection(source.section),catalog=getCatalogField(source.section,source.field);
  row.append(el('p',{text:`建议来源：${section?.label??source.section} / ${catalog?.label??source.field}`}));
  const record=el('select',{'aria-label':'选择对应履历经历'});
  if(section?.repeated&&profile){record.append(el('option',{value:'',text:'请选择对应经历…'}));const entries=profile.data[source.section as keyof typeof profile.data] as Array<{id:string;school?:string;company?:string;name?:string}>;for(const entry of entries??[])record.append(el('option',{value:entry.id,text:entry.school??entry.company??entry.name??entry.id}));if(entries?.length===1)record.value=entries[0]!.id;row.append(record);}
  const localPreview=el('p',{class:'hint','data-ai-value-preview':''});
  const longPreview=el('details',{},[el('summary',{text:'查看完整拟填内容'})]);
  const fullValue=el('p',{class:'hint'});longPreview.append(fullValue);longPreview.hidden=true;
  const remember=el('input',{type:'checkbox','aria-label':'验证成功后记住对应关系'});
  const apply=el('button',{type:'button',class:'primary','data-action':'ai-apply',text:'采用并填写此项'});
  const showLocalValue=()=>{
   let text='',ready=false;
   if(!profile)text='本轮履历已不可用，请重新扫描。';
   else if(section?.repeated&&!record.value)text='请先选择对应经历，再查看将填内容。';
   else {const value=readFieldValue(profile.data,{...source,...(record.value?{recordId:record.value}:{})});
    if(value.kind==='missing')text='履历暂缺此项内容，请在“我的履历”补充保存后重新扫描。';
    else {text=typeof value.value==='string'?value.value:JSON.stringify(value.value);ready=true;}
   }
   localPreview.textContent=ready?`将填内容（仅本地预览）：${text.slice(0,240)}${text.length>240?'…':''}`:text;
   fullValue.textContent=text;longPreview.hidden=!ready||text.length<=240;
   apply.disabled=snapshot.needsRescan||isActiveRun(snapshot.report.phase,snapshot.report.finishedAt)||!ready;
  };
  on(record,'change',showLocalValue);showLocalValue();row.append(localPreview,longPreview);
  row.append(el('label',{},[remember,' 验证成功后记住对应关系']),apply);
  on(apply,'click',()=>{if(section?.repeated&&!record.value){toast('请先选择对应的真实履历经历','error');return;}apply.disabled=true;void send<{verified:boolean;cached:boolean;outcome:{reasonCode:string}}>(workflow?'AI_WORKFLOW_APPLY':'AI_APPLY',{...(workflow?{runId:batch.runId}:{batchId:batch.id}),targetId:item.targetId,...(record.value?{recordId:record.value}:{}),remember:remember.checked}).then(result=>{batch.items=batch.items.filter(candidate=>candidate.targetId!==item.targetId);toast(result.verified?`已填写并验证${result.cached?'，已记住对应关系':''}`:'本项仍需处理，请查看最新结果原因',result.verified?'success':'info');reload();}).catch((error:unknown)=>toast(describeError(error),'error')).finally(showLocalValue);});
  card.append(row);
 }
}
