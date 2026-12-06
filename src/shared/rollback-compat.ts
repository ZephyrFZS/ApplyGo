/** Export-only downgrade copy. Never mutate live state or broaden restricted answers. */
export function prepareLegacyQuestionCopy<T>(value: T): T {
  const copy = structuredClone(value);
  function visit(node: unknown): void {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    const object = node as Record<string,unknown>;
    if (Array.isArray(object.customFields)) for (const field of object.customFields) {
      if (field && typeof field === 'object' && 'scope' in field) {
        const record = field as Record<string,unknown>;
        if (record.scope !== undefined) { record.fillPolicy = 'manual'; record.confirmedAt = null; }
        delete record.scope;
      }
    }
    Object.values(object).forEach(visit);
  }
  visit(copy); return copy;
}
