import type { WorkflowAiStatus, WorkflowConsentPreview } from '../shared/ai-workflow';
import { actionDialog } from './dialog';
import { describeError, el, on, send } from './common';

export async function renderWorkflowConsent(host:HTMLElement):Promise<void>{
 const panel=el('section',{id:'ai-workflow-consent'},[el('h4',{text:'在填写前使用AI分析（可选）'})]);
 const status=el('p',{id:'ai-workflow-status',class:'hint',role:'status'});
 const enable=el('button',{type:'button',id:'btn-ai-workflow-enable',text:'查看用途并授权'});
 const revoke=el('button',{type:'button',id:'btn-ai-workflow-revoke',text:'关闭任务内AI并撤销授权'});
 panel.append(status,el('p',{class:'hint',text:'默认关闭。开启后仅分析未对应的空字段；AI建议仍需你确认后才填写。网页覆盖、敏感资料、声明与提交权限不因此改变。'}),el('div',{class:'actions'},[enable,revoke]));host.append(panel);
 let loading=0;
 async function load(){const sequence=++loading;try{
  const value=await send<WorkflowAiStatus>('AI_WORKFLOW_STATUS');if(sequence!==loading||!panel.isConnected)return;
  status.textContent=!value.previewAvailable?'任务内AI仍待离线评测与阶段验收，当前版本未开放；本地填写和原手动AI仍可使用。':value.active?`已开启（建议模式）：${value.model}；本次任务最多${value.limits.maxRequests}次、每批${value.limits.batchSize}项，总分析${value.limits.totalMs/1000}秒。${value.remembered?'授权随已记住的配置保存在本机。':'授权仅本次会话有效。'}`:value.reason==='changed'?'当前配置或额度不在原授权范围，请重新查看用途后授权。':value.configured?'未开启任务内AI；本地填写可继续使用。':'请先保存AI服务与密钥；本地填写无需配置。';
  enable.disabled=!value.configured||!value.previewAvailable;enable.textContent=value.active?'查看范围并重新授权':'查看用途并授权';revoke.disabled=!value.configured;
 }catch(error){status.textContent=describeError(error);enable.disabled=true;}}
 host.addEventListener('applygo-workflow-changed',()=>{void load();});
 on(enable,'click',()=>{enable.disabled=true;void(async()=>{
  const preview=await send<WorkflowConsentPreview>('AI_WORKFLOW_CONSENT_PREPARE');
  const result=await actionDialog({title:'允许在填写前分析网页字段？',confirmLabel:'同意用途与额度并开启',cancelLabel:'暂不启用',body:(body,setEnabled)=>{
   setEnabled(false);const agree=el('input',{type:'checkbox',id:'ai-workflow-agree'});
   body.append(el('p',{text:`服务地址：${preview.endpoint}`}),el('p',{text:`模型：${preview.model}。每任务最多${preview.limits.maxRequests}次，每批最多${preview.limits.batchSize}项；单批${preview.limits.timeoutMs/1000}秒，总分析${preview.limits.totalMs/1000}秒。`}),
    el('p',{text:'仅用于招聘网页字段语义匹配。发送字段标签、分区、控件描述和允许字段目录；标签可能含个人信息。不发送整份履历、网页实际值或完整DOM。密钥仅用于认证。'}),
    el('p',{text:'请求可能收费；次数和时限不等于费用封顶。失败不自动重试。建议仍需本人确认；此次同意不授予覆盖、敏感填写、声明或提交权限。'}),
    el('p',{text:`${preview.remembered?'授权记录只含随机配置编号、用途、时间及额度，以本机明文保存，不进入履历备份；密钥沿用原资料保护，锁定后暂停。':'授权仅随当前会话保留。'}可随时关闭并撤销，尽可能取消在途请求；已发出的内容无法收回，服务商仍可能计费。更换服务/模型或提高任一额度须重新授权。`}),
    el('label',{},[agree,' 我理解上述用途、外发范围及额度，并同意在后续填写任务中按需使用']));
   on(agree,'change',()=>setEnabled(agree.checked));
  },submit:()=>send('AI_WORKFLOW_CONSENT_GRANT',{previewId:preview.previewId,accepted:true})});
  if(result)await load();
 })().catch((error:unknown)=>{status.textContent=describeError(error);}).finally(()=>{enable.disabled=false;});});
 on(revoke,'click',()=>{revoke.disabled=true;void send('AI_WORKFLOW_REVOKE').then(()=>load()).catch((error:unknown)=>{status.textContent=describeError(error);}).finally(()=>{revoke.disabled=false;});});
 await load();
}
