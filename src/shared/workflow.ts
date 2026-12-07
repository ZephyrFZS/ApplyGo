/** Runtime-only workflow metadata. Never extend persisted RunReport implicitly. */
export type WorkflowStage = 'validating' | 'preparing-records' | 'semantic-analysis' | 'executing' | 'settling'
  | 'completed' | 'cancelled' | 'interrupted' | 'failed';
export interface WorkflowSnapshot { version: 1; mode: 'local'; stage: WorkflowStage }

export function isActiveRun(phase: string, finishedAt: string | null): boolean {
  return !finishedAt && (phase === 'scanning' || phase === 'filling');
}

export function workflowLabel(workflow: WorkflowSnapshot): string {
  const labels: Record<WorkflowStage, string> = {
    validating: '正在检查填写来源与页面',
    'preparing-records': '正在准备网页经历区块',
    'semantic-analysis': '正在分析待对应字段',
    executing: '正在填写并回读', settling: '正在检查页面变化与填写结果',
    completed: '本轮处理已结束', cancelled: '本次任务已停止',
    interrupted: '本次任务已中断，请核对网页后重新扫描', failed: '本次任务未完成，请检查结果',
  };
  return labels[workflow.stage];
}
