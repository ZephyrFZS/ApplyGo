import { eligibleAiFields } from '../shared/ai';
import { planWithSemantic } from './semantic-planning';
import { getWorkflowLimits } from './workflow-settings';
import { workflowSemanticProvider, type SemanticProvider } from './semantic-provider';
import type { SemanticAnalysis } from '../shared/semantic-plan';
import { LocalWorkflow } from './workflow';
import type { WorkflowSnapshot } from '../shared/workflow';
import { cachedPlanRun, structureSignature, digest } from './semantic-cache';
import { saveRunEvidence, loadRunEvidence } from './run-evidence';
import { emptyFillMessage } from '../shared/run-feedback';
import { findApplication } from '../shared/application-metadata';
import type { AppState } from '../shared/types';
import { z } from 'zod';
import { ConfirmationGrants, type ConfirmationContext } from './confirmations';
import { readFieldValue, describeFieldRef } from '../shared/field-catalog';
import { buildRouteKey, buildCanonicalUrl, extractJobId } from '../shared/urls';
import {
  makeEnvelope, scanResultSchema, fieldDescriptorSchema, type ExecutionOutcome, type Reply, type ScanResult,
} from '../shared/protocol';
import { isInjectablePage } from '../shared/urls';
import type { FieldRef, FieldResult, FillAction, KnownSection, RunPhase, RunReport } from '../shared/types';
import { applicableRules, type RuleScope } from './rules';
import { planFieldRetry, planRun, recordSummaries, type PlanResult } from './planner';
import { findProfile, isDemoProfile, isLoopbackOrigin } from './profiles';
import { getState, getUnreadable, mutate, removeActiveRun, upsertActiveRun, getActiveRuns, setActiveRuns, vaultSessionId, assertVaultSession } from './storage';

/** 运行协调：绑定 tab/document/run，分派扫描与执行，汇总报告。 */

export class RunError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'RunError';
  }
}

interface RunContext {
  workflow: LocalWorkflow;
  semanticProvider: SemanticProvider | null;
  semanticAnalysis?: SemanticAnalysis;
  questionScopeKey?: string;
  questionPageUrl?: string;
  needsRescan?: boolean;
  runId: string;
  vaultSession: string;
  /** 用户为整组网页经历指定的履历记录：recordInstanceId -> recordId。 */
  userRecordBindings: Map<string, string>;
  nonce: string;
  tabId: number;
  documentId: string | null;
  origin: string;
  routeKey: string;
  profileVersionId: string;
  applicationId: string | null;
  scan: ScanResult;
  plan: PlanResult;
  planRevision: number;
  executionPass: number;
  /** 失败字段最多额外自动重试一次，避免动态补扫形成循环。 */
  automaticRetryKeys: Set<string>;
  report: RunReport;
  lastSeq: number;
  finished: boolean;
  /** 手动重试/整组绑定只执行用户指定的动作，完成后不触发全页自动补扫。 */
  skipNextAutomaticContinuation: boolean;
}

const runs = new Map<string, RunContext>();
const watchdogs = new Map<string, ReturnType<typeof setTimeout>>();
/** 超过这个时间没有任何进度，就查询一次目标页面，仍失联则标记中断。 */
const PROGRESS_WATCHDOG_MS = 10_000;
const runsByDocument = new Map<string, string>();
const PROGRESS_PERSIST_MS = 500;
/** 下拉选择可能继续展开新的条件字段；一键填写最多做三次稳定化扫描。 */
const MAX_EXECUTION_PASSES = 3;
const lastPersist = new Map<string, number>();

const applicationDeletionLocks = new Set<string>();
const preparingApplications = new Map<string, number>();
function assertWritableRun(context: RunContext, state?: AppState): void {
  if (context.needsRescan) throw new RunError('RESCAN_REQUIRED', '资料正在补充或已变化，请重新扫描后再填写。');
  if (context.applicationId && (applicationDeletionLocks.has(context.applicationId) || (state && !findApplication(state, context.applicationId)))) throw new RunError('APPLICATION_DELETED', '关联投递记录已删除，请恢复或重新扫描。');
}
export async function guardApplicationDeletion<T>(id: string, work: () => Promise<T>): Promise<T> {
  if (applicationDeletionLocks.has(id)) throw new RunError('APPLICATION_BUSY', '正在处理此记录。');
  applicationDeletionLocks.add(id);
  try {
    if (preparingApplications.has(id) || [...runs.values()].some((run) => run.applicationId === id && !run.finished && run.report.phase !== 'planned')) throw new RunError('RUN_ACTIVE', '此记录正在扫描或填写，请在结果页停止任务并等待结束后再删除。');
    return await work();
  } finally { applicationDeletionLocks.delete(id); }
}
export function invalidateApplicationPlans(id: string): void {
  for (const run of runs.values()) if (run.applicationId === id) { run.needsRescan = true; run.planRevision++; }
  for (const [key, preview] of confirmationPreviews) if (runs.get(preview.context.runId)?.applicationId === id) confirmationPreviews.delete(key);
}
export function invalidateRun(runId: string): void {
  const run = runs.get(runId); if (!run) return;
  assertVaultSession(run.vaultSession);
  if (preparingVersions.has(run.profileVersionId) || (!run.finished && run.report.phase !== 'planned')) throw new RunError('RUN_ACTIVE', '请先停止填写并等待结束，再补充资料。');
  run.needsRescan = true; run.planRevision++;
  for (const [key, preview] of confirmationPreviews) if (preview.context.runId === runId) confirmationPreviews.delete(key);
}
export async function rescanRun(runId: string, versionId: string) {
  const run = runs.get(runId); if (!run) throw new RunError('RUN_NOT_FOUND', '当前页连接已失效，请回到申请页面从插件重新扫描。');
  assertVaultSession(run.vaultSession);
  const state = await getState(), profile = findProfile(state, versionId), original = state.profiles.find((profile) => profile.profileVersionId === run.profileVersionId);
  if (!profile || !original || profile.profileId !== original.profileId) throw new RunError('PROFILE_NOT_FOUND', '请选择本轮对应履历的有效版本。');
  const tab = await chrome.tabs.get(run.tabId);
  if (!tab.url || new URL(tab.url).origin !== run.origin || buildRouteKey(tab.url) !== run.routeKey) throw new RunError('STALE_PAGE', '申请页面或岗位已变化，请从插件重新扫描。');
  invalidateRun(runId);
  return prepareRun({ targetTabId: run.tabId, profileVersionId: versionId, applicationId: run.applicationId, mode: 'scan' });
}

/** Result-page CTA: write using the same application tab as an existing run (rescans then fills). */
export async function fillFromRun(runId: string) {
  const run = runs.get(runId); if (!run) throw new RunError('RUN_NOT_FOUND', '当前页连接已失效，请回到申请页面从插件填写。');
  if (run.needsRescan) throw new RunError('STALE_PAGE', '请先重新扫描后再填写。');
  assertVaultSession(run.vaultSession);
  const state = await getState();
  if (state.activeProfileVersionId && state.activeProfileVersionId !== run.profileVersionId) {
    throw new RunError('STALE_PROFILE', '履历已切换，请重新扫描后再填写。');
  }
  const tab = await chrome.tabs.get(run.tabId);
  if (!tab.url || new URL(tab.url).origin !== run.origin || buildRouteKey(tab.url) !== run.routeKey) {
    throw new RunError('STALE_PAGE', '申请页面或岗位已变化，请回到申请页打开插件填写。');
  }
  return prepareRun({
    targetTabId: run.tabId,
    profileVersionId: run.profileVersionId,
    applicationId: run.applicationId,
    mode: 'fill',
  });
}

const documentKey = (tabId: number, documentId: string | null) => `${tabId}::${documentId ?? 'main'}`;

async function questionKeysForRun(context: RunContext): Promise<string[]> {
  if(!context.questionScopeKey || !context.questionPageUrl) return [];
  const tab=await chrome.tabs.get(context.tabId);
  return tab.url===context.questionPageUrl ? [context.runId,context.questionScopeKey] : [];
}
async function sendToContent<T>(tabId: number, type: string, payload: unknown): Promise<T> {
  if (type !== 'CANCEL_EXECUTION') vaultSessionId();
  const runId = (payload as { runId?: string }).runId;
  const context = runId ? runs.get(runId) : undefined;
  if (type === 'EXECUTE_PLAN' || type === 'ADD_RECORDS') {
    if (getUnreadable()) throw new RunError('STATE_UNREADABLE', '本地资料处于只读恢复保护，不能继续填写。');
    if (context?.workflow.ended && (type === 'EXECUTE_PLAN' || ((payload as {requests?: unknown[]}).requests?.length ?? 0) > 0)) throw new RunError('RUN_ENDED', '本次任务已停止或结束，请重新扫描。');
    if (!context || context.nonce !== (payload as { nonce?: string }).nonce) throw new RunError('RUN_NOT_FOUND', '运行已失效，请重新扫描');
    assertVaultSession(context.vaultSession);
    const current = await getState(); assertWritableRun(context, current);
    const customActions=(payload as {actions?:FillAction[]}).actions?.filter(action=>action.source.section==='customFields') ?? [];
    const scopedActions=customActions.some(action=>findProfile(current,context.profileVersionId)?.data.customFields.some(field=>field.id===action.source.recordId&&field.scope));
    if(scopedActions && !(await questionKeysForRun(context)).length) throw new RunError('STALE_PAGE','限定答案的原页面已变化，请重新扫描并指定适用页面');
    if (profileDeletionLocks.has(context.profileVersionId) || !findProfile(current, context.profileVersionId)) throw new RunError('PROFILE_NOT_FOUND', '该履历已删除，请选择履历并重新扫描。');
  }
  const envelope = makeEnvelope(type, payload);
  let reply: Reply<T> | undefined;
  try {
    reply = (await chrome.tabs.sendMessage(tabId, envelope, (context?.documentId ? { documentId: context.documentId } : { frameId: 0 }))) as Reply<T>;
  } catch (error) {
    throw new RunError('CONTENT_UNREACHABLE', `无法与网页通信：${(error as Error).message}`);
  }
  if (!reply) throw new RunError('CONTENT_UNREACHABLE', '网页没有回应，请刷新页面后重试');
  if (!reply.ok) throw new RunError(reply.error.code, reply.error.message);
  return reply.data;
}

async function injectContentScript(tabId: number): Promise<string> {
  vaultSessionId();
  const results = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    files: ['content.js'],
  });
  const id = results[0]?.documentId;
  if (!id) throw new RunError('NO_DOCUMENT', '无法确认网页身份');
  return id;
}

function newRunReport(input: {
  runId: string;
  profileVersionId: string;
  applicationId: string | null;
  origin: string;
  routeKey: string;
  phase: RunPhase;
}): RunReport {
  return {
    id: input.runId,
    profileVersionId: input.profileVersionId,
    applicationId: input.applicationId,
    origin: input.origin,
    routeKey: input.routeKey,
    phase: input.phase,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    modelCalls: 0,
    fields: [],
  };
}

async function persistReport(report: RunReport): Promise<void> {
  try { vaultSessionId(); } catch { return; }
  if (runs.has(report.id)) await saveRunEvidence(report.id, await getRun(report.id));
  await mutate(
    {
      requestId: `run-${report.id}-${report.phase}-${report.fields.length}-${Date.now()}`,
      bumpRevision: false,
    },
    ({ state }) => {
      const stored = state.recentRuns.find(entry => entry.id === report.id);
      if (stored?.homeDismissed !== undefined) report.homeDismissed = stored.homeDismissed;
      const others = state.recentRuns.filter((entry) => entry.id !== report.id);
      return { state: { ...state, recentRuns: [...others, report] }, data: null };
    },
  ).catch((error) => { try { vaultSessionId(); } catch { return; } throw error; });
}

/**
 * 扫描预览也要覆盖所有字段：能生成动作的字段标为 ready，真正有阻塞的字段保留 pending。
 * 否则「6 个可填 + 45 个待处理」会被错误显示成「本轮共 45 个字段」。
 */
function reportFieldsForPlan(scan: ScanResult, plan: PlanResult): FieldResult[] {
  const blocked = new Map(plan.results.map((field) => [field.fieldId, field]));
  const ready = new Map(plan.actions.map((action) => [action.fieldId, action]));
  const fields: FieldResult[] = [];
  for (const descriptor of scan.descriptors) {
    const blockedField = blocked.get(descriptor.fieldId);
    if (blockedField) {
      fields.push(blockedField);
      continue;
    }
    const action = ready.get(descriptor.fieldId);
    if (!action) continue;
    fields.push({
      fieldId: descriptor.fieldId,
      section: descriptor.section,
      source: action.source,
      outcome: 'ready',
      reasonCode: 'READY_TO_FILL',
      stage:'plan',
      label: descriptor.label,
      elapsedMs: 0,
    });
  }
  return fields;
}

export interface PrepareRunInput {
  targetTabId: number;
  profileVersionId: string;
  mode: 'scan' | 'fill';
  applicationId: string | null;
}

export interface PrepareRunOutput {
  runId: string;
  phase: RunPhase;
  scan: {
    origin: string;
    routeKey: string;
    pageTitle: string;
    fieldCount: number;
    adapterId: string | null;
    truncated: boolean;
    truncationReason: string | null;
    jobCandidate: ScanResult['jobCandidate'];
  };
  planned: number;
  pending: number;
  reused: boolean;
  notes: string[];
}

const profileDeletionLocks = new Set<string>();
const preparingVersions = new Map<string, number>();
export function profileRunStatus(ids: string[]) {
  return { preparing: ids.some((id) => preparingVersions.has(id)), activeRunIds: [...runs.values()].filter((run) => ids.includes(run.profileVersionId) && !run.finished && run.report.phase !== 'planned').map((run) => run.runId) };
}
export async function guardProfileDeletion<T>(ids: string[], work: () => Promise<T>): Promise<T> {
  if (ids.some((id) => profileDeletionLocks.has(id))) throw new RunError('PROFILE_BUSY', '正在处理这些资料，请稍后重试。');
  ids.forEach((id) => profileDeletionLocks.add(id));
  try {
    const status = profileRunStatus(ids);
    if (status.preparing || status.activeRunIds.length) throw new RunError('RUN_ACTIVE', '仍有扫描或填写使用这些版本，请先停止并等待当前动作结束。');
    return await work();
  } finally { ids.forEach((id) => profileDeletionLocks.delete(id)); }
}
export function invalidateProfilePlans(ids: string[]): void {
  for (const [id, context] of runs) if (ids.includes(context.profileVersionId)) {
    runs.delete(id); for (const [key, run] of runsByDocument) if (run === id) runsByDocument.delete(key);
    const timer = watchdogs.get(id); if (timer) clearTimeout(timer); watchdogs.delete(id); lastPersist.delete(id);
  }
  for (const [id, preview] of confirmationPreviews) if (ids.includes(preview.context.profileVersionId)) confirmationPreviews.delete(id);
}
export function targetRun(tabId: number): string | null { return [...runs.values()].filter((run) => run.tabId === tabId).at(-1)?.runId ?? null; }
export function hasTaskSince(at: string): boolean { return [...runs.values()].some((run) => Date.parse(run.report.startedAt) >= Date.parse(at)); }
const preparations = new Map<number, Promise<PrepareRunOutput>>();
export async function prepareRun(input: PrepareRunInput): Promise<PrepareRunOutput> {
  const pending = preparations.get(input.targetTabId);
  if (pending) return { ...await pending, reused: true };
  const task = prepareRunScoped(input);
  preparations.set(input.targetTabId, task);
  try { return await task; }
  finally { if (preparations.get(input.targetTabId) === task) preparations.delete(input.targetTabId); }
}
async function prepareRunScoped(input: PrepareRunInput): Promise<PrepareRunOutput> {
  if (profileDeletionLocks.has(input.profileVersionId)) throw new RunError('PROFILE_BUSY', '正在处理这份履历，请稍后重新扫描。');
  preparingVersions.set(input.profileVersionId, (preparingVersions.get(input.profileVersionId) ?? 0) + 1);
  if (input.applicationId && applicationDeletionLocks.has(input.applicationId)) { preparingVersions.set(input.profileVersionId, preparingVersions.get(input.profileVersionId)! - 1); if (!preparingVersions.get(input.profileVersionId)) preparingVersions.delete(input.profileVersionId); throw new RunError('APPLICATION_DELETED', '正在删除关联记录。'); }
  if (input.applicationId) preparingApplications.set(input.applicationId, (preparingApplications.get(input.applicationId) ?? 0) + 1);
  try { return await prepareRunImpl(input); }
  finally { if (input.applicationId) { const count = preparingApplications.get(input.applicationId)! - 1; if (count) preparingApplications.set(input.applicationId, count); else preparingApplications.delete(input.applicationId); } const count = preparingVersions.get(input.profileVersionId)! - 1; if (count) preparingVersions.set(input.profileVersionId, count); else preparingVersions.delete(input.profileVersionId); }
}
async function prepareRunImpl(input: PrepareRunInput): Promise<PrepareRunOutput> {
  const session = vaultSessionId();
  const state = await getState();
  if (input.applicationId && !findApplication(state, input.applicationId)) throw new RunError('APPLICATION_NOT_FOUND', '关联投递记录不存在或在回收站。');
  const profile = findProfile(state, input.profileVersionId);
  if (!profile) throw new RunError('PROFILE_NOT_FOUND', '找不到选定的履历版本');

  const tab = await chrome.tabs.get(input.targetTabId);
  if (!tab.url) throw new RunError('NO_URL', '无法读取当前标签页地址');
  const injectable = isInjectablePage(tab.url);
  if (!injectable.ok) throw new RunError('PAGE_NOT_SUPPORTED', injectable.message);

  const origin = new URL(tab.url).origin;
  if (isDemoProfile(profile) && !isLoopbackOrigin(origin)) {
    throw new RunError(
      'DEMO_PROFILE_RESTRICTED',
      '当前履历标记为虚构演示资料，只能在本地演示页面（127.0.0.1 / localhost）填写。',
    );
  }

  // 同一 document 已有运行时返回现有 runId 与进度，不创建并行运行。
  const existingRunId = runsByDocument.get(documentKey(input.targetTabId, null));
  const existing = existingRunId ? runs.get(existingRunId) : undefined;
  if (existing && !existing.finished) {
    return {
      runId: existing.runId,
      phase: existing.report.phase,
      scan: summarizeScan(existing.scan),
      planned: existing.plan.actions.length,
      pending: existing.plan.results.length,
      reused: true,
      notes: ['这一页已有正在进行的填写，已返回原有进度'],
    };
  }

  const documentId = await injectContentScript(input.targetTabId);
  assertVaultSession(session);

  const runId = `run-${crypto.randomUUID()}`;
  const nonce = crypto.randomUUID();
  const rawScan = await sendToContent<unknown>(input.targetTabId, 'SCAN_PAGE', { runId, nonce });
  const parsedScan = scanResultSchema.safeParse(rawScan);
  if (!parsedScan.success) throw new RunError('BAD_SCAN', '网页扫描结果格式不正确');
  let scan = parsedScan.data;
  assertVaultSession(session);

  const notes: string[] = [...(scan.diagnostics ?? [])];
  if (scan.truncated && scan.truncationReason) notes.push(scan.truncationReason);

  let applicationKey: string | undefined;
  // 首页身份只保存哈希。未知查询参数可能携带不同岗位身份，不据截断路径合并。
  const pageUrl = new URL(tab.url);
  if (extractJobId(tab.url) || (!pageUrl.search && !pageUrl.hash.includes('?'))) {
    const identity = buildCanonicalUrl(tab.url);
    if (identity) applicationKey = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity)))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  // Exact URL + browser document identity: a shared ATS host or normalized route is not an application identity.
  const questionScopeKey=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`${documentId}\n${tab.url}`)))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
  const scopeKeys = [runId,questionScopeKey];
  const scope: RuleScope = { origin: scan.origin, routeKey: scan.routeKey, formFingerprint: scan.formFingerprint };
  let rules = applicableRules(state, scope, scan.descriptors);
  let plan = await cachedPlanRun({ scan, profile, rules, scopeKeys });

  const report = newRunReport({
    runId,
    profileVersionId: profile.profileVersionId,
    applicationId: input.applicationId,
    origin: scan.origin,
    routeKey: scan.routeKey,
    phase: input.mode === 'scan' ? 'planned' : 'scanning',
  });
  if (applicationKey) report.homePageKey = applicationKey;



  const context: RunContext = {
    workflow: new LocalWorkflow(),
    semanticProvider: input.mode === 'fill' ? await workflowSemanticProvider(runId) : null,
    questionScopeKey, questionPageUrl:tab.url,
    runId,
    vaultSession: session,
    userRecordBindings: new Map(),
    nonce,
    tabId: input.targetTabId,
    documentId,
    origin: scan.origin,
    routeKey: scan.routeKey,
    profileVersionId: profile.profileVersionId,
    applicationId: input.applicationId,
    scan,
    plan,
    planRevision: 1,
    executionPass: 1,
    automaticRetryKeys: new Set(),
    report,
    lastSeq: 0,
    finished: false,
    skipNextAutomaticContinuation: false,
  };

  if (input.mode === 'scan') {
    assertVaultSession(session);
    report.fields = reportFieldsForPlan(scan, plan);
    report.phase = 'planned';
    report.finishedAt = new Date().toISOString();
    context.finished = true;
    context.workflow.advance('completed');
    runs.set(runId, context);
    runsByDocument.set(documentKey(input.targetTabId, null), runId);
    await persistReport(report);
    return {
      runId,
      phase: 'planned',
      scan: summarizeScan(scan),
      planned: plan.actions.length,
      pending: plan.results.length,
      reused: false,
      notes,
    };
  }

  report.fields = reportFieldsForPlan(scan, plan);
  runs.set(runId, context);
  runsByDocument.set(documentKey(input.targetTabId, null), runId);
  if (!plan.actions.length && !plan.addRequests.length && !context.semanticProvider) {
    const message = emptyFillMessage(report.fields);
    plan.recordBindingNotes.push(message);
    await endPreparation(context, 'completed');
    return { runId, phase: 'completed', scan: summarizeScan(scan), planned: 0, pending: plan.results.length, reused: false, notes: [...notes, message] };
  }
  // Return the real scanned plan and runId BEFORE record creation or other page mutations.
  await persistReport(report);
  assertPreparing(context);
  await upsertActiveRun({ runId, tabId: context.tabId, documentId: context.documentId ?? '', nonce,
    lastSeq: 0, lastSeenAt: new Date().toISOString(), planRevision: context.planRevision });
  assertPreparing(context);
  schedulePreparationWatchdog(context);
  setTimeout(() => {
    void executePreparedRun(context, state, notes).catch(async () => {
      if (runs.get(runId) !== context || context.finished) return;
      await endPreparation(context, 'interrupted');
      await sendToContent(context.tabId, 'CANCEL_EXECUTION', { runId, nonce }).catch(() => undefined);
    }).catch(() => undefined);
  }, 0);
  return { runId, phase: 'scanning', scan: summarizeScan(scan), planned: plan.actions.length,
    pending: plan.results.length, reused: false, notes };
}

function assertPreparing(context: RunContext): void {
  if (runs.get(context.runId) !== context || context.finished || context.workflow.ended) throw new RunError('RUN_ENDED', '任务已结束');
  assertVaultSession(context.vaultSession);
  assertWritableRun(context);
}

async function endPreparation(context: RunContext, phase: 'completed' | 'interrupted' | 'cancelled'): Promise<void> {
  clearWatchdog(context.runId);
  context.workflow.advance(phase);
  context.report.phase = context.workflow.cancelled ? 'cancelled' : phase;
  context.report.finishedAt = new Date().toISOString();
  context.finished = true;
  if (phase !== 'completed') context.report.fields = context.report.fields.map(field => field.outcome === 'ready'
    ? { ...field, outcome: 'pending' as const, reasonCode: phase === 'cancelled' ? 'USER_CANCELLED' as const : 'STALE_PAGE' as const }
    : field);
  try { await persistReport(context.report); }
  finally { await removeActiveRun(context.runId); }
}

function schedulePreparationWatchdog(context: RunContext, durationMs = 30_000): void {
  clearWatchdog(context.runId);
  watchdogs.set(context.runId, setTimeout(() => {
    if (context.finished || context.report.phase !== 'scanning') return;
    void endPreparation(context, 'interrupted').then(() => sendToContent(context.tabId, 'CANCEL_EXECUTION', {
      runId: context.runId, nonce: context.nonce,
    })).catch(() => undefined);
  }, durationMs));
}

async function executePreparedRun(context: RunContext, state: AppState, notes: string[]): Promise<void> {
  const { runId, nonce, report } = context;
  const input = { targetTabId: context.tabId, applicationId: context.applicationId };
  const profile = findProfile(state, context.profileVersionId);
  if (!profile) throw new RunError('PROFILE_NOT_FOUND', '履历已失效');
  const scopeKeys = await questionKeysForRun(context);
  let scan = context.scan, plan = context.plan;
  let rules = applicableRules(state, { origin: scan.origin, routeKey: scan.routeKey, formFingerprint: scan.formFingerprint }, scan.descriptors);
  assertPreparing(context);
  await activateExecutionTab(context.tabId);
  assertPreparing(context);
  // 需要新增经历时先新增、重新扫描并重新绑定，再生成最终动作。
  for (let addPass = 0; addPass < 2 && plan.addRequests.length > 0; addPass += 1) {
    assertPreparing(context);
    context.workflow.advance('preparing-records');
    // Only an initially empty language section gets a discovery pass. After one
    // slot exposes its fields, refine once; never repeat a failed Add operation.
    const languageProbe = plan.languageProbe === true;
    const languageCount = scan.recordInstances.filter(i => i.section === 'languages').length;
    const requests = addPass === 0 ? plan.addRequests : plan.addRequests
      .filter(r => r.section === 'languages').map(r => ({ ...r, count: Math.min(r.count, 4) }));
    if (!requests.length) break;
    try {
      const added = await sendToContent<{ scan: unknown; notes: string[] }>(
        input.targetTabId,
        'ADD_RECORDS',
        { runId, nonce, requests },
      );
      assertPreparing(context);
      notes.push(...added.notes);
      const rescanned = scanResultSchema.safeParse(added.scan);
      if (rescanned.success) {
        scan = rescanned.data;
        const newScope: RuleScope = {
          origin: scan.origin,
          routeKey: scan.routeKey,
          formFingerprint: scan.formFingerprint,
        };
        rules = applicableRules(state, newScope, scan.descriptors);
        plan = await cachedPlanRun({ scan, profile, rules, scopeKeys });
        assertPreparing(context);
        context.scan = scan;
        context.plan = plan;
        context.planRevision += 1;
      }
      if (!languageProbe ||
          scan.recordInstances.filter(i => i.section === 'languages').length <= languageCount ||
          !scan.descriptors.some(d => d.section === 'languages')) break;
    } catch (error) {
      assertPreparing(context);
      notes.push(`新增经历失败：${(error as Error).message}`);
      break;
    }
  }

  assertPreparing(context);
  const current = await getState();
  assertPreparing(context); assertWritableRun(context, current);
  const tab = await chrome.tabs.get(context.tabId);
  assertPreparing(context);
  if (!tab.url || new URL(tab.url).origin !== context.origin || buildRouteKey(tab.url) !== context.routeKey ||
      !findProfile(current, context.profileVersionId) || (current.activeProfileVersionId && current.activeProfileVersionId !== context.profileVersionId)) {
    throw new RunError('STALE_PAGE', '页面或履历已变化，请重新扫描');
  }
  // Optional semantic planning happens once, before the first field EXECUTE_PLAN.
  // M3 capability requires separate purpose consent; old manual AI settings alone cannot activate it.
  if (context.semanticProvider) {
    const revision = context.planRevision, dataRevision = current.revision;
    const key = async (value: ScanResult) => digest([await structureSignature(value), value.recordInstances,
      value.descriptors.map(field => [field.fieldId, field.recordInstanceId, field.semanticFingerprint, field.empty])]);
    const stamp = await key(scan);
    const assertCurrent = async (stage: 'preflight' | 'result' | 'commit') => {
      assertPreparing(context);
      const latest = await getState();
      assertPreparing(context); assertWritableRun(context, latest);
      const target = await chrome.tabs.get(context.tabId);
      if (context.planRevision !== revision || latest.revision !== dataRevision || target.url !== context.questionPageUrl ||
          latest.activeProfileVersionId !== context.profileVersionId || !findProfile(latest, context.profileVersionId)) {
        throw new RunError('STALE_PAGE', '分析期间页面、资料或计划已变化，请重新扫描');
      }
      if (stage === 'result') {
        const fresh = await sendToContent<{scan: unknown}>(context.tabId, 'ADD_RECORDS', {runId, nonce, requests: []});
        const result = scanResultSchema.parse(fresh.scan);
        if (await key(result) !== stamp) throw new RunError('STALE_PAGE', '分析期间字段或经历归属已变化，请重新扫描');
      }
      assertPreparing(context);
    };
    const preferences = await getWorkflowLimits();
    const semantic = await planWithSemantic({ options: {scan,profile,rules,scopeKeys,userRecordBindings:context.userRecordBindings},
      baseline:plan, provider:context.semanticProvider, signal:context.workflow.signal, assertCurrent,
      simulationLimits: preferences.limits,
      onStart: () => {
        context.workflow.advance('semantic-analysis');
        schedulePreparationWatchdog(context,(context.semanticProvider?.limits?.totalMs??preferences.limits.totalMs)+10_000);
      } });
    assertPreparing(context);
    plan = semantic.plan;
    context.plan = plan;
    context.semanticAnalysis = semantic.analysis;
    context.planRevision += 1;
    schedulePreparationWatchdog(context);
  }
  plan.recordBindingNotes.push(...notes.filter(note => !plan.recordBindingNotes.includes(note)));
  report.fields = reportFieldsForPlan(scan, plan);
  if (plan.actions.length === 0) {
    plan.recordBindingNotes.push(emptyFillMessage(report.fields));
    await endPreparation(context, 'completed');
    return;
  }
  clearWatchdog(runId);
  context.workflow.advance('executing');
  report.phase = 'filling';
  await persistReport(report);
  assertPreparing(context);
  await upsertActiveRun({ runId, tabId: context.tabId, documentId: context.documentId ?? '', nonce,
    lastSeq: 0, lastSeenAt: new Date().toISOString(), planRevision: context.planRevision });
  assertPreparing(context);
  await sendToContent(context.tabId, 'EXECUTE_PLAN', { runId, nonce, planRevision: context.planRevision,
    actions: plan.actions, addRecordActions: [], budgetMs: 90_000 });
  if (context.finished) return;
  scheduleWatchdog(context);
  if (input.applicationId) await markApplicationFilling(input.applicationId);
}

function summarizeScan(scan: ScanResult): PrepareRunOutput['scan'] {
  return {
    origin: scan.origin,
    routeKey: scan.routeKey,
    pageTitle: scan.pageTitle,
    fieldCount: scan.descriptors.length,
    adapterId: scan.adapterId,
    truncated: scan.truncated,
    truncationReason: scan.truncationReason,
    jobCandidate: scan.jobCandidate,
  };
}

async function markApplicationFilling(applicationId: string): Promise<void> {
  await mutate({ requestId: `filling-${applicationId}-${Date.now()}` }, ({ state }) => {
    const record = findApplication(state, applicationId);
    if (!record || record.status !== 'planned') return { state, data: null };
    const now = new Date().toISOString();
    const updated = {
      ...record,
      status: 'filling' as const,
      updatedAt: now,
      timeline: [...record.timeline, { at: now, from: record.status, to: 'filling' as const, reason: '开始填写表单' }],
    };
    return {
      state: { ...state, applications: state.applications.map((entry) => (entry.id === record.id ? updated : entry)) },
      data: null,
    };
  });
}

function mergeOutcome(report: RunReport, scan: ScanResult, outcome: ExecutionOutcome): void {
  const descriptor = scan.descriptors.find((item) => item.fieldId === outcome.fieldId);
  const index = report.fields.findIndex((field) => field.fieldId === outcome.fieldId);
  const merged: FieldResult = {
    fieldId: outcome.fieldId,
    section: descriptor?.section ?? report.fields[index]?.section ?? 'unknown',
    source: report.fields[index]?.source ?? null,
    outcome: outcome.outcome,
    reasonCode: outcome.reasonCode,
    label: descriptor?.label ?? report.fields[index]?.label ?? outcome.fieldId,
    elapsedMs: outcome.elapsedMs,
    stage:outcome.stage??outcome.detail?.stage??'execute',
    ...(outcome.detail?{detail:outcome.detail}:{}),
  };
  if (index >= 0) report.fields[index] = merged;
  else report.fields.push(merged);
}

type ScannedDescriptor = ScanResult['descriptors'][number];

/** fieldId 会随 React 插入条件字段而移动，跨扫描只用语义身份关联报告。 */
function descriptorIdentity(descriptor: ScannedDescriptor): string {
  return [
    descriptor.section,
    descriptor.recordInstanceId ?? '',
    descriptor.semanticFingerprint,
  ].join('::');
}

function uniquePreviousFields(scan: ScanResult, report: RunReport): Map<string, FieldResult> {
  const grouped = new Map<string, FieldResult[]>();
  for (const descriptor of scan.descriptors) {
    const field = report.fields.find((item) => item.fieldId === descriptor.fieldId);
    if (!field) continue;
    const key = descriptorIdentity(descriptor);
    const group = grouped.get(key) ?? [];
    group.push(field);
    grouped.set(key, group);
  }
  return new Map(
    [...grouped].flatMap(([key, fields]) => fields.length === 1 ? [[key, fields[0]!] as const] : []),
  );
}

function remapReportFields(
  previousScan: ScanResult,
  previousReport: RunReport,
  nextScan: ScanResult,
  nextPlan: PlanResult,
): FieldResult[] {
  const previous = uniquePreviousFields(previousScan, previousReport);
  const fresh = reportFieldsForPlan(nextScan, nextPlan);
  return fresh.map((field) => {
    const descriptor = nextScan.descriptors.find((item) => item.fieldId === field.fieldId);
    const prior = descriptor ? previous.get(descriptorIdentity(descriptor)) : null;
    if (!prior || prior.outcome === 'ready') return field;
    return {
      ...prior,
      fieldId: field.fieldId,
      section: field.section,
      source: field.source ?? prior.source,
      label: field.label,
    };
  });
}

const AUTOMATIC_RETRY_REASONS = new Set<FieldResult['reasonCode']>([
  'VALIDATION_FAILED', 'TIMEOUT', 'STALE_PAGE',
]);

/**
 * 选择学历、国家等结构化值后，很多 ATS 才把后续字段挂进 DOM。
 * 补扫后仅填写新出现的空字段，并把暂态失败项额外重试一次。
 */
async function continueWithRevealedFields(context: RunContext): Promise<boolean> {
  assertPreparing(context);
  if (context.executionPass >= MAX_EXECUTION_PASSES) return false;

  const state = await getState(); assertWritableRun(context, state);
  const profile = findProfile(state, context.profileVersionId);
  if (!profile) return false;

  const rescannedReply = await sendToContent<{ scan: unknown; notes: string[] }>(
    context.tabId,
    'ADD_RECORDS',
    { runId: context.runId, nonce: context.nonce, requests: [] },
  );
  assertPreparing(context);
  const parsed = scanResultSchema.safeParse(rescannedReply.scan);
  if (!parsed.success) return false;

  const nextScan = parsed.data;
  const rules = applicableRules(state, {
    origin: nextScan.origin,
    routeKey: nextScan.routeKey,
    formFingerprint: nextScan.formFingerprint,
  }, nextScan.descriptors);
  const nextPlan = await cachedPlanRun({
    scan: nextScan,
    scopeKeys: await questionKeysForRun(context),
    profile,
    rules,
    userRecordBindings: context.userRecordBindings,
  });

  assertPreparing(context);
  const previousScan = context.scan;
  const previousFields = uniquePreviousFields(previousScan, context.report);
  const previousKeys = new Set(previousScan.descriptors.map(descriptorIdentity));
  const descriptorById = new Map(nextScan.descriptors.map((descriptor) => [descriptor.fieldId, descriptor]));
  const actions = nextPlan.actions.filter((action) => {
    const descriptor = descriptorById.get(action.fieldId);
    if (!descriptor || !descriptor.empty) return false;
    const key = descriptorIdentity(descriptor);
    if (!previousKeys.has(key)) return true;
    const prior = previousFields.get(key);
    if (!prior || prior.outcome !== 'failed' || !AUTOMATIC_RETRY_REASONS.has(prior.reasonCode) ||
        context.automaticRetryKeys.has(key)) return false;
    context.automaticRetryKeys.add(key);
    return true;
  });

  for (const descriptor of nextScan.descriptors) {
    const previous = previousFields.get(descriptorIdentity(descriptor));
    if (!previous || !['filled','unchanged'].includes(previous.outcome) ||
        nextScan.descriptors.filter(field => descriptorIdentity(field) === descriptorIdentity(descriptor)).length !== 1) continue;
    const decision = context.plan.matchEvidence[previous.fieldId];
    if (decision?.kind === 'matched' && decision.reasons.includes('ai-semantic') &&
        JSON.stringify(decision.source) === JSON.stringify(previous.source)) nextPlan.matchEvidence[descriptor.fieldId] = decision;
  }
  nextPlan.recordBindingNotes.push(...context.plan.recordBindingNotes.filter(note => !nextPlan.recordBindingNotes.includes(note)));
  context.report.fields = remapReportFields(previousScan, context.report, nextScan, nextPlan);
  context.scan = nextScan;
  context.plan = nextPlan;
  if (actions.length === 0) return false;

  assertPreparing(context);
  context.workflow.advance('executing');
  context.executionPass += 1;
  context.planRevision += 1;
  context.report.phase = 'filling';
  context.report.finishedAt = null;
  context.finished = false;
  await persistReport(context.report);
  if (context.finished) return false;
  await upsertActiveRun({
    runId: context.runId,
    tabId: context.tabId,
    documentId: context.documentId ?? '',
    nonce: context.nonce,
    lastSeq: context.lastSeq,
    lastSeenAt: new Date().toISOString(),
    planRevision: context.planRevision,
  });
  await sendToContent(context.tabId, 'EXECUTE_PLAN', {
    runId: context.runId,
    nonce: context.nonce,
    planRevision: context.planRevision,
    actions,
    addRecordActions: [],
    budgetMs: 20_000,
  });
  scheduleWatchdog(context);
  return true;
}

export async function handleProgress(payload: {
  runId: string;
  nonce: string;
  seq: number;
  completed: number;
  total: number;
  outcome: ExecutionOutcome | null;
}): Promise<void> {
  const context = runs.get(payload.runId);
  if (!context || context.nonce !== payload.nonce) return;
  if (payload.seq <= context.lastSeq) return;
  context.lastSeq = payload.seq;

  if (payload.outcome) {
    // A value we only observed as equal is not ours to reinsert after a later page update.
    if (payload.outcome.outcome === 'unchanged') {
      const descriptor = context.scan.descriptors.find(d => d.fieldId === payload.outcome!.fieldId);
      if (descriptor) context.automaticRetryKeys.add(descriptorIdentity(descriptor));
    }
    // 计划阶段这些字段记录为动作，执行结果回来后覆盖为真实结果。
    const known = context.plan.actions.find((action) => action.fieldId === payload.outcome!.fieldId);
    if (known && !context.report.fields.some((field) => field.fieldId === known.fieldId)) {
      context.report.fields.push({
        fieldId: known.fieldId,
        section: context.scan.descriptors.find((d) => d.fieldId === known.fieldId)?.section ?? 'unknown',
        source: known.source,
        outcome: 'pending',
        reasonCode: 'TIMEOUT',
        label: context.scan.descriptors.find((d) => d.fieldId === known.fieldId)?.label ?? known.fieldId,
        elapsedMs: 0,
      });
    }
    mergeOutcome(context.report, context.scan, payload.outcome);
  }

  if (context.finished) { await persistReport(context.report); return; }
  scheduleWatchdog(context);
  const now = Date.now();
  if (now - (lastPersist.get(payload.runId) ?? 0) > PROGRESS_PERSIST_MS) {
    lastPersist.set(payload.runId, now);
    await persistReport(context.report);
  }
  if (context.finished) return;
  await upsertActiveRun({
    runId: context.runId,
    tabId: context.tabId,
    documentId: context.documentId ?? '',
    nonce: context.nonce,
    lastSeq: context.lastSeq,
    lastSeenAt: new Date().toISOString(),
    planRevision: context.planRevision,
  });
}

export async function handleFinished(payload: {
  runId: string;
  nonce: string;
  seq: number;
  phase: 'completed' | 'cancelled' | 'interrupted' | 'failed';
  outcomes: ExecutionOutcome[];
  message: string | null;
}): Promise<void> {
  const context = runs.get(payload.runId);
  if (!context || context.nonce !== payload.nonce) return;

  if (payload.seq <= context.lastSeq) return;
  context.lastSeq = payload.seq;
  for (const outcome of payload.outcomes) mergeOutcome(context.report, context.scan, outcome);
  clearWatchdog(payload.runId);

  if (context.finished) { await persistReport(context.report); return; }
  context.workflow.advance('settling');
  const skipAutomaticContinuation = context.skipNextAutomaticContinuation;
  context.skipNextAutomaticContinuation = false;
  if (payload.phase === 'completed' && !skipAutomaticContinuation) {
    try {
      if (await continueWithRevealedFields(context)) return;
    } catch {
      // 补扫失败不抹掉已完成的第一轮；报告仍按实际执行结果结束。
    }
  }

  if (context.finished) { await persistReport(context.report); return; }
  context.workflow.advance(payload.phase);
  context.report.phase = payload.phase;
  context.report.finishedAt = new Date().toISOString();
  context.finished = true;
  lastPersist.delete(payload.runId);
  await persistReport(context.report);
  await removeActiveRun(payload.runId);
}

function clearWatchdog(runId: string): void {
  const timer = watchdogs.get(runId);
  if (timer) clearTimeout(timer);
  watchdogs.delete(runId);
}

/** 页面导航、刷新或脚本失联后，本轮不会永远停在「填写中」。 */
function scheduleWatchdog(context: RunContext): void {
  clearWatchdog(context.runId);
  const timer = setTimeout(() => {
    void (async () => {
      if (context.finished) return;
      let alive = false;
      try {
        const reply = await sendToContent<{ alive: boolean; running: boolean; stale: boolean }>(
          context.tabId,
          'PING_RUN',
          { runId: context.runId, nonce: context.nonce },
        );
        alive = reply.alive && reply.running && !reply.stale;
      } catch {
        alive = false;
      }
      if (context.finished) return;
      if (alive) {
        scheduleWatchdog(context);
        return;
      }
      context.workflow.advance('interrupted');
      context.report.phase = 'interrupted';
      context.report.finishedAt = new Date().toISOString();
      context.report.fields = context.report.fields.map((field) =>
        field.outcome === 'pending' && field.reasonCode === 'TIMEOUT'
          ? { ...field,detail:undefined,stage:'execute' as const, reasonCode: 'STALE_PAGE' as const }
          : field,
      );
      context.finished = true;
      await persistReport(context.report);
      await removeActiveRun(context.runId);
      clearWatchdog(context.runId);
    })();
  }, PROGRESS_WATCHDOG_MS);
  watchdogs.set(context.runId, timer);
}

export interface RunSnapshot {
  /** Read-only UI hint; prepareAi still validates current page and eligibility. */
  aiEligibleCount?: number;
  semanticAnalysis?: SemanticAnalysis;
  workflow?: WorkflowSnapshot;
  questionScopeKey?: string;
  coverageNotices?: import('../shared/feedback-detail').CoverageNotice[];
  /** 仅用于历史诊断，不能用于定位、绑定或执行；浏览器会话结束即清除。 */
  archivedEvidence?: Pick<RunSnapshot, 'diagnosticContext' | 'descriptors'>;
  report: RunReport;
  planned: number;
  summary: Record<string, number>;
  diagnosticContext: { adapterId: string | null; adapterVersion: number | null; truncated: boolean; truncationReason: string | null } | null;
  descriptors: Array<{
    fieldId: string;
    label: string;
    section: string;
    controlKind: string;
    datePrecision: 'year' | 'month' | 'day' | null;
    required: boolean;
    empty: boolean;
    options: number;
    disabled: boolean;
    readOnly: boolean;
    visible: boolean;
    evidence: import('../shared/types').FieldDescriptor['evidence'] | null;
    matchEvidence: import('../shared/matching').MatchDecision | null;
    unsupportedReason: string | null;
    recordInstanceId: string | null;
  }>;
  jobCandidate: ScanResult['jobCandidate'];
  notes: string[];
  excessEmptyRecordInstanceIds: string[];
  needsRescan: boolean;
}

/** 仅记录本轮本人决定，不调用内容脚本，不发放填写授权。 */
export async function setFieldReviewDecision(runId:string,fieldId:string,decision:'keep-web'|'skip'|null) {
  const context=runs.get(runId);const report=context?.report ?? (await getState()).recentRuns.find(r=>r.id===runId);
  if(!report)throw new RunError('RUN_NOT_FOUND','找不到本轮结果');
  if(context)assertVaultSession(context.vaultSession);
  if(['scanning','filling'].includes(report.phase))throw new RunError('RUN_ACTIVE','请等待本轮结束');
  const field=report.fields.find(f=>f.fieldId===fieldId);if(!field)throw new RunError('FIELD_NOT_FOUND','找不到该字段');
  if(decision==='keep-web'&&field.outcome!=='preserved')throw new RunError('NOT_TODO','只有网页存在不同原值时才可确认保留');
  if(decision&&['filled','unchanged','ready'].includes(field.outcome))throw new RunError('NOT_TODO','已核验项不需要略过');
  if(decision) {field.reviewDecision=decision;delete field.userResolved;}else delete field.reviewDecision;
  await persistReport(report);return {saved:true};
}

/** 用户标记「已在网页完成」：移出待办，不改网页、不改履历。 */
export async function setFieldUserResolved(
  runId: string,
  fieldId: string,
  resolved: boolean,
): Promise<{ fieldId: string; userResolved: 'page-done' | null }> {
  const context = runs.get(runId);
  let report: RunReport | null = context?.report ?? null;
  if (!report) {
    const state = await getState();
    report = state.recentRuns.find((entry) => entry.id === runId) ?? null;
  }
  if (!report) throw new RunError('RUN_NOT_FOUND', '找不到这一轮运行记录');
  if (context) assertVaultSession(context.vaultSession);
  const field = report.fields.find((item) => item.fieldId === fieldId);
  if (!field) throw new RunError('FIELD_NOT_FOUND', '找不到这个字段');
  if (field.outcome !== 'pending' && field.outcome !== 'failed') {
    throw new RunError('NOT_TODO', '只有待办或失败项可以标记为已在网页完成');
  }
  if (resolved) {field.userResolved = 'page-done';delete field.reviewDecision;}
  else delete field.userResolved;
  if (context) context.report = report;
  await persistReport(report);
  return { fieldId, userResolved: field.userResolved ?? null };
}

export async function getRun(runId: string): Promise<RunSnapshot> {
  const context = runs.get(runId);
  if (context) {
    return {
      aiEligibleCount: context.needsRescan || context.scan.truncated ? 0 : eligibleAiFields(context.scan.descriptors, context.report.fields).length,
      semanticAnalysis: context.semanticAnalysis,
      workflow: context.workflow.snapshot(),
      questionScopeKey: context.questionScopeKey,
      needsRescan: Boolean(context.needsRescan), report: context.report,
      coverageNotices: context.scan.coverageNotices ?? [],
      planned: context.plan.actions.length,
      summary: summarizeResults(context.report.fields),
      diagnosticContext: { adapterId: context.scan.adapterId, adapterVersion: context.scan.adapterVersion ?? null, truncated: context.scan.truncated, truncationReason: context.scan.truncationReason },
      descriptors: context.scan.descriptors.map((descriptor) => ({
        fieldId: descriptor.fieldId,
        label: descriptor.label,
        section: descriptor.section,
        controlKind: descriptor.controlKind,
        datePrecision: descriptor.datePrecision,
        required: descriptor.required,
        empty: descriptor.empty,
        options: descriptor.options.length,
        disabled: descriptor.disabled,
        readOnly: descriptor.readOnly,
        visible: descriptor.visible,
        evidence: descriptor.evidence ?? null,
        matchEvidence: context.plan.matchEvidence[descriptor.fieldId] ?? null,
        unsupportedReason: descriptor.unsupportedReason,
        recordInstanceId: descriptor.recordInstanceId,
      })),
      jobCandidate: context.scan.jobCandidate,
      notes: context.plan.recordBindingNotes,
      excessEmptyRecordInstanceIds: context.plan.excessEmptyRecordInstanceIds,
    };
  }
  // Orphaned preparation/execution cannot resume from an alive content script alone.
  await reconcileActiveRuns();
  // worker 重启后从持久化报告恢复摘要；动作不从磁盘重放。
  const state = await getState();
  const report = state.recentRuns.find((entry) => entry.id === runId);
  if (!report) throw new RunError('RUN_NOT_FOUND', '找不到这一轮运行记录');
  return {
    needsRescan: true, report,
    planned: report.fields.filter((field) => field.outcome === 'ready').length,
    summary: summarizeResults(report.fields),
    diagnosticContext: null,
    archivedEvidence: await loadRunEvidence(runId),
    descriptors: [],
    jobCandidate: null,
    notes: ['扩展后台重启过；若会话缓存仍在，可导出历史诊断。字段定位和填写必须重新扫描。'],
    excessEmptyRecordInstanceIds: [],
  };
}

export function summarizeResults(fields: FieldResult[]): Record<string, number> {
  const summary: Record<string, number> = { ready: 0, filled: 0, unchanged: 0, preserved: 0, pending: 0, failed: 0 };
  for (const field of fields) summary[field.outcome] = (summary[field.outcome] ?? 0) + 1;
  return summary;
}

export async function cancelRun(runId: string): Promise<void> {
  const context = runs.get(runId);
  if (!context) throw new RunError('RUN_NOT_FOUND', '找不到这一轮运行');
  if (context.finished) return;
  // Set the local terminal state before any await: a preparing continuation cannot dispatch.
  context.workflow.stop();
  const ending = endPreparation(context, 'cancelled');
  await Promise.allSettled([ending, sendToContent(context.tabId, 'CANCEL_EXECUTION', { runId, nonce: context.nonce })]);
}

export async function locateField(runId: string, fieldId: string): Promise<void> {
  const context = runs.get(runId);
  if (!context) throw new RunError('RUN_NOT_FOUND', '这一轮运行已经结束，请重新扫描');
  await sendToContent(context.tabId, 'HIGHLIGHT_FIELD', { runId, nonce: context.nonce, fieldId });
}

export interface RetryFieldInput {
  runId: string;
  fieldId: string;
  source: FieldRef;
  overwriteExisting: boolean;
  /** Only executeConfirmation may supply this after consuming a bound grant. */
  confirmationStamp?: string;
}

export interface RetryFieldOutput {
  outcome: ExecutionOutcome;
  verified: boolean;
  descriptor: { label: string; section: string; controlKind: string; fingerprint: string } | null;
}

/** 单项重试：使用用户指定的源字段，只影响这一个字段。 */
export async function retryField(input: RetryFieldInput): Promise<RetryFieldOutput> {
  const context = runs.get(input.runId);
  if (!context) throw new RunError('RUN_NOT_FOUND', '这一轮运行已经结束，请重新扫描');
  const state = await getState(); assertWritableRun(context, state);
  const profile = findProfile(state, context.profileVersionId);
  if (!profile) throw new RunError('PROFILE_NOT_FOUND', '找不到本轮使用的履历版本');

  const descriptor = context.scan.descriptors.find((item) => item.fieldId === input.fieldId);
  if (!descriptor) throw new RunError('FIELD_NOT_FOUND', '找不到这个字段，请重新扫描');

  const plan = planFieldRetry({
    scan: context.scan,
    scopeKeys: await questionKeysForRun(context),
    profile,
    fieldId: input.fieldId,
    source: input.source,
    overwriteExisting: input.overwriteExisting,
    confirmedOnce: Boolean(input.confirmationStamp),
  });
  const actions = plan.actions.map((action) => input.confirmationStamp ? { ...action, confirmationStamp: input.confirmationStamp } : action);

  if (actions.length === 0) {
    const failedResult = plan.results.find((result) => result.fieldId === input.fieldId);
    const outcome: ExecutionOutcome = {
      fieldId: input.fieldId,
      outcome: 'pending',
      reasonCode: failedResult?.reasonCode ?? 'NO_MATCH',
      message: '这个源字段无法写入该控件',
      elapsedMs: 0,
    };
    mergeOutcome(context.report, context.scan, outcome);
    // Preserve the planner's source and authorization reason, so failed AI/manual acceptance links to fact review.
    const index = context.report.fields.findIndex(field => field.fieldId === input.fieldId);
    if (failedResult && index >= 0) context.report.fields[index] = failedResult;
    await persistReport(context.report);
    return { outcome, verified: false, descriptor: null };
  }

  context.plan = { ...plan, actions };
  context.planRevision += 1;
  await beginManualExecution(context, actions);

  try {
    await sendToContent(context.tabId, 'EXECUTE_PLAN', {
      runId: context.runId,
      nonce: context.nonce,
      planRevision: context.planRevision,
      actions,
      addRecordActions: [],
      budgetMs: 10_000,
    });
  } catch (error) {
    await failManualExecution(context);
    throw error;
  }

  const outcome = await waitForFieldOutcome(context, input.fieldId, 12_000);
  return {
    outcome,
    verified: outcome.outcome === 'filled',
    descriptor: {
      label: descriptor.label,
      section: descriptor.section,
      controlKind: descriptor.controlKind,
      fingerprint: descriptor.semanticFingerprint,
    },
  };
}

function waitForFieldOutcome(context: RunContext, fieldId: string, timeoutMs: number): Promise<ExecutionOutcome> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const check = () => {
      const field = context.report.fields.find((entry) => entry.fieldId === fieldId);
      // RUN_PROGRESS 只是即时结果；内容脚本随后还会检查异步校验和网页回滚。
      // 必须等 RUN_FINISHED 合并最终结果，否则调用方可能在旧执行仍运行时开始下一轮。
      if (context.finished && field && field.outcome !== 'ready') {
        resolve({
          fieldId,
          outcome: field.outcome,
          reasonCode: field.reasonCode,
          message: '',
          elapsedMs: field.elapsedMs,
        });
        return;
      }
      if (Date.now() > deadline) {
        resolve({ fieldId, outcome: 'failed', reasonCode: 'TIMEOUT', message: '重试超时', elapsedMs: 0 });
        return;
      }
      setTimeout(check, 100);
    };
    check();
  });
}

/** User-started writes return to their application page once. Scan/preview and
 * automatic continuation never steal focus; all original write guards remain. */
async function activateExecutionTab(tabId: number): Promise<void> {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.active) await chrome.tabs.update(tabId, { active: true });
}

async function beginManualExecution(context: RunContext, actions: FillAction[]): Promise<void> {
  assertVaultSession(context.vaultSession); assertWritableRun(context, await getState());
  if (runs.get(context.runId) !== context) throw new RunError('RUN_NOT_FOUND', '运行已失效');
  if (actions.length) {
    await activateExecutionTab(context.tabId);
    assertVaultSession(context.vaultSession); assertWritableRun(context, await getState());
  }
  const actionByField = new Map(actions.map((action) => [action.fieldId, action]));
  context.report.fields = context.report.fields.map((field) => {
    const action = actionByField.get(field.fieldId);
    return action
      ? { ...field,detail:undefined,stage:'execute' as const, source: action.source, outcome: 'pending' as const, reasonCode: 'TIMEOUT' as const, elapsedMs: 0 }
      : field;
  });
  context.workflow = new LocalWorkflow();
  context.workflow.advance('executing');
  context.report.phase = 'filling';
  context.report.finishedAt = null;
  context.finished = false;
  context.skipNextAutomaticContinuation = true;
  await persistReport(context.report);
  if (context.finished) return;
  await upsertActiveRun({
    runId: context.runId,
    tabId: context.tabId,
    documentId: context.documentId ?? '',
    nonce: context.nonce,
    lastSeq: context.lastSeq,
    lastSeenAt: new Date().toISOString(),
    planRevision: context.planRevision,
  });
}

async function failManualExecution(context: RunContext): Promise<void> {
  context.skipNextAutomaticContinuation = false;
  if (context.workflow.cancelled) return;
  context.finished = true;
  context.workflow.advance('failed');
  context.report.phase = 'failed';
  context.report.finishedAt = new Date().toISOString();
  await persistReport(context.report);
  await removeActiveRun(context.runId);
}

export interface BindRecordInput {
  runId: string;
  recordInstanceId: string;
  recordId: string;
}

export interface BindRecordOutput {
  section: string;
  filled: number;
  pending: number;
  outcomes: ExecutionOutcome[];
}

/**
 * 用户为「这一组网页经历」指定对应的履历记录，一次生效整组字段。
 *
 * 页面上的经历位置少于履历条数时（例如只有一段教育位置、履历里有本科和硕士），
 * 扩展不会猜；这里让用户明确指定后再按正常流程生成动作、执行并回读校验。
 */
export async function bindRecord(input: BindRecordInput): Promise<BindRecordOutput> {
  const context = runs.get(input.runId);
  if (!context) throw new RunError('RUN_NOT_FOUND', '这一轮运行已经结束，请重新扫描');
  const state = await getState(); assertWritableRun(context, state);
  const profile = findProfile(state, context.profileVersionId);
  if (!profile) throw new RunError('PROFILE_NOT_FOUND', '找不到本轮使用的履历版本');

  const instance = context.scan.recordInstances.find((item) => item.recordInstanceId === input.recordInstanceId);
  if (!instance) throw new RunError('RECORD_NOT_FOUND', '找不到这一组网页经历，请重新扫描');
  if (instance.section === 'unknown') throw new RunError('RECORD_NOT_FOUND', '这一组字段没有归属到可识别的分区');

  const summaries = recordSummaries(profile.data, instance.section as KnownSection);
  if (!summaries.some((record) => record.id === input.recordId)) {
    throw new RunError('RECORD_NOT_FOUND', '履历中找不到这条经历');
  }

  context.userRecordBindings.set(input.recordInstanceId, input.recordId);
  const rules = applicableRules(state, {
    origin: context.scan.origin,
    routeKey: context.scan.routeKey,
    formFingerprint: context.scan.formFingerprint,
  }, context.scan.descriptors);

  const plan = await cachedPlanRun({
    scan: context.scan,
    scopeKeys: await questionKeysForRun(context),
    profile,
    rules,
    userRecordBindings: context.userRecordBindings,
  });
  context.plan = plan;
  context.planRevision += 1;

  const fieldIds = new Set(
    context.scan.descriptors
      .filter((descriptor) => descriptor.recordInstanceId === input.recordInstanceId)
      .map((descriptor) => descriptor.fieldId),
  );
  const actions = plan.actions.filter((action) => fieldIds.has(action.fieldId));

  // 这一组里没有动作时，把重新计算出的原因写回报告，让用户看到新的说明。
  for (const result of plan.results) {
    if (!fieldIds.has(result.fieldId)) continue;
    const index = context.report.fields.findIndex((field) => field.fieldId === result.fieldId);
    if (index >= 0) context.report.fields[index] = result;
    else context.report.fields.push(result);
  }

  if (actions.length === 0) {
    await persistReport(context.report);
    return { section: instance.section, filled: 0, pending: fieldIds.size, outcomes: [] };
  }

  await beginManualExecution(context, actions);

  try {
    await sendToContent(context.tabId, 'EXECUTE_PLAN', {
      runId: context.runId,
      nonce: context.nonce,
      planRevision: context.planRevision,
      actions,
      addRecordActions: [],
      budgetMs: 20_000,
    });
  } catch (error) {
    await failManualExecution(context);
    throw error;
  }

  const outcomes: ExecutionOutcome[] = [];
  for (const action of actions) {
    outcomes.push(await waitForFieldOutcome(context, action.fieldId, 25_000));
  }
  await persistReport(context.report);

  return {
    section: instance.section,
    filled: outcomes.filter((outcome) => outcome.outcome === 'filled' || outcome.outcome === 'unchanged').length,
    pending: outcomes.filter((outcome) => outcome.outcome !== 'filled' && outcome.outcome !== 'unchanged').length,
    outcomes,
  };
}

export interface RuleScopeForRun {
  scope: RuleScope;
  descriptor: { label: string; section: string; controlKind: string; fingerprint: string };
}

export function ruleScopeForField(runId: string, fieldId: string): RuleScopeForRun {
  const context = runs.get(runId);
  if (!context) throw new RunError('RUN_NOT_FOUND', '这一轮运行已经结束，请重新扫描');
  const descriptor = context.scan.descriptors.find((item) => item.fieldId === fieldId);
  if (!descriptor) throw new RunError('FIELD_NOT_FOUND', '找不到这个字段');
  return {
    scope: {
      origin: context.scan.origin,
      routeKey: context.scan.routeKey,
      formFingerprint: context.scan.formFingerprint,
    },
    descriptor: {
      label: descriptor.label,
      section: descriptor.section,
      controlKind: descriptor.controlKind,
      fingerprint: descriptor.semanticFingerprint,
    },
  };
}

export function fieldResultOf(runId: string, fieldId: string): FieldResult | null {
  const context = runs.get(runId);
  if (!context) return null;
  return context.report.fields.find((field) => field.fieldId === fieldId) ?? null;
}

/** Lost runtime ownership after worker restart: stop orphaned content work and require a rescan. */
export async function reconcileActiveRuns(): Promise<void> {
  const metas = await getActiveRuns();
  for (const meta of metas) {
    if (runs.has(meta.runId)) continue;
    await sendToContent(meta.tabId, 'CANCEL_EXECUTION', { runId: meta.runId, nonce: meta.nonce }).catch(() => undefined);
    await mutate({ requestId: `interrupt-${meta.runId}`, bumpRevision: false }, ({ state }) => {
      const report = state.recentRuns.find((entry) => entry.id === meta.runId);
      if (!report || report.finishedAt) return { state, data: null };
      const updated: RunReport = {
        ...report,
        phase: 'interrupted',
        finishedAt: new Date().toISOString(),
        fields: report.fields.map((field) =>
          (field.outcome === 'ready' || (field.outcome === 'pending' && field.reasonCode === 'TIMEOUT'))
            ? { ...field, outcome: 'pending' as const, detail:undefined, stage:field.outcome==='ready'?'plan' as const:'execute' as const, reasonCode: 'STALE_PAGE' as const }
            : field,
        ),
      };
      return {
        state: { ...state, recentRuns: state.recentRuns.map((entry) => (entry.id === report.id ? updated : entry)) },
        data: null,
      };
    });
    await removeActiveRun(meta.runId);
  }
}


const grants = new ConfirmationGrants();
interface PendingConfirmation {
  input: RetryFieldInput;
  context: ConfirmationContext;
  session: string;
  expiresAt: number;
}
const confirmationPreviews = new Map<string, PendingConfirmation>();
const liveFieldSchema = z.object({ currentValue: z.string().max(200000).optional(), descriptor: fieldDescriptorSchema, origin: z.string(), routeKey: z.string(), formFingerprint: z.string(), targetStamp: z.string().min(1).max(120) }).strict();

export function isRunSender(payload: { runId: string; nonce: string }, sender: chrome.runtime.MessageSender): boolean {
  const context = runs.get(payload.runId);
  return Boolean(context && context.nonce === payload.nonce && context.tabId === sender.tab?.id && context.documentId === sender.documentId);
}

export async function lockAllRuns(): Promise<void> {
  const active = [...runs.values()];
  runs.clear(); runsByDocument.clear(); grants.clear(); confirmationPreviews.clear(); lastPersist.clear();
  for (const timer of watchdogs.values()) clearTimeout(timer);
  watchdogs.clear();
  const persisted = await getActiveRuns().catch(() => []);
  const seen = new Set(active.map((context) => context.runId));
  const stale = persisted.filter((context) => !seen.has(context.runId));
  const cancellations = Promise.allSettled([...active, ...stale].map((context) => sendToContent(context.tabId, 'CANCEL_EXECUTION', { runId: context.runId, nonce: context.nonce })));
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 1500);
    void cancellations.then(() => { clearTimeout(timer); resolve(); });
  });
  if (persisted.length) await setActiveRuns([]);
}

async function liveConfirmation(input: RetryFieldInput) {
  const context = runs.get(input.runId);
  if (!context || !context.finished) throw new RunError('RUN_NOT_FOUND', '请等待本轮结束或重新扫描');
  assertVaultSession(context.vaultSession);
  const state = await getState(); assertWritableRun(context, state);
  if (state.activeProfileVersionId !== context.profileVersionId) throw new RunError('STALE_PROFILE', '档案已切换，请使用当前版本重新扫描');
  const profile = findProfile(state, context.profileVersionId);
  if (!profile) throw new RunError('PROFILE_NOT_FOUND', '档案不存在');
  const identity = (await chrome.scripting.executeScript({ target: { tabId: context.tabId, frameIds: [0] }, func: () => ({ origin: location.origin, href: location.href }) }))[0];
  if (!identity?.documentId || identity.documentId !== context.documentId || identity.result?.origin !== context.origin || buildRouteKey(identity.result.href) !== context.routeKey) throw new RunError('STALE_PAGE', '页面身份或路由已变化，请重新扫描');
  const live = liveFieldSchema.parse(await sendToContent(context.tabId, 'CHECK_FIELD', { runId: input.runId, nonce: context.nonce, fieldId: input.fieldId }));
  const original = context.scan.descriptors.find((field) => field.fieldId === input.fieldId);
  if (!original || original.semanticFingerprint !== live.descriptor.semanticFingerprint || live.origin !== context.origin || live.routeKey !== context.routeKey) throw new RunError('STALE_PAGE', '目标字段已变化，请重新扫描');
  const plan = planFieldRetry({ scopeKeys: await questionKeysForRun(context), scan: { ...context.scan, descriptors: [live.descriptor] }, profile, fieldId: input.fieldId, source: input.source, overwriteExisting: input.overwriteExisting, confirmedOnce: true });
  const action = plan.actions[0];
  if (!action) throw new RunError('CONFIRMATION_FORBIDDEN', '此来源尚未核对、仅限手动、精度不足或不适用于当前页面，不能一次性放行');
  const value = readFieldValue(profile.data, input.source);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([value, action.value, action.overwrite])));
  assertVaultSession(context.vaultSession);
  const bound: ConfirmationContext = { runId: input.runId, tabId: context.tabId, documentId: identity.documentId, origin: live.origin, routeKey: live.routeKey, planRevision: context.planRevision, profileVersionId: profile.profileVersionId, sourceKey: JSON.stringify([input.source.section, input.source.recordId ?? null, input.source.field]), fieldId: input.fieldId, fingerprint: `${live.descriptor.semanticFingerprint}:${live.targetStamp}:${live.formFingerprint}`, valueDigest: Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('') };
  return { context, bound, action, live, sourceLabel: describeFieldRef(profile.data, input.source) };
}

export async function previewConfirmation(input: RetryFieldInput) {
  const live = await liveConfirmation(input);
  for (const [id, preview] of confirmationPreviews) if (preview.expiresAt <= Date.now()) confirmationPreviews.delete(id);
  if (confirmationPreviews.size >= 100) throw new RunError('TOO_MANY_PREVIEWS', '待确认项过多，请重新扫描');
  if (profileDeletionLocks.has(live.bound.profileVersionId) || !findProfile(await getState(), live.bound.profileVersionId)) throw new RunError('PROFILE_NOT_FOUND', '该履历已删除，请重新扫描。');
  const previewId = crypto.randomUUID();
  confirmationPreviews.set(previewId, { input: structuredClone(input), context: live.bound, session: live.context.vaultSession, expiresAt: Date.now() + 60_000 });
  return { previewId, origin: live.live.origin, label: live.live.descriptor.label, sourceLabel: live.sourceLabel, value: live.action.value, currentValue: live.live.currentValue, overwrite: input.overwriteExisting, expiresInSeconds: 60 };
}

export function cancelConfirmation(previewId: string): void { confirmationPreviews.delete(previewId); }
export async function executeConfirmation(previewId: string): Promise<RetryFieldOutput> {
  const preview = confirmationPreviews.get(previewId); confirmationPreviews.delete(previewId);
  if (!preview || preview.expiresAt <= Date.now()) throw new RunError('CONFIRMATION_EXPIRED', '确认已使用或过期，请重新预览');
  assertVaultSession(preview.session);
  const actual = await liveConfirmation(preview.input);
  const token = grants.issue(preview.context);
  if (!grants.consume(token, actual.bound)) throw new RunError('STALE_PAGE', '页面、答案或计划已变化，请重新预览');
  return retryField({ ...preview.input, confirmationStamp: actual.live.targetStamp });
}


/** AI observes a live, idle run only; session/profile/page checks happen before and after requests. */
export async function aiRunContext(runId: string) {
  const context = runs.get(runId);
  if (!context) throw new RunError('RUN_NOT_FOUND', '后台连接已失效，请重新扫描后使用AI');
  const state = await getState(); assertWritableRun(context, state); assertVaultSession(context.vaultSession);
  if (!context.finished || context.report.phase === 'filling') throw new RunError('RUN_ACTIVE', '请等待本轮填写结束');
  if (state.activeProfileVersionId !== context.profileVersionId) throw new RunError('STALE_PROFILE', '履历已切换，请重新扫描');
  const profile = findProfile(state, context.profileVersionId);
  if (!profile) throw new RunError('PROFILE_NOT_FOUND', '本轮履历已不可用');
  const fresh = await sendToContent<{scan:unknown}>(context.tabId, 'ADD_RECORDS', {runId,nonce:context.nonce,requests:[]});
  const scan = scanResultSchema.parse(fresh.scan);
  if (await structureSignature(scan) !== await structureSignature(context.scan)) {
    context.needsRescan = true;
    throw new RunError('STALE_PAGE', '页面字段或结构已改变，请重新扫描');
  }
  const stamp = await structureSignature(context.scan);
  return { scan: context.scan, profile, report: context.report, userRecordBindings: context.userRecordBindings,
    stamp: `${context.profileVersionId}:${context.planRevision}:${stamp}` };
}
export async function recordAiAttempt(runId:string) {
  const context=runs.get(runId);if(!context)throw new RunError('RUN_NOT_FOUND','运行已失效');
  context.report.modelUsage ??= {knownInputTokens:0,knownOutputTokens:0,unreportedRequests:context.report.modelCalls};
  context.report.modelCalls+=1;context.report.modelUsage.unreportedRequests+=1;await persistReport(context.report);
}

export async function recordAiUsage(runId:string,usage:{inputTokens:number|null;outputTokens:number|null}) {
  const context=runs.get(runId);if(!context?.report.modelUsage)return;
  const total=context.report.modelUsage;
  if(usage.inputTokens!==null)total.knownInputTokens+=usage.inputTokens;
  if(usage.outputTokens!==null)total.knownOutputTokens+=usage.outputTokens;
  if(usage.inputTokens!==null&&usage.outputTokens!==null)total.unreportedRequests=Math.max(0,total.unreportedRequests-1);
  await persistReport(context.report);
}
