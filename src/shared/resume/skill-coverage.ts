import { isSkillCustomField } from './paragraphs';
import type { ProfileData } from '../types';

const normalized = (value: string) => value.replace(/\s+/g, '').toLowerCase();

/** True when baseline already keeps professional skills as a custom field. */
export function baselineHasSkills(data: ProfileData): boolean {
  return data.customFields.some((field) => isSkillCustomField(field) && typeof field.value === 'string' && field.value.trim());
}

/**
 * An unassigned AI block is already covered when its body is substantially present in
 * local「专业技能」text — do not urge the user to paste it again (AG-008).
 */
export function isUnassignedCoveredBySkills(blockText: string, baseline: ProfileData): boolean {
  const block = normalized(blockText);
  if (block.length < 40) return false;
  for (const field of baseline.customFields) {
    if (!isSkillCustomField(field) || typeof field.value !== 'string') continue;
    const skill = normalized(field.value);
    if (!skill) continue;
    if (skill.includes(block) || block.includes(skill)) return true;
    // Long skill lists may wrap differently; require a large shared prefix/suffix chunk.
    if (block.length >= 80) {
      const chunk = block.slice(0, Math.min(120, block.length));
      if (skill.includes(chunk)) return true;
    }
  }
  return false;
}
