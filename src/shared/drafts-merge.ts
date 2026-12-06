import { resetImportedFacts } from './profile-draft';
import type { EditorDraft } from './types';
export type DraftsMergeStrategy = 'replace-all' | 'skip-existing' | 'save-as-new';
export function sanitizeImportedDraft(draft: EditorDraft): EditorDraft {
  const next = structuredClone(draft);
  resetImportedFacts(next.data);
  next.profileId = null; next.baseVersionId = null; delete next.sourceVersionId;
  next.revision = 1; next.updatedAt = new Date().toISOString();
  return next;
}
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${JSON.stringify(k)}:${stable(v)}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
export function sameDraftContent(a: EditorDraft, b: EditorDraft): boolean {
  const content = (draft: EditorDraft) => {
    const clean = sanitizeImportedDraft(draft);
    return { name: clean.name, data: clean.data, importReview: clean.importReview ?? null, fictional: Boolean(clean.fictional) };
  };
  return stable(content(a)) === stable(content(b));
}
export function draftMergeSummary(current: EditorDraft[], incoming: EditorDraft[], strategy: DraftsMergeStrategy) {
  const rows = incoming.map(draft => {
    const old = current.find(item=>item.id===draft.id);
    return { id: draft.id, name: draft.name, updatedAt: draft.updatedAt, currentUpdatedAt: old?.updatedAt ?? null,
      relation: !old ? 'new' as const : sameDraftContent(old,draft) ? 'same' as const : 'different' as const };
  });
  const added = strategy==='replace-all' ? incoming.length : rows.filter(r=>r.relation==='new').length;
  const renamed = strategy==='save-as-new' ? rows.filter(r=>r.relation==='different').length : 0;
  const skipped = strategy==='replace-all' ? 0 : incoming.length-added-renamed;
  const total = strategy==='replace-all' ? incoming.length : current.length+added+renamed;
  return { rows, added, renamed, skipped, replaced: strategy==='replace-all' ? current.length : 0, total, capacityExceeded: total>20 };
}
export function mergeDrafts(current: EditorDraft[], incoming: EditorDraft[], strategy: DraftsMergeStrategy) {
  const summary = draftMergeSummary(current,incoming,strategy);
  if (summary.capacityExceeded) throw new Error(`导入后将有${summary.total}份草稿，超过20份上限；请先管理草稿或只导入新草稿。本机内容未改。`);
  if (strategy==='replace-all') return { ...summary, drafts: incoming.map(sanitizeImportedDraft) };
  const next = [...current];
  for (const [index,draft] of incoming.entries()) {
    const row = summary.rows[index]!;
    if (row.relation==='same' || (row.relation==='different'&&strategy==='skip-existing')) continue;
    const clean = sanitizeImportedDraft(draft);
    if (row.relation==='different') {
      clean.id = crypto.randomUUID(); clean.name = `${clean.name.slice(0,180)} · 导入副本`;
    }
    next.push(clean);
  }
  return { ...summary, drafts: next };
}
