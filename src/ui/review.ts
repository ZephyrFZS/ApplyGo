import { pollRunProgress } from './run-poll';
import { isActiveRun, workflowLabel } from '../shared/workflow';
import {coverageMessages,authorizationLabels,reasonLabels} from '../shared/user-feedback';
import { defaultResultFilter, resultState, resultLabels, resultCounts, resultGroup, resultHeadline } from '../shared/result-view';
import { readFieldValue } from '../shared/field-catalog';
import { formatTimestamp } from '../shared/dates';
import { renderAiReview } from './ai';
import type { RunSnapshot } from '../background/coordinator';
import {
  canRetryOneField, emptyFillCta, emptyFillCtaLabel, emptyFillMessage, fieldTodoReason, isOpenTodo, isUserResolved,
  showFieldMappingControls, todoGroupCounts, todoGroupForField, todoGroupLabels, TODO_GROUP_ORDER,
} from '../shared/run-feedback';
import {
  findAdoptIndustrySource, intentTaxonomyLocateLabel, isExpectedIndustryLabel, isIntentTaxonomyLabel,
} from '../shared/intent-taxonomy';
import {
  ATTEMPT_FILL_HINT, batchConfirmLabel, pickResultPrimaryCta, processPendingLabel,
  REFILL_PAGE_HINT, REFILL_PAGE_LABEL, RETRY_ONE_FIELD_HINT, RETRY_ONE_FIELD_LABEL,
} from '../shared/run-session';
import {
  batchConfirmSummaryLine, confirmableTodoFields, proposedFillDisplay,
} from '../shared/review-display';
import { fillSourceSummary, linkedDraftCountForProfile } from '../shared/fill-readiness';
import { buildRunDiagnostic } from '../shared/run-diagnostic';
import { defaultReviewRun, recentRunsNewestFirst, unfinishedRuns } from '../shared/workbench';
import { actionDialog } from './dialog';
import { openResultEditor, openResultEditorSeedCustom } from './profile-editor';
import { CATALOG, describeFieldRef, getSection } from '../shared/field-catalog';
import type { FieldRef, FieldResult, ProfileFile, ReasonCode, RunReport } from '../shared/types';
import { byId, clear, describeError, downloadFile, el, on, send, toast, getState, type StateView } from './common';

type ConfirmationPreview = {
  previewId: string;
  origin: string;
  label: string;
  sourceLabel: string;
  value: string | boolean | string[];
  currentValue?: string;
  overwrite: boolean;
};

function formatPreviewValue(value: string | boolean | string[]): string {
  if (Array.isArray(value)) return value.join(' / ');
  return String(value);
}

/** 确认卡默认展开拟填值，不再塞进「可能含敏感信息」折叠层。 */
function appendConfirmationCard(
  host: HTMLElement,
  preview: ConfirmationPreview,
  options: {
    title?: string;
    successToast?: string;
    onDone: (result: { verified: boolean; outcome: { reasonCode: ReasonCode } }) => void;
    onCancelClear?: () => void;
  },
): void {
  const valueText = formatPreviewValue(preview.value);
  host.append(el('div', { class: 'card' }, [
    el('strong', { text: options.title ?? '确认这一次填写' }),
    el('p', { text: `网站：${preview.origin}` }),
    el('p', { text: `问题：${preview.label}` }),
    el('p', { text: `来源：${preview.sourceLabel}` }),
    el('p', { class: 'field-value-line', text: `将填写：${valueText}` }),
    el('p', { class: 'hint', text: `网页当前：${preview.currentValue?.trim() || '本轮无法读取，请在网页核对'}` }),
    el('p', { class: 'hint', text: preview.overwrite ? '将覆盖网页现有内容。确认有效期 60 秒。' : '确认有效期 60 秒，不改变长期填写策略。' }),
  ]));
  const yes = el('button', { type: 'button', class: 'primary', text: preview.overwrite ? '确认替换网页内容' : '确认并填写此项' });
  const no = el('button', { type: 'button', text: '取消本次确认' });
  on(no, 'click', () => {
    clear(host);
    void send('CANCEL_CONFIRMATION', { previewId: preview.previewId }).catch(() => undefined);
    options.onCancelClear?.();
  });
  on(yes, 'click', () => {
    yes.disabled = true; no.disabled = true;
    void send<{ verified: boolean; outcome: { reasonCode: ReasonCode } }>('EXECUTE_CONFIRMATION', { previewId: preview.previewId, approved: true })
      .then((result) => {
        if (!result.verified) toast(`请检查结果：${reasonLabels[result.outcome.reasonCode]}`, 'error');
        else if (options.successToast) toast(options.successToast, 'success');
        else toast('本次填写已验证', 'success');
        options.onDone(result);
      })
      .catch((error: unknown) => { clear(host); toast(describeError(error), 'error'); });
  });
  host.append(yes, no);
}

const retryHistory = new Set<string>();
/** 结果清单：按状态筛选、定位、单项重试与手动映射。 */

export const summaryLabels: Record<string, string> = {
  ready: '待自动填写',
  filled: '已写入',
  unchanged: '相同已跳过',
  preserved: '保留网页原值',
  pending: '待办',
  failed: '失败',
};

export {authorizationLabels,reasonLabels} from '../shared/user-feedback';
/** 结果页筛选：待办｜已完成｜全部（兼容旧 ?filter=pending）。 */
type ReviewFilter = 'todo' | 'done' | 'all';
let filter: ReviewFilter = 'todo';

function runProfile(state: StateView, profileVersionId: string): ProfileFile | null {
  return state.profiles.find((entry) => entry.profileVersionId === profileVersionId) ?? null;
}

/** 源字段选择器：显示「硕士教育 / 软件工程 / 专业」，用户不需要输入任何代码路径。 */
function buildSourceSelect(profile: ProfileFile | null): HTMLSelectElement {
  const select = el('select', { class: 'source-select', 'aria-label': '选择履历中的源字段' });
  select.append(el('option', { value: '', text: '请选择履历字段…' }));
  if (!profile) return select;

  for (const section of CATALOG) {
    if (section.section === 'customFields') continue;
    if (!section.repeated) {
      const group = el('optgroup', { label: section.label });
      for (const field of section.fields) {
        const ref: FieldRef = { section: section.section, field: field.field };
        group.append(el('option', { value: JSON.stringify(ref), text: `${section.label} / ${field.label}${readFieldValue(profile.data,ref).kind === 'missing' ? '（未填写）' : ''}` }));
      }
      select.append(group);
      continue;
    }
    const records = (profile.data as unknown as Record<string, Array<Record<string, unknown>>>)[section.section] ?? [];
    for (const record of records) {
      const recordId = String(record['id']);
      const title = String(record['school'] ?? record['company'] ?? record['name'] ?? record['language'] ?? recordId);
      const group = el('optgroup', { label: `${section.label} · ${title}` });
      for (const field of section.fields) {
        const ref: FieldRef = { section: section.section, recordId, field: field.field };
        group.append(el('option', { value: JSON.stringify(ref), text: `${title} / ${field.label}${readFieldValue(profile.data,ref).kind === 'missing' ? '（未填写）' : ''}` }));
      }
      select.append(group);
    }
  }
  const custom = el('optgroup', { label: '自定义字段' });
  for (const field of profile.data.customFields) custom.append(el('option', { value: JSON.stringify({ section: 'customFields', recordId: field.id, field: 'value' }), text: `自定义字段 / ${field.label}` }));
  if (custom.childElementCount) select.append(custom);
  return select;
}

function fieldRow(
  field: FieldResult,
  snapshot: RunSnapshot,
  state: StateView,
  reload: () => void,
  options: { disabled?: boolean } = {},
): HTMLElement {
  const profile = runProfile(state, snapshot.report.profileVersionId);
  const descriptor = snapshot.descriptors.find((item) => item.fieldId === field.fieldId);
  const sectionLabel = getSection(field.section)?.label ?? '未归类';
  const viewState = resultState(field);
  const openTodo = viewState === 'ready' || viewState === 'attention';
  const resolved = isUserResolved(field);
  const group = openTodo || resolved ? todoGroupForField(field) : null;

  const processing=['scanning','filling'].includes(snapshot.report.phase);
  const badgeText = processing && field.reasonCode==='TIMEOUT' ? '处理中' : resultLabels[viewState];
  const row = el('div', {
    class: `field-row outcome-${resolved ? 'preserved' : field.outcome}`,
    'data-field-id': field.fieldId,
    ...(group ? { 'data-todo-group': group } : {}),
  });
  const controlMeta = descriptor?.controlKind
    ?? (snapshot.needsRescan || snapshot.descriptors.length === 0 ? '结果已停用，请重新扫描' : '未知控件');
  row.append(el('div', { class: 'field-head' }, [
    el('span', { class: `badge badge-${resolved ? 'preserved' : field.outcome}`, text: badgeText }),
    el('strong', { class: 'field-label', text: field.label }),
    el('span', { class: 'field-meta', text: sectionLabel }),
  ]));

  const reasonText = processing && field.reasonCode==='TIMEOUT' ? '正在处理，结果仍在更新，请稍候。' : viewState==='ready' ? '已找到对应资料，点击上方填写按钮后执行；此项尚未写入。' : field.outcome==='preserved' && !resolved ? '网页已有不同内容，已保留。请比较后决定是否替换。' : resolved ? (field.reviewDecision === 'skip' ? '你决定本次不填写；不代表网站允许留空，可移回处理。' : field.reviewDecision === 'keep-web' ? '你已确认保留网页内容，扩展未核验其与履历一致。' : '你声明已在网页处理；扩展未验证本次手动操作。') : openTodo
    ? fieldTodoReason(field)
    : (field.authorizationReason
      ? authorizationLabels[field.authorizationReason]
      : reasonLabels[field.reasonCode]);
  row.append(el('div', { class: 'field-reason', text: reasonText }));

  if (field.source && profile && openTodo) {
    const proposed = proposedFillDisplay({ data: profile.data, source: field.source, descriptor });
    if (proposed) {
      const prefix = field.outcome === 'preserved'
        ? (proposed.masked ? '履历侧（已遮罩）' : '履历拟用')
        : (proposed.masked ? '将填写（已遮罩）' : '将填写');
      row.append(el('div', {
        class: 'field-value-line',
        'data-value-line': 'proposed',
        text: field.outcome === 'preserved'
          ? `${prefix}：${proposed.text}。网页已有不同内容，点比较可看双方。`
          : `${prefix}：${proposed.text}`,
      }));
    }
  }

  const decision = descriptor?.matchEvidence;
  const candidateSources = decision?.kind === 'matched' ? [decision.source] : decision?.candidates.map((candidate) => candidate.source) ?? [];
  const evidence = descriptor?.evidence;
  const sectionSources = { adapter: '站点适配', heading: '页面标题', 'field-label': '明确字段标签', none: '未确定' };
  row.append(el('details', { class: 'field-evidence' }, [
    el('summary', { text: '更多：识别与匹配依据' }),
    el('p', { text: evidence ? `分区依据：${sectionSources[evidence.sectionSource]}；控件驱动：${evidence.componentId ?? '通用控件或未支持'}；表单项根：${evidence.formItemRoot ?? '未知'}。` : '旧记录未保存扫描证据，请重新扫描。' }),
    el('p', { text: decision ? `匹配候选：${candidateSources.slice(0, 5).map((source) => profile ? describeFieldRef(profile.data, source) : `${source.section}.${source.field}`).join('、') || '未找到'}。` : '本项没有匹配决策记录，可能在匹配前已被限制，或本轮证据已失效。' }),
  ]));
  if (field.source && profile) {
    row.append(el('div', { class: 'field-source', text: `源字段：${describeFieldRef(profile.data, field.source)}` }));
  }

  const actions = el('div', { class: 'field-actions' });
  const controlsDisabled = Boolean(options.disabled || snapshot.needsRescan || processing);
  /** 定位／「我已在网页完成」：有扫描证据且非填写中即可，不因投递记录缺失整页锁死。 */
  const pageActionsDisabled = Boolean(processing || snapshot.descriptors.length === 0 || snapshot.needsRescan);
  const taxonomyPage = openTodo && isIntentTaxonomyLabel(field.label) && field.reasonCode === 'NO_MATCH';
  const adoptIndustrySource = taxonomyPage && !pageActionsDisabled && !state.unreadable && profile && isExpectedIndustryLabel(field.label)
    ? findAdoptIndustrySource(snapshot.report.fields, profile)
    : null;

  const locateText = taxonomyPage
    ? intentTaxonomyLocateLabel()
    : /附件|上传/.test(field.label) ? '去网页上传'
      : /声明|协议|承诺/.test(field.label) ? '去网页阅读并决定'
        : '在网页查看';
  const locate = el('button', {
    type: 'button',
    class: taxonomyPage && !adoptIndustrySource ? 'primary' : 'ghost',
    'data-action': taxonomyPage ? 'locate-taxonomy' : 'locate-field',
    text: locateText,
    disabled: pageActionsDisabled,
  });
  on(locate, 'click', () => {
    void send('LOCATE_FIELD', { runId: snapshot.report.id, fieldId: field.fieldId })
      .then(() => toast(taxonomyPage ? '已在网页高亮该项；请切回申请页选择分类，完成后可回此标记完成' : '已在网页中高亮该字段；请切回申请页查看', 'success'))
      .catch((error: unknown) => toast(describeError(error), 'error'));
  });
  actions.append(locate);

  if (openTodo && !pageActionsDisabled && field.outcome !== 'ready' && field.outcome !== 'preserved') {
    const markDone = el('button', { type: 'button', class: 'ghost', 'data-action': 'mark-page-done', text: '我已在网页完成' });
    on(markDone, 'click', () => {
      markDone.disabled = true;
      void send('SET_FIELD_USER_RESOLVED', { runId: snapshot.report.id, fieldId: field.fieldId, resolved: true })
        .then(() => { toast('已移出待办', 'success'); reload(); })
        .catch((error: unknown) => { toast(describeError(error), 'error'); markDone.disabled = false; });
    });
    actions.append(markDone);
  }
  if (resolved && !pageActionsDisabled) {
    const undo = el('button', { type: 'button', class: 'ghost', text: '移回待办' });
    on(undo, 'click', () => {
      undo.disabled = true;
      void send(field.reviewDecision ? 'SET_FIELD_REVIEW_DECISION' : 'SET_FIELD_USER_RESOLVED', field.reviewDecision ? { runId: snapshot.report.id, fieldId: field.fieldId, decision: null } : { runId: snapshot.report.id, fieldId: field.fieldId, resolved: false })
        .then(() => { toast('已移回待办', 'success'); reload(); })
        .catch((error: unknown) => { toast(describeError(error), 'error'); undo.disabled = false; });
    });
    actions.append(undo);
  }

  if (adoptIndustrySource) {
    const adoptLabel = profile
      ? proposedFillDisplay({ data: profile.data, source: adoptIndustrySource })
      : null;
    const adopt = el('button', {
      type: 'button',
      class: 'primary',
      'data-action': 'adopt-current-industry',
      text: adoptLabel ? `采用「${adoptLabel.text}」并确认` : '采用现行业并确认',
    });
    const confirmationHost = el('div', { class: 'confirmation-preview' });
    on(adopt, 'click', () => {
      adopt.disabled = true; clear(confirmationHost);
      void send<ConfirmationPreview>('PREVIEW_CONFIRMATION', {
        runId: snapshot.report.id, fieldId: field.fieldId, source: adoptIndustrySource, overwriteExisting: false,
      }).then((preview) => {
        appendConfirmationCard(confirmationHost, {
          ...preview,
          sourceLabel: `${preview.sourceLabel}（现行业／工作经历行业）`,
        }, {
          title: '采用现行业（仅确认这一次）',
          successToast: '期望行业已按现行业填写并核验',
          onDone: () => reload(),
        });
      }).catch((error: unknown) => toast(describeError(error), 'error')).finally(() => { adopt.disabled = false; });
    });
    actions.prepend(adopt);
    row.append(confirmationHost);
  }

  if(openTodo && !controlsDisabled && field.outcome!=='ready') {
    const decision=(value:'skip'|'keep-web',label:string)=>{const b=el('button',{type:'button',class:'ghost',text:label});on(b,'click',()=>{void actionDialog({title:label+'？',description:value==='skip'?'仅从本次待办移出，不更改网页或履历。必填项仍可能阻止网站提交。':'请先核对网页现有内容。此操作不写网页，不代表扩展已验证该值正确。',confirmLabel:label,submit:()=>send('SET_FIELD_REVIEW_DECISION',{runId:snapshot.report.id,fieldId:field.fieldId,decision:value})}).then(done=>{if(done)reload()}).catch(e=>toast(describeError(e),'error'))});return b;};
    const secondary=el('details',{class:'field-secondary'},[el('summary',{text:'本次其他处理'})]);secondary.append(decision('skip','本次不填'));
    if (openTodo && profile && field.reasonCode === 'NO_MATCH' && field.label.trim()) {
      const seed = el('button', { type: 'button', class: 'ghost', text: '添加为问卷题目' });
      on(seed, 'click', () => {
        seed.disabled = true;
        void openResultEditorSeedCustom(profile.profileVersionId, snapshot.report.id, field.label)
          .catch((error: unknown) => toast(describeError(error), 'error'))
          .finally(() => { seed.disabled = false; });
      });
      secondary.append(seed);
    }
    actions.append(secondary);
    if(field.outcome==='preserved')actions.prepend(decision('keep-web','确认保留网页内容'));
  } else if (openTodo && !controlsDisabled && profile && field.reasonCode === 'NO_MATCH' && field.label.trim() && !taxonomyPage) {
    const seed = el('button', { type: 'button', class: 'ghost', text: '添加为问卷题目' });
    on(seed, 'click', () => {
      seed.disabled = true;
      void openResultEditorSeedCustom(profile.profileVersionId, snapshot.report.id, field.label)
        .catch((error: unknown) => toast(describeError(error), 'error'))
        .finally(() => { seed.disabled = false; });
    });
    actions.append(seed);
  }

  if (openTodo && !controlsDisabled && field.authorizationReason === 'CONFIRMATION_REQUIRED' && field.source && profile) {
    const oneTimePrimary = el('button', { type: 'button', class: 'primary', 'data-action': 'confirm-once', text: '确认并填写此项' });
    const confirmationHost = el('div', { class: 'confirmation-preview' });
    on(oneTimePrimary, 'click', () => {
      oneTimePrimary.disabled = true; clear(confirmationHost);
      void send<ConfirmationPreview>('PREVIEW_CONFIRMATION', {
        runId: snapshot.report.id, fieldId: field.fieldId, source: field.source!, overwriteExisting: false,
      }).then((preview) => {
        appendConfirmationCard(confirmationHost, preview, { onDone: () => reload() });
      }).catch((error: unknown) => toast(describeError(error), 'error')).finally(() => { oneTimePrimary.disabled = false; });
    });
    actions.append(oneTimePrimary);
    row.append(confirmationHost);
  } else if (openTodo && profile && !taxonomyPage && (resultGroup(field) === 'profile' || field.authorizationReason==='DOMAIN_MISMATCH' || field.authorizationReason==='MANUAL_ONLY')) {
    const section = CATALOG.find((entry) => entry.section === field.section);
    const source = field.source;
    if (source) {
      const edit = el('button', {
        type: 'button',
        class: 'primary',
        'data-action': 'edit-result-source',
        disabled: Boolean(state.unreadable) || controlsDisabled,
        text: field.detail?.code==='score_system_mismatch'?'查看成绩资料':field.authorizationReason==='DOMAIN_MISMATCH'||field.authorizationReason==='MANUAL_ONLY' ? '查看填写授权' : field.authorizationReason === 'UNCONFIRMED' ? '查看并核对' : field.reasonCode === 'PRECISION_MISMATCH' ? (field.detail?.code==='date_precision'&&field.detail.required==='month'?'补充月份':'补充完整日期') : field.reasonCode === 'TEXT_TOO_LONG' ? '调整这段内容' : '补充或修改资料',
      });
      on(edit, 'click', () => {
        edit.disabled = true;
        void openResultEditor(profile.profileVersionId, source, snapshot.report.id)
          .catch((error: unknown) => toast(describeError(error), 'error'))
          .finally(() => { edit.disabled = false; });
      });
      actions.append(edit);
    }
  }

  // 映射／覆盖仅对「对不上／经历待定」或保留原值时默认展开；意向分类树与超时等不装成修映射。
  const showMapping = !controlsDisabled && !taxonomyPage && field.authorizationReason !== 'CONFIRMATION_REQUIRED' && (
    (field.outcome === 'preserved' && !resolved)
    || (openTodo && (showFieldMappingControls(field)||field.detail?.code==='source_unavailable'))
  );
  if (showMapping) {
    const select = buildSourceSelect(profile);
    const remember = el('label', { class: 'inline' }, [
      el('input', { type: 'checkbox', class: 'remember-box' }),
      '记住这个对应关系',
    ]);
    const overwrite = el('label', { class: 'inline' }, [
      el('input', { type: 'checkbox', class: 'overwrite-box' }),
      '允许覆盖网页已有内容',
    ]);
    const apply = el('button', { type: 'button', class: 'primary', text: field.outcome==='preserved'?'比较网页与履历内容':'预览并填写此项' });
    on(apply, 'click', () => oneTime.click());
    const oneTime = el('button', { type: 'button', class: 'ghost', text: '预览并确认一次' });
    const confirmationHost = el('div', { class: 'confirmation-preview' });
    on(oneTime, 'click', () => {
      if (!select.value) { toast('请先选择一个履历字段', 'error'); return; }
      const chosenSource=JSON.parse(select.value) as FieldRef;
      const rememberAfter=(remember.querySelector('input') as HTMLInputElement).checked;
      oneTime.disabled = true; apply.disabled = true; clear(confirmationHost);
      void send<ConfirmationPreview>('PREVIEW_CONFIRMATION', {
        runId: snapshot.report.id, fieldId: field.fieldId, source: chosenSource, overwriteExisting: field.outcome==='preserved' || (overwrite.querySelector('input') as HTMLInputElement).checked,
      }).then((preview) => {
        appendConfirmationCard(confirmationHost, preview, {
          successToast: rememberAfter ? undefined : '本次填写已验证',
          onDone: (result) => {
            void (async () => {
              if (result.verified && rememberAfter) {
                try {
                  const fresh = await getState();
                  await send('SAVE_MAPPING', {
                    runId: snapshot.report.id,
                    fieldId: field.fieldId,
                    source: chosenSource,
                    recordSelector: chosenSource.recordId
                      ? { kind: 'record', profileId: profile!.profileId, recordId: chosenSource.recordId }
                      : { kind: 'single' },
                    expectedRevision: fresh.revision,
                  });
                  toast('已填写并验证，已记住对应关系', 'success');
                } catch (error) {
                  toast(`已填写并验证，但对应关系未保存：${describeError(error)}`, 'info');
                }
              }
              reload();
            })();
          },
        });
      }).catch((error: unknown) => toast(describeError(error), 'error')).finally(() => { oneTime.disabled = false; apply.disabled = false; });
    });
    row.append(confirmationHost);
    if(field.source) {const value=JSON.stringify(field.source);if([...select.options].some(o=>o.value===value))select.value=value;}
    const search=el('input',{type:'search',placeholder:'搜索履历资料','aria-label':'搜索履历资料'});
    on(search,'input',()=>{for(const option of select.options) option.hidden=Boolean(option.value)&&!option.text.toLowerCase().includes(search.value.trim().toLowerCase());});
    const mapping=el('details',{class:'mapping-panel'},[el('summary',{text:field.outcome==='preserved'?'比较内容或替换':'选择对应资料并预览'})]);
    mapping.append(search,el('p',{class:'hint',text:'仅选择对应资料不会写入；预览后确认才填写。'}),el('div',{class:'retry-controls'},[select,remember,...(field.outcome==='preserved'?[]:[overwrite]),apply]));row.append(mapping);

  } else if (openTodo && group === 'unwritten' && !controlsDisabled) {
    if (canRetryOneField(field)) {
      const retryKey = JSON.stringify([snapshot.report.id,field.fieldId,field.source,field.reasonCode,field.detail]);
      const repeated = retryHistory.has(retryKey);
      const retry = el('button', { type: 'button', class: 'ghost', text: RETRY_ONE_FIELD_LABEL });
      on(retry, 'click', () => {
        if (!field.source) return;
        retry.disabled = true;
        retryHistory.add(retryKey);
        void send<{ verified: boolean; outcome: { reasonCode: ReasonCode } }>('RETRY_FIELD', {
          runId: snapshot.report.id,
          fieldId: field.fieldId,
          source: field.source,
          remember: false,
          overwriteExisting: false,
        }).then((result) => {
          toast(
            result.verified ? '这一项已再试并核验' : `再试结果：${reasonLabels[result.outcome.reasonCode]}`,
            result.verified ? 'success' : 'error',
          );
          reload();
        }).catch((error: unknown) => {
          toast(describeError(error), 'error');
          retry.disabled = false;
        });
      });
      if(repeated) row.append(el('p',{class:'hint',text:'上次未能核验，请先检查网页或补充资料。没有自动重复尝试。'}),el('details',{},[el('summary',{text:'条件变化后再次尝试'}),retry]));
      else row.append(el('p', { class: 'hint', text: RETRY_ONE_FIELD_HINT }), retry);
    } else {
      row.append(el('p', { class: 'hint', text: ['option_missing','option_multiple'].includes(field.detail?.code ?? '') ? '请在网页选择或添加对应内容；处理后可标记本人完成。' : '请先在网页核对；资料或页面变化后重新扫描。' }));
    }
  }

  row.append(actions);
  return row;
}

/**
 * 一组网页经历无法确定对应哪条履历时，让用户一次性指定，整组字段随即填写。
 * 这比逐个字段手动映射快得多，也是「不猜」的正确出口。
 */
function ambiguousRecordPanels(
  snapshot: RunSnapshot,
  state: StateView,
  reload: () => void,
): HTMLElement[] {
  const profile = runProfile(state, snapshot.report.profileVersionId);
  if (!profile) return [];

  const groups = new Map<string, { section: string; labels: string[] }>();
  for (const field of snapshot.report.fields) {
    if (field.reasonCode !== 'AMBIGUOUS_RECORD' || resultState(field)!=='attention') continue;
    const descriptor = snapshot.descriptors.find((item) => item.fieldId === field.fieldId);
    const instanceId = descriptor?.recordInstanceId;
    if (!instanceId) continue;
    const existing = groups.get(instanceId);
    if (existing) existing.labels.push(field.label);
    else groups.set(instanceId, { section: field.section, labels: [field.label] });
  }

  const panels: HTMLElement[] = [];
  for (const [instanceId, group] of groups) {
    const section = getSection(group.section as never);
    const records = section
      ? ((profile.data as unknown as Record<string, Array<Record<string, unknown>>>)[group.section] ?? [])
      : [];
    if (records.length === 0) continue;

    const select = el('select', { class: 'record-select', 'aria-label': '选择这一组网页字段对应的经历' });
    select.append(el('option', { value: '', text: '请选择对应的经历…' }));
    for (const record of records) {
      const id = String(record['id']);
      const title = String(record['school'] ?? record['company'] ?? record['name'] ?? record['language'] ?? id);
      const detail = String(record['major'] ?? record['title'] ?? record['role'] ?? record['certificate'] ?? '');
      select.append(el('option', { value: id, text: detail ? `${title} · ${detail}` : title }));
    }

    const apply = el('button', { type: 'button', class: 'primary', text: `预览这 ${group.labels.length} 项` });
    on(apply, 'click', () => {
      if (!select.value) {
        toast('请先选择对应的经历', 'error');
        return;
      }
      apply.setAttribute('disabled', '');
      void actionDialog({title:'确认整组填写',description:'以下操作会尝试向网页填写这一组字段；未核对或不适用的资料仍会保留待处理。',confirmLabel:`确认并填写这 ${group.labels.length} 项`,body:host=>{host.append(el('p',{text:select.selectedOptions[0]?.textContent ?? ''}),el('p',{text:group.labels.join('、')}));},submit:()=>send<{filled:number;pending:number}>('BIND_RECORD', {
        runId: snapshot.report.id,
        recordInstanceId: instanceId,
        recordId: select.value,
        remember: false,
      })})
        .then((result) => {
          if(!result){apply.removeAttribute('disabled');return;}
          toast(`这一组已填写 ${result.filled} 项，仍有 ${result.pending} 项待处理`, result.filled > 0 ? 'success' : 'error');
          reload();
        })
        .catch((error: unknown) => {
          toast(describeError(error), 'error');
          apply.removeAttribute('disabled');
        });
    });

    panels.push(
      el('div', { class: 'card record-binding', 'data-record-instance-id': instanceId }, [
        el('h3', { text: `${section?.label ?? group.section}：这一组字段对应哪一条经历？` }),
        el('p', { class: 'muted', text: `涉及 ${group.labels.length} 个字段：${[...new Set(group.labels)].join('、')}` }),
        el('p', { class: 'muted', text: '网页上的位置比履历里的条数少时，扩展不会替你猜。选定后整组一次填写。' }),
        el('div', { class: 'toolbar' }, [select, apply]),
      ]),
    );
  }
  return panels;
}

/** 页面预置了比履历更多的空记录时，把整组重复字段合并成一个可行动提示。 */
function excessEmptyRecordPanels(snapshot: RunSnapshot, visible: FieldResult[]): HTMLElement[] {
  const excess = new Set(snapshot.excessEmptyRecordInstanceIds);
  const groups = new Map<string, { section: string; fields: FieldResult[] }>();
  for (const field of visible) {
    const descriptor = snapshot.descriptors.find((item) => item.fieldId === field.fieldId);
    const instanceId = descriptor?.recordInstanceId;
    if (!instanceId || !excess.has(instanceId)) continue;
    const group = groups.get(instanceId);
    if (group) group.fields.push(field);
    else groups.set(instanceId, { section: field.section, fields: [field] });
  }
  return [...groups.values()].map((group) => {
    const section = getSection(group.section as never);
    const labels = [...new Set(group.fields.map((field) => field.label))];
    return el('div', { class: 'field-row outcome-pending' }, [
      el('div', { class: 'field-head' }, [
        el('span', { class: 'badge badge-pending', text: '空白记录' }),
        el('strong', { class: 'field-label', text: `${section?.label ?? group.section} · 多余记录` }),
        el('span', { class: 'field-meta', text: `${group.fields.length} 个字段已折叠` }),
      ]),
      el('div', {
        class: 'field-reason',
        text: `履历中没有对应经历。网页字段：${labels.join('、')}。如有这段经历，请先在档案补充并核对后重新扫描；如为网页多余记录，请自行处理。`,
      }),
    ]);
  });
}

function reviewRunTitle(state: StateView, run: RunReport): string {
  const app = run.applicationId ? state.applications.find((entry) => entry.id === run.applicationId) : undefined;
  if (app) return `${app.company} · ${app.role}`;
  try {
    return `${new URL(run.origin).host}${run.routeKey || ''}`;
  } catch {
    return `${run.origin}${run.routeKey || ''}`;
  }
}

/** 换次入口：默认折叠；未结捷径最多 2 条；摘要不写「本机 N 轮」。 */
function renderReviewRunSwitcher(host: HTMLElement, state: StateView, currentId: string): void {
  if (state.recentRuns.length <= 1) return;
  const open = unfinishedRuns(state.recentRuns);
  const othersOpen = open.filter((run) => run.id !== currentId);
  const section = el('section', { class: 'review-run-switcher', 'aria-label': '换一次填写' });
  const row = el('div', { class: 'review-run-switch-row' });
  const history = el('details', { class: 'review-run-history' });
  history.append(el('summary', { text: '换一次填写' }));
  const list = el('ul', { class: 'review-run-history-list' });
  for (const run of recentRunsNewestFirst(state.recentRuns)) {
    const todo = run.fields.filter(isOpenTodo).length;
    const current = run.id === currentId;
    const label = [
      current ? '正在查看' : '',
      reviewRunTitle(state, run),
      formatTimestamp(run.startedAt, state.settings.timezone),
      todo > 0 ? `待办 ${todo}` : (run.phase === 'planned' ? '仅扫描' : '已处理'),
      run.homeDismissed ? '已停止续办' : '',
    ].filter(Boolean).join(' · ');
    const item = el('li', {});
    if (current) {
      item.append(el('span', { class: 'review-run-current', text: label }));
    } else {
      const link = el('button', { type: 'button', class: 'link', text: label });
      on(link, 'click', () => {
        location.hash = todo > 0 ? `review/${run.id}?filter=todo` : `review/${run.id}`;
      });
      item.append(link);
    }
    list.append(item);
  }
  history.append(
    list,
    el('p', { class: 'hint', text: '填写明细不等于已投递。页面变了请回申请页重新扫描。' }),
  );
  row.append(history);
  if (othersOpen.length > 0) {
    const shortcuts = el('p', { class: 'hint review-run-open-hint' });
    shortcuts.append(document.createTextNode('另有未完成：'));
    for (const [index, run] of othersOpen.slice(0, 2).entries()) {
      if (index > 0) shortcuts.append(document.createTextNode(' · '));
      const todo = run.fields.filter(isOpenTodo).length;
      const link = el('button', {
        type: 'button',
        class: 'link',
        text: `${reviewRunTitle(state, run)}（${todo}）`,
      });
      on(link, 'click', () => { location.hash = `review/${run.id}?filter=todo`; });
      shortcuts.append(link);
    }
    if (othersOpen.length > 2) {
      shortcuts.append(document.createTextNode(' · 其余在「换一次填写」里'));
    }
    row.append(shortcuts);
  }
  section.append(row);
  host.append(section);
}

/** 正在看的不是侧栏默认那轮时，给回正事入口。 */
function renderReviewComfortBar(host: HTMLElement, state: StateView, currentId: string): void {
  const focus = defaultReviewRun(state.recentRuns);
  if (!focus || focus.id === currentId) return;
  const todo = focus.fields.filter(isOpenTodo).length;
  const title = reviewRunTitle(state, focus);
  const panel = el('section', { class: 'card review-run-comfort', id: 'review-run-comfort' }, [
    el('p', { text: '正在看的是较早的一次填写，不是当前最要紧的待办。' }),
  ]);
  const back = el('button', {
    type: 'button',
    class: 'primary',
    id: 'btn-review-back-focus',
    text: todo > 0 ? `回到当前待办（${title} · ${todo} 项）` : `回到最近一次填写（${title}）`,
  });
  on(back, 'click', () => {
    location.hash = todo > 0 ? `review/${focus.id}?filter=todo` : `review/${focus.id}`;
  });
  panel.append(back);
  host.append(panel);
}

let reviewPollGeneration = 0;

export async function renderReview(runId: string, state: StateView, reload: () => void): Promise<void> {
  const generation = ++reviewPollGeneration;
  const host = byId('view-review');
  clear(host);
  const routeParams = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const requestedFilter = routeParams.get('filter');

  let snapshot: RunSnapshot;
  try {
    snapshot = await send<RunSnapshot>('GET_RUN', { runId });
  } catch (error) {
    host.append(el('p', { class: 'empty', text: describeError(error) }));
    renderReviewComfortBar(host, state, runId);
    renderReviewRunSwitcher(host, state, runId);
    return;
  }

  if (isActiveRun(snapshot.report.phase, snapshot.report.finishedAt)) {
    const route = location.hash;
    const previous = JSON.stringify([snapshot.report.phase, snapshot.workflow?.stage, snapshot.report.fields]);
    const current = () => generation === reviewPollGeneration && location.hash === route && !host.hidden;
    const warning=el('div',{id:'review-progress-read-error',role:'status',hidden:true});
    const message=el('p',{class:'hint'});
    const refresh=el('button',{type:'button',text:'重新读取进度'});
    on(refresh,'click',()=>{if(current())reload();});warning.append(message,refresh);host.append(warning);
    pollRunProgress({current,read:()=>send<RunSnapshot>('GET_RUN',{runId}),
      changed:next=>JSON.stringify([next.report.phase,next.workflow?.stage,next.report.fields])!==previous,
      reload,notice:(failed,exhausted)=>{warning.hidden=!failed;refresh.hidden=!exhausted;
        message.textContent=exhausted?'暂时无法读取进度，已暂停自动刷新。任务状态尚未确认，请重新读取；这不会重新开始填写。':'暂时无法读取进度，正在重新连接；任务状态尚未确认。';},
    });
  }
  filter = defaultResultFilter(snapshot.report.fields, requestedFilter);

  const diagnosticButton = el('button', { type: 'button', class: 'ghost', id: 'btn-run-diagnostic', text: '查看匹配诊断 / 导出' });
  on(diagnosticButton, 'click', () => {
    let content = '';
    void actionDialog({
      title: '本轮匹配诊断',
      description: '来自本轮真实扫描与匹配，不含简历正文、网页字段值和密钥。页面标签可能含个人信息，请检查后导出。旧报告缺少证据时需重新扫描。',
      confirmLabel: '导出诊断 JSON',
      body: (body) => {
        const include = el('input', { type: 'checkbox', id: 'diagnostic-include-labels', checked: true });
        const preview = el('textarea', { id: 'diagnostic-preview', readonly: true, rows: 16, 'aria-label': '诊断预览' });
        const refresh = () => { content = JSON.stringify(buildRunDiagnostic(snapshot, chrome.runtime.getManifest().version, include.checked), null, 2); preview.value = content; };
        on(include, 'change', refresh); refresh();
        body.append(el('label', {}, [include, ' 包含页面标签和分区标题（排错时需要，可关闭）']), preview);
      },
      submit: async () => { downloadFile('ApplyGo-diagnostic.json', content); return true; },
    });
  });
  const tools=el('details',{class:'review-tools'},[el('summary',{text:'更多与诊断'}),diagnosticButton]);
  const report = snapshot.report;
  const total = report.fields.length;
  const parameters=new URLSearchParams(location.hash.split('?')[1]??'');
  const original=runProfile(state,report.profileVersionId);
  const current=runProfile(state,state.activeProfileVersionId ?? '');
  const switched=Boolean(current && current.profileVersionId!==report.profileVersionId);
  const missingContext = !original || Boolean(report.applicationId && !state.applications.some(app=>app.id===report.applicationId));
  const needsRescan=snapshot.needsRescan||parameters.has('needsRescan')||switched||missingContext;
  const counts=resultCounts(report.fields);
  const linkedApp=state.applications.find(app=>app.id===report.applicationId);
  const candidate=snapshot.jobCandidate;
  const activeSource = fillSourceSummary({
    activeName: current?.name ?? null,
    versionLabel: current ? `V${state.versionNumbers[current.profileVersionId] ?? '?'}` : null,
    linkedDraftCount: linkedDraftCountForProfile(state.editorDrafts, current?.profileId),
  });
  const fillSourceText = [activeSource.line, activeSource.draftNote].filter(Boolean).join(' ');
  // 先认路：公司／站点标题在换次入口之上。
  const context=el('section',{class:'review-context'},[
    el('div',{class:'panel-head'},[el('h3',{text:linkedApp?`${linkedApp.company} · ${linkedApp.role}`:candidate?.company&&candidate.role?`${candidate.company} · ${candidate.role}`:report.origin}),tools]),
    el('p',{class:'hint',text:`本轮履历：${original?.name ?? '已删除的历史履历'} · V${state.versionNumbers[report.profileVersionId] ?? '?'} · ${formatTimestamp(report.startedAt,state.settings.timezone)}`}),
    ...(fillSourceText ? [el('p',{class:'hint',id:'review-fill-source',text:fillSourceText})] : []),
    el('p',{class:'review-phase',id:'review-phase',text:!needsRescan && snapshot.workflow && isActiveRun(report.phase, report.finishedAt) ? workflowLabel(snapshot.workflow) : resultHeadline(report.phase,report.fields,needsRescan)}),
  ]);host.append(context);
  renderReviewComfortBar(host, state, runId);
  renderReviewRunSwitcher(host, state, runId);
  const coverage=el('section',{class:'coverage-notices',id:'review-coverage','aria-label':'本次扫描范围'});for(const message of coverageMessages(snapshot.coverageNotices))coverage.append(el('p',{class:'hint',text:message}));host.append(coverage);
  if(switched)host.append(el('p',{class:'warn',text:'默认填写履历已变化。本页仍显示原版本结果；继续填写前需重新扫描。'}));
  if(report.modelUsage)tools.append(el('p',{class:'hint',text:`本轮AI已知用量：输入 ${report.modelUsage.knownInputTokens}、输出 ${report.modelUsage.knownOutputTokens} token。金额以服务商账单为准。`}));
  if (snapshot.workflow) {
    const progress = el('section', { class: 'card', id: 'review-workflow', 'aria-live': 'polite' }, [
      el('h3', { text: workflowLabel(snapshot.workflow) }),
      el('p', { class: 'hint', text: '本次使用本地规则与适用的已验证对应关系；未开启自动模型分析。' }),
    ]);
    host.append(progress);
  }
  if ((report.phase==='planned'||report.phase==='completed') && snapshot.planned===0 && counts.verified===0 && counts.confirmed===0 && counts.skipped===0) {
    host.append(el('p',{class:'hint',id:'empty-fill-reason',text:emptyFillMessage(report.fields)}));
  }
  if (!needsRescan && isActiveRun(report.phase, report.finishedAt)) { const stop=el('button',{type:'button',class:'ghost',id:'btn-stop-review-run',text:'停止本轮填写'});on(stop,'click',()=>{stop.disabled=true;void send('CANCEL_RUN',{runId:report.id}).then(()=>{toast('已请求停止，请等待当前动作结束');reload();}).catch((error:unknown)=>toast(describeError(error),'error')).finally(()=>{stop.disabled=false;});});host.append(stop); }
  const latest=!missingContext && original && (!switched || current?.profileId===original.profileId)?state.profiles.filter((profile)=>profile.profileId===original.profileId).at(-1):null;
  if (needsRescan) {
    const panel = el('section', { class: 'card history-context', id: 'rescan-required' }, [
      el('h3', { text: '当前结果不能继续写入网页' }),
      el('p', { text: '本轮结果已失效或填写来源已变化。下方保留历史原因；请回原申请页重新扫描。重扫不会清空网页内容。' }),
    ]);
    if (latest) {
      const rescan = el('button', { type: 'button', class: 'primary', id: 'btn-rescan-review', text: '用已保存履历重新扫描', disabled: Boolean(state.unreadable) });
      on(rescan, 'click', () => {
        rescan.disabled = true;
        void send<{ runId: string }>('RESCAN_RUN', { runId: report.id, profileVersionId: parameters.get('profile') ?? latest.profileVersionId })
          .then((next) => { location.hash = `review/${next.runId}`; reload(); })
          .catch(() => { if(!panel.querySelector('#review-rescan-error'))panel.append(el('p',{id:'review-rescan-error',role:'status',text:'未能重新扫描。请回原招聘页打开简投重新扫描；已保存的履历仍会保留。'}));rescan.disabled = false; });
      });
      panel.append(rescan);
    }
    host.append(panel);
  }
  const primary = pickResultPrimaryCta({ phase: report.phase, planned: snapshot.planned, fields: report.fields, needsRescan });
  const openTodoCount = counts.todo;
  const confirmables = confirmableTodoFields(report.fields);
  if (!needsRescan && primary.action === 'fill_n') {
    const fillPanel = el('section', { class: 'card', id: 'fill-planned-cta' }, [
      el('p', { text: `发现 ${counts.total} 项：${counts.ready} 项可自动填写，${counts.attention} 项需要你处理。尚未向网页写入。` }),
      el('p', { class: 'hint', text: ATTEMPT_FILL_HINT }),
    ]);
    const fillBtn = el('button', { type: 'button', class: 'primary', id: 'btn-fill-from-review', text: `一键填写这 ${primary.n} 项`, disabled: Boolean(state.unreadable) });
    on(fillBtn, 'click', () => {
      fillBtn.disabled = true;
      void send<{ runId: string }>('FILL_FROM_RUN', { runId: report.id })
        .then((next) => { location.hash = `review/${next.runId}`; toast('已开始填写本页', 'success'); reload(); })
        .catch((error: unknown) => { toast(describeError(error), 'error'); fillBtn.disabled = false; });
    });
    fillPanel.append(fillBtn);
    host.append(fillPanel);
  } else if (!needsRescan && report.phase === 'planned' && snapshot.planned === 0) {
    host.append(el('p', { class: 'banner warn', text: '这是一次扫描：还没有向网页写入任何内容，且当前没有可自动填写项。' }));
  } else if (!needsRescan && report.phase === 'completed') {
    const donePanel = el('section', { class: 'card', id: 'fill-completed-cta' }, [
      el('p', { text: `已写入并验证 ${report.fields.filter(f=>f.outcome==='filled').length} 项，${report.fields.filter(f=>f.outcome==='unchanged').length} 项原内容相同。${counts.todo ? `还有 ${counts.todo} 项需处理。` : '本轮没有待处理项，请回网页核对完整性。'}${counts.confirmed ? ` ${counts.confirmed} 项由你确认。` : ''}${counts.skipped ? ` ${counts.skipped} 项本次略过。` : ''}` }),
      el('p', { class: 'hint', text: '简投不会代你提交申请；请在网页核对后自行提交。' }),
    ]);
    const setTodoFilter = () => {
      filter = 'todo';
      const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
      params.set('filter', 'todo');
      history.replaceState(null, '', `#review/${report.id}?${params.toString()}`);
      void renderReview(runId, state, reload).then(()=>document.querySelector('.field-list')?.scrollIntoView({block:'start'}));
    };
    if (primary.action === 'batch_confirm') {
      const profileForConfirm = runProfile(state, report.profileVersionId);
      donePanel.append(el('p', {
        class: 'field-value-line',
        id: 'batch-confirm-summary',
        text: batchConfirmSummaryLine(confirmables, profileForConfirm, snapshot.descriptors),
      }));
      const batchBtn = el('button', {
        type: 'button',
        class: 'primary',
        id: 'btn-batch-confirm',
        text: batchConfirmLabel(primary.n),
        disabled: Boolean(state.unreadable),
      });
      on(batchBtn, 'click', () => {
        if (!profileForConfirm || confirmables.length === 0) return;
        batchBtn.disabled = true;
        void actionDialog({
          title: batchConfirmLabel(confirmables.length),
          description: '将按下列内容逐项确认并写入网页。职业分类、网页冲突等不在此列。不代提交申请。',
          confirmLabel: '确认并填写以上各项',
          body: (body) => {
            const list = el('ul', { class: 'batch-confirm-list' });
            for (const field of confirmables) {
              const display = proposedFillDisplay({
                data: profileForConfirm.data,
                source: field.source,
                descriptor: snapshot.descriptors.find((item) => item.fieldId === field.fieldId),
              });
              list.append(el('li', {
                text: display ? `${field.label}：${display.text}` : `${field.label}：（履历无可用内容）`,
              }));
            }
            body.append(list);
          },
          submit: async () => {
            let verified = 0;
            let failed = 0;
            for (const field of confirmables) {
              try {
                const preview = await send<ConfirmationPreview>('PREVIEW_CONFIRMATION', {
                  runId: report.id,
                  fieldId: field.fieldId,
                  source: field.source,
                  overwriteExisting: false,
                });
                const result = await send<{ verified: boolean }>('EXECUTE_CONFIRMATION', {
                  previewId: preview.previewId,
                  approved: true,
                });
                if (result.verified) verified += 1;
                else failed += 1;
              } catch {
                failed += 1;
              }
            }
            toast(
              failed === 0
                ? `已确认并填写 ${verified} 项`
                : `已确认 ${verified} 项，另有 ${failed} 项未完成（请查看待办）`,
              failed === 0 ? 'success' : 'error',
            );
            return true;
          },
        }).then((done) => {
          if (done) reload();
          else batchBtn.disabled = false;
        }).catch((error: unknown) => {
          toast(describeError(error), 'error');
          batchBtn.disabled = false;
        });
      });
      donePanel.append(batchBtn);
      if (openTodoCount > confirmables.length) {
        const rest = el('button', {
          type: 'button',
          class: 'ghost',
          id: 'btn-process-pending',
          text: `另有 ${openTodoCount - confirmables.length} 项需手办`,
        });
        on(rest, 'click', setTodoFilter);
        donePanel.append(rest);
      }
    } else if (primary.action === 'process_pending') {
      const btn = el('button', { type: 'button', class: 'primary', id: 'btn-process-pending', text: processPendingLabel(openTodoCount) });
      on(btn, 'click', setTodoFilter);
      donePanel.append(btn);
    } else if (primary.action === 'specialize') {
      const btn=el('button',{type:'button',class:'primary',id:'btn-process-pending',text:`查看 ${counts.todo} 项需处理`});on(btn,'click',setTodoFilter);donePanel.append(btn);
    } else if (primary.action === 'done') {
      const btn = el('button', { type: 'button', class: 'primary', id: 'btn-open-done-result', text: '查看已处理项' });
      on(btn, 'click', () => {
        filter = 'done';
        const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
        params.set('filter', 'done');
        history.replaceState(null, '', `#review/${report.id}?${params.toString()}`);
        void renderReview(runId, state, reload);
      });
      donePanel.append(btn);
    }
    const refill = el('button', { type: 'button', class: 'link', id: 'btn-refill-from-review', text: REFILL_PAGE_LABEL, disabled: Boolean(state.unreadable) });
    on(refill, 'click', () => {
      refill.disabled = true;
      void send<{ runId: string }>('FILL_FROM_RUN', { runId: report.id })
        .then((next) => { location.hash = `review/${next.runId}`; toast('已开始再填写本页', 'success'); reload(); })
        .catch((error: unknown) => { toast(describeError(error), 'error'); refill.disabled = false; });
    });
    donePanel.append(el('p', { class: 'hint', text: REFILL_PAGE_HINT }), refill);
    host.append(donePanel);
  }


  const todoFields = report.fields.filter(f=>['ready','attention'].includes(resultState(f)));
  const doneFields = report.fields.filter(f=>!['ready','attention'].includes(resultState(f)));
  const filters = el('div', { class: 'filters' });
  const chipDefs: Array<{ key: ReviewFilter; label: string; count: number }> = [
    { key: 'todo', label: '需处理', count: todoFields.length },
    { key: 'done', label: '已处理', count: doneFields.length },
    { key: 'all', label: '全部', count: total },
  ];
  for (const chip of chipDefs) {
    if (report.phase === 'completed' && chip.key !== 'all' && chip.count === 0 && filter !== chip.key) continue;
    const button = el('button', {
      type: 'button',
      class: `chip${filter === chip.key ? ' chip-active' : ''}`,
      text: `${chip.label} ${chip.count}`,
    });
    on(button, 'click', () => {
      filter = chip.key;
      const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
      params.set('filter', chip.key);
      history.replaceState(null, '', `#review/${report.id}?${params.toString()}`);
      void renderReview(runId, state, reload);
    });
    filters.append(button);
  }
  host.append(filters);

  const appendApplicationCard = (placement: 'primary' | 'secondary') => {
    const candidate = snapshot.jobCandidate ?? { company: null, role: null, location: null, sourceUrl: `${report.origin}${report.routeKey}`, externalJobId: null };
    const linked = Boolean(report.applicationId && state.applications.some((record) => record.id === report.applicationId));
    const box = el('div', { class: `card${placement === 'primary' ? ' application-cta-primary' : ''}`, id: placement === 'primary' ? 'review-application-cta' : 'review-application-cta-secondary' }, [
      el('h3', { text: '记录这个岗位（请核对公司、岗位和链接）' }),
      el('p', { text: `${candidate.company ?? '未识别公司'} · ${candidate.role ?? '未识别岗位'}` }),
    ]);
    const create = el('button', {
      type: 'button',
      class: 'ghost',
      text: linked ? '查看／更新投递' : '记入投递／更新进度',
    });
    on(create, 'click', () => {
      if (linked) { location.hash = `applications?edit=${encodeURIComponent(report.applicationId!)}`; return; }
      const next = new URLSearchParams();
      next.set('profileVersionId', report.profileVersionId);
      if (candidate.company) next.set('company', candidate.company);
      if (candidate.role) next.set('role', candidate.role);
      if (candidate.location) next.set('location', candidate.location);
      if (candidate.sourceUrl) next.set('sourceUrl', candidate.sourceUrl);
      if (candidate.externalJobId) next.set('jobId', candidate.externalJobId);
      location.hash = `applications?${next.toString()}`;
    });
    box.append(el('p', { class: 'hint', text: '保存本地记录不会向网站提交申请。只有明确确认看到网站成功提示后，才会标记已投递。' }), create);
    host.append(el('details',{class:'application-secondary'},[el('summary',{text:linked?'查看关联投递':'可选：记录这个岗位'}),box]));
  };

  const debug=el('details',{},[el('summary',{text:'运行诊断说明'})]);for(const note of snapshot.notes)debug.append(el('p',{class:'hint',text:note}));if(snapshot.notes.length)tools.append(debug);

  const list = el('div', { class: 'field-list' });
  const controlsLocked = !runProfile(state, report.profileVersionId) || needsRescan
    || Boolean(report.applicationId && !state.applications.some((record) => record.id === report.applicationId));
  if (controlsLocked) {
    host.append(el('p', { class: 'warn', text: needsRescan
      ? '当前结果不能继续写入；下列原因只读，请重新扫描后再填写。'
      : '本轮关联的履历或投递记录已删除或在回收站；报告保留，不能凭此结果继续填写。' }));
  }

  const excess = new Set(snapshot.excessEmptyRecordInstanceIds);
  const recordPanels = controlsLocked ? [] : ambiguousRecordPanels(snapshot,state,reload);
  const grouped = new Set(recordPanels.map(panel=>panel.dataset['recordInstanceId']));
  const appendField = (field: FieldResult) => {
    const descriptor = snapshot.descriptors.find((item) => item.fieldId === field.fieldId);
    if (descriptor?.recordInstanceId && (excess.has(descriptor.recordInstanceId) || (resultState(field)==='attention' && field.reasonCode==='AMBIGUOUS_RECORD' && grouped.has(descriptor.recordInstanceId)))) return;
    list.append(fieldRow(field, snapshot, state, reload, { disabled: controlsLocked }));
  };

  if (filter === 'todo') {
    for (const panel of excessEmptyRecordPanels(snapshot, todoFields)) list.append(panel);
    if (todoFields.length === 0) {
      list.append(el('p', { class: 'empty', text: '本轮没有待处理项。请查看已处理项，并回招聘网页核对完整性。' }));
    } else {
      const readyFields = todoFields.filter((field) => resultState(field) === 'ready');
      if (readyFields.length) {
        list.append(el('h3', { class: 'todo-group-title', text: `可自动填写（${readyFields.length} 项）` }));
        for (const field of readyFields) appendField(field);
      }
      const attentionTodos = todoFields.filter((field) => resultState(field) !== 'ready');
      for (const group of TODO_GROUP_ORDER) {
        const inGroup = attentionTodos.filter((field) => todoGroupForField(field) === group);
        if (inGroup.length === 0 && !(group === 'profile' && recordPanels.length)) continue;
        list.append(el('h3', { class: 'todo-group-title', text: `${todoGroupLabels[group]}（${inGroup.length} 项）` }));
        if (group === 'profile') for (const panel of recordPanels) list.append(panel);
        for (const field of inGroup) appendField(field);
      }
    }
  } else if (filter === 'done') {
    if (doneFields.length === 0) list.append(el('p', { class: 'empty', text: '还没有已处理项。' }));
    else for (const category of ['verified','confirmed','skipped'] as const){const entries=doneFields.filter(f=>resultState(f)===category);if(entries.length)list.append(el('h3',{text:`${resultLabels[category]}（${entries.length} 项）`}));for(const field of entries)appendField(field);}
  } else {
    for (const panel of excessEmptyRecordPanels(snapshot, report.fields)) list.append(panel);
    for(const panel of recordPanels)list.append(panel);
    for (const field of report.fields) appendField(field);
  }

  host.append(list);
  await renderAiReview(host, snapshot, state, reload);

  appendApplicationCard('secondary');
}
