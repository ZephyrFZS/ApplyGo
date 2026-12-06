import type { AppState } from './types';
export function availableApplications(state: AppState) {
  const deleted = new Set(state.applicationTrash.map((entry) => entry.recordId));
  return state.applications.filter((record) => !deleted.has(record.id));
}
export function findApplication(state: AppState, id: string) { return availableApplications(state).find((record) => record.id === id) ?? null; }
