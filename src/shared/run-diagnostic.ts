import type { RunSnapshot } from '../background/coordinator';
import type { FieldResult } from './types';

/** Explicit allowlist: never serialize a snapshot, FieldRef record ID or page URL wholesale. */
export function buildRunDiagnostic(snapshot: RunSnapshot, extensionVersion: string, includeLabels = true) {
  const evidence = snapshot.diagnosticContext ? snapshot : snapshot.archivedEvidence;
  const context = evidence?.diagnosticContext;
  const descriptors = new Map((evidence?.descriptors ?? []).map((field) => [field.fieldId, field]));
  return {
    kind: 'applygo-run-diagnostic', schemaVersion: 2,
    extensionVersion,
    basis: 'current-user-run',
    phase: snapshot.report.phase,
    modelCalls: snapshot.report.modelCalls,
    modelUsage: snapshot.report.modelUsage ?? null,
    needsRescan: snapshot.needsRescan,
    evidenceAvailable: context != null,
    evidenceSource: snapshot.diagnosticContext ? 'live' : context ? 'session-cache' : 'missing',
    adapter: context ? {
      id: context.adapterId,
      version: context.adapterVersion,
    } : null,
    scan: context ? {
      discoveredFields: evidence?.descriptors.length ?? 0,
      truncated: context.truncated,
      // Raw free-text notes may contain webpage text. Export the flag, not that text.
    } : null,
    reportedFields: snapshot.report.fields.length,
    fields: snapshot.report.fields.map((result) => {
      const descriptor = descriptors.get(result.fieldId);
      const decision = descriptor?.matchEvidence;
      const candidates = decision?.kind === 'matched'
        ? [{ source: decision.source, score: decision.score, reasons: decision.reasons }]
        : decision?.candidates ?? [];
      return {
        fieldId: result.fieldId,
        ...(includeLabels ? { label: result.label.slice(0, 300) } : {}),
        section: result.section,
        outcome: result.outcome,
        reason: result.reasonCode,
        detail:result.detail??null,
        stage:result.stage??null,
        authorization: result.authorizationReason ?? null,
        nextStep: nextStep(result),
        source: result.source ? { section: result.source.section, field: result.source.field } : null,
        control: descriptor ? {
          kind: descriptor.controlKind, required: descriptor.required, empty: descriptor.empty,
          disabled: descriptor.disabled, readOnly: descriptor.readOnly, visible: descriptor.visible,
          optionCount: descriptor.options, datePrecision: descriptor.datePrecision,
          inRecordGroup: descriptor.recordInstanceId !== null,
          unsupportedReason: descriptor.unsupportedReason ?? null,
          formItemRoot: descriptor.evidence?.formItemRoot ?? null,
        } : null,
        evidence: descriptor?.evidence ? {
          labelSource: descriptor.evidence.labelSource,
          sectionSource: descriptor.evidence.sectionSource,
          componentId: descriptor.evidence.componentId,
          formItemRoot: descriptor.evidence.formItemRoot ?? null,
          ...(includeLabels ? { sectionHeading: descriptor.evidence.sectionHeading } : {}),
        } : null,
        matching: decision ? {
          kind: decision.kind,
          candidates: candidates.slice(0, 5).map((candidate) => ({
            source: { section: candidate.source.section, field: candidate.source.field },
            score: candidate.score, reasons: candidate.reasons,
          })),
        } : null,
      };
    }),
  };
}

function nextStep(field: FieldResult): string {
  if (field.authorizationReason === 'UNCONFIRMED') return 'review-profile-fact';
  if (field.authorizationReason === 'CONFIRMATION_REQUIRED') return 'confirm-this-use';
  if (field.reasonCode === 'SOURCE_MISSING') return 'complete-profile';
  if (field.reasonCode === 'AMBIGUOUS_RECORD') return 'bind-record-group';
  if (field.reasonCode === 'NO_MATCH' || field.reasonCode === 'AMBIGUOUS_FIELD') return 'review-field-mapping';
  if (field.reasonCode === 'UNSUPPORTED_WIDGET') return 'manual-or-supported-driver';
  if (field.reasonCode === 'STALE_PAGE') return 'rescan';
  if (field.reasonCode === 'REQUIRES_USER_ACTION') return 'review-authorization-or-page-restriction';
  return 'see-result';
}
