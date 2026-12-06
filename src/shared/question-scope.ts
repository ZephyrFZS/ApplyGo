import type { CustomField } from './types';
/** No host-only fallback: absent context never widens a restricted answer. */
export function questionScopeAllowed(field: Pick<CustomField,'scope'>, keys: readonly string[] = []): boolean {
  return !field.scope || (field.scope.kind !== 'unbound' && keys.includes(field.scope.key));
}
export function questionScopeIdentity(field: Pick<CustomField,'scope'>): string {
  return field.scope ? field.scope.kind==='unbound' ? 'unbound' : JSON.stringify([field.scope.kind,field.scope.key]) : 'general';
}
