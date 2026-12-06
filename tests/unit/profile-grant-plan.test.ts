import { describe, expect, it } from 'vitest';
import { createEmptyState } from '../../src/background/migrations';
import { createProfile, importProfile } from '../../src/background/profiles';
import { planRun } from '../../src/background/planner';
import { createProfileDraft, resetImportedFacts } from '../../src/shared/profile-draft';
import { fieldDescriptorSchema, scanResultSchema } from '../../src/shared/protocol';
import { normalizeLabel } from '../../src/shared/normalize';
import type { ProfileFile } from '../../src/shared/types';

function scanFor(...labels: string[]) {
  const descriptors = labels.map((label, index) => fieldDescriptorSchema.parse({
    fieldId: `field-${index}`, section: 'personal', sectionInstanceId: 'personal', recordInstanceId: null,
    label, normalizedLabel: normalizeLabel(label), nameHint: null, placeholderHint: null, controlKind: 'text',
    required: false, disabled: false, readOnly: false, visible: true, empty: true, maxLength: null, options: [],
    semanticFingerprint: `field-${index}`, datePart: null, datePrecision: null, datePresentValue: null,
    degreeHint: null, recordIdentityHint: null, unsupportedReason: null, sensitive: false,
  }));
  return scanResultSchema.parse({
    origin: 'https://wepie.jobs.feishu.cn', routeKey: '/resume', pageTitle: '微派', descriptors,
    recordInstances: [], addActions: [], adapterBindings: [], orderFallbackSections: [], jobCandidate: null,
    adapterId: 'feishu', adapterVersion: 1, truncated: false, truncationReason: null, formFingerprint: 'verify',
  });
}

describe('Phase1 授信后规划可填', () => {
  it('正式创建后姓名/邮箱可规划；证件号仍需确认；纯导入仍不可填', () => {
    const draft = createProfileDraft();
    draft.personal.fullName = '虚构检测用户';
    draft.personal.email = 'verify@example.com';
    draft.personal.identityNumber = '110101199001011234';
    const created = createProfile(createEmptyState(), '检测履历', draft);
    const profile = created.state.profiles[0]!;
    const scan = scanFor('姓名', '邮箱', '证件号码');
    const planned = planRun({ scan, profile, rules: [] });
    expect(planned.actions.map((action) => action.fieldId).sort()).toEqual(['field-0', 'field-1']);
    expect(planned.results.find((item) => item.fieldId === 'field-2')).toMatchObject({
      outcome: 'pending',
      authorizationReason: expect.stringMatching(/UNCONFIRMED|CONFIRMATION_REQUIRED/),
    });

    const file: ProfileFile = {
      kind: 'applygo-profile', schemaVersion: 2, profileId: 'import-verify', profileVersionId: 'import-verify-v1',
      name: '导入检测', createdAt: '2026-11-20T00:00:00.000Z',
      source: { type: 'import', status: 'user-reviewed', note: null }, data: structuredClone(draft),
    };
    resetImportedFacts(file.data);
    file.data.fieldAuthorizations.find((policy) => policy.source.field === 'fullName')!.confirmedAt = '2026-11-20T00:00:00.000Z';
    const imported = importProfile(createEmptyState(), file, 'reject').state.profiles[0]!;
    const blocked = planRun({ scan: scanFor('姓名', '邮箱'), profile: imported, rules: [] });
    expect(blocked.actions).toEqual([]);
    expect(blocked.results.every((item) => item.authorizationReason === 'UNCONFIRMED')).toBe(true);
  });
});
