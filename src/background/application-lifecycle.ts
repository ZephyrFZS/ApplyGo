import type { AppState } from '../shared/types';
import { findApplication } from '../shared/application-metadata';
function missing(): never { throw Object.assign(new Error('投递记录已变化，请刷新后重试。'), { code: 'APPLICATION_NOT_FOUND' }); }
export function trashApplication(state: AppState, id: string, now = new Date().toISOString()): AppState {
  if (!findApplication(state, id)) missing();
  return { ...state, applicationTrash: [...state.applicationTrash, { recordId: id, deletedAt: now }] };
}
export function restoreApplication(state: AppState, id: string): AppState {
  if (!state.applicationTrash.some((entry) => entry.recordId === id)) missing();
  return { ...state, applicationTrash: state.applicationTrash.filter((entry) => entry.recordId !== id) };
}
export function purgeApplication(state: AppState, id: string): AppState {
  if (!state.applicationTrash.some((entry) => entry.recordId === id)) missing();
  return { ...state, applications: state.applications.filter((record) => record.id !== id), applicationTrash: state.applicationTrash.filter((entry) => entry.recordId !== id) };
}
