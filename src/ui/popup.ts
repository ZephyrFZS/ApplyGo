import { isActiveRun, workflowLabel, type WorkflowSnapshot } from '../shared/workflow';
import { byId, clear, describeError, el, getState, on, RequestError, send, type StateView } from './common';
import { getVaultStatus } from './vault';
import { coverageMessages,authorizationLabels, reasonLabels } from '../shared/user-feedback';
import {resultCounts,resultGroup,resultGroupLabels,resultGroupOrder} from '../shared/result-view';
import type {FieldResult} from '../shared/types';
import { attentionCount, emptyFillCta, emptyFillCtaLabel, emptyFillMessage, todoGroupCounts } from '../shared/run-feedback';
import {
  countNeedsSaveForAutofill, fillSourceSummary, linkedDraftCountForProfile,
  pendingProfileSensitiveSources, popupReadiness, shouldShowPopupProfileReviewHint,
} from '../shared/fill-readiness';
import {
  ATTEMPT_FILL_HINT,
  attemptFillLabel,
  postFillSummary,
  REFILL_PAGE_HINT,
  REFILL_PAGE_LABEL,
  shouldSettle,
  type RunRoundContext,
} from '../shared/run-session';
import { buildRouteKey } from '../shared/urls';
import { defaultReviewRun } from '../shared/workbench';

/** 工具栏弹窗：单一主按钮、收束态、仅扫描、重新填写、停止、摘要。 */

function setStatus(text: string): void {
  const node = byId('status-line');
  node.textContent = text;
  node.hidden = !text;
}

interface TargetTab {
  tabId: number | null;
  url: string | null;
  title: string | null;
  injectable: boolean;
  message: string | null;
}

interface PrepareRunOutput {
  runId: string;
  phase: string;
  scan: {
    origin: string;
    routeKey: string;
    pageTitle: string;
    fieldCount: number;
    adapterId: string | null;
    truncated: boolean;
    truncationReason: string | null;
    jobCandidate: { company: string | null; role: string | null } | null;
  };
  planned: number;
  pending: number;
  reused: boolean;
  notes: string[];
}

interface RunSnapshot {
  workflow?: WorkflowSnapshot;
  coverageNotices?:import('../shared/feedback-detail').CoverageNotice[];
  needsRescan?: boolean;
  report: {
    id: string;
    phase: string;
    profileVersionId: string;
    origin: string;
    routeKey: string;
    finishedAt: string | null;
    fields: Array<{
      outcome: 'ready' | 'filled' | 'unchanged' | 'preserved' | 'pending' | 'failed';
      reasonCode: keyof typeof reasonLabels;
      authorizationReason?: keyof typeof authorizationLabels;
      userResolved?: 'page-done';
    }>;
  };
  planned: number;
  summary: Record<string, number>;
  notes: string[];
}

const isScan = (snapshot: RunSnapshot) => snapshot.report.phase === 'planned';

let state: StateView | null = null;
let target: TargetTab | null = null;
let currentRunId: string | null = null;
let pollTimer: number | null = null;
let busy = false;
let running = false;
let lastPhase: string | null = null;
let lastPlanned: number | null = null;
let lastFieldCount = 0;
let lastSnapshot: RunSnapshot | null = null;
let lastRound: RunRoundContext | null = null;
let userForceRefill = false;
let runGeneration = 0;
/** 弹窗主引导按钮：导入履历 / 真锁定去解锁 / 后台暂不可用时重试 */
type SetupMode = 'import' | 'unlock' | 'retry';
let setupMode: SetupMode = 'import';

function setSetupButton(mode: SetupMode, label: string): void {
  setupMode = mode;
  byId('popup-profile-setup').hidden = false;
  byId('btn-import-profile').textContent = label;
}

function clearTransientUi(): void {
  runGeneration++; state = null; target = null; currentRunId = null; lastSnapshot = null; lastPlanned = null; lastFieldCount = 0; lastRound = null; userForceRefill = false;
  if (pollTimer !== null) window.clearInterval(pollTimer);
  pollTimer = null;
  clear(byId('popup-profile-select')); byId<HTMLSelectElement>('popup-profile-select').disabled = true; busy = false; running = false;
  clear(byId('summary')); byId('current-site').textContent = '';
  byId('popup-profile-hint').textContent = '';
  const status = byId('status-line'); status.textContent = ''; status.hidden = true;
  const stop = byId<HTMLButtonElement>('btn-stop'); stop.hidden = true; stop.disabled = true;
  for (const id of ['btn-fill', 'btn-scan', 'btn-refill']) (byId(id) as HTMLButtonElement).disabled = true;
}

function showVaultLockedUi(): void {
  clearTransientUi();
  setSetupButton('unlock', '去履历管理解锁');
  byId('popup-profile-hint').textContent = '资料已锁定';
  setStatus('本地保护已开启，请打开履历管理输入口令解锁');
}

async function showLoadFailure(error: unknown): Promise<void> {
  clearTransientUi();
  setStatus(describeError(error));
  try {
    const status = await getVaultStatus();
    if (status.enabled && !status.unlocked) {
      showVaultLockedUi();
      return;
    }
  } catch {
    /* 连状态都读不到时按瞬时故障处理，不要误写成解锁。 */
  }
  setSetupButton('retry', '再试一次');
  byId('popup-profile-hint').textContent = '暂时无法读取资料';
  setStatus(`${describeError(error)}。可点「再试一次」，或稍后再打开弹窗。`);
}

window.addEventListener('applygo-lock', () => {
  void getVaultStatus().then((status) => {
    if (!status.enabled || status.unlocked) {
      void bootstrap().catch((error: unknown) => { void showLoadFailure(error); });
      return;
    }
    showVaultLockedUi();
  }).catch((error: unknown) => { void showLoadFailure(error); });
});

window.addEventListener('applygo-unlock', () => {
  void bootstrap().catch((error: unknown) => { void showLoadFailure(error); });
});

function targetIdentity(): { tabId: number; origin: string; routeKey: string } | null {
  if (!target?.tabId || !target.url) return null;
  try {
    const url = new URL(target.url);
    return { tabId: target.tabId, origin: url.origin, routeKey: buildRouteKey(target.url) };
  } catch {
    return null;
  }
}

function rememberRound(snapshot: RunSnapshot): void {
  const identity = targetIdentity();
  if (!identity) return;
  const summary = snapshot.summary;
  const wroteSomething = (summary.filled ?? 0) + (summary.unchanged ?? 0) + (summary.preserved ?? 0) > 0;
  lastRound = {
    tabId: identity.tabId,
    origin: snapshot.report.origin || identity.origin,
    routeKey: snapshot.report.routeKey || identity.routeKey,
    runId: snapshot.report.id,
    phase: snapshot.report.phase,
    profileVersionId: snapshot.report.profileVersionId,
    finishedAt: snapshot.report.finishedAt,
    planned: snapshot.planned,
    // 收束待办 = 未勾掉的 pending+failed，与结果页「待办」口径一致。
    pendingCount: attentionCount(summary, snapshot.report.fields),
    filledCount: summary.filled ?? 0,
    wroteSomething,
    needsRescan: Boolean(snapshot.needsRescan),
  };
}

async function refresh(): Promise<void> {
  state = await getState();
  target = await send<TargetTab>('GET_TARGET_TAB');
  // 可选主机权限：有则多标签可读；无则仅工具栏 activeTab。写入 DOM 便于实站排查。
  const hostGranted = await chrome.permissions.contains({ origins: ['https://*/*'] }).catch(() => false);
  document.documentElement.dataset.hostGranted = hostGranted ? '1' : '0';
  document.documentElement.dataset.targetTabId = target?.tabId != null ? String(target.tabId) : '';
  document.documentElement.dataset.targetUrl = target?.url ?? '';
  render();
  if (target.tabId && !currentRunId) {
    const id = await send<string | null>('GET_TARGET_RUN', { tabId: target.tabId });
    if (id) { currentRunId = id; await pollRun(id); if (running) pollTimer = window.setInterval(() => void pollRun(id), 400); }
  }
}

function isTransientBackendError(error: unknown): boolean {
  return error instanceof RequestError && (error.code === 'NO_REPLY' || error.code === 'VAULT_LOCKED');
}

/** 弹窗冷启动：后台未醒时重试一次，避免把瞬时失败误标成「解锁资料」。 */
async function bootstrap(): Promise<void> {
  try {
    await getVaultStatus();
    await refresh();
  } catch (first: unknown) {
    if (!isTransientBackendError(first)) throw first;
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    await getVaultStatus();
    await refresh();
  }
}

function openWorkbench(hash: string): void {
  void chrome.tabs.create({ url: chrome.runtime.getURL(`app.html#${hash}`) });
}

function readiness() {
  const active = state?.profiles.find((profile) => profile.profileVersionId === state!.activeProfileVersionId);
  const settle = shouldSettle({
    target: targetIdentity(),
    round: lastRound,
    activeProfileVersionId: state?.activeProfileVersionId ?? null,
    userForceRefill,
  });
  return popupReadiness({
    hasProfiles: Boolean(state?.profiles.length),
    active: active?.data ?? null,
    injectable: Boolean(target?.injectable),
    pageMessage: target?.message ?? null,
    unreadable: Boolean(state?.unreadable),
    busy,
    running,
    lastPhase,
    planned: lastPlanned,
    hasFields: lastFieldCount > 0,
    settle,
    pendingCount: lastRound?.pendingCount ?? 0,
  });
}

function render(): void {
  if (!state) return;

  const siteNode = byId('current-site');
  if (!target || !target.tabId) {
    siteNode.textContent = target?.message ?? '无法读取当前标签页';
  } else {
    let host = target.url ?? '';
    try { host = new URL(target.url ?? '').host; } catch { /* keep */ }
    siteNode.textContent = target.injectable ? host : (target.message ?? '这个页面不支持填写');
  }
  const grant = byId<HTMLButtonElement>('btn-grant-site-access');
  // 仅工具栏 activeTab 时往往读不到其它已开招聘页；可选主机权限用于多标签/工作台场景。
  grant.hidden = Boolean(target?.injectable);
  grant.disabled = busy || running;

  const selector = byId<HTMLSelectElement>('popup-profile-select'); clear(selector);
  selector.append(el('option', { value: '', text: '请选择履历…' }));
  for (const profile of state.profiles) {
    const fictional = profile.source.status === 'fictional' ? ' · 虚构演示' : '';
    selector.append(el('option', { value: profile.profileVersionId, text: `${profile.name} · V${state.versionNumbers[profile.profileVersionId] ?? '?'}${fictional} · ${new Date(profile.createdAt).toLocaleDateString()}` }));
  }
  selector.value = state.activeProfileVersionId ?? '';
  selector.disabled = busy || running || Boolean(state.unreadable);
  const active = state.profiles.find((profile) => profile.profileVersionId === state!.activeProfileVersionId);
  const versionLabel = active ? `V${state.versionNumbers[active.profileVersionId] ?? '?'}` : null;
  const sourceSummary = fillSourceSummary({
    activeName: active?.name ?? null,
    versionLabel,
    linkedDraftCount: linkedDraftCountForProfile(state.editorDrafts, active?.profileId),
  });
  // 选择器全宽；无草稿只留切换重扫，有草稿用一句对照（不挂徽章）。
  byId('popup-profile-hint').textContent = sourceSummary.line
    ?? (active ? '切换后请重新扫描本页。' : '');

  const gate = readiness();
  setStatus(state.unreadable ? `本地数据无法读取：${state.unreadable.reason}` : gate.headline);

  /** 履历侧未核对数 ≠ 本页待办。收束看本页待办时不抢主按钮；仅提示敏感／决策资料。 */
  const reviewEntry = byId('popup-review-entry');
  clear(reviewEntry);
  const needsSave = active && !state.unreadable ? countNeedsSaveForAutofill(active.data) : 0;
  const pendingSensitive = active && !state.unreadable ? pendingProfileSensitiveSources(active.data).length : 0;
  if (active && !state.unreadable && shouldShowPopupProfileReviewHint({
    needsSave, pendingSensitive, primaryAction: gate.primaryAction,
  })) {
    reviewEntry.hidden = false;
    reviewEntry.append(
      document.createTextNode(
        pendingSensitive === 1
          ? '履历里还有 1 项敏感或决策资料未核对（与本页待办不是一回事）。 '
          : `履历里还有 ${pendingSensitive} 项敏感或决策资料未核对（与本页待办不是一回事）。 `,
      ),
      el('button', {
        type: 'button',
        class: 'link',
        id: 'btn-review-pending-facts',
        text: pendingSensitive === 1 ? '打开履历核对' : `打开履历核对这 ${pendingSensitive} 项`,
      }),
    );
    on(byId('btn-review-pending-facts'), 'click', () => {
      openWorkbench('profiles?editActive=1&focus=save');
    });
  } else {
    reviewEntry.hidden = true;
  }
  // 有待办时主按钮是唯一强入口；页脚「填写结果」保持弱链，不强调抢点击。
  const resultsLink = document.getElementById('link-results');
  const profilesLink = document.getElementById('link-profiles');
  if (resultsLink) resultsLink.classList.remove('is-emphasized');
  if (profilesLink) profilesLink.classList.toggle('is-emphasized', gate.primaryAction === 'import');

  const setup = document.getElementById('popup-profile-setup');
  if (setup) setup.hidden = Boolean(state.activeProfileVersionId) && gate.primaryAction !== 'import';
  const setupButton = document.getElementById('btn-import-profile');
  if (setupButton) {
    setupMode = 'import';
    setupButton.textContent = state.profiles.length ? '选择用于填写的履历' : '导入简历／新建／恢复';
  }

  const fill = byId<HTMLButtonElement>('btn-fill');
  fill.textContent = gate.primaryLabel;
  const primaryEnabled = gate.primaryAction === 'import' || gate.primaryAction === 'save_profile'
    || gate.primaryAction === 'open_reasons' || gate.primaryAction === 'open_pending' || gate.primaryAction === 'open_result'
    || ((gate.primaryAction === 'fill_page' || gate.primaryAction === 'fill_planned') && gate.canRun);
  fill.disabled = !primaryEnabled;

  const scan = byId<HTMLButtonElement>('btn-scan');
  scan.hidden = !gate.showScanLink;
  scan.disabled = !gate.showScanLink || busy || running || !target?.injectable || !state.activeProfileVersionId;

  const refill = byId<HTMLButtonElement>('btn-refill');
  refill.hidden = !gate.showRefillLink;
  refill.disabled = !gate.showRefillLink || busy || running || !target?.injectable || !state.activeProfileVersionId;
  refill.textContent = REFILL_PAGE_LABEL;

  const hint = byId('fill-hint');
  const showHint = gate.primaryAction === 'fill_planned' || gate.primaryAction === 'fill_page' || gate.showRefillLink;
  hint.hidden = !showHint;
  hint.textContent = gate.showRefillLink ? REFILL_PAGE_HINT : (showHint ? ATTEMPT_FILL_HINT : '');

  const stop = byId<HTMLButtonElement>('btn-stop');
  stop.hidden = !running;
  stop.disabled = !running;
}

function renderSummary(snapshot: RunSnapshot): void {
  const host = byId('summary');
  clear(host);
  lastSnapshot = snapshot;
  const profile = state?.profiles.find((entry) => entry.profileVersionId === snapshot.report.profileVersionId);
  host.append(el('p', { class: 'hint', text: profile ? `本轮使用：${profile.name} · V${state?.versionNumbers[profile.profileVersionId] ?? '?'}` : '本轮关联履历已不可用，请重新选择。' }));

  if (snapshot.workflow && isActiveRun(snapshot.report.phase, snapshot.report.finishedAt)) host.append(el('p', { class: 'note', id: 'popup-workflow-stage', text: workflowLabel(snapshot.workflow) }));

  if (snapshot.report.phase === 'completed') {
    host.append(el('p', { class: 'note', text: postFillSummary(snapshot.summary, snapshot.report.fields) }));
  }

  const empty = snapshot.planned === 0 && !snapshot.report.fields.some((field) => field.outcome === 'filled');
  if (empty && snapshot.report.phase === 'planned') {
    host.append(el('p', { class: 'banner warn', text: emptyFillMessage(snapshot.report.fields) }));
    const button=el('button',{type:'button',class:'primary',text:'查看并处理'});
    on(button,'click',()=>openWorkbench(`review/${snapshot.report.id}`));
    host.append(button);
  }

  const coverage=el('div',{id:'popup-coverage'});for(const message of coverageMessages(snapshot.coverageNotices))coverage.append(el('p',{class:'hint',text:message}));host.append(coverage);
  const fields=snapshot.report.fields as FieldResult[];
  const counts=resultCounts(fields);
  const openLeft=counts.todo;
  host.append(el('div',{class:'summary-total',text:`本轮共 ${counts.total} 项`}));
  if(isScan(snapshot))host.append(el('p',{class:'note',text:`扫描完成：${counts.ready} 项可填写，${counts.attention} 项需处理。尚未写入网页。`}));
  const list=el('ul',{class:'summary-list'});
  for(const [label,count] of (isScan(snapshot)?[['可填写',counts.ready],['需处理',counts.attention]]:[['已核验',counts.verified],['需处理',counts.todo],['你已确认',counts.confirmed],['本次已略过',counts.skipped]]) as [string,number][]) {
    if(count || label==='需处理'||label==='可填写')list.append(el('li',{text:`${label}：${count}`}));
  }
  host.append(list);
  if(!['scanning','filling'].includes(snapshot.report.phase))for(const group of resultGroupOrder){if(group==='ready')continue;const count=fields.filter(f=>!f.userResolved&&!f.reviewDecision&&['pending','failed','preserved'].includes(f.outcome)&&resultGroup(f)===group).length;if(count)host.append(el('p',{class:'hint',text:`${resultGroupLabels[group]}：${count} 项`}));}
  // Mixed historical notes contain debug fingerprints. Only the result-page diagnostic disclosure renders them.
  const link = el('button', {
    class: 'link',
    type: 'button',
    text: isScan(snapshot) ? '查看填写计划与问题' : openLeft > 0
      ? `查看并处理（${openLeft} 项）`
      : '查看填写详情',
  });
  on(link, 'click', () => openWorkbench(
    openLeft > 0 ? `review/${snapshot.report.id}?filter=todo` : `review/${snapshot.report.id}?filter=done`,
  ));
  host.append(link);
}

async function pollRun(runId: string): Promise<void> {
  const generation = runGeneration;
  try {
    const snapshot = await send<RunSnapshot>('GET_RUN', { runId });
    if (generation !== runGeneration || currentRunId !== runId) return;
    lastPhase = snapshot.report.phase;
    lastPlanned = snapshot.planned;
    lastFieldCount = snapshot.report.fields.length;
    running = isActiveRun(lastPhase, snapshot.report.finishedAt);
    if (snapshot.report.phase === 'completed' || snapshot.report.phase === 'planned') rememberRound(snapshot);
    if (snapshot.report.phase === 'completed' && userForceRefill) userForceRefill = false;
    render();
    renderSummary(snapshot);
    setStatus(snapshot.report.phase === 'completed' && snapshot.planned === 0 && !snapshot.report.fields.some((field) => field.outcome === 'filled')
      ? readiness().headline
      : snapshot.workflow && running ? `${workflowLabel(snapshot.workflow)}…（本地流程，可停止）` : phaseText(snapshot.report.phase));
    if (snapshot.report.finishedAt) {
      currentRunId = null;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      pollTimer = null;
      render();
    }
  } catch (error) {
    if (generation === runGeneration && currentRunId === runId) setStatus(describeError(error));
  }
}

function phaseText(phase: string): string {
  switch (phase) {
    case 'filling': return '正在填写…（可以关闭弹窗，填写会继续）';
    case 'completed': return readiness().headline;
    case 'cancelled': return '已停止，保留已填内容';
    case 'interrupted': return '页面或连接已变化，本轮已中断。请先检查网页，再重新扫描。';
    case 'scanning': return '正在扫描，尚未写入网页。';
    case 'failed': return '本轮未完成，请查看结果并检查网页。';
    case 'planned': return readiness().headline;
    default: return '正在更新填写状态，请稍候。';
  }
}

async function startRun(mode: 'scan' | 'fill'): Promise<void> {
  if (busy || running || !state?.activeProfileVersionId || !target?.tabId) return;
  runGeneration++; busy = true; render();
  setStatus(mode === 'scan' ? '正在扫描页面…' : '正在填写本页…');
  try {
    const result = await send<PrepareRunOutput>('PREPARE_RUN', {
      targetTabId: target.tabId,
      profileVersionId: state.activeProfileVersionId,
      mode,
      applicationId: null,
    });
    currentRunId = result.runId;
    lastPlanned = result.planned;
    lastFieldCount = result.scan.fieldCount;
    lastPhase = result.phase === 'filling' ? 'filling' : result.phase;
    const lines = [`页面识别到 ${result.scan.fieldCount} 个字段，${attemptFillLabel(result.planned)}`];
    if (result.reused) lines.push('这一页已有正在进行的填写');
    if (result.scan.jobCandidate?.company || result.scan.jobCandidate?.role) {
      lines.push(`岗位候选：${result.scan.jobCandidate.company ?? '未知公司'} / ${result.scan.jobCandidate.role ?? '未知岗位'}（需人工核对）`);
    }

    setStatus(lines.join('；'));
    render();
    await pollRun(result.runId);
    if (mode === 'fill' && running && currentRunId === result.runId) {
      pollTimer = window.setInterval(() => void pollRun(result.runId), 400);
    }
  } catch (error) {
    setStatus(`${describeError(error)}；请点「刷新状态」或「填写本页」。`);
  } finally { busy = false; render(); }
}

function onPrimaryClick(): void {
  const gate = readiness();
  switch (gate.primaryAction) {
    case 'import':
      openWorkbench('profiles?import=1');
      return;
    case 'save_profile':
      openWorkbench('profiles?editActive=1&focus=save');
      return;
    case 'open_reasons':
      if (lastSnapshot) openWorkbench(`review/${lastSnapshot.report.id}`);
      else openWorkbench('profiles');
      return;
    case 'open_pending':
      if (lastRound) openWorkbench(`review/${lastRound.runId}?filter=todo`);
      else if (lastSnapshot) openWorkbench(`review/${lastSnapshot.report.id}?filter=todo`);
      return;
    case 'open_result':
      if (lastRound) openWorkbench(`review/${lastRound.runId}`);
      else if (lastSnapshot) openWorkbench(`review/${lastSnapshot.report.id}`);
      return;
    case 'fill_page':
    case 'fill_planned':
      void startRun('fill');
      return;
    default:
      return;
  }
}

function bind(): void {
  on(byId('btn-refresh-page'), 'click', () => {
    if (!running && !busy) {
      currentRunId = null; lastPhase = null; lastPlanned = null; lastSnapshot = null; lastRound = null; userForceRefill = false;
      clear(byId('summary'));
      void bootstrap().catch((error: unknown) => { void showLoadFailure(error); });
    }
  });
  on(byId('btn-grant-site-access'), 'click', () => {
    if (busy || running) return;
    setStatus('正在请求读取已打开招聘页…');
    void chrome.permissions.request({ origins: ['https://*/*'] }).then(async (granted) => {
      if (!granted) {
        setStatus('未授予网站读取权限；也可在招聘页点工具栏图标打开简投。');
        return;
      }
      currentRunId = null; lastPhase = null; lastPlanned = null; lastSnapshot = null; lastRound = null; userForceRefill = false;
      clear(byId('summary'));
      await refresh();
      setStatus(target?.injectable
        ? '已可读取当前招聘页，请点「填写本页」。'
        : (target?.message ?? '已授权，但未找到可填写的招聘标签页，请先打开申请页。'));
    }).catch((error: unknown) => {
      setStatus(describeError(error));
    });
  });
  on(byId('popup-profile-select'), 'change', () => {
    const id = byId<HTMLSelectElement>('popup-profile-select').value;
    if (!id || !state || busy || running) { render(); return; }
    runGeneration++; busy = true; render();
    void send('SET_ACTIVE_PROFILE', { profileVersionId: id, expectedRevision: state.revision }).then(async () => {
      currentRunId = null; lastPhase = null; lastPlanned = null; lastSnapshot = null; lastRound = null; userForceRefill = false;
      clear(byId('summary')); await refresh();
      setStatus('已切换。请重新点「填写本页」。');
    }).catch((error: unknown) => { setStatus(describeError(error)); }).finally(() => { busy = false; render(); });
  });
  on(byId('btn-import-profile'), 'click', () => {
    if (setupMode === 'retry') {
      void bootstrap().catch((error: unknown) => { void showLoadFailure(error); });
      return;
    }
    if (setupMode === 'unlock') {
      openWorkbench('profiles');
      return;
    }
    openWorkbench(state?.profiles.length ? 'profiles' : 'profiles?import=1');
  });
  on(byId('btn-scan'), 'click', () => void startRun('scan'));
  on(byId('btn-refill'), 'click', () => { userForceRefill = true; void startRun('fill'); });
  on(byId('btn-fill'), 'click', () => onPrimaryClick());
  on(byId('btn-stop'), 'click', () => {
    if (!currentRunId) return;
    void send('CANCEL_RUN', { runId: currentRunId })
      .then(() => { setStatus('已请求停止，当前动作完成后生效'); })
      .catch((error: unknown) => { setStatus(describeError(error)); });
  });
  on(byId('link-profiles'), 'click', () => openWorkbench('profiles'));
  on(byId('link-results'), 'click', () => {
    void (async () => {
      const round = lastRound;
      if (round?.runId) {
        openWorkbench(round.pendingCount > 0 ? `review/${round.runId}?filter=todo` : `review/${round.runId}`);
        return;
      }
      try {
        const fresh = await getState();
        const target = defaultReviewRun(fresh.recentRuns);
        openWorkbench(target ? `review/${target.id}` : 'review');
      } catch {
        openWorkbench('review');
      }
    })();
  });
  on(byId('link-applications'), 'click', () => openWorkbench('applications'));
}

bind();
void bootstrap().catch((error: unknown) => { void showLoadFailure(error); });
