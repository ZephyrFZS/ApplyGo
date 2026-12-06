import { factSignature } from '../shared/field-catalog';
import { questionScopeIdentity } from '../shared/question-scope';
import type {ParsedResumeRecord, ResumeImportReview, ResumeSection} from '../shared/resume/structure';
import {
  analyzePendingRecord,
  applyPendingAdopt,
  describePendingAdoptPreview,
  listPendingTargets,
  PENDING_SECTION_OPTIONS,
  pendingRecordHeadline,
  pendingSectionLabel,
  reassignPendingRecordSection,
  undoPendingAdopt,
  type PendingAdoptResult,
  type PendingAdoptUndo,
  type PendingFieldKey,
} from '../shared/resume/pending-adopt';
import {
  appendUnresolvedToDescription,
  discardUnresolvedSegment,
  groupUnresolvedBlocks,
  promoteUnresolvedSegment,
  undoUnresolvedAppend,
  type UnresolvedAppendUndo,
} from '../shared/resume/pending-unresolved';
import {academicScore} from '../shared/resume/grades';
import { ReviewSelection } from '../shared/review-selection';
import { englishLanguageCandidates, highestEducationCandidates, factResolutionNotes, isDerivedFact, derivationVersionFor } from '../shared/fact-resolution';
import { describeFieldRef, readFieldValue } from '../shared/field-catalog';
import { normalizeResumeLongText, normalizeResumeParagraphs } from '../shared/resume/paragraphs';
import { actionDialog } from './dialog';
import { organizeResumeWithAi } from './ai-request';
import { extractResumeDocument, checkDocumentFile } from '../shared/resume/document';
import { STATUS_LABELS } from '../background/applications';
import { unfinishedRuns, dueApplications } from '../shared/workbench';
import { isOpenTodo } from '../shared/run-feedback';
import { chooseFillingProfile, renderProfileLibrary, removeProfile } from './profile-library';
import { isDraftConflict } from '../shared/draft-errors';
import { DraftAutosave, type DraftSnapshot } from './draft-autosave';
import { renderDocumentImport, cancelDocumentImport, type DocumentSource } from './document-import';
import { renderStandardPolicies } from './standard-policies';
import { importFactReview, derivedSources, individualFactChecks, sourceKey, factText } from './fact-review';
import { createProfileDraft, nonSensitiveAutoSources, resetImportedFacts, reviewableStandardSources } from '../shared/profile-draft';
import { hasSourceValue } from '../shared/applygo/authorization';
import { pendingNonsensitiveSources, pendingProfileSensitiveSources, profileCardStatus } from '../shared/fill-readiness';
import { renderCustomFields } from './custom-fields';
import { customFieldFromPageLabel, customFieldLabelExists } from '../shared/custom-field-templates';
import { compareProfileScalars } from '../shared/profile-diff';
import { profileDataSchema, fieldRefSchema, idSchema } from '../shared/schemas';
import {
  dateRangeStatus, rangeIsValid, isPresent, formatEndDate, formatPartialDate, formatTimestamp,
  toDateInputValue, toMonthInputValue, fromDateInputValue, fromMonthInputValue,
} from '../shared/dates';
import type { EndDate, PartialDate, ProfileData, ProfileFile, EditorDraft, FieldRef } from '../shared/types';
export type DateEditorPrecision = 'day' | 'month';
import {
  EMPLOYMENT_STATUS_VALUES, POLITICAL_STATUS_VALUES, MARITAL_STATUS_VALUES,
  ID_DOCUMENT_TYPE_VALUES, NATIONALITY_VALUES, ETHNICITY_VALUES,
  FAMILY_RELATION_VALUES, EMERGENCY_RELATION_VALUES, SCHOOL_CATEGORY_VALUES,
  LANGUAGE_PROFICIENCY_VALUES, LEAVE_REASON_VALUES, SCHOOLING_YEARS_VALUES,
  WORK_EXPERIENCE_VALUES, AVAILABILITY_VALUES, INDUSTRY_VALUES,
  SALARY_MONTHLY_PRESETS, SALARY_ANNUAL_PRESETS, DEVELOPMENT_LANGUAGE_PRESETS,
  YES_NO_OPTIONS, enumSelectOptions, numberSelectOptions, yearSelectOptions,
} from '../shared/profile-enums';
import {
  regionInput, presetOrCustomInput, tagListInput, preferredCitiesInput, selectInput,
  salaryPackageInput, annualSalaryWithSuggestInput,
} from './editor-inputs';
import { byId, clear, describeError, el, on, send, toast, getState, type StateView } from './common';

/** 履历编辑器：分区编辑、重复经历增删排序、保存前格式检查。 */

type Draft = ProfileData;

let draft: Draft | null = null;
let draftProfileId: string | null = null;
let draftName = '';
let draftDocumentSource: DocumentSource | null = null;
let draftReferenceText = '';
let draftImportWarnings: string[] = [];
let draftImportReview:ResumeImportReview|undefined;
/** 会话内暂时跳过的待补条（按 sourceBlockIds 指纹），刷新后仍在草稿里。 */
const deferredPendingKeys = new Set<string>();
/** 会话内暂时跳过的未归类段（按 segment id）。 */
const deferredUnresolvedKeys = new Set<string>();
type PendingAdoptUi =
  | { mode: 'list' }
  | {
      mode: 'flow';
      recordIndex: number;
      targetId: string;
      selected: Set<PendingFieldKey>;
      conflictChoices: Partial<Record<PendingFieldKey, string>>;
      replaceKeys: Set<PendingFieldKey>;
    }
  | {
      mode: 'success';
      result: PendingAdoptResult;
      undo: PendingAdoptUndo;
    }
  | {
      mode: 'unresolved-append';
      segmentId: string;
      section: ResumeSection;
      targetId: string;
    }
  | {
      mode: 'unresolved-success';
      kind: 'promote' | 'append';
      summary: string;
      appendUndo: UnresolvedAppendUndo | null;
    };
let pendingAdoptUi: PendingAdoptUi = { mode: 'list' };
let lastPendingAdoptUndo: PendingAdoptUndo | null = null;
let lastAppendUndo: {undo:UnresolvedAppendUndo;summary:string}|null = null;
let autosave: DraftAutosave | null = null;
let draftBaseVersionId: string | null = null;
let draftSourceVersionId: string | undefined;
let saving = false;
let detachedRecovery = false;
let draftActivate: boolean | null = null;
let draftFictional = false;
const importReferences = new Map<string, { text: string; warnings: string[] }>();
let switching = false;
let lastTaskFocusKey = '';
async function switchEditor(start: (fresh: StateView) => void | Promise<void>): Promise<void> {
  if (saving || switching) return;
  switching = true; const editorHost = document.getElementById('view-editor'); if (editorHost) editorHost.inert = true;
  const generation = draftGeneration;
  try {
    if (draft && (detachedRecovery || autosave?.conflicted)) throw new Error('请先处理本页草稿冲突，再切换；输入仍保留。');
    const value = snapshot(); if (value && autosave) {
      await autosave.flush(value);
      if (draftReferenceText) importReferences.set(autosave.id, { text: draftReferenceText, warnings: draftImportWarnings });
    }
    const fresh = await getState();
    if (generation !== draftGeneration || (autosave && fresh.sessionId !== autosave.sessionIdValue)) return;
    await start(fresh);
  } catch (error) { toast(`未切换：${describeError(error)}`, 'error'); throw error; }
  finally { switching = false; if (editorHost) editorHost.inert = false; }
}
function pendingKey(record: ParsedResumeRecord): string {
  return record.sourceBlockIds.join('|') || `${record.section}:${record.label}`;
}

function loadDraft(held: EditorDraft, state: StateView): void {
  clearProfileDraft(); draft = clone(held.data); resetImportedFacts(draft); draftName = held.name; draftProfileId = held.profileId; draftBaseVersionId = held.baseVersionId; draftSourceVersionId = held.sourceVersionId; draftDocumentSource = held.documentSource ?? null;draftImportReview=held.importReview?clone(held.importReview):undefined;
  deferredPendingKeys.clear(); deferredUnresolvedKeys.clear(); pendingAdoptUi = { mode: 'list' }; lastPendingAdoptUndo = null; lastAppendUndo = null;
  draftFictional = Boolean(held.fictional); autosave = makeAutosave(held, state);
  const reference = importReferences.get(held.id); draftReferenceText = reference?.text ?? ''; draftImportWarnings = reference?.warnings ?? [];
}

function snapshot(): DraftSnapshot | null { return draft ? { name: draftName, data: draft,...(draftImportReview?{importReview:draftImportReview}:{}), fictional: draftFictional, profileId: draftProfileId, baseVersionId: draftBaseVersionId, ...(draftSourceVersionId ? { sourceVersionId: draftSourceVersionId } : {}), ...(draftDocumentSource ? { documentSource: draftDocumentSource } : {}) } : null; }
function scheduleDraft(): void { const value = snapshot(); if (detachedRecovery) { const node = document.getElementById('draft-save-status'); if (node) node.textContent = '本页副本尚未保存；请创建独立履历，其他页面草稿将保留。'; return; }
  if (!saving && value) autosave?.schedule(value); }
async function discardDraft(): Promise<void> {
  const owner = autosave; const generation = draftGeneration;
  const detached = Boolean(autosave?.conflicted || detachedRecovery);
  const accepted = await actionDialog({
    title: detached ? '关闭本页副本？' : `删除草稿“${draftName || '未命名'}”？`,
    description: detached ? '另一页面的草稿保持不变，本页未保存内容将丢弃。' : '将删除这份未完成草稿及待补内容；已保存履历和网页内容不受影响。无法从履历回收站恢复。',
    danger: true, cancelLabel: '保留草稿', confirmLabel: detached ? '关闭本页副本' : '删除草稿',
    submit: async () => {
      if (owner !== autosave || generation !== draftGeneration) throw new Error('草稿已变化，请重新确认');
      if (detached) owner?.cancel(); else await owner?.discard();
      return true;
    },
  });
  if (!accepted || generation !== draftGeneration) return;
  clearProfileDraft(); location.hash = 'profiles'; window.dispatchEvent(new CustomEvent('applygo-reload'));
}

/** Do not hide the only editor copy when persisting it failed. */
export async function flushEditorBeforeLeave(): Promise<boolean> {
  if (!draft) return true;
  if (saving) return false;
  if (detachedRecovery || autosave?.conflicted) { toast('本页有未保存的冲突副本，请先保留或处理', 'error'); return false; }
  if (!autosave?.hasUnsavedChanges) return true;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([autosave.flush(snapshot()!),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new Error('草稿保存尚未确认，本页内容仍保留')),5000);})]);
    document.getElementById('draft-save-recovery')?.remove(); return true;
  } catch (error) {
    if (!document.getElementById('draft-save-recovery')) {
      const retry = el('button',{type:'button',text:'重试保存草稿'});
      const panel = el('section',{id:'draft-save-recovery',class:'card',role:'alert'},[el('p',{text:'还有修改未确认保存，请勿关闭本页。可以重试，或保留本页、在新页继续其他任务。'}),retry,el('a',{href:chrome.runtime.getURL('app.html#profiles'),target:'_blank',rel:'noopener',text:'在新页打开我的履历'})]);
      on(retry,'click',()=>{retry.disabled=true;void flushEditorBeforeLeave().finally(()=>{retry.disabled=false;});});
      (document.querySelector('#view-editor .editor-content')??document.getElementById('view-editor'))?.prepend(panel);
    }
    toast(describeError(error),'error'); return false;
  } finally { if(timeout)clearTimeout(timeout); }
}
export function cancelProfileDraftWrites(): void { autosave?.cancel(); }
window.addEventListener('applygo-lock', () => { cancelProfileDraftWrites(); importReferences.clear(); });
window.addEventListener('pagehide', () => importReferences.clear());
window.addEventListener('hashchange', () => { const value = snapshot(); if (value && !saving) void autosave?.flush(value).catch(() => undefined); });
window.addEventListener('pagehide', () => { const value = snapshot(); if (value && !saving) void autosave?.flush(value).catch(() => undefined); });
document.addEventListener('visibilitychange', () => { const value = snapshot(); if (document.hidden && value && !saving) void autosave?.flush(value).catch(() => undefined); });
window.addEventListener('beforeunload', (event) => { if (draft && (detachedRecovery || autosave?.conflicted || autosave?.hasUnsavedChanges)) { event.preventDefault(); event.returnValue = ''; } });
let draftGeneration = 0;
const pendingReview=new ReviewSelection();
const customReviewed = new Set<string>();
const derivedReviewed = new Set<string>();

export function clearProfileDraft(): void {
  draftGeneration++; lastTaskFocusKey = ''; saving = false; cancelDocumentImport();
  autosave?.cancel(); autosave = null; detachedRecovery = false; draftActivate = null; draftFictional = false; draftBaseVersionId = null; draftSourceVersionId = undefined;
  draftDocumentSource = null; draftReferenceText = ''; draftImportWarnings = [];draftImportReview=undefined;
  deferredPendingKeys.clear(); deferredUnresolvedKeys.clear(); pendingAdoptUi = { mode: 'list' }; lastPendingAdoptUndo = null; lastAppendUndo = null;
  document.querySelector('.resume-source-panel')?.remove();
  document.querySelector('.resume-import-summary')?.remove();
  document.getElementById('view-editor')?.replaceChildren();
  draft = null; draftProfileId = null; draftName = ''; pendingReview.clear(); customReviewed.clear(); derivedReviewed.clear();
}

function renderPendingImportCard(host: HTMLElement, state: StateView): void {
  const showOverlay = pendingAdoptUi.mode === 'success' || pendingAdoptUi.mode === 'unresolved-success' || pendingAdoptUi.mode === 'unresolved-append';
  if (!draft || !draftImportReview) return;
  if (!showOverlay && !lastPendingAdoptUndo && !lastAppendUndo && !(draftImportReview.records.length || draftImportReview.unresolvedBlocks.length)) return;
  const data = draft;
  const pending = el('section', { class: 'card', id: 'editor-pending-import' }, [
    el('h3', { text: '待补全的导入内容' }),
    el('p', { text: '识别时这些段落还不完整，但有一部分可以先写进草稿。写入后仍需你核对，才能用于填写。' }),
  ]);

  const rerender = () => renderEditorView(state);
  if(pendingAdoptUi.mode==='list' && lastAppendUndo) {
    const last=lastAppendUndo;const open=el('button',{type:'button',class:'ghost',text:'查看最近一次追加与撤销'});
    on(open,'click',()=>{pendingAdoptUi={mode:'unresolved-success',kind:'append',summary:last.summary,appendUndo:last.undo};rerender();});pending.append(open);
  }
  if (pendingAdoptUi.mode==='list' && lastPendingAdoptUndo) {
    const last = lastPendingAdoptUndo;
    const open = el('button',{type:'button',class:'ghost',text:'查看最近一次补入与撤销'});
    on(open,'click',()=>{pendingAdoptUi={mode:'success',undo:last,result:{writtenLabels:last.written?.map(item=>item.label)??[],skippedMessages:[],stillMissing:[],recordId:last.recordId,targetSummary:'最近一次处理的经历',undo:last,keepPending:true}};rerender();});
    pending.append(open,el('p',{class:'hint',text:'仅保留本次编辑内最近一次操作；正式保存或刷新后不再提供本次撤销。'}));
  }


  if (pendingAdoptUi.mode === 'unresolved-success') {
    const success = pendingAdoptUi;
    pending.append(el('p', { role: 'status', text: success.summary }));
    if (success.kind === 'promote') {
      pending.append(el('p', { class: 'hint', text: '已生成待补条，尚未写入草稿字段。可在下方列表继续「写入到…经历」。' }));
    } else {
      pending.append(el('p', { class: 'hint', text: '描述已追加。写入 ≠ 已核对；请仍对照原文。撤销会恢复追加前的描述并收回该段原文。' }));
    }
    const actions = el('div', { class: 'actions' });
    if (success.kind === 'append' && success.appendUndo) {
      const undo = el('button', { type: 'button', class: 'ghost', id: 'btn-unresolved-undo-append', text: '撤销本次追加' });
      on(undo, 'click', () => {
        if (!draft || !draftImportReview || !success.appendUndo) return;
        const restored = undoUnresolvedAppend({
          data: draft,
          blocks: draftImportReview.unresolvedBlocks,
          undo: success.appendUndo,
        });
        if (!restored.restored) {
          void actionDialog({ title: '这段描述已有后续修改', description: '当前描述已保留，未撤销或重新生成待补。', confirmLabel: '保留当前内容', body: host => host.append(el('pre', { text: success.appendUndo?.previousDescription ?? '追加前为空' })), submit: async () => true }); return;
        }
        lastAppendUndo=null;
        draft = restored.data;
        draftImportReview = { ...draftImportReview, unresolvedBlocks: restored.blocks };
        pendingAdoptUi = { mode: 'list' };
        scheduleDraft();
        toast('已撤销追加，原文段已收回');
        rerender();
      });
      actions.append(undo);
    }
    const back = el('button', { type: 'button', class: 'primary', text: '返回待补列表' });
    on(back, 'click', () => { pendingAdoptUi = { mode: 'list' }; rerender(); });
    actions.append(back);
    pending.append(actions);
    host.append(pending);
    return;
  }

  if (pendingAdoptUi.mode === 'unresolved-append') {
    const flow = pendingAdoptUi;
    const segments = groupUnresolvedBlocks(draftImportReview.unresolvedBlocks);
    const segment = segments.find((item) => item.id === flow.segmentId);
    if (!segment) {
      pendingAdoptUi = { mode: 'list' };
    } else {
      pending.append(el('p', { text: `追加原文到已有${pendingSectionLabel(flow.section)}` }));
      pending.append(el('pre', { text: segment.text }));
      const targets = listPendingTargets(data, flow.section).filter((item) => item.recordId);
      if (!targets.length) {
        pending.append(el('p', { class: 'hint', text: `当前没有已有${pendingSectionLabel(flow.section)}，请先新建或改用「归入」生成待补。` }));
      } else {
        const box = el('fieldset', {}, [el('legend', { text: '追加到哪一条' })]);
        for (const option of targets) {
          const label = el('label', {});
          const radio = el('input', { type: 'radio', name: 'unresolved-append-target', value: option.id });
          if (option.id === flow.targetId) radio.checked = true;
          on(radio, 'change', () => {
            if (!radio.checked) return;
            flow.targetId = option.id;
            rerender();
          });
          label.append(radio, document.createTextNode(` ${option.summary}`));
          box.append(label);
        }
        pending.append(box);
      }
      const actions = el('div', { class: 'actions' });
      actions.append(el('p', {
        class: 'hint',
        text: flow.targetId
          ? `将把这段原文追加到所选经历的描述末尾，不改标题与日期。`
          : '请先选择一条已有经历。',
      }));
      const submit = el('button', {
        type: 'button',
        class: 'primary',
        id: 'btn-unresolved-confirm-append',
        text: '确认追加到描述',
        disabled: !flow.targetId,
      });
      on(submit, 'click', () => {
        if (!draft || !draftImportReview || !flow.targetId) return;
        const applied = appendUnresolvedToDescription({
          data: draft,
          blocks: draftImportReview.unresolvedBlocks,
          segmentId: flow.segmentId,
          section: flow.section,
          targetId: flow.targetId,
        });
        if ('error' in applied) {
          toast(applied.error, 'error');
          return;
        }
        draft = applied.data;
        draftImportReview = { ...draftImportReview, unresolvedBlocks: applied.remainingBlocks };
        deferredUnresolvedKeys.delete(flow.segmentId);
        lastPendingAdoptUndo=null; lastAppendUndo={undo:applied.undo,summary:applied.summary};
        pendingAdoptUi = { mode: 'unresolved-success', kind: 'append', summary: applied.summary, appendUndo: applied.undo };
        scheduleDraft();
        toast(applied.summary);
        rerender();
      });
      const cancel = el('button', { type: 'button', class: 'ghost', text: '返回列表' });
      on(cancel, 'click', () => { pendingAdoptUi = { mode: 'list' }; rerender(); });
      actions.append(submit, cancel);
      pending.append(actions);
      host.append(pending);
      return;
    }
  }

  if (pendingAdoptUi.mode === 'success') {
    const success = pendingAdoptUi;
    pending.append(el('p', { role: 'status', text: `已写入 ${success.result.writtenLabels.length} 项到「${success.result.targetSummary}」` }));
    if (success.result.writtenLabels.length) pending.append(el('p', { class: 'hint', text: `已写入：${success.result.writtenLabels.join('、')}` }));
    for (const message of success.result.skippedMessages) pending.append(el('p', { class: 'hint', text: `未改动：${message}` }));
    if (success.result.stillMissing.length) pending.append(el('p', { class: 'hint', text: `仍缺：${success.result.stillMissing.join('；')}` }));
    else pending.append(el('p', { class: 'hint', text: '这条待补若已无残留字段，已从列表移除。' }));
    pending.append(el('p', { class: 'hint', text: '撤销只收回本次写入，后来修改的内容将保留。' }));
    const actions = el('div', { class: 'actions' });
    const review = el('button', { type: 'button', class: 'ghost', id: 'btn-pending-goto-review', text: '查看本次写入字段' });
    on(review, 'click', () => {
      pendingAdoptUi = { mode: 'list' };
      rerender();
      const source = {section:success.undo.section,recordId:success.undo.recordId,field:success.undo.written?.[0]?.key ?? 'description'};
      if(!focusEditorSource(source)) document.getElementById('editor-review-options')?.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
    const undo = el('button', { type: 'button', class: 'ghost', id: 'btn-pending-undo-adopt', text: '撤销本次写入' });
    on(undo, 'click', () => {
      if (!draft || !draftImportReview || !lastPendingAdoptUndo) return;
      const owner = draft; const operation = lastPendingAdoptUndo;
      const preview = undoPendingAdopt({ data: draft, records: draftImportReview.records, undo: operation });
      const applyUndo = () => {
        if (draft !== owner || !draftImportReview || lastPendingAdoptUndo !== operation) throw new Error('草稿已变化，请重新查看');
        const restored = undoPendingAdopt({ data: draft, records: draftImportReview.records, undo: operation });
        draft = restored.data; draftImportReview = { ...draftImportReview, records: restored.records };
        lastPendingAdoptUndo = null; pendingAdoptUi = { mode: 'list' }; scheduleDraft();
        toast(`已撤回${restored.revertedLabels.length}项；保留${restored.preservedLabels.length}项后续修改`); rerender();
        return true;
      };
      if (!preview.preservedLabels.length) { applyUndo(); return; }
      void actionDialog({ title: '查看可撤回内容',
        description: `可撤回：${preview.revertedLabels.join('、') || '无'}。将保留：${preview.preservedLabels.join('、')}。`,
        confirmLabel: preview.revertedLabels.length ? `撤回${preview.revertedLabels.length}项，保留${preview.preservedLabels.length}项修改` : '保留当前内容',
        submit: async () => preview.revertedLabels.length ? applyUndo() : true,
      });
    });
    const back = el('button', { type: 'button', class: 'primary', text: '继续处理待补' });
    on(back, 'click', () => { pendingAdoptUi = { mode: 'list' }; rerender(); });
    actions.append(back, review, undo);
    pending.append(actions);
    host.append(pending);
    return;
  }

  if (pendingAdoptUi.mode === 'flow') {
    const flow = pendingAdoptUi;
    const record = draftImportReview.records[flow.recordIndex];
    if (!record) {
      pendingAdoptUi = { mode: 'list' };
    } else {
      const analysis = analyzePendingRecord(record, data, flow.targetId === '__new__' ? null : flow.targetId);
      pending.append(el('p', { text: `写入到${analysis.sectionLabel} · ${analysis.title}` }));

      const reassignRow = el('div', { class: 'pending-reassign', id: 'pending-section-reassign' }, [
        el('p', { text: `当前按「${analysis.sectionLabel}」处理` }),
        el('p', { class: 'hint', text: '这不是该分区？改到：' }),
      ]);
      const reassignActions = el('div', { class: 'actions' });
      for (const option of PENDING_SECTION_OPTIONS) {
        if (option.section === record.section) continue;
        const button = el('button', {
          type: 'button',
          class: 'ghost',
          id: `btn-pending-reassign-${option.section}`,
          text: option.label,
        });
        on(button, 'click', () => {
          if (!draftImportReview) return;
          if (!confirm(`确定改为「${option.label}」？目标列表将切换，请重新选择要写入的条目。`)) return;
          const nextRecords = draftImportReview.records.slice();
          nextRecords[flow.recordIndex] = reassignPendingRecordSection(record, option.section);
          draftImportReview = { ...draftImportReview, records: nextRecords };
          const nextRecord = nextRecords[flow.recordIndex]!;
          const next = analyzePendingRecord(nextRecord, data, null);
          flow.targetId = '__new__';
          flow.selected = new Set(next.writable.filter((item) => item.defaultSelected).map((item) => item.key));
          flow.conflictChoices = {};
          flow.replaceKeys = new Set();
          scheduleDraft();
          toast(`已改为${pendingSectionLabel(option.section)}，请重新选择要写入的条目`);
          rerender();
        });
        reassignActions.append(button);
      }
      reassignRow.append(reassignActions);
      pending.append(reassignRow);

      const targets = listPendingTargets(data, record.section);
      const targetBox = el('fieldset', {}, [el('legend', { text: '步骤 1 · 写到哪一条' })]);
      for (const option of targets) {
        const label = el('label', {});
        const radio = el('input', { type: 'radio', name: 'pending-adopt-target', value: option.id });
        if (option.id === flow.targetId) radio.checked = true;
        on(radio, 'change', () => {
          if (!radio.checked) return;
          const next = analyzePendingRecord(record, data, option.id === '__new__' ? null : option.id);
          flow.targetId = option.id;
          flow.selected = new Set(next.writable.filter((item) => item.defaultSelected).map((item) => item.key));
          flow.replaceKeys = new Set();
          for (const conflict of next.conflicts) {
            if (flow.conflictChoices[conflict.key]) flow.selected.add(conflict.key);
          }
          rerender();
        });
        label.append(radio, document.createTextNode(` ${option.summary}`));
        targetBox.append(label);
      }
      pending.append(targetBox);

      const fieldBox = el('fieldset', {}, [el('legend', { text: '步骤 2 · 选要写入的字段' })]);
      if (!analysis.writable.length && !analysis.conflicts.length && !analysis.replaceable.length) {
        fieldBox.append(el('p', { class: 'hint', text: '当前目标下没有可写入字段。可换一条经历、改分区，或对照原文手工补充。' }));
      }
      for (const offer of analysis.writable) {
        const label = el('label', {});
        const check = el('input', { type: 'checkbox', value: offer.key });
        check.checked = flow.selected.has(offer.key);
        on(check, 'change', () => {
          if (check.checked) flow.selected.add(offer.key);
          else flow.selected.delete(offer.key);
          rerender();
        });
        label.append(check, document.createTextNode(` ${offer.label}：${offer.display}`));
        fieldBox.append(label);
      }

      for (const conflict of analysis.conflicts) {
        const block = el('div', { class: 'pending-conflict', id: `pending-conflict-${conflict.key}` });
        block.append(el('strong', { text: `${conflict.label} · 需你选定` }));
        block.append(el('p', { class: 'hint', text: '均来自本段导入原文，需你定一个。点选只改当前决定，不会立刻写进履历。' }));
        const radios = el('div', { class: 'pending-conflict-choices' });
        conflict.candidates.forEach((candidate, index) => {
          const label = el('label', {});
          const radio = el('input', {
            type: 'radio',
            name: `pending-conflict-${conflict.key}`,
            value: candidate,
          });
          radio.checked = flow.conflictChoices[conflict.key] === candidate;
          on(radio, 'change', () => {
            if (!radio.checked) return;
            flow.conflictChoices[conflict.key] = candidate;
            flow.selected.add(conflict.key);
            rerender();
          });
          label.append(radio, document.createTextNode(` ${conflict.displays[index] ?? candidate}`));
          radios.append(label);
        });
        block.append(radios);
        if (flow.conflictChoices[conflict.key]) {
          const skip = el('button', {
            type: 'button',
            class: 'ghost',
            text: `这次先不写入${conflict.label}（仍留在仍缺）`,
          });
          on(skip, 'click', () => {
            flow.selected.delete(conflict.key);
            rerender();
          });
          block.append(skip);
        }
        fieldBox.append(block);
      }

      for (const offer of analysis.replaceable) {
        const block = el('div', { class: 'pending-replace', id: `pending-replace-${offer.key}` });
        block.append(el('strong', { text: offer.label }));
        block.append(el('p', { class: 'hint', text: `草稿「${offer.existingDisplay}」 · 导入「${offer.display}」` }));
        const keep = el('label', {});
        const keepRadio = el('input', { type: 'radio', name: `pending-replace-${offer.key}`, value: 'keep' });
        keepRadio.checked = !flow.replaceKeys.has(offer.key);
        on(keepRadio, 'change', () => {
          if (!keepRadio.checked) return;
          flow.replaceKeys.delete(offer.key);
          flow.selected.delete(offer.key);
          rerender();
        });
        keep.append(keepRadio, document.createTextNode(' 保留草稿'));
        const replace = el('label', {});
        const replaceRadio = el('input', { type: 'radio', name: `pending-replace-${offer.key}`, value: 'replace' });
        replaceRadio.checked = flow.replaceKeys.has(offer.key);
        on(replaceRadio, 'change', () => {
          if (!replaceRadio.checked) return;
          flow.replaceKeys.add(offer.key);
          flow.selected.add(offer.key);
          rerender();
        });
        replace.append(replaceRadio, document.createTextNode(' 用导入替换'));
        block.append(keep, replace);
        fieldBox.append(block);
      }

      const remainingMissing = analysis.stillMissing.filter((text) => {
        if (analysis.conflicts.some((conflict) => text.includes(conflict.label) && flow.conflictChoices[conflict.key] && flow.selected.has(conflict.key))) {
          return false;
        }
        return true;
      });
      if (remainingMissing.length) fieldBox.append(el('p', { class: 'hint', text: `仍缺：${remainingMissing.join('；')}` }));
      pending.append(fieldBox);

      const previewInfo = describePendingAdoptPreview({
        analysis,
        selectedKeys: [...flow.selected],
        conflictChoices: flow.conflictChoices,
        replaceKeys: [...flow.replaceKeys],
      });
      const confirmBox = el('div', { class: 'actions' });
      confirmBox.append(el('p', {
        class: 'hint',
        id: 'pending-adopt-decision-lines',
        text: previewInfo.lines.length
          ? `${previewInfo.lines.join('。')}。写入「${targets.find((item) => item.id === flow.targetId)?.summary ?? analysis.title}」。不自动勾选核对。`
          : `尚未选择写入项。目标：「${targets.find((item) => item.id === flow.targetId)?.summary ?? analysis.title}」。`,
      }));
      const submit = el('button', {
        type: 'button',
        class: 'primary',
        id: 'btn-pending-confirm-adopt',
        text: previewInfo.buttonLabel,
        disabled: previewInfo.writeCount === 0,
      });
      on(submit, 'click', () => {
        if (!draft || !draftImportReview) return;
        const applied = applyPendingAdopt({
          data: draft,
          records: draftImportReview.records,
          recordIndex: flow.recordIndex,
          targetId: flow.targetId,
          selectedKeys: [...flow.selected],
          conflictChoices: flow.conflictChoices,
          replaceKeys: [...flow.replaceKeys],
        });
        if ('error' in applied) {
          toast(applied.error, 'error');
          return;
        }
        draft = applied.data;
        draftImportReview = { ...draftImportReview, records: applied.records };
        lastAppendUndo=null; lastPendingAdoptUndo = applied.result.undo;
        pendingAdoptUi = { mode: 'success', result: applied.result, undo: applied.result.undo };
        scheduleDraft();
        toast(`已写入 ${applied.result.writtenLabels.length} 项到草稿，请核对后再用于填写`);
        rerender();
      });
      const cancel = el('button', { type: 'button', class: 'ghost', text: '返回列表' });
      on(cancel, 'click', () => { pendingAdoptUi = { mode: 'list' }; rerender(); });
      confirmBox.append(submit, cancel);
      pending.append(confirmBox);
      host.append(pending);
      return;
    }
  }

  const activeRecords = draftImportReview.records
    .map((record, index) => ({ record, index }))
    .filter(({ record }) => !deferredPendingKeys.has(pendingKey(record)));
  const deferredRecords = draftImportReview.records
    .map((record, index) => ({ record, index }))
    .filter(({ record }) => deferredPendingKeys.has(pendingKey(record)));

  for (const { record, index } of activeRecords) {
    const analysis = analyzePendingRecord(record, data);
    const headline = pendingRecordHeadline(record, data);
    const row = el('div', { class: 'pending-adopt-row' });
    row.append(el('strong', { text: `${analysis.sectionLabel} · ${analysis.title}` }));
    if (headline.canWriteCount) row.append(el('p', { text: `可先写入 ${headline.canWriteCount} 项` }));
    row.append(el('p', { class: 'hint', text: headline.canWriteLine }));
    if (headline.missingLine) row.append(el('p', { class: 'hint', text: headline.missingLine }));
    row.append(el('details', {}, [
      el('summary', { text: '查看识别字段与原文' }),
      el('pre', { text: JSON.stringify(record.fields, null, 2) }),
      ...(record.conflicts && Object.keys(record.conflicts).length ? [el('pre', { text: JSON.stringify(record.conflicts, null, 2) })] : []),
      el('pre', { text: record.sourceText ?? '' }),
    ]));
    const actions = el('div', { class: 'actions' });
    const write = el('button', {
      type: 'button',
      class: 'primary',
      id: `btn-pending-adopt-${index}`,
      text: analysis.writeCta,
      disabled: !headline.canOpenFlow,
    });
    on(write, 'click', () => {
      const next = analyzePendingRecord(record, data, null);
      pendingAdoptUi = {
        mode: 'flow',
        recordIndex: index,
        targetId: '__new__',
        selected: new Set(next.writable.filter((item) => item.defaultSelected).map((item) => item.key)),
        conflictChoices: {},
        replaceKeys: new Set(),
      };
      rerender();
    });
    const defer = el('button', { type: 'button', class: 'ghost', text: '暂时跳过（保留这段）' });
    on(defer, 'click', () => {
      deferredPendingKeys.add(pendingKey(record));
      toast('已暂时跳过，片段仍保留在草稿中');
      rerender();
    });
    const remove = el('button', { type: 'button', class: 'ghost', text: '从列表移除（不写入）' });
    on(remove, 'click', () => {
      if (!confirm('确定从待补列表移除？不会把识别内容写入草稿，仅少一条提醒。')) return;
      draftImportReview!.records = draftImportReview!.records.filter((item) => item !== record);
      deferredPendingKeys.delete(pendingKey(record));
      scheduleDraft();
      toast('已从待补列表移除（未写入草稿）');
      rerender();
    });
    actions.append(write, defer, remove);
    row.append(actions);
    pending.append(row);
  }

  if (deferredRecords.length) {
    const deferred = el('details', {}, [el('summary', { text: `已暂时跳过（${deferredRecords.length}）· 仍保留` })]);
    for (const { record } of deferredRecords) {
      const restore = el('button', { type: 'button', class: 'ghost', text: `恢复「${analyzePendingRecord(record, data).title}」` });
      on(restore, 'click', () => { deferredPendingKeys.delete(pendingKey(record)); rerender(); });
      deferred.append(el('p', { text: analyzePendingRecord(record, data).title }), restore);
    }
    pending.append(deferred);
  }

  const unresolvedSegments = groupUnresolvedBlocks(draftImportReview.unresolvedBlocks);
  const activeUnresolved = unresolvedSegments.filter((segment) => !deferredUnresolvedKeys.has(segment.id));
  const deferredUnresolved = unresolvedSegments.filter((segment) => deferredUnresolvedKeys.has(segment.id));

  if (activeUnresolved.length || deferredUnresolved.length) {
    const other = el('div', { id: 'editor-unresolved-segments' }, [
      el('h4', { text: `还不能自动对应的原文（${activeUnresolved.length} 段）` }),
      el('p', { class: 'hint', text: '选定分区后会先变成待补条，不会立刻写成正式履历字段。' }),
    ]);

    for (const segment of activeUnresolved) {
      const row = el('div', { class: 'pending-unresolved-row', id: `unresolved-segment-${segment.id}` });
      row.append(el('strong', { text: segment.title }));
      if (segment.preview) row.append(el('p', { class: 'hint', text: segment.preview }));
      row.append(el('details', {}, [
        el('summary', { text: '查看本段原文' }),
        el('pre', { text: segment.text }),
      ]));

      const promoteBox = el('details', { id: `unresolved-promote-${segment.id}` }, [
        el('summary', { text: '归入…（生成待补，再写入）' }),
      ]);
      const promoteActions = el('div', { class: 'actions' });
      for (const option of PENDING_SECTION_OPTIONS) {
        const button = el('button', {
          type: 'button',
          class: 'ghost',
          id: `btn-unresolved-promote-${segment.id}-${option.section}`,
          text: option.label,
        });
        on(button, 'click', () => {
          if (!draftImportReview) return;
          if (!confirm(`确定归入「${option.label}」？将生成待补条，不会立刻写入草稿字段。`)) return;
          const promoted = promoteUnresolvedSegment({
            blocks: draftImportReview.unresolvedBlocks,
            segmentId: segment.id,
            section: option.section,
          });
          if ('error' in promoted) {
            toast(promoted.error, 'error');
            return;
          }
          draftImportReview = {
            ...draftImportReview,
            records: [...draftImportReview.records, promoted.record],
            unresolvedBlocks: promoted.remainingBlocks,
          };
          deferredUnresolvedKeys.delete(segment.id);
          pendingAdoptUi = {
            mode: 'unresolved-success',
            kind: 'promote',
            summary: promoted.summary,
            appendUndo: null,
          };
          scheduleDraft();
          toast(promoted.summary);
          rerender();
        });
        promoteActions.append(button);
      }
      promoteBox.append(promoteActions);
      row.append(promoteBox);

      const appendBox = el('details', {}, [el('summary', { text: '追加到已有描述…' })]);
      const appendActions = el('div', { class: 'actions' });
      for (const option of PENDING_SECTION_OPTIONS) {
        const button = el('button', {
          type: 'button',
          class: 'ghost',
          text: option.label,
        });
        on(button, 'click', () => {
          const targets = listPendingTargets(data, option.section).filter((item) => item.recordId);
          if (!targets.length) {
            toast(`当前没有已有${option.label}，请先新建或改用归入待补`, 'error');
            return;
          }
          pendingAdoptUi = {
            mode: 'unresolved-append',
            segmentId: segment.id,
            section: option.section,
            targetId: targets[0]!.id,
          };
          rerender();
        });
        appendActions.append(button);
      }
      appendBox.append(appendActions);
      row.append(appendBox);

      const actions = el('div', { class: 'actions' });
      const jump = el('button', { type: 'button', class: 'ghost', id: `btn-unresolved-scroll-${segment.id}`, text: '对照原文去补' });
      on(jump, 'click', () => {
        const section = Array.from(document.querySelectorAll<HTMLElement>('#view-editor .card')).find((card) =>
          /^(教育经历|工作经历|实习经历|项目经历)$/.test(card.querySelector('h3')?.textContent?.trim() ?? ''),
        );
        (section ?? document.getElementById('editor-review-options'))?.scrollIntoView({
          block: 'start',
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        });
      });
      const defer = el('button', { type: 'button', class: 'ghost', text: '这次跳过（保留）' });
      on(defer, 'click', () => {
        deferredUnresolvedKeys.add(segment.id);
        toast('已暂时跳过该段原文');
        rerender();
      });
      const discard = el('button', { type: 'button', class: 'ghost', text: '丢弃本段' });
      on(discard, 'click', () => {
        if (!draftImportReview) return;
        if (!confirm('丢弃本段后只少对照材料，不会改已有草稿字段。确定丢弃？')) return;
        const next = discardUnresolvedSegment(draftImportReview.unresolvedBlocks, segment.id);
        if ('error' in next) {
          toast(next.error, 'error');
          return;
        }
        draftImportReview = { ...draftImportReview, unresolvedBlocks: next };
        deferredUnresolvedKeys.delete(segment.id);
        scheduleDraft();
        toast('已丢弃该段未归类原文');
        rerender();
      });
      actions.append(jump, defer, discard);
      row.append(actions);
      other.append(row);
    }

    if (deferredUnresolved.length) {
      const deferred = el('details', {}, [el('summary', { text: `已跳过未归类（${deferredUnresolved.length}）· 仍保留` })]);
      for (const segment of deferredUnresolved) {
        const restore = el('button', { type: 'button', class: 'ghost', text: `恢复「${segment.title}」` });
        on(restore, 'click', () => { deferredUnresolvedKeys.delete(segment.id); rerender(); });
        deferred.append(el('p', { text: segment.title }), restore);
      }
      other.append(deferred);
    }

    if (draftImportReview.unresolvedBlocks.length) {
      const discardAll = el('button', { type: 'button', class: 'ghost', id: 'btn-unresolved-discard-all', text: '丢弃全部未归类原文' });
      on(discardAll, 'click', () => {
        if (!confirm('将丢弃全部未归类原文对照材料，不会改已有草稿字段。确定？')) return;
        draftImportReview!.unresolvedBlocks = [];
        deferredUnresolvedKeys.clear();
        scheduleDraft();
        toast('已丢弃全部未归类原文');
        rerender();
      });
      other.append(el('div', { class: 'actions' }, [discardAll]));
    }

    pending.append(other);
  }

  if (!activeRecords.length && !activeUnresolved.length && (deferredRecords.length || deferredUnresolved.length)) {
    pending.append(el('p', { class: 'hint', text: '当前可见待补/未归类已暂时跳过；可从上方恢复，或继续编辑其他分区。' }));
  }

  host.append(pending);
}

function makeAutosave(saved: EditorDraft | undefined, state: StateView): DraftAutosave {
  const instance = new DraftAutosave(saved, state.sessionId, (text) => {
    if (autosave !== instance) return;
    const node = document.getElementById('draft-save-status'); if (node) node.textContent = text;
  }, () => { if (autosave === instance) renderDraftConflict(); });
  return instance;
}
function renderDraftConflict(): void {
  const host = document.getElementById('view-editor');
  if (!host || !draft || !autosave?.conflicted) return;
  const discard = document.getElementById('btn-discard-draft'); if (discard) discard.textContent = '仅放弃本页';
  const save = document.getElementById('btn-save-profile') as HTMLButtonElement | null; if (save) save.disabled = true;
  if (document.getElementById('draft-conflict-panel')) return;
  const panel = el('section', { class: 'card history-context', id: 'draft-conflict-panel', role: 'alert' }, [
    el('h3', { text: '草稿已在其他页面变化' }),
    el('p', { text: '本页输入仍保留，未覆盖其他页面的资料。请选择如何继续；直接刷新可能丢失本页未保存修改。' }),
  ]);
  const recover = (action: 'copy' | 'load' | 'discard') => {
    const generation = draftGeneration; const owner = autosave;
    host.inert = true;
    void (async () => {
      if (action === 'discard') { owner?.cancel(); clearProfileDraft(); location.hash = 'profiles'; window.dispatchEvent(new CustomEvent('applygo-reload')); return; }
      const fresh = await getState();
      if (generation !== draftGeneration || !draft || owner !== autosave || fresh.sessionId !== owner?.sessionIdValue) return;
      if (action === 'load') {
        owner?.cancel(); clearProfileDraft();
        if (fresh.editorDrafts.find((item) => item.id === owner?.id)) { loadDraft(fresh.editorDrafts.find((item) => item.id === owner?.id)!, fresh); renderEditorView(fresh); }
        else { location.hash = 'profiles'; window.dispatchEvent(new CustomEvent('applygo-reload')); }
        return;
      }
      owner?.cancel();
      draft = clone(draft); resetImportedFacts(draft);
      draftProfileId = null; draftBaseVersionId = null; draftSourceVersionId = undefined; draftName += ' · 本页副本';
      // A newly allocated draft ID is only created following this explicit copy action.
      // A separate draft preserves the other windows' work without sharing their revisions.
      detachedRecovery = false; autosave = makeAutosave(undefined, fresh);
      renderEditorView(fresh);
    })().catch((error: unknown) => toast(describeError(error), 'error')).finally(() => { host.inert = false; });
  };
  for (const [action, label] of [['copy', '保留本页为新履历'], ['load', '放弃本页并加载已存草稿'], ['discard', '仅放弃本页']] as const) {
    const button = el('button', { type: 'button', class: action === 'copy' ? 'primary' : 'ghost', id: `draft-recover-${action}`, text: label });
    on(button, 'click', () => recover(action)); panel.append(button);
  }
  (host.querySelector('.editor-content') ?? host).prepend(panel);
  const show = el('button', { type: 'button', class: 'primary', id: 'btn-resolve-draft-conflict', text: '处理草稿冲突' });
  on(show, 'click', () => panel.scrollIntoView({ block: 'start', behavior: 'instant' }));
  host.querySelector('.editor-savebar')?.append(show);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

let currentRecordPath = '';
function labelled(text: string, control: HTMLElement, path?: string, compact = false): HTMLElement {
  if (path) control.dataset['path'] = path;
  const id = control.id || `f-${Math.random().toString(36).slice(2, 9)}`;
  control.setAttribute('id', id);
  if(control instanceof HTMLInputElement&&['checkbox','radio'].includes(control.type))return el('label',{class:'check-row',for:id},[control,el('span',{text})]);
  return el('div', { class: compact ? 'form-field compact' : 'form-field' }, [el('label', { for: id, text }), control]);
}

/** 短字段并排：等宽网格，对齐方式对齐 Form2Offer structured-grid。 */
function fieldRow(...fields: HTMLElement[]): HTMLElement {
  const cols = fields.length >= 4 ? 2 : Math.min(3, Math.max(1, fields.length));
  return el('div', { class: `form-row cols-${cols}` }, fields);
}

function compact(text: string, control: HTMLElement, path?: string): HTMLElement {
  return labelled(text, control, path, true);
}

function textInput(value: string | null, onChange: (next: string | null) => void, type = 'text'): HTMLInputElement {
  const input = el('input', { type, value: value ?? '' });
  on(input, 'input', () => onChange(input.value.trim() === '' ? null : input.value));
  return input;
}

function booleanSelect(value: boolean | null, update: (value: boolean | null) => void): HTMLSelectElement {
  return selectInput(value === null ? null : String(value), YES_NO_OPTIONS, (next) => {
    update(next === null ? null : next === 'true');
  });
}

/** 原生日期／年月控件。day 用 type=date，month 用 type=month；精度不足时控件留空并提示，不补造。 */
function dateControlRow(
  label: string,
  value: PartialDate | null,
  onChange: (next: PartialDate | null) => void,
  path?: string,
  precision: DateEditorPrecision = 'month',
): HTMLElement {
  const filled = precision === 'day'
    ? (value ? toDateInputValue(value) : null)
    : (value ? toMonthInputValue(value) : null);
  const input = el('input', {
    type: precision === 'day' ? 'date' : 'month',
    class: 'date-control',
    value: filled ?? '',
    'aria-label': label || (precision === 'day' ? '日期' : '年月'),
    ...(path ? { 'data-path': path } : {}),
  }) as HTMLInputElement;
  const hint = el('span', { class: 'hint' });
  const refreshHint = (current: PartialDate | null) => {
    if (!current) {
      hint.textContent = '未填写';
      return;
    }
    const text = formatPartialDate(current);
    if (precision === 'day' && !toDateInputValue(current)) {
      hint.textContent = `${text}（精度不足，请用日期控件补全日）`;
      return;
    }
    if (precision === 'month' && !toMonthInputValue(current)) {
      hint.textContent = `${text}（精度不足，请用年月控件补全月）`;
      return;
    }
    hint.textContent = text;
  };
  refreshHint(value);

  const emit = (next: PartialDate | null) => {
    onChange(next);
    refreshHint(next);
  };
  on(input, 'change', () => {
    if (!input.value) {
      emit(null);
      return;
    }
    emit(precision === 'day' ? fromDateInputValue(input.value) : fromMonthInputValue(input.value));
  });

  const clearBtn = el('button', { type: 'button', class: 'date-clear', text: '清空' });
  on(clearBtn, 'click', () => {
    input.value = '';
    emit(null);
  });

  return el('div', { class: 'date-row' }, [input, clearBtn, hint]);
}

function dateEditor(
  label: string,
  value: PartialDate | null,
  onChange: (next: PartialDate | null) => void,
  path?: string,
  precision: DateEditorPrecision = 'month',
): HTMLElement {
  return el('div', { class: 'form-field', role: 'group', 'aria-label': label || '日期', ...(path ? { 'data-path': path } : {}) }, [
    el('span', { class: 'field-label', text: label }),
    dateControlRow(label, value, onChange, path, precision),
  ]);
}

function endDateEditor(
  label: string,
  value: EndDate | null,
  onChange: (next: EndDate | null) => void,
  path?: string,
  precision: DateEditorPrecision = 'month',
): HTMLElement {
  const present = isPresent(value);
  const checkbox = el('input', { type: 'checkbox', ...(present ? { checked: true } : {}) });
  const dateHost = el('div', { class: 'end-date-host' });
  let current: EndDate | null = value;
  const status = el('span', { class: 'hint', text: formatEndDate(value) });

  const renderDate = () => {
    clear(dateHost);
    if (checkbox.checked) {
      dateHost.append(el('span', { class: 'hint', text: '至今' }));
      status.textContent = '至今';
      return;
    }
    const partial = isPresent(current) ? null : (current as PartialDate | null);
    dateHost.append(
      dateControlRow(label, partial, (next) => {
        current = next;
        onChange(next);
        status.textContent = formatEndDate(next);
      }, path, precision),
    );
    status.textContent = formatEndDate(partial);
  };

  on(checkbox, 'change', () => {
    current = checkbox.checked ? { present: true } : null;
    onChange(current);
    renderDate();
  });
  renderDate();

  return el('div', { class: 'form-field', role: 'group', 'aria-label': label || '日期', ...(path ? { 'data-path': path } : {}) }, [
    el('span', { class: 'field-label', text: label }),
    el('div', { class: 'end-date-row' }, [
      el('label', { class: 'inline' }, [checkbox, '至今']),
      dateHost,
      status,
    ]),
  ]);
}

interface RepeatedSpec {
  key: 'education' | 'workExperiences' | 'internships' | 'projects' | 'languages' | 'awards' | 'publications' | 'certificates' | 'familyMembers' | 'campusRoles';
  label: string;
  titleOf: (record: Record<string, unknown>) => string;
  blank: () => Record<string, unknown>;
  fields: (record: Record<string, unknown>, update: () => void) => HTMLElement[];
}

function repeatedSection(spec: RepeatedSpec, rerender: () => void): HTMLElement {
  const data = draft!;
  const store = data as unknown as Record<string, Array<Record<string, unknown>> | undefined>;
  const records = store[spec.key] ?? [];
  if (!store[spec.key]) store[spec.key] = records;
  const host = el('section', { class: 'card', 'data-path': spec.key });
  host.append(el('h3', { text: `${spec.label}（${records.length} 条）` }));

  records.forEach((record, index) => {
    const box = el('div', { class: 'record', 'data-path': `${spec.key}.${index}`, 'data-record-id': String(record['id']), tabindex: -1 });
    const titleEl = el('strong', { class: 'record-title', text: `${index + 1}. ${spec.titleOf(record) || '未命名'}` });
    const refreshTitle = () => {
      titleEl.textContent = `${index + 1}. ${spec.titleOf(record)?.trim() || '未命名'}`;
    };
    box.append(
      el('div', { class: 'record-head' }, [
        el('div', { class: 'record-title-row' }, [
          titleEl,
          (() => {
            const primary = el('input', {
              type: 'radio',
              name: `primary-${spec.key}`,
              ...(record['primary'] === true ? { checked: true } : {}),
            });
            on(primary, 'change', () => {
              if (!primary.checked) return;
              for (const item of records) item['primary'] = item === record;
            });
            return el('label', { class: 'inline' }, [primary, '默认记录']);
          })(),
        ]),
        el('div', { class: 'record-buttons' }, [
          moveButton('上移', index > 0, () => {
            const [item] = records.splice(index, 1);
            records.splice(index - 1, 0, item!);
            rerender(); document.querySelector<HTMLElement>(`[data-record-id="${CSS.escape(String(record['id']))}"]`)?.focus();
          }),
          moveButton('下移', index < records.length - 1, () => {
            const [item] = records.splice(index, 1);
            records.splice(index + 1, 0, item!);
            rerender(); document.querySelector<HTMLElement>(`[data-record-id="${CSS.escape(String(record['id']))}"]`)?.focus();
          }),
          moveButton('删除', true, () => {
            const policies = data.fieldAuthorizations.filter((policy) => policy.source.section === spec.key && policy.source.recordId === record['id']);
            const generation = draftGeneration;
            records.splice(index, 1);
            data.fieldAuthorizations = data.fieldAuthorizations.filter((policy) => policy.source.section !== spec.key || policy.source.recordId !== record['id']);
            rerender();
            const undo = el('button', { type: 'button', text: '撤销删除' });
            const notice = el('div', { class: 'toast', role: 'status' }, [`已删除${spec.label}「${spec.titleOf(record) || '未命名'}」`, undo]);
            on(undo, 'click', () => { if (generation !== draftGeneration || draft !== data) { notice.remove(); return; } if (record['primary'] === true && records.some((item) => item['primary'] === true)) record['primary'] = false; records.splice(Math.min(index, records.length), 0, record); data.fieldAuthorizations.push(...policies); notice.remove(); rerender(); });
            (document.getElementById('toast-host') ?? document.body).append(notice); setTimeout(() => notice.remove(), 10000);
          }),
        ]),
      ]),
    );
    currentRecordPath = `${spec.key}.${index}`;
    for (const field of spec.fields(record, rerender)) box.append(field);
    on(box, 'input', refreshTitle);
    on(box, 'change', refreshTitle);
    host.append(box);
  });

  const add = el('button', { type: 'button', class: 'ghost', text: `新增${spec.label}` });
  on(add, 'click', () => {
    const record = spec.blank();
    if (records.length === 0) record['primary'] = true;
    records.push(record);
    rerender(); document.querySelector<HTMLElement>(`[data-record-id="${CSS.escape(String(record['id']))}"] input:not([type=radio])`)?.focus();
  });
  host.append(add);
  return host;
}

function moveButton(text: string, enabled: boolean, handler: () => void): HTMLButtonElement {
  const button = el('button', { type: 'button', class: 'tiny', text, ...(enabled ? {} : { disabled: true }) });
  if (enabled) on(button, 'click', handler);
  return button;
}

function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function renderEditorImportTools(host:HTMLElement,state:StateView):void{
 const panel=el('section',{class:'card',id:'editor-import-tools'},[el('h3',{text:'简历原文与AI整理'}),el('p',{class:'hint',text:'随时可用AI整理原文。确认后另建独立草稿，当前手工修改先保存为草稿，不会被替换。'})]);
 const ai=el('button',{type:'button',class:'ghost',id:'btn-editor-ai',text:'用AI整理为独立草稿',disabled:!draftReferenceText});
 const format=el('button',{type:'button',class:'ghost',id:'btn-format-resume',text:'整理多余断行（本机）'});
 on(format,'click',()=>{if(!draft)return;const generation=draftGeneration,owner=draft,before=JSON.stringify(draft),formatted=normalizeResumeLongText(draft,{includeSkillFields:true});if(!formatted.changes.length){toast('未发现可明确合并的断行，内容保持不变。','info');return;}format.disabled=true;
  void actionDialog({title:'预览段落整理',description:`将整理${formatted.changes.length}处长文本（含经历描述、自我介绍与专业技能长文，如已识别）。只调整断行和必要空格，不改文字、数字及指标；原文参考保持原样，不调用AI。确认后修改当前草稿，正式履历需保存后才更新。`,confirmLabel:'采用段落整理',body:body=>{for(const change of formatted.changes){const old=el('textarea',{readonly:true,rows:5,'aria-label':`${change.label}整理前`});old.value=change.before;const next=el('textarea',{readonly:true,rows:5,'aria-label':`${change.label}整理后`});next.value=change.after;body.append(el('h3',{text:change.label}),el('p',{text:'整理前'}),old,el('p',{text:'整理后'}),next);}},submit:async()=>{if(generation!==draftGeneration||draft!==owner||JSON.stringify(draft)!==before)throw new Error('草稿已变化，请关闭预览后重新整理');draft=formatted.data;renderEditorView(state);return true;}}).catch(error=>toast(describeError(error),'error')).finally(()=>{if(generation===draftGeneration&&panel.isConnected)format.disabled=false;});
 });
 const status=el('p',{role:'status',id:'editor-import-status',text:draftReferenceText?'本次原文可用；AI发送前仍需单独确认。':'完整原文不长期保存；待补片段随草稿保留。可重新选择简历恢复完整原文。'});
 const file=el('input',{type:'file',id:'editor-resume-file',accept:'.pdf,.docx,.png,.jpg,.jpeg','aria-label':'选择简历恢复原文','data-fact-review':'setting'});
 on(file,'change',()=>{const document=file.files?.[0];if(!document)return;const generation=draftGeneration;const owner=draft;
  try{checkDocumentFile(document.name,document.size);}catch(error){status.textContent=describeError(error);return;}
  file.disabled=ai.disabled=true;status.textContent='正在本机恢复原文，当前履历内容保持不变…';
  const controller=new AbortController();const cancel=()=>controller.abort();const leave=()=>{if(!location.hash.startsWith('#editor'))cancel();};window.addEventListener('hashchange',leave);window.addEventListener('pagehide',cancel,{once:true});window.addEventListener('applygo-lock',cancel,{once:true});
  void extractResumeDocument(document,controller.signal).then(result=>{if(generation!==draftGeneration||draft!==owner||!panel.isConnected||!location.hash.startsWith('#editor'))return;draftReferenceText=result.text;draftDocumentSource={name:document.name.slice(0,200),format:result.format};draftImportWarnings=result.warnings;renderEditorView(state);}).catch(error=>{if(generation===draftGeneration&&panel.isConnected)status.textContent=`原文未恢复：${describeError(error)}`;}).finally(()=>{window.removeEventListener('applygo-lock',cancel);window.removeEventListener('pagehide',cancel);window.removeEventListener('hashchange',leave);if(generation===draftGeneration&&panel.isConnected){file.disabled=false;ai.disabled=!draftReferenceText;}});
 });
 on(ai,'click',()=>{const generation=draftGeneration,owner=draft,reference=draftReferenceText,source=draftDocumentSource,name=draftName,fictional=draftFictional,review=structuredClone(draftImportReview);ai.disabled=file.disabled=true;
  void (async()=>{const current=await getState();if(current.editorDrafts.length>=20)throw new Error('草稿已达20份，请先保存或放弃不需要的草稿。');const result=await organizeResumeWithAi(reference,owner??undefined);if(!result||generation!==draftGeneration||draft!==owner||!location.hash.startsWith('#editor'))return;
   await switchEditor(fresh=>{if(fresh.editorDrafts.length>=20)throw new Error('草稿已达上限，当前内容仍保留。');clearProfileDraft();draft=result.data;draftFictional=fictional;draftDocumentSource=source;draftReferenceText=reference;draftImportWarnings=result.warnings;draftImportReview=review;draftName=`${name} · AI整理`;location.hash=result.skillsPreserved?'editor?focus=custom-fields':'editor';renderEditorView(fresh);toast(result.skillsPreserved?'原草稿已保留，当前为AI整理的新草稿，请核对后保存。本地识别的专业技能已保留在自定义字段。':'原草稿已保留，当前为AI整理的新草稿，请核对后保存。','success');});
  })().catch(error=>{if(generation===draftGeneration&&panel.isConnected)status.textContent=`AI未完成：${describeError(error)}；当前内容保持不变。`;}).finally(()=>{if(generation===draftGeneration&&panel.isConnected){ai.disabled=!draftReferenceText;file.disabled=false;}});
 });
 panel.append(status,el('label',{'for':file.id,text:'需要重新选择文件？仅恢复原文，不覆盖填写内容'}),file,el('div',{class:'actions'},[ai,format,el('a',{href:chrome.runtime.getURL('app.html#settings'),target:'_blank',rel:'noopener',text:'在新页配置AI（草稿保留）'})]));host.append(panel);
}

function renderEditor(host: HTMLElement, state: StateView, rerender: () => void): void {
  const data = draft!;
  const origin = state.profiles.find((p) => p.profileVersionId === draftSourceVersionId || p.profileVersionId === draftBaseVersionId);
  draftFictional ||= Boolean(origin?.source.status === 'fictional' || origin?.source.type === 'demo' || state.editorDrafts.find((item) => item.id === autosave?.id)?.fictional);
  clear(host); host.inert = false;
  renderPendingImportCard(host, state);

  if (!autosave && !detachedRecovery) autosave = makeAutosave(undefined, state);
  if (autosave) { const query = location.hash.split('?')[1]; history.replaceState(null, '', `#editor/${autosave.id}${query ? `?${query}` : ''}`); }
  const discard = el('button', { type: 'button', id: 'btn-discard-draft', text: detachedRecovery || autosave?.conflicted ? '关闭本页副本' : '删除这份草稿' });
  on(discard, 'click', () => { void discardDraft().catch((error: unknown) => toast(describeError(error), 'error')); });
  host.append(el('p', { id: 'draft-save-status', role: 'status', text: '草稿将自动保存到本机；未完成的内容不会用于填写。' }), discard);
  const reviewShortcut=el('button',{type:'button',class:'ghost',id:'btn-jump-review',text:'跳到核对与保存'});on(reviewShortcut,'click',()=>document.getElementById('editor-review-options')?.scrollIntoView({block:'start',behavior:'instant'}));host.append(reviewShortcut);
  renderEditorImportTools(host,state);
  if (draftReferenceText) {
    const reference = el('textarea', { rows: 12, readonly: true, id: 'resume-source-reference', 'aria-label': '简历原文参考' }); reference.value = draftReferenceText;
    const discard = el('button', { type: 'button', id: 'btn-discard-resume', class: 'ghost', text: '删除本次导入草稿' });
    on(discard, 'click', () => { void discardDraft().catch((error: unknown) => toast(describeError(error), 'error')); });
    host.append(el('section', { class: 'card resume-import-summary', role: 'status' }, [
      el('h3', { text: data.education.length + (data.workExperiences?.length ?? 0) + data.internships.length + data.projects.length ? '简历内容已自动填入履历草稿' : '已提取文字，尚未识别到经历' }),
      el('p', { text: `当前草稿：教育 ${data.education.length} 条，工作 ${data.workExperiences?.length ?? 0} 条，实习 ${data.internships.length} 条，项目 ${data.projects.length} 条；证书 ${data.certificates?.length ?? 0} 条，获奖 ${data.awards?.length ?? 0} 条${data.customFields.length ? `；自定义字段（含专业技能） ${data.customFields.length} 项` : ''}。请对照原文检查遗漏。` }),
      el('p', { text: '草稿会自动保存到本机；核对后点击创建履历；未确认的内容不会自动填写。' }),
      ...(draftImportWarnings.length?[el('details',{},[el('summary',{text:`识别提示（${draftImportWarnings.length}项）`}),...draftImportWarnings.map(text=>el('p',{class:'hint',text}))])]:[]), discard,
    ]));
    host.append(el('details', { class: 'card resume-source-panel' }, [el('summary', { text: '查看提取原文，对照补全或校正资料' }), reference]));
  }
  if (draftDocumentSource && !draftReferenceText) host.append(el('p', { class: 'hint', role: 'status', text: '已恢复结构化草稿；完整原文仅在导入会话中保留；待补片段随草稿保存。可重新选择原文件对照。' }));
  if (detachedRecovery) host.append(el('section', { class: 'card history-context', role: 'status' }, [el('h3', { text: '正在保留本页副本' }), el('p', { text: '另一页面的草稿保持不变。本页副本尚未自动保存，请补齐字段后创建独立履历。' })]));
  if (draftProfileId) {
    const basedOnHistory = draftSourceVersionId && draftSourceVersionId !== draftBaseVersionId;
    const copy = el('button', { type: 'button', class: 'ghost', id: 'btn-copy-draft', text: '另存为独立档案' });
    on(copy, 'click', () => { void getState().then((fresh) => {
      draftProfileId = null; draftBaseVersionId = null; draftSourceVersionId = undefined; draftName += ' · 副本';
      renderEditorView(fresh);
    }).catch((error: unknown) => toast(describeError(error), 'error')); });
    host.append(el('div', { class: 'history-context' }, [el('p', { text: basedOnHistory ? '正在基于历史资料编辑。保存将创建新版本，现用版本与历史记录均保留。' : '保存将创建新版本；也可以另存为独立档案。' }), copy]));
  }
  let derivedFingerprint='';
  const refreshReview=()=>{
    const notes=host.querySelector('#fact-resolution-notes');if(notes){clear(notes);for(const text of factResolutionNotes(data))notes.append(el('p',{class:'hint',text}));}
    const valid=pendingReview.valid(data),keys=new Set(valid.map(sourceKey));customReviewed.clear();derivedReviewed.clear();
    const stored=reviewableStandardSources(data),storedKeys=new Set(stored.map(sourceKey));
    for(const ref of valid){if(ref.section==='customFields')customReviewed.add(ref.recordId!);else if(!storedKeys.has(sourceKey(ref)))derivedReviewed.add(sourceKey(ref));}
    const panel=host.querySelector<HTMLDetailsElement>('#derived-review-options'),rows=host.querySelector('#derived-review-checks');
    if(panel&&rows){const refs=derivedSources(data),fingerprint=JSON.stringify(refs.map(ref=>[sourceKey(ref),readFieldValue(data,ref)]));panel.hidden=refs.length===0;panel.querySelector('summary')!.textContent=`自动整理的补充信息（${refs.length}项，按需核对）`;if(fingerprint!==derivedFingerprint){clear(rows);rows.append(individualFactChecks(data,refs,derivedReviewed,'editor-derived-review',(ref,checked)=>pendingReview.set(data,[ref],checked)));derivedFingerprint=fingerprint;}}
    const standard=host.querySelector<HTMLInputElement>('#review-standard-facts'),count=stored.filter(ref=>keys.has(sourceKey(ref))).length;
    if(standard){standard.checked=stored.length>0&&count===stored.length;standard.indeterminate=count>0&&count<stored.length;}
    for(const check of host.querySelectorAll<HTMLInputElement>('.editor-derived-review'))check.checked=keys.has(check.dataset['sourceKey']??'');
    for(const check of host.querySelectorAll<HTMLInputElement>('[data-fact-review="custom"]'))check.checked=customReviewed.has(check.dataset['fieldId']??'');
    const saveSummary=host.querySelector('#save-next-step-summary');
    if(saveSummary){
      const base=state.profiles.find(profile=>profile.profileVersionId===draftBaseVersionId);
      const waiting=data.customFields.filter(field=>{
        if(!hasSourceValue(field.value)||field.fillPolicy==='manual')return false;
        if(field.scope?.kind==='unbound')return true;
        if(field.fillPolicy==='auto'&&!field.sensitive&&!field.decisionField)return false;
        const ref={section:'customFields' as const,recordId:field.id,field:'value'};
        return !keys.has(sourceKey(ref))&&!(field.confirmedAt&&base&&factSignature(base.data,ref)===factSignature(data,ref));
      });
      saveSummary.textContent=waiting.length ? `还有${waiting.length}道补充题需核对或关联申请：${waiting.slice(0,3).map(field=>field.label).join('、')}。保存不会立即填写网页。` : '保存后，下次扫描可使用这份履历。敏感、决策资料仍按设置在填写时确认；不会立即写入网页。';
    }
    const summary=host.querySelector('#review-selection-status');if(summary)summary.textContent=`本次已核对 ${count}/${stored.length} 项已填资料；修改项需重新核对，无关项保留。`;
  };
  refreshReview();
  host.oninput=event=>{if(event.target instanceof HTMLElement&&event.target.hasAttribute('data-fact-review'))return;refreshReview();queueMicrotask(scheduleDraft);};host.onchange=()=>{refreshReview();queueMicrotask(scheduleDraft);};

  const nameInput = el('input', { type: 'text', value: draftName });
  on(nameInput, 'input', () => {
    draftName = nameInput.value;
  });
  host.append(el('section', { class: 'card' }, [el('h3', { text: '履历名称' }), labelled('名称', nameInput, "name")]));

  const personal = el('section', { class: 'card' }, [el('h3', { text: '基础信息' })]);
  const gender = el('select');
  for (const [value, text] of [['', '未填写'], ['male', '男'], ['female', '女'], ['other', '其他/不愿透露']]) {
    gender.append(el('option', { value: value!, text: text! }));
  }
  gender.value = data.personal.gender ?? '';
  on(gender, 'change', () => {
    data.personal.gender = gender.value === '' ? null : gender.value as NonNullable<typeof data.personal.gender>;
  });
  personal.append(fieldRow(
    compact('姓名', textInput(data.personal.fullName, (v) => (data.personal.fullName = v ?? '')), 'personal.fullName'),
    compact('英文名', textInput(data.personal.englishName, (v) => (data.personal.englishName = v)), 'personal.englishName'),
    compact('性别', gender, 'personal.gender'),
  ));
  personal.append(fieldRow(
    compact('邮箱', textInput(data.personal.email, (v) => (data.personal.email = v)), 'personal.email'),
    compact('手机号', textInput(data.personal.phone, (v) => (data.personal.phone = v)), 'personal.phone'),
  ));
  personal.append(fieldRow(
    dateEditor('出生日期', data.personal.birthDate, (v) => (data.personal.birthDate = v), 'personal.birthDate', 'day'),
    compact('证件类型', selectInput(data.personal.idDocumentType ?? null, enumSelectOptions(ID_DOCUMENT_TYPE_VALUES), (v) => { data.personal.idDocumentType = v as typeof data.personal.idDocumentType; }), 'personal.idDocumentType'),
  ));
  personal.append(fieldRow(
    compact('当前身份', selectInput(data.personal.employmentStatus ?? null, enumSelectOptions(EMPLOYMENT_STATUS_VALUES), (v) => { data.personal.employmentStatus = v; }), 'personal.employmentStatus'),
    compact('是否应届', booleanSelect(data.personal.freshGraduate ?? null, (v) => { data.personal.freshGraduate = v; }), 'personal.freshGraduate'),
    compact('毕业年份', selectInput(
      data.personal.graduationYear == null ? null : String(data.personal.graduationYear),
      yearSelectOptions(1990, new Date().getFullYear() + 5),
      (v) => { data.personal.graduationYear = v === null ? null : Number(v); },
    ), 'personal.graduationYear'),
  ));
  personal.append(fieldRow(
    compact('工作年限', presetOrCustomInput(data.personal.workExperience ?? null, WORK_EXPERIENCE_VALUES, (v) => { data.personal.workExperience = v; }, 'personal.workExperience'), 'personal.workExperience'),
    compact('正式工作', selectInput(data.personal.noWorkExperience == null ? '' : String(data.personal.noWorkExperience), [['true', '没有'], ['false', '有']], (v) => { data.personal.noWorkExperience = v == null ? null : v === 'true'; }), 'personal.noWorkExperience'),
  ));
  personal.append(labelled('最近正式公司（可留空自动判断）', textInput(data.personal.recentCompany ?? null, (v) => { data.personal.recentCompany = v; }), 'personal.recentCompany'));
  const bindings=el('details',{id:'fact-source-bindings'},[el('summary',{text:'学历与英语信息来源（多条记录时）'}),el('p',{class:'hint',text:'默认记录只用于表单经历绑定。留空时只在能唯一判断时取值。'})]);
  const recordChoice=(field:'highestEducationRecordId'|'obtainedEducationRecordId'|'englishLanguageRecordId',label:string,records:Array<{id:string;label:string}>)=>{
   const select=el('select');select.append(el('option',{value:'',text:'自动判断（不唯一时留待选择）'}));for(const record of records)select.append(el('option',{value:record.id,text:record.label}));
   const selected=data.personal[field];if(selected&&!records.some(record=>record.id===selected))select.append(el('option',{value:selected,text:'原来源已删除或不再符合条件，请重新选择'}));select.value=selected??'';
   on(select,'change',()=>{data.personal[field]=select.value||null;});bindings.append(labelled(label,select,`personal.${field}`));
  };
  recordChoice('highestEducationRecordId','最高学历详情来源（含在读）',highestEducationCandidates(data).map(r=>({id:r.id,label:`${r.school} / ${{bachelor:'本科',master:'硕士',doctor:'博士',associate:'专科',other:'其他'}[r.degreeLevel]} / ${r.enrollmentStatus==='graduated'?'已毕业':r.enrollmentStatus==='enrolled'?'在读':'就读状态待补充'}`})));
  recordChoice('obtainedEducationRecordId','最高已取得学历详情来源',highestEducationCandidates(data,'obtained').map(r=>({id:r.id,label:`${r.school} / ${{bachelor:'本科',master:'硕士',doctor:'博士',associate:'专科',other:'其他'}[r.degreeLevel]}`})));
  recordChoice('englishLanguageRecordId','通用英语等级／成绩来源',englishLanguageCandidates(data).map(r=>({id:r.id,label:`${r.certificate??'考试类型待补充'} / ${r.score??'成绩待补充'}`})));
  personal.append(bindings);
  const notes=el('div',{id:'fact-resolution-notes',role:'status'});const updateNotes=()=>{clear(notes);for(const text of factResolutionNotes(data))notes.append(el('p',{class:'hint',text}));};updateNotes();personal.append(notes);on(personal,'input',updateNotes);on(personal,'change',updateNotes);

  personal.append(fieldRow(
    compact('现居城市', regionInput(data.personal.currentCity, (v) => (data.personal.currentCity = v), 'personal.currentCity'), 'personal.currentCity'),
    compact('籍贯', regionInput(data.personal.nativePlace ?? null, (v) => (data.personal.nativePlace = v), 'personal.nativePlace'), 'personal.nativePlace'),
  ));
  personal.append(fieldRow(
    compact('生源地', regionInput(data.personal.sourcePlace ?? null, (v) => (data.personal.sourcePlace = v), 'personal.sourcePlace'), 'personal.sourcePlace'),
    compact('户籍（敏感）', regionInput(data.personal.hukouPlace ?? null, (v) => (data.personal.hukouPlace = v), 'personal.hukouPlace'), 'personal.hukouPlace'),
  ));
  personal.append(labelled('详细住址（敏感，门牌街道）', textInput(data.personal.currentAddress ?? null, (v) => (data.personal.currentAddress = v)), 'personal.currentAddress'));
  personal.append(fieldRow(
    compact('国籍', selectInput(data.personal.nationality ?? null, enumSelectOptions(NATIONALITY_VALUES), (v) => { data.personal.nationality = v; }), 'personal.nationality'),
    compact('民族', selectInput(data.personal.ethnicity ?? null, enumSelectOptions(ETHNICITY_VALUES), (v) => { data.personal.ethnicity = v as typeof data.personal.ethnicity; }), 'personal.ethnicity'),
    compact('政治面貌', selectInput(data.personal.politicalStatus ?? null, enumSelectOptions(POLITICAL_STATUS_VALUES), (v) => { data.personal.politicalStatus = v as typeof data.personal.politicalStatus; }), 'personal.politicalStatus'),
    compact('婚姻状况', selectInput(data.personal.maritalStatus ?? null, enumSelectOptions(MARITAL_STATUS_VALUES), (v) => { data.personal.maritalStatus = v as typeof data.personal.maritalStatus; }), 'personal.maritalStatus'),
  ));
  personal.append(fieldRow(
    compact('微信号', textInput(data.personal.wechat ?? null, (v) => (data.personal.wechat = v)), 'personal.wechat'),
    compact('QQ', textInput(data.personal.qq ?? null, (v) => (data.personal.qq = v)), 'personal.qq'),
  ));
  personal.append(labelled('证件号码（敏感）', textInput(data.personal.identityNumber ?? null, (v) => (data.personal.identityNumber = v)), 'personal.identityNumber'));
  personal.append(fieldRow(
    compact('紧急联系人', textInput(data.personal.emergencyContactName ?? null, (v) => (data.personal.emergencyContactName = v)), 'personal.emergencyContactName'),
    compact('关系', selectInput(data.personal.emergencyContactRelation ?? null, enumSelectOptions(EMERGENCY_RELATION_VALUES), (v) => { data.personal.emergencyContactRelation = v; }), 'personal.emergencyContactRelation'),
    compact('紧急电话', textInput(data.personal.emergencyContactPhone ?? null, (v) => (data.personal.emergencyContactPhone = v)), 'personal.emergencyContactPhone'),
  ));
  personal.append(fieldRow(
    compact('个人主页', textInput(data.personal.homepage, (v) => (data.personal.homepage = v)), 'personal.homepage'),
    compact('GitHub', textInput(data.personal.github, (v) => (data.personal.github = v)), 'personal.github'),
  ));
  host.append(personal);

  const preferences = el('section', { class: 'card' }, [el('h3', { text: '求职意向' })]);
  preferences.append(
    labelled(
      '意向岗位（逗号分隔）',
      textInput(data.preferences.targetRoles.join('，'), (v) => {
        data.preferences.targetRoles = (v ?? '').split(/[，,]/).map((item) => item.trim()).filter(Boolean);
      }), "preferences.targetRoles",
    ),
  );
  preferences.append(labelled('意向城市', preferredCitiesInput(
    data.preferences.preferredCities,
    data.preferences.primaryPreferredCity ?? null,
    (cities, primary) => {
      data.preferences.preferredCities = cities;
      data.preferences.primaryPreferredCity = primary;
    },
    'preferences.preferredCities',
  ), "preferences.preferredCities"));
  preferences.append(fieldRow(
    compact('当前月薪（税前）', salaryPackageInput(
      data.preferences.currentSalary ?? null,
      data.preferences.currentSalaryMonths ?? null,
      SALARY_MONTHLY_PRESETS,
      (v) => { data.preferences.currentSalary = v; },
      (v) => { data.preferences.currentSalaryMonths = v; },
      'preferences.currentSalary',
    ), 'preferences.currentSalary'),
    compact('期望月薪（税前）', salaryPackageInput(
      data.preferences.expectedSalary ?? null,
      data.preferences.expectedSalaryMonths ?? null,
      SALARY_MONTHLY_PRESETS,
      (v) => { data.preferences.expectedSalary = v; },
      (v) => { data.preferences.expectedSalaryMonths = v; },
      'preferences.expectedSalary',
    ), 'preferences.expectedSalary'),
  ));
  preferences.append(compact('期望年收入', annualSalaryWithSuggestInput(
    data.preferences.expectedAnnualSalary ?? null,
    () => data.preferences.expectedSalary ?? null,
    () => data.preferences.expectedSalaryMonths ?? null,
    SALARY_ANNUAL_PRESETS,
    (v) => { data.preferences.expectedAnnualSalary = v; },
    'preferences.expectedAnnualSalary',
  ), 'preferences.expectedAnnualSalary'));
  preferences.append(fieldRow(
    compact('面试城市', regionInput(data.preferences.interviewCity ?? null, (v) => (data.preferences.interviewCity = v), 'preferences.interviewCity'), 'preferences.interviewCity'),
    compact('到岗时间', presetOrCustomInput(data.preferences.availabilityText, AVAILABILITY_VALUES, (v) => { data.preferences.availabilityText = v; }, 'preferences.availabilityText'), 'preferences.availabilityText'),
  ));
  preferences.append(fieldRow(
    compact('实习月数', selectInput(
      data.preferences.internshipMonths == null ? null : String(data.preferences.internshipMonths),
      numberSelectOptions([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], '个月'),
      (v) => { data.preferences.internshipMonths = v === null ? null : Number(v); },
    ), 'preferences.internshipMonths'),
    compact('每周天数', selectInput(
      data.preferences.daysPerWeek == null ? null : String(data.preferences.daysPerWeek),
      numberSelectOptions([1, 2, 3, 4, 5, 6, 7], '天'),
      (v) => { data.preferences.daysPerWeek = v === null ? null : Number(v); },
    ), 'preferences.daysPerWeek'),
  ));
  preferences.append(labelled('开发语言（添加顺序即优先级）', tagListInput(
    data.preferences.developmentLanguages ?? [],
    DEVELOPMENT_LANGUAGE_PRESETS,
    (v) => { data.preferences.developmentLanguages = v; },
    'preferences.developmentLanguages',
  ), 'preferences.developmentLanguages'));
  preferences.append(fieldRow(
    compact('接受异地', selectInput(
      data.preferences.acceptsRelocation === null ? null : String(data.preferences.acceptsRelocation),
      [['true', '接受'], ['false', '不接受']],
      (v) => { data.preferences.acceptsRelocation = v === null ? null : v === 'true'; },
    ), 'preferences.acceptsRelocation'),
    compact('接受调剂', booleanSelect(data.preferences.acceptsTransfer ?? null, (v) => { data.preferences.acceptsTransfer = v; }), 'preferences.acceptsTransfer'),
    compact('部门调配', booleanSelect(data.preferences.acceptsDepartmentTransfer ?? null, (v) => { data.preferences.acceptsDepartmentTransfer = v; }), 'preferences.acceptsDepartmentTransfer'),
  ));
  host.append(preferences);

  host.append(
    repeatedSection(
      {
        key: 'workExperiences',
        label: '工作经历',
        titleOf: (record) => String(record['company'] ?? '未命名'),
        blank: () => ({
          id: newId('work'), company: '', department: null, title: null, city: null, industry: null,
          startDate: null, endDate: null, description: null, achievements: null,
          refereeName: null, refereeTitle: null, refereeContact: null, leaveReason: null,
        }),
        fields: (record) => [
          fieldRow(
            compact('公司', textInput(record['company'] as string, (v) => (record['company'] = v ?? '')), `${currentRecordPath}.company`),
            compact('部门', textInput(record['department'] as string | null, (v) => (record['department'] = v)), `${currentRecordPath}.department`),
            compact('职位', textInput(record['title'] as string | null, (v) => (record['title'] = v)), `${currentRecordPath}.title`),
          ),
          fieldRow(
            compact('城市', regionInput(record['city'] as string | null, (v) => (record['city'] = v), `${currentRecordPath}.city`), `${currentRecordPath}.city`),
            compact('行业', presetOrCustomInput(record['industry'] as string | null, INDUSTRY_VALUES, (v) => { record['industry'] = v; }, `${currentRecordPath}.industry`), `${currentRecordPath}.industry`),
            compact('离职原因', selectInput(record['leaveReason'] as string | null, enumSelectOptions(LEAVE_REASON_VALUES), (v) => { record['leaveReason'] = v; }), `${currentRecordPath}.leaveReason`),
          ),
          fieldRow(
            dateEditor('开始时间', record['startDate'] as PartialDate | null, (v) => (record['startDate'] = v), `${currentRecordPath}.startDate`),
            endDateEditor('结束时间', record['endDate'] as EndDate | null, (v) => (record['endDate'] = v), `${currentRecordPath}.endDate`),
          ),
          labelled('工作职责', tidyableTextArea(record['description'] as string | null, (v) => (record['description'] = v), '工作职责', rerender), `${currentRecordPath}.description`),
          labelled('工作成果', tidyableTextArea(record['achievements'] as string | null, (v) => (record['achievements'] = v), '工作成果', rerender), `${currentRecordPath}.achievements`),
          fieldRow(
            compact('证明人', textInput(record['refereeName'] as string | null, (v) => (record['refereeName'] = v)), `${currentRecordPath}.refereeName`),
            compact('证明人职位', textInput(record['refereeTitle'] as string | null, (v) => (record['refereeTitle'] = v)), `${currentRecordPath}.refereeTitle`),
            compact('证明人电话', textInput(record['refereeContact'] as string | null, (v) => (record['refereeContact'] = v)), `${currentRecordPath}.refereeContact`),
          ),
        ],
      },
      rerender,
    ),
  );

  host.append(
    repeatedSection(
      {
        key: 'education',
        label: '教育经历',
        titleOf: (record) => String(record['school'] ?? '未命名'),
        blank: () => ({
          id: newId('edu'), school: '', department: null, degreeLevel: 'bachelor', academicDegree: null, enrollmentStatus: null,
          major: null, startDate: null, endDate: null, gpa: null, gpaScale: null, description: null,
          educationType: null, majorRanking: null, lab: null, researchDirection: null, advisor: null,
          advisorResearchDirection: null, studentNumber: null, city: null, schoolingYears: null,
          schoolCategory: null, majorCohortSize: null, overseasEducation: null, diplomaNumber: null,
        }),
        fields: (record) => {
          const grade=academicScore(record as unknown as import('../shared/types').EducationRecord);
          const updateGrade=(key:string,value:unknown)=>{record['scoreType']=record['scoreType']??grade.type;record['score']=record['score']??grade.value;record['scoreScale']=record['scoreScale']??grade.scale;record[key]=value;record['gpa']=null;record['gpaScale']=null;};
          return [
            fieldRow(
              compact('学校', textInput(record['school'] as string, (v) => (record['school'] = v ?? '')), `${currentRecordPath}.school`),
              compact('院系', textInput(record['department'] as string | null, (v) => (record['department'] = v)), `${currentRecordPath}.department`),
              compact('专业', textInput(record['major'] as string | null, (v) => (record['major'] = v)), `${currentRecordPath}.major`),
            ),
            fieldRow(
              compact('学历', selectInput(String(record['degreeLevel']), [['bachelor', '本科'], ['master', '硕士'], ['doctor', '博士'], ['associate', '大专'], ['other', '其他']], (v) => { record['degreeLevel'] = v ?? 'bachelor'; }), `${currentRecordPath}.degreeLevel`),
              compact('学位（明确后填写）', textInput(record['academicDegree'] as string | null, (v) => (record['academicDegree'] = v)), `${currentRecordPath}.academicDegree`),
              compact('就读状态', selectInput(record['enrollmentStatus'] as string | null, [['enrolled', '在读'], ['graduated', '已毕业']], (v) => { record['enrollmentStatus'] = v; }), `${currentRecordPath}.enrollmentStatus`),
              compact('学历类型', selectInput(record['educationType'] as string | null, [['fullTimeUnified','全日制统招'],['fullTime','全日制'],['partTime','非全日制'],['other','其他']], (value) => { record['educationType'] = value; }), `${currentRecordPath}.educationType`),
            ),
            fieldRow(
              compact('就读城市', regionInput(record['city'] as string | null, (v) => (record['city'] = v), `${currentRecordPath}.city`), `${currentRecordPath}.city`),
              compact('学制', selectInput(record['schoolingYears'] == null ? null : String(record['schoolingYears']), numberSelectOptions(SCHOOLING_YEARS_VALUES), (v) => { record['schoolingYears'] = v === null ? null : Number(v); }), `${currentRecordPath}.schoolingYears`),
              compact('学校类别', selectInput(record['schoolCategory'] as string | null, enumSelectOptions(SCHOOL_CATEGORY_VALUES), (v) => { record['schoolCategory'] = v; }), `${currentRecordPath}.schoolCategory`),
              compact('海外学历', booleanSelect(record['overseasEducation'] as boolean | null, (v) => { record['overseasEducation'] = v; }), `${currentRecordPath}.overseasEducation`),
            ),
            fieldRow(
              dateEditor('入学时间', record['startDate'] as PartialDate | null, (v) => (record['startDate'] = v), `${currentRecordPath}.startDate`),
              dateEditor('毕业时间', record['endDate'] as PartialDate | null, (v) => (record['endDate'] = v), `${currentRecordPath}.endDate`),
            ),
            fieldRow(
              compact('成绩类型', selectInput(grade.type, [['gpa', 'GPA'], ['wam', 'WAM'], ['average', '平均分'], ['other', '其他']], (v) => updateGrade('scoreType', v)), `${currentRecordPath}.scoreType`),
              compact('成绩', textInput(grade.value, (v) => updateGrade('score', v)), `${currentRecordPath}.score`),
              compact('满分', textInput(grade.scale, (v) => updateGrade('scoreScale', v)), `${currentRecordPath}.scoreScale`),
              compact('专业排名', textInput(record['majorRanking'] as string | null, (v) => (record['majorRanking'] = v)), `${currentRecordPath}.majorRanking`),
              compact('专业人数', textInput(record['majorCohortSize'] as string | null, (v) => (record['majorCohortSize'] = v)), `${currentRecordPath}.majorCohortSize`),
            ),
            fieldRow(
              compact('实验室', textInput(record['lab'] as string | null, (v) => (record['lab'] = v)), `${currentRecordPath}.lab`),
              compact('研究方向', textInput(record['researchDirection'] as string | null, (v) => (record['researchDirection'] = v)), `${currentRecordPath}.researchDirection`),
            ),
            fieldRow(
              compact('导师', textInput(record['advisor'] as string | null, (v) => (record['advisor'] = v)), `${currentRecordPath}.advisor`),
              compact('导师方向', textInput(record['advisorResearchDirection'] as string | null, (v) => (record['advisorResearchDirection'] = v)), `${currentRecordPath}.advisorResearchDirection`),
            ),
            fieldRow(
              compact('学号', textInput(record['studentNumber'] as string | null, (v) => (record['studentNumber'] = v)), `${currentRecordPath}.studentNumber`),
              compact('学历证书号', textInput(record['diplomaNumber'] as string | null, (v) => (record['diplomaNumber'] = v)), `${currentRecordPath}.diplomaNumber`),
            ),
            labelled('描述', tidyableTextArea(record['description'] as string | null, (v) => (record['description'] = v), '描述', rerender), `${currentRecordPath}.description`),
          ];
        },
      },
      rerender,
    ),
  );

  host.append(
    repeatedSection(
      {
        key: 'internships',
        label: '实习经历',
        titleOf: (record) => String(record['company'] ?? '未命名'),
        blank: () => ({
          id: newId('intern'), company: '', department: null, title: null, city: null, industry: null,
          startDate: null, endDate: null, description: null, achievements: null,
          refereeName: null, refereeTitle: null, refereeContact: null,
        }),
        fields: (record) => [
          fieldRow(
            compact('公司', textInput(record['company'] as string, (v) => (record['company'] = v ?? '')), `${currentRecordPath}.company`),
            compact('部门', textInput(record['department'] as string | null, (v) => (record['department'] = v)), `${currentRecordPath}.department`),
            compact('职位', textInput(record['title'] as string | null, (v) => (record['title'] = v)), `${currentRecordPath}.title`),
          ),
          fieldRow(
            compact('城市', regionInput(record['city'] as string | null, (v) => (record['city'] = v), `${currentRecordPath}.city`), `${currentRecordPath}.city`),
            compact('行业', presetOrCustomInput(record['industry'] as string | null, INDUSTRY_VALUES, (v) => { record['industry'] = v; }, `${currentRecordPath}.industry`), `${currentRecordPath}.industry`),
          ),
          fieldRow(
            dateEditor('开始时间', record['startDate'] as PartialDate | null, (v) => (record['startDate'] = v), `${currentRecordPath}.startDate`),
            endDateEditor('结束时间', record['endDate'] as EndDate | null, (v) => (record['endDate'] = v), `${currentRecordPath}.endDate`),
          ),
          labelled('描述', tidyableTextArea(record['description'] as string | null, (v) => (record['description'] = v), '描述', rerender), `${currentRecordPath}.description`),
          labelled('工作成果', tidyableTextArea(record['achievements'] as string | null, (v) => (record['achievements'] = v), '工作成果', rerender), `${currentRecordPath}.achievements`),
          fieldRow(
            compact('证明人', textInput(record['refereeName'] as string | null, (v) => (record['refereeName'] = v)), `${currentRecordPath}.refereeName`),
            compact('证明人职位', textInput(record['refereeTitle'] as string | null, (v) => (record['refereeTitle'] = v)), `${currentRecordPath}.refereeTitle`),
            compact('证明人电话', textInput(record['refereeContact'] as string | null, (v) => (record['refereeContact'] = v)), `${currentRecordPath}.refereeContact`),
          ),
        ],
      },
      rerender,
    ),
  );

  host.append(
    repeatedSection(
      {
        key: 'projects',
        label: '项目经历',
        titleOf: (record) => String(record['name'] ?? '未命名'),
        blank: () => ({ id: newId('project'), name: '', role: null, startDate: null, endDate: null, url: null, description: null }),
        fields: (record) => [
          fieldRow(
            compact('项目名称', textInput(record['name'] as string, (v) => (record['name'] = v ?? '')), `${currentRecordPath}.name`),
            compact('角色', textInput(record['role'] as string | null, (v) => (record['role'] = v)), `${currentRecordPath}.role`),
            compact('链接', textInput(record['url'] as string | null, (v) => (record['url'] = v)), `${currentRecordPath}.url`),
          ),
          fieldRow(
            dateEditor('开始时间', record['startDate'] as PartialDate | null, (v) => (record['startDate'] = v), `${currentRecordPath}.startDate`),
            endDateEditor('结束时间', record['endDate'] as EndDate | null, (v) => (record['endDate'] = v), `${currentRecordPath}.endDate`),
          ),
          labelled('描述', tidyableTextArea(record['description'] as string | null, (v) => (record['description'] = v), '描述', rerender), `${currentRecordPath}.description`),
        ],
      },
      rerender,
    ),
  );

  host.append(
    repeatedSection(
      {
        key: 'languages',
        label: '语言能力',
        titleOf: (record) => String(record['language'] ?? '未命名'),
        blank: () => ({ id: newId('lang'), language: '', certificate: null, score: null, examDate: null, proficiency: null, listeningSpeaking: null, readingWriting: null }),
        fields: (record) => [
          fieldRow(
            compact('语种', textInput(record['language'] as string, (v) => (record['language'] = v ?? '')), `${currentRecordPath}.language`),
            compact('证书', textInput(record['certificate'] as string | null, (v) => (record['certificate'] = v)), `${currentRecordPath}.certificate`),
            compact('分数', textInput(record['score'] as string | null, (v) => (record['score'] = v)), `${currentRecordPath}.score`),
          ),
          fieldRow(
            dateEditor('考试时间', record['examDate'] as PartialDate | null, (v) => (record['examDate'] = v), `${currentRecordPath}.examDate`),
            compact('掌握程度', selectInput(record['proficiency'] as string | null, enumSelectOptions(LANGUAGE_PROFICIENCY_VALUES), (v) => { record['proficiency'] = v; }), `${currentRecordPath}.proficiency`),
            compact('听说', selectInput(record['listeningSpeaking'] as string | null, enumSelectOptions(LANGUAGE_PROFICIENCY_VALUES), (v) => { record['listeningSpeaking'] = v; }), `${currentRecordPath}.listeningSpeaking`),
            compact('读写', selectInput(record['readingWriting'] as string | null, enumSelectOptions(LANGUAGE_PROFICIENCY_VALUES), (v) => { record['readingWriting'] = v; }), `${currentRecordPath}.readingWriting`),
          ),
        ],
      },
      rerender,
    ),
  );

  host.append(
    repeatedSection(
      {
        key: 'awards',
        label: '获奖经历',
        titleOf: (record) => String(record['name'] ?? '未命名'),
        blank: () => ({ id: newId('award'), name: '', date: null, issuer: null, description: null }),
        fields: (record) => [
          labelled('奖项名称', textInput(record['name'] as string, (v) => (record['name'] = v ?? '')), `${currentRecordPath}.name`),
          dateEditor('获奖时间', record['date'] as PartialDate | null, (v) => (record['date'] = v), `${currentRecordPath}.date`),
          labelled('颁发单位', textInput(record['issuer'] as string | null, (v) => (record['issuer'] = v)), `${currentRecordPath}.issuer`),
          labelled('说明', tidyableTextArea(record['description'] as string | null, (v) => (record['description'] = v), '说明', rerender), `${currentRecordPath}.description`),
        ],
      },
      rerender,
    ),
  );

  host.append(
    repeatedSection(
      {
        key: 'publications',
        label: '论文/专著',
        titleOf: (record) => String(record['name'] ?? '未命名'),
        blank: () => ({ id: newId('publication'), name: '', publishedAt: null, description: null }),
        fields: (record) => [
          labelled('名称', textInput(record['name'] as string, (v) => (record['name'] = v ?? '')), `${currentRecordPath}.name`),
          dateEditor('发布时间', record['publishedAt'] as PartialDate | null, (v) => (record['publishedAt'] = v), `${currentRecordPath}.publishedAt`),
          labelled('成果描述', tidyableTextArea(record['description'] as string | null, (v) => (record['description'] = v), '成果描述', rerender), `${currentRecordPath}.description`),
        ],
      },
      rerender,
    ),
  );

  host.append(
    repeatedSection(
      {
        key: 'certificates',
        label: '证书',
        titleOf: (record) => String(record['name'] ?? '未命名'),
        blank: () => ({ id: newId('certificate'), name: '', obtainedAt: null, description: null }),
        fields: (record) => [
          labelled('证书名称', textInput(record['name'] as string, (v) => (record['name'] = v ?? '')), `${currentRecordPath}.name`),
          dateEditor('获得时间', record['obtainedAt'] as PartialDate | null, (v) => (record['obtainedAt'] = v), `${currentRecordPath}.obtainedAt`),
          labelled('证书描述', tidyableTextArea(record['description'] as string | null, (v) => (record['description'] = v), '证书描述', rerender), `${currentRecordPath}.description`),
        ],
      },
      rerender,
    ),
  );

  if (!data.familyMembers) data.familyMembers = [];
  if (!data.campusRoles) data.campusRoles = [];

  host.append(
    repeatedSection(
      {
        key: 'familyMembers',
        label: '家庭成员',
        titleOf: (record) => String(record['name'] ?? '未命名'),
        blank: () => ({
          id: newId('family'), name: '', relation: null, birthDate: null, gender: null, phone: null,
          employer: null, occupation: null, title: null, politicalStatus: null, educationLevel: null,
          retired: null, financialIndustry: null, worksAtTargetEmployer: null,
        }),
        fields: (record) => [
          fieldRow(
            compact('姓名', textInput(record['name'] as string, (v) => (record['name'] = v ?? '')), `${currentRecordPath}.name`),
            compact('关系', selectInput(record['relation'] as string | null, enumSelectOptions(FAMILY_RELATION_VALUES), (v) => { record['relation'] = v; }), `${currentRecordPath}.relation`),
            compact('性别', selectInput(record['gender'] as string | null, [['male', '男'], ['female', '女'], ['other', '其他']], (v) => { record['gender'] = v; }), `${currentRecordPath}.gender`),
            compact('电话', textInput(record['phone'] as string | null, (v) => (record['phone'] = v)), `${currentRecordPath}.phone`),
          ),
          fieldRow(
            dateEditor('出生日期', record['birthDate'] as PartialDate | null, (v) => (record['birthDate'] = v), `${currentRecordPath}.birthDate`, 'day'),
            compact('学历', selectInput(record['educationLevel'] as string | null, [['bachelor', '本科'], ['master', '硕士'], ['doctor', '博士'], ['associate', '大专'], ['other', '其他']], (v) => { record['educationLevel'] = v; }), `${currentRecordPath}.educationLevel`),
            compact('政治面貌', selectInput(record['politicalStatus'] as string | null, enumSelectOptions(POLITICAL_STATUS_VALUES), (v) => { record['politicalStatus'] = v; }), `${currentRecordPath}.politicalStatus`),
          ),
          fieldRow(
            compact('工作单位', textInput(record['employer'] as string | null, (v) => (record['employer'] = v)), `${currentRecordPath}.employer`),
            compact('职业', textInput(record['occupation'] as string | null, (v) => (record['occupation'] = v)), `${currentRecordPath}.occupation`),
            compact('职位', textInput(record['title'] as string | null, (v) => (record['title'] = v)), `${currentRecordPath}.title`),
          ),
          fieldRow(
            compact('退休', booleanSelect(record['retired'] as boolean | null, (v) => { record['retired'] = v; }), `${currentRecordPath}.retired`),
            compact('金融从业', booleanSelect(record['financialIndustry'] as boolean | null, (v) => { record['financialIndustry'] = v; }), `${currentRecordPath}.financialIndustry`),
            compact('在应聘单位', booleanSelect(record['worksAtTargetEmployer'] as boolean | null, (v) => { record['worksAtTargetEmployer'] = v; }), `${currentRecordPath}.worksAtTargetEmployer`),
          ),
        ],
      },
      rerender,
    ),
  );

  host.append(
    repeatedSection(
      {
        key: 'campusRoles',
        label: '干部任职',
        titleOf: (record) => String(record['organization'] ?? '未命名'),
        blank: () => ({
          id: newId('campus'), organization: '', title: null, startDate: null, endDate: null, description: null,
        }),
        fields: (record) => [
          labelled('组织名称', textInput(record['organization'] as string, (v) => (record['organization'] = v ?? '')), `${currentRecordPath}.organization`),
          labelled('职位', textInput(record['title'] as string | null, (v) => (record['title'] = v)), `${currentRecordPath}.title`),
          dateEditor('开始时间', record['startDate'] as PartialDate | null, (v) => (record['startDate'] = v), `${currentRecordPath}.startDate`),
          endDateEditor('结束时间', record['endDate'] as EndDate | null, (v) => (record['endDate'] = v), `${currentRecordPath}.endDate`),
          labelled('工作内容', tidyableTextArea(record['description'] as string | null, (v) => (record['description'] = v), '工作内容', rerender), `${currentRecordPath}.description`),
        ],
      },
      rerender,
    ),
  );

  const intro = el('section', { class: 'card' }, [el('h3', { text: '自我介绍' })]);
  intro.append(labelled('内容', tidyableTextArea(data.selfIntroduction, (v) => (data.selfIntroduction = v), '自我介绍', rerender), 'selfIntroduction'));
  host.append(intro);

  host.append(el('details', { class: 'card advanced-fill-settings', 'data-policy-edit': 'standard', id: 'advanced-fill-settings' }, [el('summary', { text: '高级填写设置' }), renderStandardPolicies(data)]));
  const taskRun=state.recentRuns.find(item=>item.id===new URLSearchParams(location.hash.split('?')[1]??'').get('returnRun'));
  const taskKey=new URLSearchParams(location.hash.split('?')[1]??'').get('taskScopeKey');
  const applicationScope:import('../shared/types').QuestionScope|undefined=taskRun && taskKey && /^[a-f0-9]{64}$/.test(taskKey) ? {kind:'application',key:taskKey,label:taskRun.origin} : taskRun ? {kind:'run',key:taskRun.id,label:taskRun.origin} : undefined;
  host.append(renderCustomFields(data,rerender,dateEditor,customReviewed,(id,checked)=>pendingReview.set(data,[{section:'customFields',recordId:id,field:'value'}],checked),applicationScope));
  const reviewCard=el('section',{class:'card',id:'editor-review-options'},[el('h3',{text:'核对与保存'}),el('p',{class:'hint',text:'正式保存后，允许自动填写的非敏感已填资料会用于网页填写。敏感、决策与推导项仍需勾选核对；修改某项后需再次保存才会重新授信。核对不会取消敏感信息的单次确认。'})]);
  const reviewStandard=el('input',{type:'checkbox',id:'review-standard-facts','data-fact-review':'standard'});
  on(reviewStandard,'change',()=>{pendingReview.set(data,reviewableStandardSources(data),reviewStandard.checked);refreshReview();});
  if(data.fieldAuthorizations.some(policy=>policy.confirmedAt&&isDerivedFact(data,policy.source)&&policy.derivationVersion!==derivationVersionFor(policy.source)))reviewCard.append(el('p',{class:'hint',text:'推导规则已升级：旧版本核对过的推导项需要重新核对，普通原始资料的确认不受影响。'}));
  const selectNonSensitive=el('button',{type:'button',class:'ghost',id:'btn-select-nonsensitive-review',text:'勾选非敏感已填资料'});
  on(selectNonSensitive,'click',()=>{
    const sources=nonSensitiveAutoSources(data);
    pendingReview.set(data,sources,true);
    const reviewable=reviewableStandardSources(data);
    const selected=new Set(sources.map(sourceKey));
    reviewStandard.checked=reviewable.length>0&&reviewable.every((source)=>selected.has(sourceKey(source)));
    refreshReview();
    toast(sources.length?`已勾选 ${sources.length} 项非敏感资料，保存后可用于填写`:'当前没有可勾选的非敏感已填资料');
  });
  reviewCard.append(el('details',{},[el('summary',{text:'查看与批量核对资料'}),labelled('我已核对已填写的基础资料与经历',reviewStandard),el('p',{class:'hint',id:'review-selection-status'}),selectNonSensitive]));
  reviewCard.append(el('details',{id:'derived-review-options'},[el('summary',{text:'自动整理的补充信息'}),el('p',{class:'hint',text:'以下内容由已填写经历推导。不确定可以暂不勾选，不影响保存。'}),el('div',{id:'derived-review-checks'})]));
  host.append(reviewCard);
  const errors = el('div', { class: 'errors', id: 'editor-errors' });
  host.append(errors);

  draftActivate ??= !state.profiles.length || Boolean(draftProfileId && state.profiles.find((profile) => profile.profileVersionId === state.activeProfileVersionId)?.profileId === draftProfileId);
  const activate = el('input', { type: 'checkbox', id: 'save-profile-use', checked: draftActivate, 'data-fact-review': 'setting' });
  const editorParams = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const fromResult = editorParams.has('returnRun');
  const focusSave = editorParams.get('focus') === 'save';
  const actionLabel = () => fromResult ? '保存履历并重新扫描' : detachedRecovery ? '创建独立履历' : focusSave ? (draftActivate ? '保存并设为当前履历' : '保存履历') : !draftProfileId ? (draftActivate?'创建并设为当前履历':'创建履历') : draftActivate ? '保存并设为当前履历' : '保存新版本';
  const save = el('button', { type: 'button', class: 'primary', id: 'btn-save-profile', text: actionLabel() });
  const selectionHint = el('p', { class: 'hint', text: draftActivate ? '下次扫描使用这份履历；保存不会立即填写或提交网页。' : '保存后保留当前填写选择。' });
  on(activate, 'change', () => { draftActivate = activate.checked; save.textContent = actionLabel(); selectionHint.textContent = draftActivate ? '下次扫描使用这份履历；保存不会立即填写或提交网页。' : '保存后保留当前填写选择。'; });
  reviewCard.append(selectionHint,el('p',{id:'save-next-step-summary',class:'hint'}));
  on(save, 'click', () => void saveDraft(state, errors));
  const savebar = el('div', { class: 'editor-savebar' });
  const status = host.querySelector('#draft-save-status');
  const saveContext=el('div',{class:'savebar-context'},[labelled('设为当前填写履历',activate)]);
  if(status)saveContext.append(status);savebar.append(saveContext);
  savebar.append(save); host.append(savebar);
  const content = el('div', { class: 'editor-content' });
  while (host.firstChild) content.append(host.firstChild);
  const outline = el('aside', { class: 'editor-outline', 'aria-label': '履历分区导航' }, [el('p', { text: '履历内容' })]);
  Array.from(content.querySelectorAll<HTMLElement>(':scope > .card')).forEach((section, index) => {
    const title = section.querySelector('h3'); if (!title || section.classList.contains('resume-import-summary')) return;
    section.id ||= `editor-section-${index}`;
    const jump = el('button', { type: 'button', text: title.textContent ?? '分区' });
    on(jump, 'click', () => section.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }));
    outline.append(jump);
  });
  host.append(outline, content);
  if (state.unreadable) { for (const control of host.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement>('input,button,select,textarea')) control.disabled = true; }
  else scheduleDraft();
  refreshReview();
  if (autosave?.conflicted) renderDraftConflict();
}

function textArea(value: string | null, onChange: (next: string | null) => void): HTMLTextAreaElement {
  const area = el('textarea', { rows: 4 });
  area.value = value ?? '';
  on(area, 'input', () => onChange(area.value.trim() === '' ? null : area.value));
  return area;
}

/** Long text + optional per-field paragraph tidy (AG-009 leftover). */
function tidyableTextArea(
  value: string | null,
  onChange: (next: string | null) => void,
  tidyTitle: string,
  afterApply: () => void,
): HTMLElement {
  const area = textArea(value, onChange);
  const tidy = el('button', { type: 'button', class: 'tiny', text: '整理此段' });
  on(tidy, 'click', () => {
    const before = area.value;
    const after = normalizeResumeParagraphs(before);
    if (after === before) { toast('未发现可明确合并的断行，内容保持不变。', 'info'); return; }
    tidy.disabled = true;
    void actionDialog({
      title: '预览本段整理',
      description: `仅整理「${tidyTitle}」的断行与必要空格，不改文字、数字及指标；不调用 AI。确认后只改当前草稿，正式履历需保存后才更新。`,
      confirmLabel: '采用本段整理',
      body: (body) => {
        const old = el('textarea', { readonly: true, rows: 5, 'aria-label': '整理前' });
        old.value = before;
        const next = el('textarea', { readonly: true, rows: 5, 'aria-label': '整理后' });
        next.value = after;
        body.append(el('p', { text: '整理前' }), old, el('p', { text: '整理后' }), next);
      },
      submit: async () => {
        area.value = after;
        onChange(after.trim() === '' ? null : after);
        afterApply();
        return true;
      },
    }).catch((error) => toast(describeError(error), 'error')).finally(() => { tidy.disabled = false; });
  });
  return el('div', { class: 'long-text-with-tidy' }, [area, tidy]);
}

async function saveDraft(state: StateView, errorHost: HTMLElement): Promise<void> {
  clear(errorHost);
  for (const node of document.querySelectorAll('[aria-invalid]')) { node.removeAttribute('aria-invalid'); node.removeAttribute('aria-describedby'); }
  document.querySelectorAll('.field-error').forEach((node) => node.remove());
  if (!draft || saving) return;

  const problems: Array<{ path: string; message: string }> = [];
  const problem = (path: string, message: string) => { if (!problems.some((problem) => problem.path === path && problem.message === message)) problems.push({ path, message }); };
  if (!draftName.trim()) problem('name', '履历名称不能为空');
  if (!draft.personal.fullName.trim()) problem('personal.fullName', '姓名不能为空');
  for (const id of customReviewed) {
    const field = draft.customFields.find((item) => item.id === id);
    if (!field || !hasSourceValue(field.value)) problem(`customFields.${draft.customFields.findIndex((item) => item.id === id)}.value`, `自定义字段「${field?.label ?? ''}」没有答案，不能确认`);
  }
  for (const record of draft.education) {
    if (!rangeIsValid(record.startDate, record.endDate)) {
      problem(`education.${draft.education!.indexOf(record)}.endDate`, `教育经历「${record.school}」的毕业时间早于入学时间`);
    }
  }
  for (const record of draft.workExperiences ?? []) {
    if (!rangeIsValid(record.startDate, record.endDate)) problem(`workExperiences.${draft.workExperiences!.indexOf(record)}.endDate`, `工作经历「${record.company}」的结束时间早于开始时间`);
  }
  for (const record of draft.internships) {
    if (!rangeIsValid(record.startDate, record.endDate)) problem(`internships.${draft.internships!.indexOf(record)}.endDate`, `实习经历「${record.company}」的结束时间早于开始时间`);
  }
  for (const record of draft.projects) {
    if (!rangeIsValid(record.startDate, record.endDate)) problem(`projects.${draft.projects!.indexOf(record)}.endDate`, `项目「${record.name}」的结束时间早于开始时间`);
  }

  for(const [section,label]of [['education','教育'],['workExperiences','工作'],['internships','实习'],['projects','项目']]as const)for(const record of draft[section]??[])if(dateRangeStatus(record.startDate,record.endDate)==='uncertain')errorHost.append(el('p',{class:'hint',text:`${label}经历起止日期精度不同，无法确定先后；已保留原精度，可继续保存或补充日期。`}));
  const parsed = profileDataSchema.safeParse(draft);
  if (!parsed.success) {
    for (const issue of parsed.error.issues.slice(0,30)) { const message = /[\u4e00-\u9fff]/.test(issue.message) ? issue.message : issue.code === 'too_small' ? '内容不能为空，或数值／日期低于允许范围' : issue.code === 'too_big' ? '内容过长，或数值／日期超过允许范围' : issue.code === 'invalid_value' ? '请选择有效选项' : '请检查此项的格式与内容'; problem(issue.path.join('.'), message); }
  }

  if (problems.length > 0) {
    errorHost.setAttribute('role', 'alert');
    errorHost.append(el('p', { text: `请检查 ${problems.length} 处问题，点击可定位：` }));
    for (const issue of problems) if (issue.path.startsWith('fieldAuthorizations.')) {
      const policy = draft.fieldAuthorizations[Number(issue.path.split('.')[1])];
      const advanced = document.getElementById('advanced-fill-settings') as HTMLDetailsElement | null; if (advanced) advanced.open = true;
      const group = Array.from(document.querySelectorAll<HTMLDetailsElement>('.standard-policy-group')).find((group) => group.dataset['section'] === policy?.source.section);
      if (group) { group.open = true; group.dispatchEvent(new Event('toggle')); }
    }
    let first: HTMLElement | undefined;
    for (const [index, problem] of problems.entries()) {
      const candidates = Array.from(document.querySelectorAll<HTMLElement>('#view-editor [data-path]')).filter((node) => problem.path === node.dataset['path'] || problem.path.startsWith(`${node.dataset['path']}.`)).sort((a,b) => b.dataset['path']!.length - a.dataset['path']!.length);
      const target = candidates[0]; const control = target?.matches('input,select,textarea') ? target : target?.querySelector<HTMLElement>('input,select,textarea');
      const error = el('p', { class: 'error field-error', id: `field-error-${index}`, text: problem.message });
      if (target) target.closest('.form-field, .record, .card')?.append(error);
      if (control) { control.setAttribute('aria-invalid','true'); control.setAttribute('aria-describedby', error.id); }
      const focus = () => { if (!target) return; for (let parent = target.parentElement; parent; parent = parent.parentElement) if (parent instanceof HTMLDetailsElement) parent.open = true; target.scrollIntoView({ block: 'center', behavior: 'instant' }); (control ?? target).focus(); };
      const link = el('button', { type: 'button', class: 'link error', text: problem.message }); on(link, 'click', focus); errorHost.append(link);
      if (!first && control) { first = control; focus(); }
    }
    toast('保存前检查未通过，已保留原版本', 'error');
    return;
  }

  const generation = draftGeneration;
  const data = clone(draft);
  const sources=pendingReview.valid(data);
  saving = true;
  byId('view-editor').inert = true;
  try {
    const value = snapshot(); if (value) await autosave?.flush(value);
    const current = detachedRecovery ? await getState() : state;
    if (generation !== draftGeneration) return;
    const result = await send<{ profileVersionId: string }>(draftProfileId ? 'SAVE_PROFILE' : 'CREATE_PROFILE', {
      ...(draftProfileId ? { profileId: draftProfileId } : { ...(draftDocumentSource ? { documentSource: draftDocumentSource } : {}), ...(draftSourceVersionId ? { sourceVersionId: draftSourceVersionId } : {}) }), name: draftName.trim(), data, reviewedSources: sources, activate: Boolean(draftActivate), ...(autosave ? { draftId: autosave.id, draftRevision: autosave.revision! } : {}), ...(draftBaseVersionId ? { baseVersionId: draftBaseVersionId } : {}), expectedRevision: current.revision,
    });
    if (generation !== draftGeneration) return;
    if (generation !== draftGeneration) return;
    const returnRun = new URLSearchParams(location.hash.split('?')[1] ?? '').get('returnRun');
    const createdCopy = !draftProfileId && Boolean(draftSourceVersionId);
    const wasActivated = Boolean(draftActivate);
    const createdId = result.profileVersionId;
    clearProfileDraft();
    if (returnRun && idSchema.safeParse(returnRun).success) {
      try { const next = await send<{ runId: string; planned?: number }>('RESCAN_RUN', { runId: returnRun, profileVersionId: result.profileVersionId }); location.hash = `review/${next.runId}`; toast(typeof next.planned === 'number' && next.planned > 0 ? `已保存，已重新扫描；可点「填写这 ${next.planned} 项」写入网页。` : '已保存，已重新扫描；请查看结果后填写。', 'success'); }
      catch (error) { location.hash = `review/${returnRun}?needsRescan=1&profile=${encodeURIComponent(result.profileVersionId)}`; toast('履历已保存，但未能重新扫描。请检查原招聘页后重试，已保存的资料不会丢失。', 'error'); }
      window.dispatchEvent(new CustomEvent('applygo-reload')); return;
    }
    if (createdCopy && !wasActivated) {
      toast('已创建副本', 'success', {
        label: '用于填写',
        ttlMs: 10000,
        onClick: () => {
          void getState().then((fresh) => send('SET_ACTIVE_PROFILE', { profileVersionId: createdId, expectedRevision: fresh.revision }))
            .then(() => toast('已切换。请在申请页重新填写本页。', 'success'))
            .catch((error: unknown) => toast(describeError(error), 'error'))
            .finally(() => window.dispatchEvent(new CustomEvent('applygo-reload')));
        },
      });
    } else {
      const latestRun = (await getState()).recentRuns.at(-1);
      toast(
        sources.length
          ? '已保存。请回到申请页，打开扩展弹窗继续填写；勾选的事实已确认'
          : '已保存。请回到申请页，打开扩展弹窗继续填写',
        'success',
        latestRun
          ? {
              label: '打开填写结果',
              ttlMs: 10000,
              onClick: () => { location.hash = `review/${latestRun.id}`; },
            }
          : undefined,
      );
    }
    location.hash = 'profiles';
    window.dispatchEvent(new CustomEvent('applygo-reload'));
  } catch (error) {
    if (generation !== draftGeneration) return;
    if (isDraftConflict(error)) autosave?.handleConflict(error);
    toast(describeError(error), 'error');
  } finally {
    if (generation === draftGeneration) { saving = false; byId('view-editor').inert = false; }
  }
}

async function confirmActiveNonsensitiveFacts(profile: ProfileFile, sources: FieldRef[], reload: () => void): Promise<void> {
  if (!sources.length) return;
  const result = await actionDialog({
    title: sources.length === 1 ? '确认这项非敏感资料？' : `确认这 ${sources.length} 项非敏感资料？`,
    description: '仅确认下列已填非敏感项，并生成新版本用于填写。敏感／决策项不会在此一并确认。',
    confirmLabel: '确认并用于填写',
    body: (host) => {
      const list = el('ul', { class: 'confirm-summary-list', id: 'nonsensitive-confirm-list' });
      for (const ref of sources) {
        list.append(el('li', { text: `${describeFieldRef(profile.data, ref)}：${factText(profile.data, ref)}` }));
      }
      host.append(list, el('p', { class: 'hint', text: '请逐项核对后再确认；确认不等于网站已提交申请。' }));
    },
    submit: async () => {
      const fresh = await getState();
      return send<{ profileVersionId: string }>('CONFIRM_PROFILE_FACTS', {
        profileVersionId: profile.profileVersionId,
        sources,
        expectedRevision: fresh.revision,
      });
    },
  });
  if (result !== null) {
    toast('已确认非敏感资料，可用于填写。请回到申请页打开扩展弹窗继续。', 'success');
    reload();
  }
}

function renderActiveProfileCard(
  state: StateView,
  active: ProfileFile,
  occupied: boolean,
  openProfileEditor: (profile: ProfileFile, copy: boolean, focusSave?: boolean) => void,
  reload: () => void,
): HTMLElement {
  const nonsensitive = pendingNonsensitiveSources(active.data);
  const sensitive = pendingProfileSensitiveSources(active.data);
  const card = el('article', { class: 'record profile-record record-active profile-main-card', id: 'active-profile-card', 'data-profile-id': active.profileId });
  const heading = el('div', { class: 'profile-title' }, [
    el('strong', { text: active.name }),
    el('span', { class: 'badge badge-filled', text: '当前用于填写' }),
  ]);
  card.append(
    heading,
    el('p', { class: 'muted', text: `V${state.versionNumbers[active.profileVersionId] ?? '?'} · 更新于 ${formatTimestamp(active.createdAt, state.settings.timezone)}` }),
    el('p', { class: 'hint', text: profileCardStatus(active.data) }),
  );
  if (sensitive.length) {
    card.append(el('p', { class: 'warn', text: sensitive.length === 1 ? '另有 1 项敏感／决策资料需在编辑器处理；确认非敏感后仍可先填一部分。' : `另有 ${sensitive.length} 项敏感／决策资料需在编辑器处理；确认非敏感后仍可先填一部分。` }));
  }
  const buttons = el('div', { class: 'record-buttons' });
  const edit = el('button', { type: 'button', text: '编辑', disabled: occupied });
  on(edit, 'click', () => openProfileEditor(active, false));
  buttons.append(edit);
  if (nonsensitive.length && sensitive.length) {
    const openSensitive = el('button', { type: 'button', class: 'primary', text: '打开编辑器处理敏感项', disabled: occupied });
    on(openSensitive, 'click', () => openProfileEditor(active, false, true));
    const confirmNs = el('button', { type: 'button', class: 'ghost', text: nonsensitive.length === 1 ? '先确认 1 项非敏感' : `先确认这 ${nonsensitive.length} 项非敏感`, disabled: occupied });
    on(confirmNs, 'click', () => { void confirmActiveNonsensitiveFacts(active, nonsensitive, reload).catch((error: unknown) => toast(describeError(error), 'error')); });
    buttons.append(openSensitive, confirmNs);
  } else if (nonsensitive.length) {
    const confirmNs = el('button', { type: 'button', class: 'primary', text: nonsensitive.length === 1 ? '确认非敏感并用于填写' : `确认 ${nonsensitive.length} 项非敏感并用于填写`, disabled: occupied });
    on(confirmNs, 'click', () => { void confirmActiveNonsensitiveFacts(active, nonsensitive, reload).catch((error: unknown) => toast(describeError(error), 'error')); });
    buttons.append(confirmNs);
  } else if (sensitive.length) {
    const openSensitive = el('button', { type: 'button', class: 'primary', text: '打开编辑器处理敏感项', disabled: occupied });
    on(openSensitive, 'click', () => openProfileEditor(active, false, true));
    buttons.append(openSensitive);
  }
  const copy = el('button', { type: 'button', text: '复制为新履历', disabled: occupied });
  on(copy, 'click', () => openProfileEditor(active, true)); buttons.append(copy);
  if (state.profiles.some(p => p.profileId !== active.profileId)) {
    const change = el('button', { type: 'button', text: '切换履历', disabled: occupied });
    on(change, 'click', () => { void actionDialog({ title: '选择填写履历', description: '先查看候选摘要，再确认切换。', confirmLabel: '关闭', body: host => {
      const latest = new Map<string, ProfileFile>(); for (const p of state.profiles) if(p.profileId !== active.profileId) latest.set(p.profileId,p);
      for (const p of latest.values()) { const b = el('button', { type: 'button', text: p.name }); on(b,'click',()=>{ (host.closest('dialog') as HTMLDialogElement)?.querySelector<HTMLButtonElement>('#dialog-cancel')?.click(); void chooseFillingProfile(p,state,reload).catch(e=>toast(describeError(e),'error')); }); host.append(b); }
    }, submit: async()=>true }); }); buttons.append(change);
  }
  const remove = el('button', { type: 'button', class: 'ghost', text: '删除履历', disabled: occupied, 'data-action': 'delete-profile' });
  on(remove, 'click', () => { void removeProfile({ kind: 'profile', id: active.profileId }, reload).catch(error => toast(describeError(error), 'error')); });
  buttons.append(remove);
  const versions = el('details', { class: 'profile-history' }, [el('summary', { text: `版本历史 · V${state.versionNumbers[active.profileVersionId] ?? '?'}` })]);
  for (const p of state.profiles.filter(p=>p.profileId === active.profileId).reverse()) {
    const row=el('div',{class:'version-row'},[el('span',{text:`V${state.versionNumbers[p.profileVersionId]} · ${formatTimestamp(p.createdAt,state.settings.timezone)}`})]);
    const view=el('button',{type:'button',text:'查看并基于此版本编辑',disabled:occupied});on(view,'click',()=>openProfileEditor(p,false));row.append(view);
    if (p.profileVersionId !== active.profileVersionId) {
      const diffBtn = el('button', { type: 'button', class: 'ghost', text: '对照基本资料与问卷', disabled: occupied });
      on(diffBtn, 'click', () => {
        const diffs = compareProfileScalars(p.data, active.data);
        void actionDialog({
          title: `对照 V${state.versionNumbers[p.profileVersionId] ?? '?'} → 当前 V${state.versionNumbers[active.profileVersionId] ?? '?'}`,
          description: '只读对照个人／意向标量与自定义字段；经历条数变化会提示，但正文不逐段展开。不会自动恢复旧版。',
          confirmLabel: '关闭',
          body: (body) => {
            if (!diffs.length) {
              body.append(el('p', { class: 'hint', text: '这些范围内没有差异。' }));
              return;
            }
            for (const item of diffs) {
              body.append(el('div', { class: 'card' }, [
                el('strong', { text: item.label }),
                el('p', { class: 'hint', text: `历史：${item.before}` }),
                el('p', { class: 'hint', text: `当前：${item.after}` }),
              ]));
            }
          },
          submit: async () => true,
        }).catch((error) => toast(describeError(error), 'error'));
      });
      row.append(diffBtn);
    }
    const removeVersion=el('button',{type:'button',text:'删除版本',disabled:occupied,'data-action':'delete-version'});on(removeVersion,'click',()=>{void removeProfile({kind:'version',id:p.profileVersionId},reload).catch(error=>toast(describeError(error),'error'));});row.dataset.versionId=p.profileVersionId;row.append(removeVersion);versions.append(row);
  }
  card.append(buttons,versions,el('p',{class:'hint',text:'在招聘网页打开简投后扫描填写；编辑草稿不会自动改变当前填写来源。'}));
  return card;
}

export function renderProfiles(state: StateView, reload: () => void): void {
  const host = byId('view-profiles'); clear(host);
  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const openImport = params.get('import') === '1';
  const openTrash = params.get('trash') === '1';
  const unique = new Set(state.profiles.map((profile) => profile.profileId)).size;
  const occupied = Boolean(state.unreadable);
  const active = state.profiles.find((profile) => profile.profileVersionId === state.activeProfileVersionId) ?? null;

  const trashCount = state.trash.reduce((sum, entry) => sum + entry.versionIds.length, 0);
  const openTrashPanel = () => {
    location.hash = 'profiles?trash=1';
  };
  const trashLink = el('button', {
    type: 'button',
    class: 'link panel-head-action',
    id: 'btn-open-profile-trash',
    text: trashCount ? `回收站（${trashCount}）` : '回收站',
  });
  on(trashLink, 'click', openTrashPanel);
  host.append(el('div', { class: 'panel-head panel-head-with-action' }, [
    el('div', { class: 'panel-head-copy' }, [
      el('h2', { text: '我的履历' }),
      el('p', { class: 'muted', text: `${unique} 份履历 · ${state.profiles.length} 个可用版本` }),
    ]),
    trashLink,
  ]));

  const openProfileEditor = (profile: ProfileFile, copy: boolean, focusSave = false, copyName?: string) => {
    if (copy && copyName === undefined) {
      const name=el('input',{type:'text',value:`${profile.name} · 副本`,maxlength:120,'aria-label':'新履历名称'});
      void actionDialog({title:'复制为独立草稿',description:'独立保存，修改不影响原履历；不会自动切换填写来源。',confirmLabel:'创建独立草稿',body:host=>host.append(name),submit:async()=>{
        const value=name.value.trim();if(!value)throw new Error('请填写名称');if(state.profiles.some(p=>p.name===value)||state.editorDrafts.some(p=>p.name===value))throw new Error('已有同名履历或草稿，请换一个名称');return value;
      }}).then(value=>{if(value)openProfileEditor(profile,true,false,value)});return;
    }
    void switchEditor((fresh) => {
      if (!fresh.profiles.some((item) => item.profileVersionId === profile.profileVersionId)) throw new Error('履历已变化，请刷新列表。');
      if (fresh.editorDrafts.length >= 20) throw new Error('已保留 20 份草稿，请先处理不需要的草稿。');
      clearProfileDraft(); draft = clone(profile.data); draftProfileId = copy ? null : profile.profileId;
      draftBaseVersionId = copy ? null : fresh.profiles.filter((item) => item.profileId === profile.profileId).at(-1)!.profileVersionId;
      draftSourceVersionId = profile.profileVersionId; draftName = copy ? copyName! : profile.name;
      if(copy) draftActivate = false;
      location.hash = focusSave ? 'editor?focus=save' : 'editor';
      renderEditorView(fresh);
    }).catch(() => undefined);
  };

  const create = el('button', { type: 'button', class: unique ? 'ghost' : 'primary', id: 'btn-new-profile', text: '新建空白履历', disabled: occupied });
  on(create, 'click', () => { void switchEditor((fresh) => { if (fresh.editorDrafts.length >= 20) throw new Error('已保留 20 份草稿，请先保存或放弃不需要的草稿。'); clearProfileDraft(); draft = createProfileDraft(); draftName = '我的履历'; location.hash = 'editor'; renderEditorView(fresh); }).catch(() => undefined); });
  const importButton = el('button', { type: 'button', id: 'btn-import-document', class: !unique ? 'primary' : 'ghost', text: '导入简历', disabled: occupied });
  // 顶栏只留进页行动；回收站在列表底、JSON 挂导入面板、整库备份在设置。
  host.append(el('div', { class: 'library-toolbar' }, [importButton, create]));

  if (active) host.append(renderActiveProfileCard(state, active, occupied, openProfileEditor, reload));

  const drafts = state.editorDrafts;
  if (drafts.length || draft) {
    const list = el('details', { class: 'card', id: 'saved-draft-banner', open: true }, [
      el('summary', { text: `未完成草稿（${drafts.length}）` }),
      el('p', { class: 'hint', text: '草稿分别自动保存，不会用于网页填写。最多保留 20 份。' }),
    ]);
    const previewLimit = 2;
    let showAll = drafts.length <= previewLimit;
    const rowsHost = el('div', { class: 'draft-rows' });
    const paintDrafts = () => {
      clear(rowsHost);
      const visible = showAll ? drafts : drafts.slice(0, previewLimit);
      for (const [index, held] of visible.entries()) {
        const resume = el('button', { type: 'button', ...(index === 0 ? { id: 'btn-resume-draft' } : {}), text: '继续编辑', 'aria-label': `继续编辑草稿 ${held.name || '未命名'}` });
        const abandon = el('button', { type: 'button', ...(index === 0 ? { id: 'btn-delete-saved-draft' } : {}), text: '删除草稿', disabled: occupied, 'aria-label': `删除草稿 ${held.name || '未命名'}` });
        on(resume, 'click', () => { void switchEditor((fresh) => { const selected = fresh.editorDrafts.find((item) => item.id === held.id); if (!selected) throw new Error('该草稿已保存或放弃，请刷新列表。'); loadDraft(selected, fresh); location.hash = `editor/${held.id}`; renderEditorView(fresh); }).catch(() => undefined); });
        on(abandon, 'click', () => { void (async () => {
          if (autosave?.id === held.id) { await discardDraft(); return; }
          const done = await actionDialog({ title: `删除草稿“${held.name || '未命名'}”？`, description: '这份未完成草稿和待补内容将删除，无法从履历回收站恢复；正式履历及网页内容不变。', danger: true, cancelLabel: '保留草稿', confirmLabel: '删除草稿', submit: async () => { await send('DELETE_EDITOR_DRAFT', { sessionId: state.sessionId, id: held.id, expectedDraftRevision: held.revision }); return true; } }); if (done) reload();
        })().catch((error: unknown) => toast(describeError(error), 'error')); });
        rowsHost.append(el('div', { class: 'draft-list-row', 'data-draft-id': held.id }, [el('div', {}, [el('strong', { text: held.name || '未命名草稿' }), el('p', { class: 'hint', text: `草稿 · ${new Date(held.updatedAt).toLocaleString()} · 尚未更新正式履历` })]), resume, abandon]));
      }
      if (!showAll && drafts.length > previewLimit) {
        const expand = el('button', { type: 'button', class: 'link', id: 'btn-expand-drafts', text: `全部 ${drafts.length} 份` });
        on(expand, 'click', () => { showAll = true; paintDrafts(); });
        rowsHost.append(expand);
      }
    };
    paintDrafts();
    const exportDrafts = el('button', { type: 'button', class: 'ghost', id: 'btn-home-export-drafts', text: '导出草稿包', disabled: !drafts.length });
    on(exportDrafts, 'click', () => { location.hash = 'backup?focus=drafts-export'; });
    list.append(rowsHost, el('p', { class: 'hint', text: '导出使用独立口令的草稿包（不含正式履历与 AI 密钥）。' }), exportDrafts);
    host.append(list);
  }

  if (!active && unique) host.append(el('p', { class: 'hint', text: '还没有选定用于填写的履历。请在下方选择一份，或导入后设为当前。' }));

  const pendingRuns = unfinishedRuns(state.recentRuns);
  if (pendingRuns.length) {
    const section=el('section',{class:'card',id:'home-unfinished'},[el('h3',{text:'继续未完成的填写'})]);
    const extra=el('details',{},[el('summary',{text:`其他未完成页面（${pendingRuns.length-1}）`})]);
    for(const [index,run] of pendingRuns.slice(0,3).entries()) {
      const app=state.applications.find(a=>a.id===run.applicationId);const profile=state.profiles.find(p=>p.profileVersionId===run.profileVersionId);
      const row=el('div',{class:'record'},[el('strong',{text:app?`${app.company} · ${app.role}`:`${run.origin} · ${run.routeKey}`}),el('p',{class:'hint',text:`${formatTimestamp(run.startedAt,state.settings.timezone)} · ${profile?.name ?? '历史履历'} · V${state.versionNumbers[run.profileVersionId] ?? '?'} · ${run.phase==='planned'?'仅扫描，未填写':'填写记录（不等于投递）'}`})]);
      const b=el('button',{type:'button',class:index===0?'primary':'ghost',text:`查看并处理 ${run.fields.filter(isOpenTodo).length} 项`});on(b,'click',()=>{location.hash=`review/${run.id}?filter=pending`});row.append(b);
      if(!['scanning','filling'].includes(run.phase)) {const dismiss=el('button',{type:'button',class:'link',text:'不再继续这次填写'});on(dismiss,'click',()=>{void actionDialog({title:'从首页移走这次填写？',description:'仅停止首页续办提示，历史结果保留，不代表已完成或已投递。',confirmLabel:'不再继续',submit:()=>send('SET_RUN_HOME_DISMISSED',{runId:run.id,dismissed:true,expectedRevision:state.revision})}).then(done=>{if(done)reload()}).catch(e=>toast(describeError(e),'error'))});row.append(dismiss);}
      if(index===0)section.append(row);else extra.append(row);
    }
    if(pendingRuns.length>1)section.append(extra);const all=el('details',{},[el('summary',{text:'查看全部填写结果（含历史）'})]);for(const run of [...state.recentRuns].reverse()){const b=el('button',{type:'button',class:'link',text:`${run.origin} · ${run.routeKey} · ${formatTimestamp(run.startedAt,state.settings.timezone)}${run.homeDismissed?' · 已停止续办':''}`});on(b,'click',()=>{location.hash=`review/${run.id}`});all.append(el('p',{},[b]));}section.append(all,el('p',{class:'hint',text:'页面已变化时请重新扫描；关闭网页不代表已完成。'}));host.append(section);
  }
  if(!pendingRuns.length && state.recentRuns.length){const history=el('details',{class:'card'},[el('summary',{text:'历史填写结果'})]);for(const run of [...state.recentRuns].reverse()){const b=el('button',{type:'button',class:'link',text:`${run.origin} · ${formatTimestamp(run.startedAt,state.settings.timezone)}`});on(b,'click',()=>{location.hash=`review/${run.id}`});history.append(el('p',{},[b]));}host.append(history);}
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:state.settings.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const due=dueApplications(state.applications,today);
  if(due.length){const section=el('section',{class:'card',id:'home-follow-up'},[el('h3',{text:'需要跟进的投递'})]);for(const app of due.slice(0,3)){const b=el('button',{type:'button',text:'查看并更新进度'});on(b,'click',()=>{location.hash=`applications?edit=${app.id}`});section.append(el('div',{class:'record'},[el('strong',{text:`${app.company} · ${app.role}`}),el('p',{class:'hint',text:`本人确认已投递 · ${STATUS_LABELS[app.status]} · 跟进日期 ${app.followUpDate} · ${app.nextAction ?? '更新进度或下次日期'}`}),b]));}if(due.length>3){const all=el('button',{type:'button',class:'link',text:`查看全部投递记录（${due.length} 项到期）`});on(all,'click',()=>{location.hash='applications'});section.append(all);}host.append(section);}

  if (unique > (active ? 1 : 0)) {
    host.append(el('h3', { class: 'section-label', text: '其他履历' }));
  }
  host.append(renderProfileLibrary(
    state,
    (profile, copy) => openProfileEditor(profile, copy, false),
    occupied,
    reload,
    { hideActiveCard: Boolean(active), excludeActiveProfileId: active?.profileId ?? null, trashOpen: openTrash },
  ));

  if (params.get('editActive') === '1' && !occupied && active) {
    history.replaceState(null, '', '#profiles');
    openProfileEditor(active, false, params.get('focus') === 'save');
  }

  const documentImport = renderDocumentImport(async (data, source, reference, warnings, review) => {
    await switchEditor((fresh) => {
      if (fresh.editorDrafts.length >= 20) throw new Error('已保留 20 份草稿，请先处理不需要的草稿后重新解析。');
      clearProfileDraft(); draft = data; draftDocumentSource = source; draftReferenceText = reference; draftImportWarnings = warnings; draftImportReview = review; draftName = source.name.replace(/\.[^.]+$/, '') || '导入的简历';
      location.hash = 'editor'; renderEditorView(fresh);
    });
  });
  if (occupied) for (const control of documentImport.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,button')) control.disabled = true;
  const openJson = params.get('json') === '1';
  const documentPanel = el('details', { class: 'card', id: 'document-import-panel', open: (openImport || openJson || !unique) && !occupied }, [el('summary', { text: '从 PDF、Word DOCX 或图片导入' }), documentImport]);
  on(importButton, 'click', () => { documentPanel.open = true; documentPanel.scrollIntoView({ block: 'start' }); });

  const advanced = el('details', { class: 'card nested-import', id: 'profile-json-import', open: openJson && !occupied }, [
    el('summary', { text: '导入已导出的履历文件（明文／加密）' }),
    el('p', { class: 'hint', text: '只合并单份履历；支持明文 JSON 和独立加密履历文件。整库备份与恢复请到「设置 → 备份与恢复」。' }),
  ]);
  const fileInput = el('input', { type: 'file', accept: '.json,application/json', id: 'profile-file' });
  let importGeneration = 0;
  on(fileInput, 'change', () => { advanced.open = true; importGeneration++; clear(preview); });
  const importPass = el('input', { type: 'password', id: 'profile-import-passphrase', autocomplete: 'current-password' });
  advanced.append(el('label', { for: importPass.id, text: '单份文件口令（明文文件可留空）' }), importPass);
  const confirmImport = el('button', { type: 'button', class: 'primary', text: '校验并导入', disabled: Boolean(state.unreadable) });
  const preview = el('div', { class: 'preview' });
  on(confirmImport, 'click', () => { const file = fileInput.files?.[0]; if (!file) { toast('请先选择文件', 'error'); return; } const generation = ++importGeneration; void importProfileFile(file, state, preview, reload, () => generation === importGeneration && preview.isConnected); });
  on(importPass, 'input', () => { importGeneration++; clear(preview); });
  advanced.append(fileInput, confirmImport, preview);

  const jsonLink = el('button', { type: 'button', class: 'link', id: 'link-json-import', text: '已有简投导出的履历文件？', disabled: occupied });
  on(jsonLink, 'click', () => {
    documentPanel.open = true;
    advanced.open = true;
    advanced.scrollIntoView({ block: 'start' });
  });
  documentPanel.append(
    el('p', { class: 'hint import-secondary' }, [
      jsonLink,
      document.createTextNode(' 可导入单份 JSON／加密履历；与 PDF 导入互不影响。'),
    ]),
    advanced,
  );
  host.append(documentPanel);

  if (openImport || openJson) {
    history.replaceState(null, '', '#profiles');
    queueMicrotask(() => (openJson ? advanced : documentPanel).scrollIntoView({ block: 'start' }));
  }
  if (openTrash) {
    history.replaceState(null, '', '#profiles');
    queueMicrotask(() => document.getElementById('profile-trash')?.scrollIntoView({ block: 'start' }));
  }
}

function sourceLabel(profile: ProfileFile): string {
  const type = { demo: '演示', manual: '手动创建', import: '导入' }[profile.source.type];
  const status = profile.source.status === 'fictional' ? '虚构资料' : '事实以字段核对状态为准';
  return `${type} · ${status}`;
}

async function importProfileFile(file: File, state: StateView, preview: HTMLElement, reload: () => void, isCurrent: () => boolean): Promise<void> {
  clear(preview);
  if (file.size > 10 * 1024 * 1024) { preview.append(el('p', { class: 'error', text: '文件超过 10 MiB 上限。' })); return; }
  const pass = document.getElementById('profile-import-passphrase') as HTMLInputElement | null;
  const passphrase = pass?.value ?? ''; if (pass) pass.value = '';
  let profile: ProfileFile;
  try { const result = await send<{ profile: ProfileFile; encrypted: boolean }>('PREVIEW_PROFILE_IMPORT', { file: JSON.parse(await file.text()), passphrase }); if (!isCurrent()) return; profile = result.profile; }
  catch (error) { if (!isCurrent()) return; preview.append(el('p', { class: 'error', text: `文件未通过校验，已有数据没有改变：${describeError(error)}` })); return; }
  preview.append(el('p', { class: 'banner', text: '合并导入这一个履历版本；其他履历、投递记录、规则、回收站和草稿保持不变。加密不代表事实已经核对。' }));
  preview.append(
    el('div', { class: 'card' }, [
      el('h4', { text: '导入预览' }),
      el('p', { text: `名称：${profile.name}` }),
      el('p', { text: `范围：此文件中的一个正式版本 · 来源：${sourceLabel(profile)}` }),
      el('p', { text: `姓名：${profile.data.personal.fullName} · 教育 ${profile.data.education.length} 条 · 工作 ${profile.data.workExperiences?.length ?? 0} 条 · 实习 ${profile.data.internships.length} 条 · 项目 ${profile.data.projects.length} 条 · 奖项 ${profile.data.awards?.length ?? 0} 条` }),
      profile.source.status === 'fictional'
        ? el('p', { class: 'warn', text: '这是虚构演示资料，只能在本地演示页面（127.0.0.1 / localhost）填写。' })
        : null,
    ]),
  );

  const review = importFactReview(profile.data); preview.append(review.host);
  const confirm = el('button', { type: 'button', class: 'primary', id: 'btn-confirm-import', text: '确认导入' });
  on(confirm, 'click', () => {
    void send('IMPORT_PROFILE', { file: profile, reviewedSources: review.sources(), expectedRevision: state.revision, onConflict: 'reject' })
      .then(() => {
        toast('履历已导入并设为当前版本', 'success');
        reload();
      })
      .catch((error: unknown) => {
        const message = describeError(error);
        if (message.includes('内容不同')) {
          const saveAs = el('button', { type: 'button', class: 'ghost', text: '另存为新版本' });
          on(saveAs, 'click', () => {
            void send('IMPORT_PROFILE', { file: profile, reviewedSources: review.sources(), expectedRevision: state.revision, onConflict: 'save-as-new' })
              .then(() => {
                toast('已另存为新版本', 'success');
                reload();
              })
              .catch((inner: unknown) => toast(describeError(inner), 'error'));
          });
          preview.append(el('p', { class: 'error', text: message }), saveAs);
        } else {
          toast(message, 'error');
        }
      });
  });
  preview.append(confirm);
}

export function renderEditorView(state: StateView): void {
  const host = byId('view-editor');
  const requested = location.hash.split('?')[0]?.split('/')[1];
  if (!draft) {
    const held = requested ? state.editorDrafts.find((item) => item.id === requested) : state.editorDrafts[0];
    if (held) loadDraft(held, state);
  }
  if (!draft) {
    clear(host);
    host.append(el('p', { class: 'empty', text: '请先在「履历」页选择一个版本并点击编辑。' }));
    return;
  }
  const focusedPath = document.activeElement instanceof HTMLElement ? document.activeElement.dataset['path'] : undefined;
  renderEditor(host, state, () => renderEditorView(state));
  const params = new URLSearchParams(location.hash.split('?')[1] ?? ''), run = params.get('returnRun');
  if (run && idSchema.safeParse(run).success) {
    const back = el('button', { type:'button',class:'ghost',id:'btn-return-review',text:'先返回结果（草稿保留）' }); on(back,'click',()=>{back.disabled=true;const value=snapshot();void (async()=>{if(value)await autosave?.flush(value);location.hash=`review/${run}?needsRescan=1`;})().catch((error:unknown)=>toast(`未返回，输入仍保留：${describeError(error)}`,'error')).finally(()=>{back.disabled=false;});});
    (host.querySelector('.editor-content')??host).prepend(el('section',{class:'card history-context'},[el('p',{text:`正在补充：${params.get('taskLabel') || '本轮资料'} · ${state.recentRuns.find(item=>item.id===run)?.origin || '原申请页'}。保存包含当前草稿的全部修改；返回后需重新扫描，扫描不会自动填写。`}),back]));
    const raw = params.get('source'); if (raw) try { const parsed=fieldRefSchema.safeParse(JSON.parse(raw)); if(parsed.success) { const key=`${autosave?.id}:${raw}`;if(key!==lastTaskFocusKey){if(focusEditorSource(parsed.data))lastTaskFocusKey=key;}else if(focusedPath){document.querySelector<HTMLElement>(`#view-editor [data-path="${CSS.escape(focusedPath)}"]`)?.focus();} } } catch { /* Unknown task addresses never modify data. */ }
  }
  if (params.get('focus') === 'save') {
    document.getElementById('editor-review-options')?.scrollIntoView({ block: 'center', behavior: 'instant' });
    document.getElementById('btn-save-profile')?.focus();
  }
  if (params.get('focus') === 'custom-fields') {
    focusCustomFieldsEditor();
  }
  const seedLabelRaw = params.get('seedCustomLabel');
  if (seedLabelRaw && draft) {
    const seedKey = `${autosave?.id}:seed:${seedLabelRaw}`;
    if (seedKey !== lastTaskFocusKey) {
      lastTaskFocusKey = seedKey;
      const label = seedLabelRaw.trim();
      const sourceRun = state.recentRuns.find(item=>item.id===run);
      const taskScopeKey=params.get('taskScopeKey');
      const scope: import('../shared/types').QuestionScope = sourceRun && taskScopeKey && /^[a-f0-9]{64}$/.test(taskScopeKey) ? {kind:'application',key:taskScopeKey,label:sourceRun.origin} : sourceRun ? {kind:'run',key:sourceRun.id,label:sourceRun.origin} : {kind:'unbound'};
      if (label) {
        if (customFieldLabelExists(draft.customFields.filter(field=>questionScopeIdentity(field)===questionScopeIdentity({scope})), label)) {
          toast('已有同名或同别名题目，未重复添加', 'info');
        } else if (draft.customFields.length >= 100) {
          toast('自定义字段已达上限', 'error');
        } else {
          draft.customFields.push({...customFieldFromPageLabel(label),scope});
          toast(`已添加问卷题「${label}」，请填写并核对后保存`, 'success');
        }
      }
      params.set('taskLabel',label);
      params.delete('seedCustomLabel');
      const base = location.hash.split('?')[0] ?? '#editor';
      const next = params.toString();
      history.replaceState(null, '', next ? `${base}?${next}` : base);
      renderEditorView(state);
      return;
    }
    focusCustomFieldsEditor();
  }
}

function focusCustomFieldsEditor(): void {
  const target = document.getElementById('custom-fields-editor');
  if (!target) return;
  for (let parent = target.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
  target.scrollIntoView({ block: 'center', behavior: 'instant' });
  const control = target.querySelector<HTMLElement>('textarea,input:not([type=hidden]),select,button');
  control?.focus();
}

function focusEditorSource(source: FieldRef): boolean {
  if (!draft) return false;
  const data=draft as unknown as Record<string,unknown>;let path=`${source.section}.${source.field}`;
  if (source.recordId) { const records=data[source.section];const index=Array.isArray(records)?records.findIndex((record:{id:string})=>record.id===source.recordId):-1;path=index<0?source.section:`${source.section}.${index}.${source.field}`; }
  const target=document.querySelector<HTMLElement>(`#view-editor [data-path="${CSS.escape(path)}"]`)??document.querySelector<HTMLElement>(`#view-editor [data-path="${CSS.escape(source.section)}"]`);
  if (!target || !target.getClientRects().length) return false;for(let parent=target.parentElement;parent;parent=parent.parentElement)if(parent instanceof HTMLDetailsElement)parent.open=true;
  const control=target.matches('input,select,textarea')?target:target.querySelector<HTMLElement>('input:not([type=radio]),select,textarea,button');target.scrollIntoView({block:'center',behavior:'instant'});(control??target).focus();return document.activeElement === (control??target);
}
async function chooseTaskDraft(held: EditorDraft | undefined): Promise<'existing' | 'new' | null> {
  if (!held) return 'new';
  const choice = el('select', { 'aria-label': '选择补充资料的草稿' });
  choice.append(el('option',{value:'existing',text:`继续草稿：${held.name}（保存将包含其中其他修改）`}),el('option',{value:'new',text:'从正式版本新建草稿（原草稿保留）'}));
  return actionDialog({title:'已有未完成草稿',description:'请选择本次补充在哪里进行；不会删除原草稿。',confirmLabel:'继续',body:host=>host.append(choice),submit:async()=>choice.value as 'existing'|'new'});
}
export async function openResultEditor(versionId: string, source: FieldRef, runId: string): Promise<void> {
  await switchEditor(async(fresh)=>{
    const original=fresh.profiles.find((profile)=>profile.profileVersionId===versionId);if(!original)throw new Error('本轮履历已删除，请先恢复或选择其他履历。');
    const latest=fresh.profiles.filter((profile)=>profile.profileId===original.profileId).at(-1)!;
    const held=fresh.editorDrafts.find((draft)=>draft.profileId===latest.profileId);
    const draftChoice = await chooseTaskDraft(held); if (!draftChoice) return;
    if(draftChoice==='new'&&fresh.editorDrafts.length>=20)throw new Error('草稿已满，请先处理不需要的草稿。');
    const taskContext=await send<{questionScopeKey?:string}>('GET_RUN',{runId});
    await send('INVALIDATE_RUN',{runId});
    if(held&&draftChoice==='existing')loadDraft(held,fresh);else{clearProfileDraft();draft=clone(latest.data);draftProfileId=latest.profileId;draftBaseVersionId=latest.profileVersionId;draftSourceVersionId=latest.profileVersionId;draftName=latest.name;}
    location.hash=`editor/${autosave?.id??''}?returnRun=${encodeURIComponent(runId)}&source=${encodeURIComponent(JSON.stringify(source))}${taskContext.questionScopeKey ? `&taskScopeKey=${taskContext.questionScopeKey}` : ''}`;renderEditorView(fresh);
  });
}

/** NO_MATCH → seed questionnaire custom field in editor (AG-014 P1). */
export async function openResultEditorSeedCustom(versionId: string, runId: string, pageLabel: string): Promise<void> {
  await switchEditor(async (fresh) => {
    const original = fresh.profiles.find((profile) => profile.profileVersionId === versionId);
    if (!original) throw new Error('本轮履历已删除，请先恢复或选择其他履历。');
    const latest = fresh.profiles.filter((profile) => profile.profileId === original.profileId).at(-1)!;
    const held = fresh.editorDrafts.find((item) => item.profileId === latest.profileId);
    const draftChoice = await chooseTaskDraft(held); if (!draftChoice) return;
    if (draftChoice==='new' && fresh.editorDrafts.length >= 20) throw new Error('草稿已满，请先处理不需要的草稿。');
    const taskContext=await send<{questionScopeKey?:string}>('GET_RUN',{runId});
    await send('INVALIDATE_RUN', { runId });
    if (held && draftChoice==='existing') loadDraft(held, fresh);
    else {
      clearProfileDraft();
      draft = clone(latest.data);
      draftProfileId = latest.profileId;
      draftBaseVersionId = latest.profileVersionId;
      draftSourceVersionId = latest.profileVersionId;
      draftName = latest.name;
    }
    location.hash = `editor/${autosave?.id ?? ''}?returnRun=${encodeURIComponent(runId)}&seedCustomLabel=${encodeURIComponent(pageLabel)}&focus=custom-fields${taskContext.questionScopeKey ? `&taskScopeKey=${taskContext.questionScopeKey}` : ''}`;
    renderEditorView(fresh);
  });
}
