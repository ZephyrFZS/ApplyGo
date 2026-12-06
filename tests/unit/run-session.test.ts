import { expect, it } from 'vitest';
import {
  attemptFillLabel,
  pickResultPrimaryCta,
  postFillSummary,
  processPendingLabel,
  REFILL_PAGE_HINT,
  shouldSettle,
  type RunRoundContext,
} from '../../src/shared/run-session';
import { popupReadiness } from '../../src/shared/fill-readiness';
import { createProfileDraft, grantNonSensitiveAutoFacts, synchronizeStandardPolicies } from '../../src/shared/profile-draft';

const round = (overrides: Partial<RunRoundContext> = {}): RunRoundContext => ({
  tabId: 1,
  origin: 'https://example.com',
  routeKey: '/apply',
  runId: 'run-1',
  phase: 'completed',
  profileVersionId: 'ver-1',
  finishedAt: new Date().toISOString(),
  planned: 10,
  pendingCount: 2,
  filledCount: 8,
  wroteSomething: true,
  needsRescan: false,
  ...overrides,
});

it('settle requires same tab/route/profile within TTL', () => {
  const target = { tabId: 1, origin: 'https://example.com', routeKey: '/apply' };
  expect(shouldSettle({
    target, round: round(), activeProfileVersionId: 'ver-1', userForceRefill: false,
  })).toBe(true);
  expect(shouldSettle({
    target, round: round(), activeProfileVersionId: 'ver-1', userForceRefill: true,
  })).toBe(false);
  expect(shouldSettle({
    target: { ...target, routeKey: '/other' }, round: round(), activeProfileVersionId: 'ver-1', userForceRefill: false,
  })).toBe(false);
  expect(shouldSettle({
    target, round: round({ finishedAt: new Date(Date.now() - 31 * 60 * 1000).toISOString() }), activeProfileVersionId: 'ver-1', userForceRefill: false,
  })).toBe(false);
  expect(shouldSettle({
    target, round: round({ wroteSomething: false, filledCount: 0 }), activeProfileVersionId: 'ver-1', userForceRefill: false,
  })).toBe(false);
});

it('result primary CTA prefers process_pending for mixed buckets and unwritten-only', () => {
  expect(pickResultPrimaryCta({
    phase: 'planned', planned: 5, fields: [],
  })).toEqual({ action: 'fill_n', n: 5 });
  expect(pickResultPrimaryCta({
    phase: 'completed', planned: 0, fields: [
      { outcome: 'pending', reasonCode: 'REQUIRES_USER_ACTION', authorizationReason: 'UNCONFIRMED' },
      { outcome: 'pending', reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' },
    ],
  }).action).toBe('process_pending');
  expect(pickResultPrimaryCta({
    phase: 'completed', planned: 0, fields: [
      { outcome: 'pending', reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' },
      { outcome: 'pending', reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' },
    ],
  })).toEqual({ action: 'specialize', bucket: 'missing' });
  expect(pickResultPrimaryCta({
    phase: 'completed', planned: 0, fields: [{ outcome: 'failed', reasonCode: 'TIMEOUT' }],
  }).action).toBe('process_pending');
  expect(pickResultPrimaryCta({
    phase: 'completed', planned: 0, fields: [{ outcome: 'filled', reasonCode: 'FILLED_VERIFIED' }],
  }).action).toBe('done');
  expect(pickResultPrimaryCta({
    phase: 'completed', planned: 0, fields: [
      { outcome: 'failed', reasonCode: 'TIMEOUT', userResolved: 'page-done' },
    ],
  }).action).toBe('done');
  expect(pickResultPrimaryCta({
    phase: 'completed', planned: 0, fields: [
      {
        outcome: 'pending',
        reasonCode: 'REQUIRES_USER_ACTION',
        authorizationReason: 'CONFIRMATION_REQUIRED',
        source: { section: 'preferences', field: 'expectedSalary' },
      },
      { outcome: 'pending', reasonCode: 'NO_MATCH' },
    ],
  })).toEqual({ action: 'batch_confirm', n: 1 });
});

it('copy helpers stay honest about attempt vs post-fill', () => {
  expect(attemptFillLabel(10)).toBe('将尝试填写 10 项');
  expect(REFILL_PAGE_HINT).toContain('与网页相同的会跳过');
  expect(processPendingLabel(1)).toBe('查看这 1 项待办');
  expect(processPendingLabel(8)).toBe('查看这 8 项待办');
  expect(postFillSummary({ filled: 12, unchanged: 0, preserved: 0, pending: 4 }, [
    { outcome: 'pending', reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' },
    { outcome: 'pending', reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' },
    { outcome: 'pending', reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' },
    { outcome: 'pending', reasonCode: 'UNSUPPORTED_WIDGET' },
  ])).toContain('还有 4 项待办');
  expect(postFillSummary({ filled: 33, unchanged: 6, pending: 21, failed: 1 }, [
    { outcome: 'failed', reasonCode: 'TIMEOUT' },
    { outcome: 'pending', reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' },
  ])).toContain('检查网页填写结果');
  expect(postFillSummary({ filled: 33, unchanged: 6, pending: 21, failed: 1 }, [
    { outcome: 'failed', reasonCode: 'TIMEOUT' },
    { outcome: 'pending', reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' },
  ])).toContain('检查资料或对应关系');
  expect(postFillSummary({ filled: 10, failed: 1, pending: 0 }, [
    { outcome: 'failed', reasonCode: 'TIMEOUT', userResolved: 'page-done' },
  ])).toContain('没有需要你再处理的项');
  expect(postFillSummary({ filled: 8, unchanged: 1, preserved: 1, pending: 6 })).toContain('已写入 8 项');
  expect(postFillSummary({ filled: 8, unchanged: 1, preserved: 1, pending: 6 })).not.toContain('新写入');
});

it('popup settle maps to open_pending / open_result', () => {
  const data = createProfileDraft();
  data.personal.fullName = '张三';
  synchronizeStandardPolicies(data);
  grantNonSensitiveAutoFacts(data);
  expect(popupReadiness({
    hasProfiles: true, active: data, injectable: true, pageMessage: null, unreadable: false,
    busy: false, running: false, lastPhase: 'completed', planned: 0, hasFields: true,
    settle: true, pendingCount: 3,
  })).toMatchObject({ primaryAction: 'open_pending', primaryLabel: '查看这 3 项待办', showRefillLink: true });
  expect(popupReadiness({
    hasProfiles: true, active: data, injectable: true, pageMessage: null, unreadable: false,
    busy: false, running: false, lastPhase: 'completed', planned: 0, hasFields: true,
    settle: true, pendingCount: 0,
  })).toMatchObject({ primaryAction: 'open_result', showRefillLink: true });
});
