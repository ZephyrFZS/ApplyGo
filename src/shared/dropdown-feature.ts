import { z } from 'zod';

/** Independent, non-sensitive switch. Missing/invalid values always disable the experiment. */
export const DROPDOWN_FEATURE_KEY = 'applygo.genericDropdownV1';
export const dropdownFeatureSchema = z.object({ enabled: z.boolean(), revision: z.string().max(80) }).strict();
export type DropdownFeature = z.infer<typeof dropdownFeatureSchema>;
export function parseDropdownFeature(value: unknown): DropdownFeature {
  const parsed = dropdownFeatureSchema.safeParse(value);
  return parsed.success ? parsed.data : { enabled: false, revision: 'off' };
}
