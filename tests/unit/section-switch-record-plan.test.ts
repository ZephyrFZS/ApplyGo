import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { profileFileImportSchema } from '../../src/shared/schemas';
import { synchronizeStandardPolicies } from '../../src/shared/profile-draft';
import { planRun } from '../../src/background/planner';
import { normalizeLabel } from '../../src/shared/normalize';
import type { FieldDescriptor, ProfileFile } from '../../src/shared/types';
import type { ScanResult } from '../../src/shared/protocol';

// Reproduces the live 106 metadata: a section checkbox and the real work card
// have separate instance IDs, but the checkbox explicitly binds to personal.
function setup() {
  const profile = profileFileImportSchema.parse(JSON.parse(readFileSync('fixtures/profile.demo.json', 'utf8'))) as ProfileFile;
  profile.data.workExperiences = profile.data.workExperiences!.slice(0, 1);
  synchronizeStandardPolicies(profile.data);
  profile.data.fieldAuthorizations.forEach(p => { p.confirmedAt = profile.createdAt; });
  const fields = [['switch', '没有工作经历'], ['company', '公司名称'], ['title', '职位名称'], ['startDate', '开始时间'], ['endDate', '结束时间'], ['description', '描述']];
  const descriptors: FieldDescriptor[] = fields.map(([field, label]) => ({
    fieldId: field!, label: label!, normalizedLabel: normalizeLabel(label!), section: 'workExperiences', sectionInstanceId: 'work',
    recordInstanceId: field === 'switch' ? 'section-switch' : 'work-card', controlKind: field === 'switch' ? 'checkbox' : 'text',
    nameHint: null, placeholderHint: null, required: false, disabled: false, readOnly: false, visible: true, empty: true,
    maxLength: null, options: [], semanticFingerprint: field!, datePart: null, datePrecision: null, datePresentValue: null,
    degreeHint: null, recordIdentityHint: null, unsupportedReason: null, sensitive: false,
  }));
  const scan: ScanResult = {
    origin: 'http://127.0.0.1:4173', routeKey: '/work.html', pageTitle: '虚构', descriptors,
    recordInstances: ['section-switch', 'work-card'].map((id, order) => ({ section: 'workExperiences', sectionInstanceId: 'work', recordInstanceId: id, degreeHint: null, identityHint: null, order })),
    adapterBindings: fields.map(([field]) => field === 'switch' ? { fieldId: field!, section: 'personal', field: 'noWorkExperience' } : { fieldId: field!, section: 'workExperiences', field: field! }),
    orderFallbackSections: ['workExperiences'], addActions: [{ section: 'workExperiences', sectionInstanceId: 'work', label: '添加' }],
    adapterId: 'feishu-jobs-atsx', jobCandidate: null, truncated: false, truncationReason: null, formFingerprint: 'work-switch',
  };
  return { profile, scan, run: () => planRun({ profile, scan, rules: [] }) };
}

describe('分区开关不占用重复经历来源', () => {
  it('保留开关原授权，五个真实工作字段绑定唯一来源', () => {
    const f = setup(); const before = structuredClone(f.profile); const p = f.run();
    expect(p.actions.filter(a => a.source.section === 'workExperiences')).toHaveLength(5);
    expect(p.actions.every(a => a.source.recordId === f.profile.data.workExperiences![0]!.id)).toBe(true);
    expect(p.results.find(r => r.fieldId === 'switch')?.outcome).toBe('pending');
    expect(p.excessEmptyRecordInstanceIds).toEqual([]); expect(f.profile).toEqual(before);
  });
  it('只有分区开关时仍正确计算缺少的一张工作卡', () => {
    const f = setup(); f.scan.descriptors = f.scan.descriptors.slice(0, 1); f.scan.recordInstances = f.scan.recordInstances.slice(0, 1);
    expect(f.run().addRequests).toEqual([{ section: 'workExperiences', sectionInstanceId: 'work', count: 1 }]);
  });
  it('未知开关没有可信绑定时不猜测排除', () => {
    const f = setup(); f.scan.adapterBindings = f.scan.adapterBindings.filter(b => b.fieldId !== 'switch');
    expect(f.run().actions.filter(a => a.source.section === 'workExperiences')).toHaveLength(0);
  });
  it('真实记录中混有个人开关仍保留整张记录', () => {
    const f = setup(); f.scan.descriptors[0]!.recordInstanceId = 'work-card'; f.scan.recordInstances = f.scan.recordInstances.slice(1);
    expect(f.run().actions.filter(a => a.source.section === 'workExperiences')).toHaveLength(5);
  });
});
