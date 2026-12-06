import { createEmptyState } from '../src/background/migrations';
/** Frozen legacy shape: new metadata must never leak into a V1 fixture. */
export function legacyEmptyState() { const { versionNumbers: _v, versionCounters: _c, trash: _t, selectionEpoch: _s, editorDrafts: _d, applicationTrash: _a, ...state } = createEmptyState(); return { ...state, schemaVersion: 1 }; }
