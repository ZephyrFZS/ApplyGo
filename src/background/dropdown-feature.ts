import { DROPDOWN_FEATURE_KEY, parseDropdownFeature } from '../shared/dropdown-feature';

export async function dropdownFeature() {
  try {
    return parseDropdownFeature((await chrome.storage.local.get(DROPDOWN_FEATURE_KEY))[DROPDOWN_FEATURE_KEY]);
  } catch { return parseDropdownFeature(null); }
}
export async function setDropdownFeature(enabled: boolean) {
  const value = { enabled, revision: crypto.randomUUID() };
  await chrome.storage.local.set({ [DROPDOWN_FEATURE_KEY]: value });
  return value;
}
