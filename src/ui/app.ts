import { renderDropdownFeature } from './dropdown-feature';
import { renderAiSettings } from './ai';
import { getVaultStatus, renderVaultGate, renderProtectionSettings, type VaultStatus } from './vault';
import { byId, clear, describeError, el, getState, on, send, toast, type StateView } from './common';
import { renderApplications } from './applications';
import { renderBackup } from './import-export';
import { renderEditorView, renderProfiles, clearProfileDraft, cancelProfileDraftWrites, flushEditorBeforeLeave } from './profile-editor';
import { renderReview } from './review';
import { renderRules } from './rules';
import { defaultReviewRun, dueApplications, unfinishedRuns } from '../shared/workbench';

/** 工作台路由：#profiles / #editor / #review/<runId> / #applications / #rules / #backup */

const VIEWS = ['profiles', 'editor', 'review', 'applications', 'rules', 'backup', 'settings'] as const;
type ViewName = (typeof VIEWS)[number];

let state: StateView | null = null;
let protectionStatus: VaultStatus | null = null;
let viewGeneration = 0;
let session: string | null = null;
let lastRoute: string | null = null;
let lastEditorHash = '#editor';
let routeRequest = 0;
function redact(status?: VaultStatus): void {
  viewGeneration++; state = null; session = null; clearProfileDraft();
  for (const name of VIEWS) { const node = document.getElementById(`view-${name}`); if (node) { clear(node); node.hidden = true; } }
  clear(byId('toast-host')); byId('data-warning').hidden = true;
  document.querySelector<HTMLElement>('.tabs')!.hidden = true;
  byId('btn-lock-vault').hidden = true;
  if (status) renderVaultGate(status, () => void reload().catch(() => undefined));
}
window.addEventListener('applygo-lock', () => {
  void getVaultStatus().then((status) => {
    // 保护关闭或已解锁时忽略误报，避免整页被「解锁」门挡住。
    if (!status.enabled || status.unlocked) {
      void reload().catch(() => undefined);
      return;
    }
    redact();
    history.replaceState(null, '', '#profiles');
    renderVaultGate(status, () => void reload().catch(() => undefined));
  }).catch(() => {
    redact();
    history.replaceState(null, '', '#profiles');
    void getVaultStatus().then((status) => renderVaultGate(status, () => void reload().catch(() => undefined))).catch(() => undefined);
  });
});
window.addEventListener('applygo-unlock', () => void reload().catch(() => undefined));
window.addEventListener('pagehide', () => redact());

function currentRoute(): { view: ViewName; param: string | null } {
  const raw = location.hash.replace(/^#/, '');
  const [path] = raw.split('?');
  const [view, param] = (path ?? '').split('/');
  const name = (VIEWS as readonly string[]).includes(view ?? '') ? (view as ViewName) : 'profiles';
  return { view: name, param: param ?? null };
}

function showView(view: ViewName): void {
  const titles: Record<ViewName, string> = { profiles: '履历空间', editor: '编辑履历', review: '填写结果', applications: '投递记录', rules: '对应规则', backup: '备份与恢复', settings: '工作空间设置' };
  // review 为侧栏一级；editor 仍挂在履历下。
  const parent = view === 'editor' ? 'profiles' : ['backup', 'rules'].includes(view) ? 'settings' : view;
  const back = byId('context-back');
  back.hidden = parent === view;
  back.textContent = parent === 'settings' ? '返回设置' : '返回我的履历';
  back.onclick = () => { location.hash = parent; };
  byId('workspace-title').textContent = titles[view];
  byId('workspace-crumb-view').textContent = titles[view];
  for (const name of VIEWS) {
    const node = document.getElementById(`view-${name}`);
    if (node) node.hidden = name !== view;
  }
  const tabCurrent = parent === 'review' ? 'results' : parent;
  for (const id of ['profiles', 'results', 'applications', 'settings'] as const) {
    const tab = document.getElementById(`tab-${id}`);
    if (tab) tab.setAttribute('aria-current', id === tabCurrent ? 'page' : 'false');
  }
}

async function reload(): Promise<void> {
  const generation = ++viewGeneration;
  const status = await getVaultStatus();
  if (generation !== viewGeneration) return;
  if (!status.unlocked) { redact(status); return; }
  const next = await getState();
  const after = await getVaultStatus();
  if (generation !== viewGeneration) return;
  if (!after.unlocked || status.sessionId !== after.sessionId) { redact(after); return; }
  if (session && session !== status.sessionId) { cancelProfileDraftWrites(); clearProfileDraft(); }
  state = next; session = status.sessionId; protectionStatus = after;
  byId('vault-gate').hidden = true;
  document.querySelector<HTMLElement>('.tabs')!.hidden = false;
  byId('btn-lock-vault').hidden = !after.enabled;
  byId('storage-mode').textContent = after.enabled ? '加密保护已开启' : '本地存储';
  byId('storage-mode').classList.toggle('is-protected', after.enabled);
  if (state.unreadable) {
    const banner = byId('data-warning');
    banner.hidden = false;
    banner.textContent = `本地数据无法读取：${state.unreadable.reason}。已进入只读保护，不会清空任何数据。`;
  } else {
    byId('data-warning').hidden = true;
  }
  updateNavBadges(state);
  await route();
}

function updateNavBadges(current: StateView): void {
  const openRuns = unfinishedRuns(current.recentRuns).length;
  const resultsBadge = byId('badge-results');
  if (openRuns > 0) {
    resultsBadge.hidden = false;
    resultsBadge.textContent = openRuns > 99 ? '99+' : String(openRuns);
    resultsBadge.title = `${openRuns} 个未结填写待办页`;
  } else {
    resultsBadge.hidden = true;
    resultsBadge.textContent = '';
    resultsBadge.removeAttribute('title');
  }
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: current.settings.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const due = dueApplications(current.applications, today).length;
  const appsBadge = byId('badge-applications');
  if (due > 0) {
    appsBadge.hidden = false;
    appsBadge.textContent = due > 99 ? '99+' : String(due);
    appsBadge.title = `${due} 项到期跟进投递`;
  } else {
    appsBadge.hidden = true;
    appsBadge.textContent = '';
    appsBadge.removeAttribute('title');
  }
}

async function route(): Promise<void> {
  if (!state) return;
  const { view, param } = currentRoute();
  const request = ++routeRequest;
  if(view!=='editor') {
    const saved = await flushEditorBeforeLeave();
    if(request!==routeRequest)return;
    if(!saved){history.replaceState(null,'',lastEditorHash);return;}
  } else lastEditorHash=location.hash;
  showView(view);
  switch (view) {
    case 'profiles':
      renderProfiles(state, () => void reload().catch(() => undefined));
      break;
    case 'editor':
      renderEditorView(state);
      break;
    case 'review': {
      // 无 id：优先最近未结页，否则最近一轮（见 defaultReviewRun）。
      if (!param) {
        const target = defaultReviewRun(state.recentRuns);
        if (target) {
          history.replaceState(null, '', `#review/${target.id}`);
          await renderReview(target.id, state, () => void reload().catch(() => undefined));
        } else {
          const host = byId('view-review');
          clear(host);
          host.append(
            el('p', { class: 'empty', text: '还没有填写记录。打开申请页，用扩展弹窗扫描或填写。' }),
            el('p', { class: 'hint', text: '这里看每一轮扫描／填写明细；投递进度请到「投递记录」。有多轮时，打开后可在页内切换以往填写。' }),
          );
        }
        break;
      }
      await renderReview(param, state, () => void reload().catch(() => undefined));
      break;
    }
    case 'applications':
      renderApplications(state, () => void reload().catch(() => undefined));
      break;
    case 'rules':
      renderRules(state, () => void reload().catch(() => undefined));
      break;
    case 'settings':
      if (protectionStatus) renderProtectionSettings(byId('view-settings'), protectionStatus);
      { const tools = el('section', { class: 'card' }, [el('h3', { text: '数据与填写工具' })]);
        for (const [id, text, hash, description] of [['tab-backup','资料备份与恢复','backup','包含正式履历、投递记录、规则和两类回收站；默认不含草稿与原文件，可勾选同时备份草稿与待补。整库恢复会替换当前数据。'],['tab-rules','管理字段对应规则','rules','查看或删除已经验证过的网页字段对应关系。']]) {
          const link = el('button', { type: 'button', id, text }); on(link,'click',()=>{location.hash=hash!;}); tools.append(link,el('p',{class:'hint',text:description}));
        } byId('view-settings').append(tools);
      }
      await renderDropdownFeature(byId('view-settings'));
      await renderAiSettings(byId('view-settings'));
      break;
    case 'backup':
      renderBackup(state, () => void reload().catch(() => undefined));
      break;
  }
  const key = `${view}/${param ?? ''}`;
  if (key !== lastRoute) { window.scrollTo({ top: 0, behavior: 'instant' }); lastRoute = key; }
}

function bindTabs(): void {
  on(byId('tab-profiles'), 'click', () => { location.hash = 'profiles'; });
  on(byId('tab-results'), 'click', () => {
    const target = state ? defaultReviewRun(state.recentRuns) : null;
    location.hash = target ? `review/${target.id}` : 'review';
  });
  on(byId('tab-applications'), 'click', () => { location.hash = 'applications'; });
  on(byId('tab-settings'), 'click', () => { location.hash = 'settings'; });
  // 切换页签时重新读取状态，避免显示上一次加载时的旧数据。
  window.addEventListener('hashchange', () => void reload().catch(() => undefined));
  window.addEventListener('applygo-reload', () => void reload().catch(() => undefined));
}

byId('app-version').textContent = `v${chrome.runtime.getManifest().version}`;
bindTabs();
on(byId('btn-lock-vault'), 'click', () => { void send('LOCK_VAULT').catch((error: unknown) => toast(describeError(error), 'error')); });
let lastTouch = 0;
for (const event of ['pointerdown', 'keydown', 'input']) document.addEventListener(event, () => {
  if (!session || Date.now() - lastTouch < 30_000) return;
  lastTouch = Date.now(); void send('TOUCH_VAULT').catch(() => undefined);
});
window.addEventListener('pageshow', () => void reload().catch(() => undefined));
setInterval(() => { void getVaultStatus().then((status) => {
  if (!status.unlocked && session) redact(status);
  else if (status.unlocked && status.sessionId !== session) void reload().catch(() => undefined);
}).catch(() => undefined); }, 5000);
void reload().catch((error: unknown) => {
  const host = byId('view-profiles');
  host.append(el('p', { class: 'error', text: describeError(error) }));
  toast(describeError(error), 'error');
});
