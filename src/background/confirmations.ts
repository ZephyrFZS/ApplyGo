/** Background-only, single-use grants. Callers MUST validate actual page/profile state before consume. */
export interface ConfirmationContext {
  runId: string;
  tabId: number;
  documentId: string;
  origin: string;
  routeKey: string;
  planRevision: number;
  profileVersionId: string;
  sourceKey: string;
  fieldId: string;
  fingerprint: string;
  valueDigest: string;
}

const contextKeys: Array<keyof ConfirmationContext> = [
  'runId', 'tabId', 'documentId', 'origin', 'routeKey', 'planRevision',
  'profileVersionId', 'sourceKey', 'fieldId', 'fingerprint', 'valueDigest',
];

export class ConfirmationGrants {
  private readonly grants = new Map<string, { context: ConfirmationContext; expiresAt: number }>();
  constructor(private readonly now: () => number = Date.now) {}

  /** Only trusted UI approval handlers may call issue; no persisted grants or transferable field values. */
  issue(context: ConfirmationContext): string {
    if (!context.documentId || !context.valueDigest || !context.fingerprint) throw new Error('确认上下文不完整');
    const now = this.now();
    for (const [token, grant] of this.grants) if (grant.expiresAt <= now) this.grants.delete(token);
    if (this.grants.size >= 100) throw new Error('待确认数量超限，请重新扫描');
    const token = crypto.randomUUID();
    this.grants.set(token, { context: { ...context }, expiresAt: now + 60_000 });
    return token;
  }

  /** Synchronous deletion before comparison prevents concurrent replay; mismatch also consumes the token. */
  consume(token: string, actual: ConfirmationContext): boolean {
    const grant = this.grants.get(token);
    this.grants.delete(token);
    return Boolean(grant && grant.expiresAt > this.now() && contextKeys.every((key) => grant.context[key] === actual[key]));
  }

  clear(): void { this.grants.clear(); }
}
