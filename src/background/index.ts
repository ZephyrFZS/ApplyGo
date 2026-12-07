import { dropdownFeature, setDropdownFeature } from './dropdown-feature';
import { prepareExtraAi, analyzeExtraAi, aiStatus, configureAi, clearAiSession, forgetAi, clearAiCache, prepareAi, analyzeAi, cancelAi, applyAi } from './ai';
import { getWorkflowLimits, setWorkflowLimits } from './workflow-settings';
import { workflowAiStatus, prepareWorkflowConsent, grantWorkflowConsent, revokeWorkflowConsent, applyWorkflowSuggestion } from './ai';
import { availableApplications, findApplication } from '../shared/application-metadata';
import { trashApplication, restoreApplication, purgeApplication } from './application-lifecycle';
import { exportProfile, previewProfileImport } from './profile-exchange';
import { availableProfiles } from '../shared/profile-metadata';
import { deletionImpact, moveProfileToTrash, restoreProfileTrash, purgeProfileTrash, permanentlyDeleteProfile, trashSummaries } from './profile-lifecycle';
import { saveEditorDraft, deleteEditorDraft, finishEditorDraft,linkPendingDraft } from './drafts';
import { restoreLegacyBackup, clearBackupPreviews, exportEncryptedBackup, previewBackup, restoreBackup } from './backups';
import { clearDraftPackagePreviews, exportDraftsPackage, importDraftsPackage, previewDraftsPackage } from './drafts-package';
import {
  contentMessageSchema, isContentSender, isTrustedUiSender, PROTOCOL_VERSION, uiMessageSchema,
  type ContentMessage, type Reply, type UiMessage,
} from '../shared/protocol';
import { validateFieldRef } from '../shared/field-catalog';
import { isInjectablePage } from '../shared/urls';
import type { AppState, ProfileFile } from '../shared/types';
import {
  applyImport, buildRecord, confirmSubmitted, changeStatus, findDuplicates, planImport, putRecord,
} from './applications';
import {
  bindRecord, cancelRun, getRun, handleFinished, handleProgress, locateField, prepareRun,
  reconcileActiveRuns, retryField, ruleScopeForField, fieldResultOf, lockAllRuns, previewConfirmation, executeConfirmation, cancelConfirmation, isRunSender, guardProfileDeletion, invalidateProfilePlans, profileRunStatus, hasTaskSince, targetRun, guardApplicationDeletion, invalidateApplicationPlans, invalidateRun, rescanRun, fillFromRun, setFieldUserResolved, setFieldReviewDecision,
} from './coordinator';
import { importProfile, saveProfileVersion, createProfile, confirmProfileFacts, findProfile } from './profiles';
import { deleteMapping, upsertMapping } from './rules';
import {
  ensureInitialized, getState, getUnreadable, mutate, usageBytes,
  setupVault, unlockStoredVault, disableVault, lockVault, vaultStatus, setVaultHooks, touchVault, assertVaultUnlocked, vaultSessionId, assertVaultSession,
} from './storage';

/** 后台入口：所有消息监听在模块顶层注册。 */

let lastTargetTabId: number | null = null;
setVaultHooks({
  lock: async () => { clearBackupPreviews(); clearDraftPackagePreviews(); await clearAiSession(); await lockAllRuns(); },
  status: (type) => { void chrome.runtime.sendMessage({ type }).catch(() => undefined); },
});

chrome.runtime.onInstalled.addListener(() => {
  // 只补缺省值，不清空资料。
  void ensureInitialized().catch(() => undefined);
});

chrome.runtime.onStartup.addListener(() => {
  void ensureInitialized().catch(() => undefined);
});

chrome.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
  const envelope = raw as { protocolVersion?: number; requestId?: string; type?: string; payload?: unknown };
  if (!envelope || envelope.protocolVersion !== PROTOCOL_VERSION || typeof envelope.requestId !== 'string') {
    return false;
  }
  const requestId = envelope.requestId;
  const extensionId = chrome.runtime.id;

  const fail = (code: string, message: string): Reply<never> => ({ ok: false, requestId, error: { code, message } });

  // 内容脚本只能回传已登记运行的扫描与进度。
  if (isContentSender(sender, extensionId)) {
    const parsed = contentMessageSchema.safeParse({ type: envelope.type, payload: envelope.payload });
    if (!parsed.success) {
      sendResponse(fail('FORBIDDEN', '内容脚本不能调用这个接口'));
      return false;
    }
    if (parsed.data.type === 'GET_DROPDOWN_FEATURE') {
      void dropdownFeature().then(data => sendResponse({ ok: true, requestId, data }));
      return true;
    }
    handleContentMessage(parsed.data, sender)
      .then(() => sendResponse({ ok: true, requestId, data: null }))
      .catch((error: unknown) => sendResponse(fail('CONTENT_ERROR', (error as Error).message)));
    return true;
  }

  if (!isTrustedUiSender(sender, extensionId)) {
    sendResponse(fail('FORBIDDEN', '只有扩展自己的页面可以调用管理接口'));
    return false;
  }

  const parsed = uiMessageSchema.safeParse({ type: envelope.type, payload: envelope.payload });
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    sendResponse(fail('BAD_MESSAGE', first ? `${first.path.join('.')} ${first.message}` : '消息格式不正确'));
    return false;
  }

  handleUiMessage(parsed.data, requestId, sender)
    .then(sendResponse)
    .catch((error: unknown) => {
      const err = error as { code?: string; message?: string };
      sendResponse(fail(err.code ?? 'INTERNAL', err.message ?? '未知错误'));
    });
  return true;
});

async function handleContentMessage(message: ContentMessage, sender: chrome.runtime.MessageSender): Promise<void> {
  switch (message.type) {
    case 'REGISTER_DOCUMENT':
      // 记录内容脚本所在的实际 tab；不相信 payload 自报的来源。
      if (sender.tab?.id !== undefined) lastTargetTabId = sender.tab.id;
      return;
    case 'RUN_PROGRESS':
      assertVaultUnlocked();
      if (!isRunSender(message.payload, sender)) return;
      await handleProgress(message.payload);
      return;
    case 'RUN_FINISHED':
      assertVaultUnlocked();
      if (!isRunSender(message.payload, sender)) return;
      await handleFinished(message.payload);
      return;
  }
}

interface StateView {
  revision: number;
  versionNumbers: AppState['versionNumbers'];
  trash: ReturnType<typeof trashSummaries>;
  totalVersionCount: number;
  activeProfileVersionId: string | null;
  profiles: ProfileFile[];
  applications: AppState['applications'];
  applicationTrash: Array<AppState['applicationTrash'][number] & { record: AppState['applications'][number] }>;
  mappings: AppState['mappings'];
  recentRuns: AppState['recentRuns'];
  settings: AppState['settings'];
  editorDrafts: AppState['editorDrafts'];
  editorDraft?: AppState['editorDrafts'][number];
  sessionId: string;
  usageBytes: number;
  unreadable: { reason: string; details: Array<{ path: string; message: string }> } | null;
}

async function buildStateView(): Promise<StateView> {
  await ensureInitialized();
  const unreadable = getUnreadable();
  if (unreadable && !(await vaultStatus()).unlocked) {
    return {
      revision: 0, versionNumbers: {}, trash: [], totalVersionCount: 0, editorDrafts: [],
      sessionId: '',
      activeProfileVersionId: null,
      profiles: [],
      applications: [], applicationTrash: [],
      mappings: [],
      recentRuns: [],
      settings: { timezone: 'Asia/Shanghai' },
      usageBytes: 0,
      unreadable: { reason: unreadable.reason, details: unreadable.details },
    };
  }
  const state = await getState();
  return {
    revision: state.revision,
    sessionId: vaultSessionId(),
    activeProfileVersionId: state.activeProfileVersionId,
    profiles: availableProfiles(state), versionNumbers: state.versionNumbers, trash: trashSummaries(state), totalVersionCount: state.profiles.length,
    applications: availableApplications(state),
    applicationTrash: state.applicationTrash.map((entry) => ({ ...entry, record: state.applications.find((record) => record.id === entry.recordId)! })),
    mappings: state.mappings,
    recentRuns: state.recentRuns,
    settings: state.settings,
    editorDrafts: state.editorDrafts,
    ...(state.editorDrafts[0] ? { editorDraft: state.editorDrafts[0] } : {}),
    usageBytes: await usageBytes(),
    unreadable: unreadable ? { reason: unreadable.reason, details: unreadable.details } : null,
  };
}

function ok<T>(requestId: string, data: T): Reply<T> {
  return { ok: true, requestId, data };
}

async function handleUiMessage(
  message: UiMessage,
  requestId: string,
  _sender: chrome.runtime.MessageSender,
): Promise<Reply<unknown>> {
  await ensureInitialized();
  switch (message.type) {
    case 'GET_DROPDOWN_FEATURE': return ok(requestId, await dropdownFeature());
    case 'SET_DROPDOWN_FEATURE': return ok(requestId, await setDropdownFeature(message.payload.enabled));
    case 'GET_VAULT_STATUS': return ok(requestId, await vaultStatus());
    case 'SETUP_VAULT': await setupVault(message.payload.passphrase); await reconcileActiveRuns(); return ok(requestId, await vaultStatus());
    case 'UNLOCK_VAULT': await unlockStoredVault(message.payload.passphrase); await reconcileActiveRuns(); return ok(requestId, await vaultStatus());
    case 'DISABLE_VAULT': await disableVault(); return ok(requestId, await vaultStatus());
    case 'LOCK_VAULT': await lockVault(); return ok(requestId, await vaultStatus());
  }
  assertVaultUnlocked();
  if (!['GET_STATE', 'GET_RUN', 'GET_TARGET_TAB', 'LIST_TARGET_TABS'].includes(message.type)) touchVault();
  const session = vaultSessionId();
  const result = await handleUnlockedUiMessage(message, requestId);
  assertVaultSession(session);
  return result;
}

async function handleUnlockedUiMessage(message: UiMessage, requestId: string): Promise<Reply<unknown>> {
  switch (message.type) {
    case 'AI_EXTRA_PREPARE': return ok(requestId,await prepareExtraAi(message.payload.kind,message.payload.text));
    case 'AI_EXTRA_ANALYZE': return ok(requestId,await analyzeExtraAi(message.payload.previewId));
    case 'AI_STATUS': return ok(requestId, await aiStatus());
    case 'AI_WORKFLOW_LIMITS_GET': return ok(requestId, await getWorkflowLimits());
    case 'AI_WORKFLOW_LIMITS_SET': return ok(requestId, await setWorkflowLimits(message.payload));
    case 'AI_WORKFLOW_STATUS': return ok(requestId, await workflowAiStatus());
    case 'AI_WORKFLOW_CONSENT_PREPARE': return ok(requestId, await prepareWorkflowConsent());
    case 'AI_WORKFLOW_CONSENT_GRANT': return ok(requestId, await grantWorkflowConsent(message.payload.previewId));
    case 'AI_WORKFLOW_REVOKE': return ok(requestId, await revokeWorkflowConsent());
    case 'AI_WORKFLOW_APPLY': return ok(requestId, await applyWorkflowSuggestion(message.payload));
    case 'AI_CONFIGURE': return ok(requestId, await configureAi(message.payload));
    case 'AI_CLEAR': return ok(requestId, await forgetAi());
    case 'AI_CLEAR_CACHE': return ok(requestId, await clearAiCache());
    case 'AI_PREPARE': return ok(requestId, await prepareAi(message.payload.runId));
    case 'AI_ANALYZE': return ok(requestId, await analyzeAi(message.payload.previewId));
    case 'AI_CANCEL': return ok(requestId, cancelAi());
    case 'AI_APPLY': return ok(requestId, await applyAi(message.payload));
    case 'EXPORT_PROFILE': return ok(requestId, await exportProfile(message.payload.profileVersionId, message.payload.encrypted, message.payload.passphrase));
    case 'PREVIEW_PROFILE_IMPORT': return ok(requestId, await previewProfileImport(message.payload.file, message.payload.passphrase));
    case 'SET_RUN_HOME_DISMISSED': {
      await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({state}) => {
        const run = state.recentRuns.find(run => run.id === message.payload.runId);
        if (!run) throw new Error('该填写记录已不存在');
        if (['scanning','filling'].includes(run.phase)) throw new Error('请先等待扫描或填写结束');
        run.homeDismissed = message.payload.dismissed;
        return {state, data: true};
      }); return ok(requestId, true);
    }
    case 'INVALIDATE_RUN': invalidateRun(message.payload.runId); return ok(requestId, null);
    case 'RESCAN_RUN': return ok(requestId, await rescanRun(message.payload.runId, message.payload.profileVersionId));
    case 'FILL_FROM_RUN': return ok(requestId, await fillFromRun(message.payload.runId));
    case 'SET_FIELD_REVIEW_DECISION': return ok(requestId, await setFieldReviewDecision(message.payload.runId, message.payload.fieldId, message.payload.decision));
    case 'SET_FIELD_USER_RESOLVED': return ok(requestId, await setFieldUserResolved(message.payload.runId, message.payload.fieldId, message.payload.resolved));
    case 'TRASH_APPLICATION': {
      const result = await guardApplicationDeletion(message.payload.recordId, () => mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        const next = trashApplication(state, message.payload.recordId); invalidateApplicationPlans(message.payload.recordId); return { state: next, data: { deleted: true } };
      })); return ok(requestId, result ?? { deleted: true });
    }
    case 'RESTORE_APPLICATION': {
      const result = await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => ({ state: restoreApplication(state, message.payload.recordId), data: { restored: true } })); return ok(requestId, result ?? { restored: true });
    }
    case 'PURGE_APPLICATION': {
      const result = await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => { const next = purgeApplication(state, message.payload.recordId); invalidateApplicationPlans(message.payload.recordId); return { state: next, data: { purged: true } }; }); return ok(requestId, result ?? { purged: true });
    }
    case 'TOUCH_VAULT': return ok(requestId, null);
    case 'PREVIEW_BACKUP': return ok(requestId, await previewBackup(message.payload.file, message.payload.passphrase));
    case 'RESTORE_BACKUP': await lockAllRuns(); return ok(requestId, await restoreBackup(message.payload.previewId, requestId, message.payload.expectedRevision));
    case 'PREVIEW_DRAFTS_PACKAGE': return ok(requestId, await previewDraftsPackage(message.payload.file, message.payload.passphrase));
    case 'IMPORT_DRAFTS_PACKAGE': return ok(requestId, await importDraftsPackage(message.payload.previewId, requestId, message.payload.expectedRevision, message.payload.strategy));
    case 'PREVIEW_CONFIRMATION': return ok(requestId, await previewConfirmation(message.payload));
    case 'EXECUTE_CONFIRMATION': return ok(requestId, await executeConfirmation(message.payload.previewId));
    case 'CANCEL_CONFIRMATION': cancelConfirmation(message.payload.previewId); return ok(requestId, null);
    case 'PREVIEW_PROFILE_DELETE': {
      const state = await getState(), impact = deletionImpact(state, message.payload.target);
      return ok(requestId, { ...impact, revision: state.revision, ...profileRunStatus(impact.versionIds) });
    }
    case 'STOP_PROFILE_RUNS': {
      const state = await getState(), impact = deletionImpact(state, message.payload.target);
      for (const id of profileRunStatus(impact.versionIds).activeRunIds) await cancelRun(id);
      const deadline = Date.now() + 5000;
      while (profileRunStatus(impact.versionIds).activeRunIds.length && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
      const status = profileRunStatus(impact.versionIds);
      if (status.preparing || status.activeRunIds.length) throw Object.assign(new Error('已请求停止，请等待当前动作结束后重新检查。'), { code: 'RUN_ACTIVE' });
      return ok(requestId, { stopped: true });
    }
    case 'TRASH_PROFILE': {
      const before = await getState();
      if (before.processedMutations.some((entry) => entry.requestId === requestId)) return ok(requestId, { trashId: before.trash.find((entry) => entry.requestId === requestId)?.id });
      const ids = deletionImpact(before, message.payload.target).versionIds;
      const result = await guardProfileDeletion(ids, () => mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        const moved = moveProfileToTrash(state, message.payload, undefined, requestId); invalidateProfilePlans(moved.impact.versionIds);
        return { state: moved.state, data: { trashId: moved.entry.id } };
      }));
      return ok(requestId, result ?? {});
    }
    case 'PURGE_PROFILE_DIRECT': {
      const before = await getState();
      if (before.processedMutations.some((entry) => entry.requestId === requestId)) return ok(requestId, { removed: 0 });
      const ids = deletionImpact(before, message.payload.target).versionIds;
      const result = await guardProfileDeletion(ids, () => mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        const purged = permanentlyDeleteProfile(state, message.payload); invalidateProfilePlans(purged.impact.versionIds);
        return { state: purged.state, data: { removed: purged.removed } };
      })); return ok(requestId, result ?? {});
    }
    case 'RESTORE_PROFILE_TRASH': {
      const result = await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        const entry = state.trash.find((item) => item.id === message.payload.trashId);
        const restored = restoreProfileTrash(state, message.payload.trashId, message.payload.useVersionId, message.payload.undo, entry ? !hasTaskSince(entry.deletedAt) : false);
        return { state: restored.state, data: { activeProfileVersionId: restored.state.activeProfileVersionId } };
      }); return ok(requestId, result ?? {});
    }
    case 'PURGE_PROFILE_TRASH': {
      const state = await getState(), ids = state.trash.filter((entry) => !message.payload.trashId || entry.id === message.payload.trashId).flatMap((entry) => entry.versionIds);
      const result = await guardProfileDeletion(ids, () => mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        const purged = purgeProfileTrash(state, message.payload.trashId); invalidateProfilePlans(ids);
        return { state: purged.state, data: { removed: purged.removed } };
      })); return ok(requestId, result ?? {});
    }
    case 'GET_TRASH_PROFILE': {
      const state = await getState();
      if (!state.trash.some((entry) => entry.versionIds.includes(message.payload.versionId))) throw new Error('该版本不在回收站。');
      return ok(requestId, state.profiles.find((p) => p.profileVersionId === message.payload.versionId));
    }
    case 'GET_STATE':
      return ok(requestId, await buildStateView());

    case 'GET_TARGET_TAB': {
      // 仅记住可注入的招聘页。工具栏弹窗、app.html 标签页等扩展页若也写入
      // lastTargetTabId，会把「上一招聘页」冲掉，导致填写按钮一直灰掉。
      const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const activeInjectable = Boolean(active?.url && isInjectablePage(active.url).ok);
      if (active?.id !== undefined && activeInjectable) lastTargetTabId = active.id;

      let tab: chrome.tabs.Tab | null = activeInjectable && active ? active : null;
      if ((!tab || tab.id === undefined) && lastTargetTabId !== null) {
        tab = await chrome.tabs.get(lastTargetTabId).catch(() => null);
      }
      if (tab?.url && !isInjectablePage(tab.url).ok) {
        tab = null;
      }
      if ((!tab || tab.id === undefined)) {
        // 最后回退：任意窗口里当前激活的可注入标签（多窗口时弹窗窗不等于招聘窗）。
        const actives = await chrome.tabs.query({ active: true });
        tab = actives.find((entry) => entry.id !== undefined && entry.url && isInjectablePage(entry.url).ok) ?? null;
        if (tab?.id !== undefined) lastTargetTabId = tab.id;
      }
      if (!tab || tab.id === undefined) {
        return ok(requestId, { tabId: null, url: null, title: null, injectable: false, message: '无法读取当前标签页，请从工具栏图标打开插件' });
      }
      const injectable = tab.url ? isInjectablePage(tab.url) : { ok: false as const, message: '无法读取页面地址' };
      return ok(requestId, {
        tabId: tab.id,
        url: tab.url ?? null,
        title: tab.title ?? null,
        injectable: injectable.ok,
        message: injectable.ok ? null : injectable.message,
      });
    }

    case 'LIST_TARGET_TABS': {
      // 只能看到扩展有权限查看的标签页；没有 host 权限时 url 为空。
      const tabs = await chrome.tabs.query({});
      return ok(
        requestId,
        tabs
          .filter((tab) => tab.id !== undefined && typeof tab.url === 'string' && isInjectablePage(tab.url).ok)
          .map((tab) => ({ tabId: tab.id!, url: tab.url!, title: tab.title ?? '' })),
      );
    }

    case 'IMPORT_PROFILE': {
      const outcome = await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        const result = importProfile(state, message.payload.file as ProfileFile, message.payload.onConflict, message.payload.reviewedSources);
        return { state: result.state, data: result.outcome };
      });
      return ok(requestId, outcome ?? { kind: 'idempotent' });
    }

    case 'SAVE_EDITOR_DRAFT': {
      const { sessionId, ...input } = message.payload;
      const draft = await mutate({ requestId, bumpRevision: false }, ({ state }) => { assertVaultSession(sessionId); return { state, data: saveEditorDraft(state, input) }; });
      return ok(requestId, draft);
    }
    case 'DELETE_EDITOR_DRAFT': {
      await mutate({ requestId, bumpRevision: false }, ({ state }) => { assertVaultSession(message.payload.sessionId); deleteEditorDraft(state, message.payload.id, message.payload.expectedDraftRevision); return { state, data: null }; });
      return ok(requestId, null);
    }
    case 'CREATE_PROFILE': {
      const result = await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        const draftFictional = state.editorDrafts.find((draft) => draft.id === message.payload.draftId)?.fictional;
        const origin = message.payload.sourceVersionId ? state.profiles.find((p) => p.profileVersionId === message.payload.sourceVersionId) : null;
        finishEditorDraft(state, message.payload.draftId, undefined, undefined, message.payload.draftRevision);
        const created = createProfile(state, message.payload.name, message.payload.data, message.payload.documentSource, message.payload.reviewedSources, message.payload.activate, Boolean(draftFictional || origin?.source.type === 'demo' || origin?.source.status === 'fictional'));
        linkPendingDraft(created.state,message.payload.draftId,created.profileVersionId);
        return { state: created.state, data: { profileVersionId: created.profileVersionId } };
      });
      return ok(requestId, result ?? {});
    }
    case 'CONFIRM_PROFILE_FACTS': {
      const result = await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        const confirmed = confirmProfileFacts(state, message.payload.profileVersionId, message.payload.sources);
        return { state: confirmed.state, data: { profileVersionId: confirmed.profileVersionId } };
      });
      return ok(requestId, result ?? {});
    }

    case 'SAVE_PROFILE': {
      const result = await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        finishEditorDraft(state, message.payload.draftId, message.payload.baseVersionId, message.payload.profileId, message.payload.draftRevision);
        const saved = saveProfileVersion(
          state,
          message.payload.profileId,
          message.payload.name,
          message.payload.data, message.payload.reviewedSources, message.payload.activate,
        );
        linkPendingDraft(saved.state,message.payload.draftId,saved.profileVersionId);
        return { state: saved.state, data: { profileVersionId: saved.profileVersionId } };
      });
      return ok(requestId, result ?? {});
    }

    case 'SET_ACTIVE_PROFILE': {
      const current = await getState();
      const ids = availableProfiles(current).map((profile) => profile.profileVersionId);
      const result = await guardProfileDeletion(ids, () => mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        if (!findProfile(state, message.payload.profileVersionId)) throw Object.assign(new Error('找不到这个履历版本'), { code: 'PROFILE_NOT_FOUND' });
        if (state.activeProfileVersionId !== message.payload.profileVersionId) invalidateProfilePlans(availableProfiles(state).map((profile) => profile.profileVersionId));
        return { state: { ...state, activeProfileVersionId: message.payload.profileVersionId }, data: { activeProfileVersionId: message.payload.profileVersionId } };
      }));
      return ok(requestId, result ?? {});
    }

    case 'PREPARE_RUN':
      return ok(requestId, await prepareRun(message.payload));

    case 'GET_TARGET_RUN': return ok(requestId, targetRun(message.payload.tabId));
    case 'GET_RUN':
      return ok(requestId, await getRun(message.payload.runId));

    case 'CANCEL_RUN': {
      await cancelRun(message.payload.runId);
      return ok(requestId, { cancelled: true });
    }

    case 'BIND_RECORD': {
      const result = await bindRecord({
        runId: message.payload.runId,
        recordInstanceId: message.payload.recordInstanceId,
        recordId: message.payload.recordId,
      });
      return ok(requestId, result);
    }

    case 'LOCATE_FIELD': {
      await locateField(message.payload.runId, message.payload.fieldId);
      return ok(requestId, { located: true });
    }

    case 'RETRY_FIELD': {
      const validation = validateFieldRef(message.payload.source);
      if (!validation.ok) throw Object.assign(new Error(validation.message), { code: 'BAD_FIELD_REF' });

      const result = await retryField({
        runId: message.payload.runId,
        fieldId: message.payload.fieldId,
        source: message.payload.source,
        overwriteExisting: message.payload.overwriteExisting,
      });

      let mappingSaved = false;
      // 只有实际填写并通过回读验证后，才写入规则。
      if (message.payload.remember && result.verified) {
        const scope = ruleScopeForField(message.payload.runId, message.payload.fieldId);
        const state = await getState();
        const runVersionId = (await getRun(message.payload.runId)).report.profileVersionId;
        await mutate({ requestId: `${requestId}-mapping` }, ({ state: current }) => {
          const saved = upsertMapping(
            current,
            {
              scope: scope.scope,
              section: message.payload.source.section,
              fieldLabel: scope.descriptor.label,
              controlKind: scope.descriptor.controlKind as never,
              fieldFingerprint: scope.descriptor.fingerprint,
              sourceField: message.payload.source.field,
              recordSelector: buildRecordSelector(state, message.payload.source, runVersionId),
            },
            new Date().toISOString(),
          );
          return { state: saved.state, data: saved.mapping };
        });
        mappingSaved = true;
      }

      return ok(requestId, { ...result, mappingSaved });
    }

    case 'SAVE_MAPPING': {
      const validation = validateFieldRef(message.payload.source);
      if (!validation.ok) throw Object.assign(new Error(validation.message), { code: 'BAD_FIELD_REF' });
      const field = fieldResultOf(message.payload.runId, message.payload.fieldId);
      if (!field || field.outcome !== 'filled' || field.source?.section !== message.payload.source.section || field.source?.field !== message.payload.source.field || field.source?.recordId !== message.payload.source.recordId) {
        throw Object.assign(new Error('只有实际填写并验证成功的字段才能保存为规则'), { code: 'NOT_VERIFIED' });
      }
      const scope = ruleScopeForField(message.payload.runId, message.payload.fieldId);
      const runVersionId = (await getRun(message.payload.runId)).report.profileVersionId;
      const result = await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        const saved = upsertMapping(
          state,
          {
            scope: scope.scope,
            section: message.payload.source.section,
            fieldLabel: scope.descriptor.label,
            controlKind: scope.descriptor.controlKind as never,
            fieldFingerprint: scope.descriptor.fingerprint,
            sourceField: message.payload.source.field,
            recordSelector: message.payload.source.section === 'customFields' ? buildRecordSelector(state, message.payload.source, runVersionId) : message.payload.recordSelector,
          },
          new Date().toISOString(),
        );
        return { state: saved.state, data: saved.mapping };
      });
      return ok(requestId, result ?? {});
    }

    case 'DELETE_MAPPING': {
      const result = await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => ({
        state: deleteMapping(state, message.payload.mappingId),
        data: { deleted: true },
      }));
      return ok(requestId, result ?? {});
    }

    case 'UPSERT_APPLICATION': {
      const payload = message.payload;
      const state = await getState();
      const now = new Date().toISOString();
      const built = await buildRecord(state, {
        id: payload.record.id,
        company: payload.record.company,
        role: payload.record.role,
        location: payload.record.location,
        sourceUrl: payload.record.sourceUrl,
        canonicalUrl: payload.record.canonicalUrl,
        externalJobId: payload.record.externalJobId,
        profileVersionId: payload.record.profileVersionId,
        status: payload.record.status,
        blocker: payload.record.blocker,
        nextAction: payload.record.nextAction,
        followUpDate: payload.record.followUpDate,
        notes: payload.record.notes,
      }, now);

      const duplicates = findDuplicates(state, built.record);
      if (duplicates.exact && !payload.allowDuplicate) {
        return ok(requestId, {
          saved: false,
          duplicate: {
            id: duplicates.exact.id,
            company: duplicates.exact.company,
            role: duplicates.exact.role,
            status: duplicates.exact.status,
          },
          similar: duplicates.similar.map((entry) => ({ id: entry.id, company: entry.company, role: entry.role })),
          confidence: duplicates.confidence,
        });
      }

      const saved = await mutate({ requestId, expectedRevision: payload.expectedRevision }, ({ state: current }) => ({
        state: putRecord(current, built.record),
        data: { saved: true, id: built.record.id },
      }));
      return ok(requestId, {
        ...(saved ?? { saved: true, id: built.record.id }),
        similar: duplicates.similar.map((entry) => ({ id: entry.id, company: entry.company, role: entry.role })),
        confidence: duplicates.confidence,
      });
    }

    case 'CONFIRM_SUBMITTED': {
      const now = new Date().toISOString();
      const result = await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        const record = findApplication(state, message.payload.recordId);
        if (!record) throw Object.assign(new Error('找不到这条投递记录'), { code: 'NOT_FOUND' });
        const updated = confirmSubmitted({
          record,
          appliedAt: message.payload.appliedAt,
          note: message.payload.note,
          now,
        });
        return { state: putRecord(state, updated), data: { status: updated.status, appliedAt: updated.appliedAt } };
      });
      return ok(requestId, result ?? {});
    }

    case 'SET_APPLICATION_STATUS': {
      const now = new Date().toISOString();
      const result = await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state }) => {
        const record = findApplication(state, message.payload.recordId);
        if (!record) throw Object.assign(new Error('找不到这条投递记录'), { code: 'NOT_FOUND' });
        const updated = changeStatus({
          record,
          next: message.payload.status,
          blocker: message.payload.blocker,
          reason: message.payload.reason,
          now,
        });
        return { state: putRecord(state, updated), data: { status: updated.status } };
      });
      return ok(requestId, result ?? {});
    }

    case 'IMPORT_APPLICATIONS': {
      const state = await getState();
      const plan = planImport(state, message.payload.records);
      const result = await mutate({ requestId, expectedRevision: message.payload.expectedRevision }, ({ state: current }) => {
        const applied = applyImport(current, message.payload.records, message.payload.strategy);
        return {
          state: applied.state,
          data: { added: applied.added, skipped: applied.skipped, replaced: applied.replaced },
        };
      });
      return ok(requestId, {
        ...(result ?? { added: 0, skipped: 0, replaced: 0 }),
        preview: {
          identical: plan.identical.length,
          conflictsById: plan.conflictsById.length,
          conflictsByKey: plan.conflictsByKey.length,
          fresh: plan.fresh.length,
        },
      });
    }

    case 'EXPORT_BACKUP': return ok(requestId, await exportEncryptedBackup(message.payload.passphrase, { includeDrafts: Boolean(message.payload.includeDrafts), legacyQuestions: Boolean(message.payload.legacyQuestions) }));
    case 'EXPORT_DRAFTS_PACKAGE': return ok(requestId, await exportDraftsPackage(message.payload.passphrase));

    case 'IMPORT_BACKUP': {
      await lockAllRuns(); clearBackupPreviews(); clearDraftPackagePreviews();
      const restored = await restoreLegacyBackup(message.payload.file.state as AppState, requestId, message.payload.expectedRevision);
      return ok(requestId, {
        profiles: restored.profiles.length,
        applications: restored.applications.length,
        mappings: restored.mappings.length,
      });
    }
    default: throw new Error('不支持的管理消息');
  }
}

function buildRecordSelector(state: AppState, source: { section: string; recordId?: string }, profileVersionId = state.activeProfileVersionId) {
  if (!source.recordId) return { kind: 'single' as const };
  const profile = state.profiles.find((entry) => entry.profileVersionId === profileVersionId);
  if (profile && source.section === 'education') {
    const record = profile.data.education.find((entry) => entry.id === source.recordId);
    if (record) {
      const sameLevel = profile.data.education.filter((entry) => entry.degreeLevel === record.degreeLevel);
      // degree 选择器只在同层级唯一时生效。
      if (sameLevel.length === 1) return { kind: 'degree' as const, level: record.degreeLevel };
    }
  }
  return {
    kind: 'record' as const,
    profileId: profile?.profileId ?? 'unknown',
    recordId: source.recordId,
  };
}
