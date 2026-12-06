import type { ApplicationRecord, RunReport } from './types';
import { isOpenTodo } from './run-feedback';

/** 仅在已有投递身份或明确页面路径下归并；丢失 query 的详情页不猜岗位身份。 */
export function unfinishedRuns(runs: RunReport[]): RunReport[] {
  const latest = new Map<string, RunReport>();
  for (const run of [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt))) {
    const key = run.applicationId ? `app:${run.applicationId}` : run.homePageKey ? `page:${run.homePageKey}` : `run:${run.id}`;
    if (!latest.has(key)) latest.set(key, run);
  }
  // 先取最新一轮，再过滤完成项，不能让已完成页面的旧待办重新出现。
  return [...latest.values()].filter(run => !run.homeDismissed && run.fields.some(isOpenTodo));
}

/** 侧栏／空 hash 默认打开：优先最近未结页，否则最近一轮。 */
export function defaultReviewRun(runs: RunReport[]): RunReport | null {
  const open = unfinishedRuns(runs);
  if (open[0]) return open[0];
  return [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null;
}

/** 结果页「以往填写」列表：时间倒序（未结在行上自行标待办数）。 */
export function recentRunsNewestFirst(runs: RunReport[]): RunReport[] {
  return [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function dueApplications(records: ApplicationRecord[], today: string): ApplicationRecord[] {
  return records.filter(record => record.submissionEvidence?.kind === 'user-confirmed' &&
    !['rejected', 'closed', 'offer'].includes(record.status) && record.followUpDate && record.followUpDate <= today)
    .sort((a,b) => a.followUpDate!.localeCompare(b.followUpDate!));
}
