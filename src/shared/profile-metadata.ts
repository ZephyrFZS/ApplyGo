import type { AppState, ProfileFile, ProfileTrashEntry } from './types';
export function profileMetadata(state: { profiles: Array<Pick<ProfileFile, 'profileId' | 'profileVersionId'>>; versionNumbers?: Record<string, number>; versionCounters?: Record<string, number> }) {
  const versionNumbers: Record<string, number> = Object.assign(Object.create(null), state.versionNumbers ?? {}), versionCounters: Record<string, number> = Object.assign(Object.create(null), state.versionCounters ?? {});
  const indices: Record<string, number> = Object.create(null);
  for (const profile of state.profiles) {
    indices[profile.profileId] = (indices[profile.profileId] ?? 0) + 1;
    versionNumbers[profile.profileVersionId] ??= indices[profile.profileId]!;
    const suffix = profile.profileVersionId.startsWith(`${profile.profileId}-v`) ? Number(profile.profileVersionId.slice(profile.profileId.length + 2)) : 0;
    versionCounters[profile.profileId] = Math.max(versionCounters[profile.profileId] ?? 0, versionNumbers[profile.profileVersionId]!, Number.isSafeInteger(suffix) && suffix > 0 ? suffix : 0);
  }
  return { versionNumbers, versionCounters };
}
export function isProfileAvailable(state: { trash?: ProfileTrashEntry[] }, versionId: string): boolean { return !(state.trash ?? []).some((entry) => entry.versionIds.includes(versionId)); }
export function availableProfiles(state: Pick<AppState, 'profiles'> & { trash?: ProfileTrashEntry[] }): ProfileFile[] { return state.profiles.filter((profile) => isProfileAvailable(state, profile.profileVersionId)); }
export function appendProfile(state: AppState, profile: ProfileFile, activate = true): AppState {
  const metadata = profileMetadata(state);
  const number = (metadata.versionCounters[profile.profileId] ?? 0) + 1;
  metadata.versionNumbers[profile.profileVersionId] = number; metadata.versionCounters[profile.profileId] = number;
  return { ...state, ...metadata, profiles: [...state.profiles, profile], activeProfileVersionId: activate ? profile.profileVersionId : state.activeProfileVersionId };
}
