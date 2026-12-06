import { readDropdownFeature } from './controls/generic-dropdown';
import { readCurrentValue } from './verify';
import type { FillAction } from '../shared/types';
import {
  backgroundCommandSchema, makeEnvelope, PROTOCOL_VERSION, type BackgroundCommand, type Reply,
} from '../shared/protocol';
import { buildRouteKey } from '../shared/urls';
import { selectAdapter } from './adapters/registry';
import { highlight } from './highlight';
import { DEFAULT_BUDGET_MS, executePlan, runAddRequests } from './executor';
import { scanPage, type ScanOutput } from './scanner';

/** 内容脚本入口：注入幂等、命令分发、页面生命周期。 */

// 编辑器重载扩展后，旧标签页可能仍保留上一版隔离世界标记。
// 能力变更时提升该值，使下一次一键填写能启动新内容脚本。
const CONTENT_VERSION = 'applygo-semantic-v49';
const MARK = '__applygoContentVersion';

declare global {
  interface Window {
    __applygoContentVersion?: string;
  }
}

// 隔离世界内的版本标记，防止重复绑定事件。
if (window[MARK] === CONTENT_VERSION) {
  // 已注入，无需重复初始化。
} else {
  window[MARK] = CONTENT_VERSION;
  start();
}

interface RunState {
  runId: string;
  nonce: string;
  cancelled: boolean;
  running: boolean;
  seq: number;
}

function start(): void {
  let scan: ScanOutput | null = null;
  let genericDropdownRevision: string | null = null;
  let run: RunState | null = null;
  let routeKey = buildRouteKey(location.href);
  let stale = false;

  const markStale = () => {
    stale = true;
  };
  window.addEventListener('pagehide', markStale);
  window.addEventListener('beforeunload', markStale);

  // 单页应用路由变化同样使旧计划失效。
  const routeObserver = new MutationObserver(() => {
    const current = buildRouteKey(location.href);
    if (current !== routeKey) {
      routeKey = current;
      stale = true;
    }
  });
  routeObserver.observe(document.documentElement, { childList: true, subtree: true });

  const doScan = (): ScanOutput => {
    const selection = selectAdapter({
      origin: location.origin,
      pathname: location.pathname,
      document,
    });
    scan = scanPage({
      genericDropdownRevision,
      adapter: selection.adapter,
      adapterFallbackReason: selection.reason,
      document,
    });
    return scan;
  };

  const getScan = (): ScanOutput => scan ?? doScan();
  const targetChecks = new Map<string, { node: Element; signature: string; stamp: string }>();
  const checkTarget = (fieldId: string) => {
    const previous = getScan().entries.get(fieldId);
    const fresh = doScan();
    const current = fresh.entries.get(fieldId);
    if (!previous || !current || previous.primary !== current.primary || !previous.primary.isConnected) throw new Error('字段节点已变化，请重新扫描');
    const signature = JSON.stringify([current.descriptor, readCurrentValue(current)]);
    let check = targetChecks.get(fieldId);
    if (!check || check.node !== current.primary || check.signature !== signature) {
      check = { node: current.primary, signature, stamp: crypto.randomUUID() };
      targetChecks.set(fieldId, check);
    }
    return { descriptor: current.descriptor, origin: location.origin, routeKey: buildRouteKey(location.href), formFingerprint: fresh.result.formFingerprint, targetStamp: check.stamp, currentValue: readCurrentValue(current) };
  };
  const validateConfirmation = (action: FillAction): boolean => {
    if (!action.confirmationStamp) return true;
    try {
      const result = checkTarget(action.fieldId);
      targetChecks.delete(action.fieldId);
      return result.targetStamp === action.confirmationStamp && result.descriptor.semanticFingerprint === action.expectedFingerprint;
    } catch { return false; }
  };

  const send = (type: string, payload: unknown): void => {
    try {
      void chrome.runtime.sendMessage(makeEnvelope(type, payload));
    } catch {
      // 后台不可用时静默失败：下次打开插件会标记为中断。
    }
  };

  send('REGISTER_DOCUMENT', {
    url: location.href,
    title: document.title.slice(0, 300),
    contentVersion: CONTENT_VERSION,
  });

  chrome.runtime.onMessage.addListener((raw: unknown, _sender, sendResponse) => {
    const envelope = raw as { protocolVersion?: number; requestId?: string; type?: string; payload?: unknown };
    if (!envelope || envelope.protocolVersion !== PROTOCOL_VERSION || typeof envelope.requestId !== 'string') {
      return false;
    }
    const parsed = backgroundCommandSchema.safeParse({ type: envelope.type, payload: envelope.payload });
    if (!parsed.success) {
      sendResponse({ ok: false, requestId: envelope.requestId, error: { code: 'BAD_MESSAGE', message: '不支持的消息' } });
      return false;
    }
    const requestId = envelope.requestId;
    handleCommand(parsed.data, requestId)
      .then(sendResponse)
      .catch((error: unknown) => {
        sendResponse({
          ok: false,
          requestId,
          error: { code: 'CONTENT_ERROR', message: (error as Error).message },
        });
      });
    return true;
  });

  async function handleCommand(command: BackgroundCommand, requestId: string): Promise<Reply<unknown>> {
    const ok = (data: unknown): Reply<unknown> => ({ ok: true, requestId, data });
    const fail = (code: string, message: string): Reply<unknown> => ({ ok: false, requestId, error: { code, message } });

    if (buildRouteKey(location.href) !== routeKey) stale = true;
    switch (command.type) {
      case 'CHECK_FIELD': {
        if (!run || run.runId !== command.payload.runId || run.nonce !== command.payload.nonce || stale || run.cancelled) return fail('STALE_PAGE', '页面或运行已变化，请重新扫描');
        return ok(checkTarget(command.payload.fieldId));
      }
      case 'SCAN_PAGE': {
        if (run?.running) return fail('ALREADY_RUNNING', '请先停止当前填写，再重新扫描');
        genericDropdownRevision = (await readDropdownFeature())?.revision ?? null;
        if (stale) return fail('STALE_PAGE', '页面已经跳转或刷新，请重新扫描');
        targetChecks.clear();
        run = { runId: command.payload.runId, nonce: command.payload.nonce, cancelled: false, running: false, seq: 0 };
        const output = doScan();
        return ok(output.result);
      }

      case 'ADD_RECORDS': {
        if (!run || run.runId !== command.payload.runId || run.nonce !== command.payload.nonce) {
          return fail('UNKNOWN_RUN', '这一轮运行已经结束');
        }
        if (stale) return fail('STALE_PAGE', '页面已经跳转或刷新');
        const notes = await runAddRequests({
          runId: run.runId,
          actions: [],
          addRequests: command.payload.requests,
          budgetMs: 10_000,
          getScan,
          rescan: doScan,
          onProgress: () => undefined,
          isCancelled: () => run?.cancelled ?? true,
          isStale: () => stale,
        });
        const output = doScan();
        return ok({ scan: output.result, notes });
      }

      case 'EXECUTE_PLAN': {
        if (!run || run.runId !== command.payload.runId || run.nonce !== command.payload.nonce) {
          return fail('UNKNOWN_RUN', '这一轮运行已经结束');
        }
        if (run.running) return fail('ALREADY_RUNNING', '这一轮填写正在进行中');
        if (stale) return fail('STALE_PAGE', '页面已经跳转或刷新');
        run.running = true;
        const current = run;

        // 立即回应，填写过程通过 RUN_PROGRESS / RUN_FINISHED 上报，弹窗关闭后继续。
        void (async () => {
          try {
            const summary = await executePlan({
              runId: current.runId,
              actions: command.payload.actions,
              addRequests: [],
              budgetMs: command.payload.budgetMs || DEFAULT_BUDGET_MS,
              getScan,
              validateConfirmation,
              rescan: doScan,
              onProgress: (completed, total, outcome) => {
                current.seq += 1;
                send('RUN_PROGRESS', {
                  runId: current.runId,
                  nonce: current.nonce,
                  seq: current.seq,
                  completed,
                  total,
                  outcome,
                });
              },
              isCancelled: () => current.cancelled || run !== current,
              isStale: () => stale,
            });
            // 先释放运行锁，再通知后台。后台可能立刻发起一次针对动态新增字段的
            // 补充执行；若仍保持 running=true，会把合法的第二轮误判为并发运行。
            current.running = false;
            current.seq += 1;
            send('RUN_FINISHED', {
              runId: current.runId,
              nonce: current.nonce,
              seq: current.seq,
              phase: summary.phase,
              outcomes: summary.outcomes,
              message: summary.message,
            });
          } catch (error) {
            current.running = false;
            current.seq += 1;
            send('RUN_FINISHED', {
              runId: current.runId,
              nonce: current.nonce,
              seq: current.seq,
              phase: 'failed',
              outcomes: [],
              message: (error as Error).message.slice(0, 200),
            });
          } finally {
            current.running = false;
          }
        })();

        return ok({ started: true, total: command.payload.actions.length });
      }

      case 'CANCEL_EXECUTION': {
        if (!run || run.runId !== command.payload.runId || run.nonce !== command.payload.nonce) {
          return fail('UNKNOWN_RUN', '这一轮运行已经结束');
        }
        run.cancelled = true;
        targetChecks.clear();
        scan = null;
        return ok({ cancelled: true });
      }

      case 'HIGHLIGHT_FIELD': {
        if (!run || run.runId !== command.payload.runId || run.nonce !== command.payload.nonce) {
          return fail('UNKNOWN_RUN', '这一轮运行已经结束');
        }
        if(stale)return fail('STALE_PAGE','页面已变化，请重新扫描');
        const previous=getScan().entries.get(command.payload.fieldId);
        try{checkTarget(command.payload.fieldId);}catch{return fail('STALE_PAGE','原字段节点已变化，请重新扫描');}
        const entry=getScan().entries.get(command.payload.fieldId);
        if(!entry||!previous||!entry.descriptor.visible||entry.descriptor.semanticFingerprint!==previous.descriptor.semanticFingerprint||entry.descriptor.recordInstanceId!==previous.descriptor.recordInstanceId)return fail('STALE_PAGE','无法确认原字段位置，请重新扫描');
        highlight(entry.primary, 2000);
        return ok({ located: true });
      }

      case 'PING_RUN': {
        const alive = run !== null && run.runId === command.payload.runId && run.nonce === command.payload.nonce;
        return ok({ alive, running: alive ? run!.running : false, stale });
      }
    }
  }
}
