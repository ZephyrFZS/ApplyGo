export class DraftConflictError extends Error {
  readonly code = 'DRAFT_CONFLICT';
}
export function isDraftConflict(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { code?: string }).code === 'DRAFT_CONFLICT');
}
