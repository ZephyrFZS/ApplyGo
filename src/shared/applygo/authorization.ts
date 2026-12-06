/** Pure authorization contract shared by standard and custom fields. No DOM or storage access. */
export type FillPolicy = 'auto' | 'confirm' | 'manual';
export interface FieldAuthorization {
  fillPolicy: FillPolicy;
  confirmedAt: string | null;
  sensitive: boolean;
  decisionField: boolean;
  applicableDomains: string[];
}
export type AuthorizationDecision =
  | { kind: 'allow' }
  | { kind: 'confirm'; reason: 'CONFIRMATION_REQUIRED' }
  | { kind: 'deny'; reason: 'MANUAL_ONLY' | 'UNCONFIRMED' | 'DOMAIN_MISMATCH' | 'SOURCE_MISSING' | 'BLOCKED_TARGET' };

export function normalizeDomain(raw: string): string | null {
  // Accept hostnames only, never a URL, wildcard, port, path or credentials.
  if (!raw || raw.trim() !== raw || /[\s/:@*?#\\%]/u.test(raw)) return null;
  try {
    const host = new URL(`https://${raw}`).hostname.toLowerCase().replace(/\.$/, '');
    if (host.length > 253 || !host.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) return null;
    return host;
  } catch { return null; }
}

export function domainAllowed(origin: string, domains: string[]): boolean {
  try {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin) return false;
    const host = normalizeDomain(url.hostname);
    if (!host) return false;
    if (domains.length === 0) return true;
    // Invalid configuration fails closed, even if another entry would match.
    const normalized = domains.map(normalizeDomain);
    return normalized.every((value) => value !== null) && normalized.includes(host);
  } catch { return false; }
}

export function hasSourceValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.length > 0 && value.every(hasSourceValue);
  return typeof value === 'boolean' || (typeof value === 'object' && Object.keys(value).length > 0);
}

export function authorizeFill(input: {
  metadata: FieldAuthorization;
  value: unknown;
  origin: string;
  blockedTarget: boolean;
}): AuthorizationDecision {
  const { metadata } = input;
  if (input.blockedTarget) return { kind: 'deny', reason: 'BLOCKED_TARGET' };
  if (metadata.fillPolicy === 'manual') return { kind: 'deny', reason: 'MANUAL_ONLY' };
  if (!metadata.confirmedAt || Number.isNaN(Date.parse(metadata.confirmedAt))) return { kind: 'deny', reason: 'UNCONFIRMED' };
  if (!domainAllowed(input.origin, metadata.applicableDomains)) return { kind: 'deny', reason: 'DOMAIN_MISMATCH' };
  if (!hasSourceValue(input.value)) return { kind: 'deny', reason: 'SOURCE_MISSING' };
  if (metadata.fillPolicy === 'confirm' || metadata.sensitive || metadata.decisionField) {
    return { kind: 'confirm', reason: 'CONFIRMATION_REQUIRED' };
  }
  return { kind: 'allow' };
}
