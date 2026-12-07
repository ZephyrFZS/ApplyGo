import { DEFAULT_WORKFLOW_LIMITS, WORKFLOW_LIMIT_BOUNDS, workflowLimitsSchema, type WorkflowLimits, type WorkflowLimitsSettings } from '../shared/ai-workflow';
import { describeError, el, on, send } from './common';

export async function renderWorkflowSettings(host: HTMLElement): Promise<void> {
  const panel = el('details',{id:'ai-workflow-limits'},[
    el('summary',{text:'任务内 AI 的用量限制'}),
    el('p',{class:'hint',text:'这些限制用于授权后的任务内AI分析。保存不会调用模型或开启AI；需要在用途授权中主动同意。手动预览分析沿用原单次限制。'}),
  ]);
  host.append(panel);
  const form = el('form',{'aria-label':'AI任务限制'});
  const number = (id:string,min:number,max:number) => el('input',{id,type:'number',required:true,min,max,step:1});
  const requests = number('ai-limit-requests',1,WORKFLOW_LIMIT_BOUNDS.maxRequests);
  const batch = number('ai-limit-batch',1,WORKFLOW_LIMIT_BOUNDS.batchSize);
  const timeout = number('ai-limit-timeout',1,WORKFLOW_LIMIT_BOUNDS.timeoutMs/1000);
  const total = number('ai-limit-total',1,WORKFLOW_LIMIT_BOUNDS.totalMs/1000);
  for (const [label,input] of [
    ['每任务最多请求次数',requests],['每批最多字段数',batch],['单批最长等待（秒）',timeout],['总分析时限（秒）',total],
  ] as const) form.append(el('label',{class:'form-field'},[el('span',{text:label}),input]));
  const status = el('p',{id:'ai-limits-status',class:'hint',role:'status',text:'正在读取限制…'});
  const save = el('button',{type:'submit',id:'btn-ai-limits-save',text:'保存限制'});
  const defaults = el('button',{type:'button',id:'btn-ai-limits-defaults',text:'填入默认值'});
  const reload = el('button',{type:'button',id:'btn-ai-limits-reload',text:'重新读取已保存限制'});
  form.append(el('p',{class:'hint',text:`可设范围：1～${WORKFLOW_LIMIT_BOUNDS.maxRequests}次、每批1～${WORKFLOW_LIMIT_BOUNDS.batchSize}项、单批1～${WORKFLOW_LIMIT_BOUNDS.timeoutMs/1000}秒、总计1～${WORKFLOW_LIMIT_BOUNDS.totalMs/1000}秒。总时限不得短于单批时限；失败不自动重试，剩余项留待人工处理。`}),
    el('p',{class:'hint',text:'次数和时限不等于费用封顶。提高任一额度后，已有用途授权不能直接覆盖新额度。数字限制仅保存在本机，不进入履历或备份。'}),
    status,el('div',{class:'actions'},[save,defaults,reload]));
  panel.append(form);
  let revision: number | null = null;
  const controls = [requests,batch,timeout,total,save,defaults,reload];
  const busy = (value:boolean) => controls.forEach(node=>{node.disabled=value;});
  const fill = (limits:WorkflowLimits) => {
    requests.value=String(limits.maxRequests);batch.value=String(limits.batchSize);
    timeout.value=String(limits.timeoutMs/1000);total.value=String(limits.totalMs/1000);
  };
  async function load() {
    busy(true);
    try {
      const value=await send<WorkflowLimitsSettings>('AI_WORKFLOW_LIMITS_GET');
      if(!panel.isConnected)return;
      revision=value.revision;fill(value.limits);
      status.textContent=value.needsRepair?'已保存的限制无法读取，显示安全默认值；请核对后保存修复。':`已读取${revision?'保存的限制':'默认限制'}。保存不会产生模型请求。`;
    } catch(error) { status.textContent=describeError(error); }
    finally { busy(false);save.disabled=revision===null; }
  }
  on(defaults,'click',()=>{fill(DEFAULT_WORKFLOW_LIMITS);status.textContent='已填入默认值；点击“保存限制”后生效。';});
  on(reload,'click',()=>{void load();});
  on(form,'submit',event=>{
    event.preventDefault();if(revision===null||!form.reportValidity())return;
    const parsed=workflowLimitsSchema.safeParse({maxRequests:Number(requests.value),batchSize:Number(batch.value),timeoutMs:Number(timeout.value)*1000,totalMs:Number(total.value)*1000});
    if(!parsed.success){status.textContent=parsed.error.issues[0]?.message??'请核对限制范围';return;}
    busy(true);
    void send<WorkflowLimitsSettings>('AI_WORKFLOW_LIMITS_SET',{expectedRevision:revision,limits:parsed.data}).then(value=>{
      revision=value.revision;fill(value.limits);status.textContent='限制已保存；未调用模型，也未因此开启自动分析。提高额度后需按新额度授权。';
      host.dispatchEvent(new Event('applygo-workflow-changed'));
    }).catch((error:unknown)=>{status.textContent=describeError(error);}).finally(()=>busy(false));
  });
  await load();
}
