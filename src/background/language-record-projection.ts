import { getSection } from '../shared/field-catalog';
import { normalizeLabel } from '../shared/normalize';
import type { ScanResult } from '../shared/protocol';
import type { ProfileData } from '../shared/types';

/** Only collapse records when every observed field asks about language ability.
 * Certificates, scores, unknown fields and mixed forms keep the original model.
 * IDs always refer to original records; facts and authorization are never merged.
 */
export function languageRecordProjection(scan: ScanResult, data: ProfileData) {
  const descriptors = scan.descriptors.filter(d => d.section === 'languages');
  if (!descriptors.length) return null;
  const allowed = new Set(['language', 'proficiency', 'listeningSpeaking', 'readingWriting']);
  const fields = new Set<string>();
  for (const d of descriptors) {
    const binding = scan.adapterBindings.find(b => b.fieldId === d.fieldId);
    const candidates = binding ? [binding.field] : getSection('languages')!.fields
      .filter(f => [f.label, ...f.aliases].some(label => normalizeLabel(label) === d.normalizedLabel))
      .map(f => f.field);
    if (binding && binding.section !== 'languages' || candidates.length !== 1 || !allowed.has(candidates[0]!)) return null;
    fields.add(candidates[0]!);
  }
  if (!fields.has('language')) return null;
  const groups = new Map<string, typeof data.languages>();
  for (const record of data.languages) {
    const language = normalizeLabel(record.language).toLowerCase();
    if (!language) return null;
    const group = groups.get(language) ?? [];
    group.push(record); groups.set(language, group);
  }
  const ids: string[] = [];
  let conflict = false;
  for (const records of groups.values()) {
    const signature = (record: typeof records[number]) => JSON.stringify([...fields].map(field => {
      const value = record[field as keyof typeof record];
      return value == null ? null : normalizeLabel(String(value)).toLowerCase();
    }));
    if (new Set(records.map(signature)).size > 1) conflict = true;
    ids.push((records.find(r => r.primary) ?? records[0]!).id);
  }
  return { ids, fields, conflict };
}
