import { hasSourceValue } from './applygo/authorization';
import { isDerivedFact } from './fact-resolution';
import { getCatalogField, standardFieldSources, readFieldValue } from './field-catalog';
import type { FieldRef, ProfileData } from './types';

/** An unsaved blank draft contains no placeholder personal facts. */
export function createProfileDraft(): ProfileData {
  return {
    personal: { fullName: '', englishName: null, email: null, phone: null, birthDate: null, currentCity: null, homepage: null, github: null },
    preferences: { targetRoles: [], preferredCities: [], availabilityText: null, internshipMonths: null, daysPerWeek: null, acceptsRelocation: null },
    education: [], workExperiences: [], internships: [], projects: [], languages: [], awards: [], publications: [], certificates: [],
    familyMembers: [], campusRoles: [],
    selfIntroduction: null, customFields: [], fieldAuthorizations: [],
  };
}

/** New manual facts start unconfirmed. Existing policy never becomes weaker during synchronization. */
export function synchronizeStandardPolicies(data: ProfileData): void {
  const sources = standardFieldSources(data);
  const key = (source: (typeof sources)[number]) => JSON.stringify([source.section, source.recordId ?? null, source.field]);
  const existing = new Map(data.fieldAuthorizations.map((policy) => [key(policy.source), policy]));
  data.fieldAuthorizations = sources.map((source) => {
    const saved = existing.get(key(source));
    const catalog = getCatalogField(source.section, source.field)!;
    const sensitiveFloor = catalog.sensitiveAutofill === true;
    const decisionFloor = catalog.requiresConfirmation === true || (source.section === 'preferences' && ['currentSalary', 'expectedSalary', 'expectedAnnualSalary', 'acceptsRelocation', 'acceptsTransfer', 'acceptsDepartmentTransfer', 'availabilityText'].includes(source.field));
    if (saved) {
      // 目录去掉 requiresConfirmation 后（如婚姻状况）：放下旧 decision 地板，否则永久 UNCONFIRMED、无法自动填。
      if (!decisionFloor && saved.decisionField && !sensitiveFloor) {
        saved.decisionField = false;
        if (saved.fillPolicy === 'confirm' && !saved.sensitive) saved.fillPolicy = 'auto';
        if (saved.fillPolicy === 'auto' && !saved.confirmedAt && readFieldValue(data, source).kind !== 'missing') {
          saved.confirmedAt = new Date().toISOString();
        }
      }
      return saved;
    }
    return {
      source,
      fillPolicy: sensitiveFloor || decisionFloor ? 'confirm' : 'auto',
      sensitive: sensitiveFloor,
      decisionField: decisionFloor,
      confirmedAt: null,
      applicableDomains: [],
    };
  });
}

/** Review only stored facts visible in the editor, never inferred facts such as noWorkExperience. */
export function reviewableStandardSources(data: ProfileData) {
  return standardFieldSources(data).filter((source) => {
    if (readFieldValue(data, source).kind === 'missing') return false;
    if (source.section === 'selfIntroduction') return true;
    const section = (data as unknown as Record<string, unknown>)[source.section];
    const record = Array.isArray(section) ? section.find((item: { id?: string }) => item.id === source.recordId) : section;
    return record !== null && typeof record === 'object' && Object.prototype.hasOwnProperty.call(record, source.field)&&hasSourceValue((record as Record<string,unknown>)[source.field]);
  });
}

function sourceKey(source: FieldRef): string {
  return JSON.stringify([source.section, source.recordId ?? null, source.field]);
}

/**
 * Non-sensitive auto-fill facts already present in the profile.
 * Excludes confirm/manual policies, sensitive/decision fields, derived facts, and missing values.
 * Import paths must not call grant helpers — only formal create/save may.
 */
export function nonSensitiveAutoSources(data: ProfileData): FieldRef[] {
  const refs: FieldRef[] = [];
  for (const policy of data.fieldAuthorizations) {
    if (policy.fillPolicy !== 'auto' || policy.sensitive || policy.decisionField) continue;
    if (isDerivedFact(data, policy.source)) continue;
    if (readFieldValue(data, policy.source).kind === 'missing') continue;
    refs.push(policy.source);
  }
  for (const field of data.customFields) {
    if (field.fillPolicy !== 'auto' || field.sensitive || field.decisionField) continue;
    if (!hasSourceValue(field.value)) continue;
    refs.push({ section: 'customFields', recordId: field.id, field: 'value' });
  }
  return refs;
}

/** Formal save/create: mark eligible non-sensitive auto facts as confirmed for autofill. */
export function grantNonSensitiveAutoFacts(data: ProfileData, now = new Date().toISOString()): number {
  const eligible = new Set(nonSensitiveAutoSources(data).map(sourceKey));
  let count = 0;
  for (const policy of data.fieldAuthorizations) {
    if (!eligible.has(sourceKey(policy.source)) || policy.confirmedAt) continue;
    policy.confirmedAt = now;
    count += 1;
  }
  for (const field of data.customFields) {
    const key = sourceKey({ section: 'customFields', recordId: field.id, field: 'value' });
    if (!eligible.has(key) || field.confirmedAt) continue;
    field.confirmedAt = now;
    count += 1;
  }
  return count;
}

/** Unauthenticated profile/legacy-backup files cannot supply fact confirmation timestamps. */
export function resetImportedFacts(data: ProfileData): void {
  synchronizeStandardPolicies(data);
  for (const policy of data.fieldAuthorizations) {policy.confirmedAt = null;delete policy.derivationVersion;}
  for (const field of data.customFields) field.confirmedAt = null;
}
