import { expect, it } from 'vitest';
import { createProfileDraft, grantNonSensitiveAutoFacts, synchronizeStandardPolicies } from '../../src/shared/profile-draft';
import {
  countNeedsSaveForAutofill, fillSourceSummary, linkedDraftCountForProfile,
  pendingNonsensitiveSources, pendingProfileSensitiveSources,
  popupReadiness, profileCardStatus, shouldShowPopupProfileReviewHint,
} from '../../src/shared/fill-readiness';
import { canRetryOneField, emptyFillCta, fieldTodoReason } from '../../src/shared/run-feedback';
import { RETRY_ONE_FIELD_LABEL } from '../../src/shared/run-session';

it('needs-save count drops after formal grant', () => {
  const data = createProfileDraft();
  data.personal.fullName = '张三';
  synchronizeStandardPolicies(data);
  expect(countNeedsSaveForAutofill(data)).toBeGreaterThan(0);
  expect(pendingNonsensitiveSources(data).length).toBe(countNeedsSaveForAutofill(data));
  grantNonSensitiveAutoFacts(data);
  expect(countNeedsSaveForAutofill(data)).toBe(0);
  expect(pendingNonsensitiveSources(data)).toEqual([]);
  expect(profileCardStatus(data)).toContain('可自动填写');
});

it('splits nonsensitive pending from profile-sensitive pending', () => {
  const data = createProfileDraft();
  data.personal.fullName = '张三';
  data.personal.identityNumber = '110101199001011234';
  synchronizeStandardPolicies(data);
  expect(pendingNonsensitiveSources(data).some((ref) => ref.field === 'fullName')).toBe(true);
  expect(pendingProfileSensitiveSources(data).some((ref) => ref.field === 'identityNumber')).toBe(true);
  expect(fieldTodoReason({ authorizationReason: 'CONFIRMATION_REQUIRED', reasonCode: 'REQUIRES_USER_ACTION' })).toMatch(/确认|拟填写/);
  expect(fieldTodoReason({ authorizationReason: 'UNCONFIRMED', reasonCode: 'REQUIRES_USER_ACTION' })).toMatch(/核对|确认/);
});

it('popup profile-review hint stays out of settle / needs-save primary paths', () => {
  expect(shouldShowPopupProfileReviewHint({ needsSave: 0, pendingSensitive: 20, primaryAction: 'fill_page' })).toBe(true);
  expect(shouldShowPopupProfileReviewHint({ needsSave: 0, pendingSensitive: 20, primaryAction: 'open_pending' })).toBe(false);
  expect(shouldShowPopupProfileReviewHint({ needsSave: 3, pendingSensitive: 20, primaryAction: 'fill_page' })).toBe(false);
  expect(shouldShowPopupProfileReviewHint({ needsSave: 0, pendingSensitive: 0, primaryAction: 'fill_page' })).toBe(false);
});

it('popup primary button follows the single-CTA matrix', () => {
  const data = createProfileDraft();
  data.personal.fullName = '张三';
  synchronizeStandardPolicies(data);
  expect(popupReadiness({
    hasProfiles: true, active: data, injectable: true, pageMessage: null, unreadable: false,
    busy: false, running: false, lastPhase: null, planned: null, hasFields: false,
  }).primaryAction).toBe('save_profile');

  grantNonSensitiveAutoFacts(data);
  expect(popupReadiness({
    hasProfiles: true, active: data, injectable: true, pageMessage: null, unreadable: false,
    busy: false, running: false, lastPhase: null, planned: null, hasFields: false,
  })).toMatchObject({ primaryAction: 'fill_page', primaryLabel: '填写本页', headline: '' });

  expect(popupReadiness({
    hasProfiles: true, active: data, injectable: true, pageMessage: null, unreadable: false,
    busy: false, running: false, lastPhase: 'planned', planned: 12, hasFields: true,
  })).toMatchObject({ primaryAction: 'fill_planned', primaryLabel: '填写这 12 项', headline: '将尝试填写 12 项（相同则跳过）' });

  expect(popupReadiness({
    hasProfiles: true, active: data, injectable: true, pageMessage: null, unreadable: false,
    busy: false, running: false, lastPhase: 'planned', planned: 0, hasFields: true,
  }).primaryAction).toBe('open_reasons');
});

it('empty fill CTA prefers save then missing then review', () => {
  expect(emptyFillCta([{ reasonCode: 'REQUIRES_USER_ACTION', authorizationReason: 'UNCONFIRMED' }])).toBe('save_profile');
  expect(emptyFillCta([{ reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' }])).toBe('edit_missing');
  expect(emptyFillCta([{ reasonCode: 'NO_MATCH' }])).toBe('open_review');
});

it('fill source summary is quiet without drafts; contrasts saved vs drafts when needed', () => {
  expect(fillSourceSummary({ activeName: null, versionLabel: null, linkedDraftCount: 0 })).toEqual({
    badge: null,
    line: '请选择履历后再填写。编辑中的草稿不会用于填写。',
    draftNote: null,
  });
  expect(fillSourceSummary({ activeName: '甲', versionLabel: 'V3', linkedDraftCount: 0 })).toEqual({
    badge: null,
    line: null,
    draftNote: null,
  });
  expect(fillSourceSummary({ activeName: '甲', versionLabel: 'V3', linkedDraftCount: 2 })).toEqual({
    badge: null,
    line: '本次用已保存的 V3。编辑器里还有 2 份未保存草稿，不会用于填写。切换后请重新扫描。',
    draftNote: null,
  });
  expect(linkedDraftCountForProfile([{ profileId: 'p1' }, { profileId: 'p2' }, { profileId: 'p1' }], 'p1')).toBe(2);
});

it('single-field retry is only for retryable unwritten rows with a source', () => {
  expect(RETRY_ONE_FIELD_LABEL).toBe('再试这一项');
  expect(canRetryOneField({
    outcome: 'pending', reasonCode: 'TIMEOUT', source: { section: 'personal', field: 'birthDate' },
  })).toBe(true);
  expect(canRetryOneField({
    outcome: 'pending', reasonCode: 'TIMEOUT', source: null,
  })).toBe(false);
  expect(canRetryOneField({
    outcome: 'pending', reasonCode: 'NO_MATCH', source: { section: 'personal', field: 'fullName' },
  })).toBe(false);
  expect(canRetryOneField({
    outcome: 'pending', reasonCode: 'TIMEOUT', source: { section: 'personal', field: 'birthDate' }, userResolved: 'page-done',
  })).toBe(false);
  expect(canRetryOneField({
    outcome: 'pending', reasonCode: 'TIMEOUT', source: { section: 'personal', field: 'birthDate' },
  }, true)).toBe(false);
});
