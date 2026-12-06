import { synchronizeStandardPolicies } from '../../src/shared/profile-draft';
import { profileFileImportSchema } from '../../src/shared/schemas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ProfileFile } from '../../src/shared/types';
import type { ScanResult } from '../../src/shared/protocol';
import { scanResultSchema } from '../../src/shared/protocol';
import { planFieldRetry, planRun } from '../../src/background/planner';
import { fieldFingerprint, formFingerprint } from '../../src/shared/fingerprints';
import { normalizeLabel } from '../../src/shared/normalize';
import type { ControlKind, FieldDescriptor, FieldOption } from '../../src/shared/types';

const root = path.resolve(__dirname, '../..');
const demoProfile = profileFileImportSchema.parse(JSON.parse(readFileSync(path.join(root, 'fixtures/profile.demo.json'), 'utf8'))) as ProfileFile;

// These planner fixtures represent explicitly reviewed fictional facts.
synchronizeStandardPolicies(demoProfile.data);
for (const policy of demoProfile.data.fieldAuthorizations) policy.confirmedAt = demoProfile.createdAt;

/* ------------------------------ 存储：写入队列 ------------------------------ */

interface FakeStorage {
  data: Record<string, unknown>;
  setCalls: number;
}

function installFakeChrome(): FakeStorage {
  const store: FakeStorage = { data: {}, setCalls: 0 };
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: store.data[key] }),
        set: async (items: Record<string, unknown>) => {
          store.setCalls += 1;
          Object.assign(store.data, JSON.parse(JSON.stringify(items)));
        },
        getBytesInUse: async () => JSON.stringify(store.data).length,
        setAccessLevel: async () => undefined,
      },
    },
  };
  return store;
}

describe('U11 存储写入：revision 校验与 mutation 去重', () => {
  beforeEach(() => { vi.resetModules(); });
  afterEach(async () => { (await import('../../src/background/storage')).__resetForTests(); });

  it('重复的 requestId 不会重复写入', async () => {
    installFakeChrome();
    const storage = await import('../../src/background/storage');
    storage.__resetForTests();
    await storage.setupVault('fictional-test-vault-pass');

    const first = await storage.mutate({ requestId: 'req-1' }, ({ state }) => ({
      state: { ...state, settings: { timezone: 'Asia/Tokyo' } },
      data: 'first',
    }));
    expect(first).toBe('first');
    const revisionAfterFirst = (await storage.getState()).revision;

    const retry = await storage.mutate({ requestId: 'req-1' }, ({ state }) => ({
      state: { ...state, settings: { timezone: 'Europe/Paris' } },
      data: 'second',
    }));
    expect(retry).toBeUndefined();
    const state = await storage.getState();
    expect(state.revision).toBe(revisionAfterFirst);
    expect(state.settings.timezone).toBe('Asia/Tokyo');
  });

  it('expectedRevision 不一致时拒绝写入并提示重新载入', async () => {
    installFakeChrome();
    const storage = await import('../../src/background/storage');
    storage.__resetForTests();
    await storage.setupVault('fictional-test-vault-pass');

    await storage.mutate({ requestId: 'req-a' }, ({ state }) => ({ state, data: null }));
    await expect(
      storage.mutate({ requestId: 'req-b', expectedRevision: 0 }, ({ state }) => ({ state, data: null })),
    ).rejects.toThrow(/重新载入/);
  });

  it('写入前校验失败时保留上一次成功的数据', async () => {
    const store = installFakeChrome();
    const storage = await import('../../src/background/storage');
    storage.__resetForTests();
    await storage.setupVault('fictional-test-vault-pass');

    await storage.mutate({ requestId: 'ok-1' }, ({ state }) => ({
      state: { ...state, profiles: [demoProfile] },
      data: null,
    }));
    const setsAfterValid = store.setCalls;

    await expect(
      storage.mutate({ requestId: 'bad-1' }, ({ state }) => ({
        state: { ...state, activeProfileVersionId: 42 as unknown as string },
        data: null,
      })),
    ).rejects.toThrow(/校验失败/);

    expect(store.setCalls).toBe(setsAfterValid);
    expect((await storage.getState()).profiles).toHaveLength(1);
  });

  it('损坏的存储进入只读状态，不清空数据', async () => {
    const store = installFakeChrome();
    store.data['applykit.state.v1'] = { schemaVersion: 1, revision: 'not-a-number' };
    const storage = await import('../../src/background/storage');
    storage.__resetForTests();

    await expect(storage.getState()).rejects.toThrow();
    await expect(storage.setupVault('fictional-test-vault-pass')).rejects.toThrow();
    expect(storage.getUnreadable()).not.toBeNull();
    expect(store.data['applykit.state.v1']).toEqual({ schemaVersion: 1, revision: 'not-a-number' });
  });
});

/* --------------------------------- 计划生成 --------------------------------- */

function descriptor(options: {
  fieldId: string;
  label: string;
  section?: FieldDescriptor['section'];
  controlKind?: ControlKind;
  options?: FieldOption[];
  recordInstanceId?: string | null;
  empty?: boolean;
  datePart?: FieldDescriptor['datePart'];
  sensitive?: boolean;
}): FieldDescriptor {
  const section = options.section ?? 'unknown';
  const controlKind = options.controlKind ?? 'text';
  const opts = options.options ?? [];
  return {
    fieldId: options.fieldId,
    section,
    sectionInstanceId: 'sec-0',
    recordInstanceId: options.recordInstanceId ?? null,
    label: options.label,
    normalizedLabel: normalizeLabel(options.label),
    nameHint: null,
    placeholderHint: null,
    controlKind,
    required: false,
    disabled: false,
    readOnly: false,
    visible: true,
    empty: options.empty ?? true,
    maxLength: null,
    options: opts,
    semanticFingerprint: fieldFingerprint({ section, label: normalizeLabel(options.label), controlKind, options: opts, nameHint: null }),
    datePart: options.datePart ?? null,
    datePrecision: null,
    datePresentValue: null,
    degreeHint: null,
    recordIdentityHint: null,
    unsupportedReason: null,
    sensitive: options.sensitive ?? false,
  };
}

function scanOf(descriptors: FieldDescriptor[], over: Partial<ScanResult> = {}): ScanResult {
  return {
    routeKey: '/basic.html',
    origin: 'http://127.0.0.1:4173',
    pageTitle: '演示',
    descriptors,
    recordInstances: [],
    addActions: [],
    adapterBindings: [],
    orderFallbackSections: [],
    jobCandidate: null,
    adapterId: 'applygo-demo',
    truncated: false,
    truncationReason: null,
    formFingerprint: formFingerprint(descriptors),
    ...over,
  };
}

describe('计划生成', () => {
  it('未展开分区的诊断进入报告提示，但不生成新增或填入动作', () => {
    const diagnostics = ['教育经历尚未展开字段，请先在网页添加经历，再重新扫描；本轮未自动点击添加。'];
    const scan = scanResultSchema.parse(scanOf([], { diagnostics }));
    const plan = planRun({ scan, profile: demoProfile, rules: [] });
    expect(plan.recordBindingNotes).toEqual(diagnostics);
    expect(plan.actions).toEqual([]);
    expect(plan.addRequests).toEqual([]);
    expect(scanResultSchema.safeParse(scanOf([])).success).toBe(true);
    expect(scanResultSchema.safeParse(scanOf([], { diagnostics: Array(31).fill('提示') })).success).toBe(false);
  });

  it('每个字段落在且仅落在一个结果中，动作与待处理项之和等于字段数', () => {
    const descriptors = [
      descriptor({ fieldId: 'f1', label: '姓名', section: 'personal' }),
      descriptor({ fieldId: 'f2', label: 'GitHub', section: 'personal' }),
      descriptor({ fieldId: 'f3', label: '出生日期', section: 'personal', controlKind: 'date' }),
      descriptor({ fieldId: 'f4', label: '未知标签', section: 'personal' }),
      descriptor({ fieldId: 'f5', label: '自我介绍', controlKind: 'textarea' }),
    ];
    const plan = planRun({ scan: scanOf(descriptors), profile: demoProfile, rules: [] });
    expect(plan.actions.length + plan.results.length).toBe(descriptors.length);
    const ids = [...plan.actions.map((a) => a.fieldId), ...plan.results.map((r) => r.fieldId)];
    expect(new Set(ids).size).toBe(descriptors.length);
    expect(plan.actions.map((action) => action.fieldId).sort()).toEqual(['f1', 'f3', 'f5']);
    expect(plan.results.find((r) => r.fieldId === 'f2')?.reasonCode).toBe('SOURCE_MISSING');
    expect(plan.actions.find((action) => action.fieldId === 'f3')?.value).toBe('2002-04-15');
    expect(plan.results.find((r) => r.fieldId === 'f4')?.reasonCode).toBe('NO_MATCH');
  });

  it('默认不覆盖已有内容：动作的 overwrite 为 false', () => {
    const descriptors = [descriptor({ fieldId: 'f1', label: '姓名', section: 'personal', empty: false })];
    const plan = planRun({ scan: scanOf(descriptors), profile: demoProfile, rules: [] });
    expect(plan.actions[0]?.overwrite).toBe(false);
  });

  it('敏感字段即使已核对且适配器精确绑定也需要单次确认', () => {
    const idField = descriptor({ fieldId: 'id-number', label: '证件号码', section: 'personal', sensitive: true });
    const exact = planRun({
      scan: scanOf([idField], {
        adapterId: 'beisen-zhiye-phoenix',
        adapterBindings: [{ fieldId: 'id-number', section: 'personal', field: 'identityNumber' }],
      }),
      profile: demoProfile,
      rules: [],
    });
    expect(exact.actions).toEqual([]);
    expect(exact.results[0]).toMatchObject({ reasonCode: 'REQUIRES_USER_ACTION' });
    const once = planFieldRetry({ scan: scanOf([idField], { adapterId: 'beisen-zhiye-phoenix', adapterBindings: [{ fieldId: 'id-number', section: 'personal', field: 'identityNumber' }] }), profile: demoProfile, fieldId: 'id-number', source: { section: 'personal', field: 'identityNumber' }, overwriteExisting: false, confirmedOnce: true });
    expect(once.actions[0]).toMatchObject({ value: '320000200001010000' });

    const generic = planRun({ scan: scanOf([idField]), profile: demoProfile, rules: [] });
    expect(generic.actions).toEqual([]);
    expect(generic.results).toEqual([
      expect.objectContaining({ fieldId: 'id-number', reasonCode: 'REQUIRES_USER_ACTION' }),
    ]);

    const manualOverride = planRun({
      scan: scanOf([idField], {
        adapterId: 'beisen-zhiye-phoenix',
        adapterBindings: [{ fieldId: 'id-number', section: 'personal', field: 'identityNumber' }],
      }),
      profile: demoProfile,
      rules: [],
      manualBindings: new Map([['id-number', { section: 'personal', field: 'email' }]]),
    });
    expect(manualOverride.actions).toEqual([]);
    expect(manualOverride.results).toEqual([
      expect.objectContaining({ fieldId: 'id-number', reasonCode: 'REQUIRES_USER_ACTION' }),
    ]);
  });

  it('两段教育按学历层级分别绑定，不串位', () => {
    const descriptors = [
      descriptor({ fieldId: 'm-school', label: '学校', section: 'education', recordInstanceId: 'edu-0' }),
      descriptor({ fieldId: 'm-major', label: '专业', section: 'education', recordInstanceId: 'edu-0' }),
      descriptor({ fieldId: 'b-school', label: '学校', section: 'education', recordInstanceId: 'edu-1' }),
      descriptor({ fieldId: 'b-major', label: '专业', section: 'education', recordInstanceId: 'edu-1' }),
    ];
    const scan = scanOf(descriptors, {
      recordInstances: [
        { section: 'education', sectionInstanceId: 'sec-0', recordInstanceId: 'edu-0', degreeHint: 'master', identityHint: null, order: 0 },
        { section: 'education', sectionInstanceId: 'sec-1', recordInstanceId: 'edu-1', degreeHint: 'bachelor', identityHint: null, order: 1 },
      ],
    });
    const plan = planRun({ scan, profile: demoProfile, rules: [] });
    const byId = new Map(plan.actions.map((action) => [action.fieldId, action]));
    expect(byId.get('m-school')?.value).toBe('示例理工大学');
    expect(byId.get('m-major')?.value).toBe('软件工程');
    expect(byId.get('b-school')?.value).toBe('示例工程学院');
    expect(byId.get('b-major')?.value).toBe('计算机科学与技术');
  });

  it('页面记录少于履历且有新增按钮时请求新增，数量不超过缺口', () => {
    const descriptors = [
      descriptor({ fieldId: 'p-name', label: '项目名称', section: 'projects', recordInstanceId: 'proj-0' }),
      descriptor({ fieldId: 'p-role', label: '项目职责', section: 'projects', recordInstanceId: 'proj-0' }),
    ];
    const scan = scanOf(descriptors, {
      recordInstances: [
        { section: 'projects', sectionInstanceId: 'sec-0', recordInstanceId: 'proj-0', degreeHint: null, identityHint: null, order: 0 },
      ],
      addActions: [{ section: 'projects', sectionInstanceId: 'sec-0', label: '新增项目经历' }],
      orderFallbackSections: ['projects'],
    });
    const plan = planRun({ scan, profile: demoProfile, rules: [] });
    expect(plan.addRequests).toEqual([{ section: 'projects', sectionInstanceId: 'sec-0', count: 1 }]);
  });

  it('页面记录已经足够时不再请求新增（重复运行不会重复新增）', () => {
    const descriptors = [
      descriptor({ fieldId: 'p1', label: '项目名称', section: 'projects', recordInstanceId: 'proj-0' }),
      descriptor({ fieldId: 'p2', label: '项目名称', section: 'projects', recordInstanceId: 'proj-1' }),
    ];
    const scan = scanOf(descriptors, {
      recordInstances: [
        { section: 'projects', sectionInstanceId: 'sec-0', recordInstanceId: 'proj-0', degreeHint: null, identityHint: null, order: 0 },
        { section: 'projects', sectionInstanceId: 'sec-0', recordInstanceId: 'proj-1', degreeHint: null, identityHint: null, order: 1 },
      ],
      addActions: [{ section: 'projects', sectionInstanceId: 'sec-0', label: '新增项目经历' }],
      orderFallbackSections: ['projects'],
    });
    const plan = planRun({ scan, profile: demoProfile, rules: [] });
    expect(plan.addRequests).toHaveLength(0);
  });

  it('网页多出的完全空白经历保留结果但按记录标记为可折叠提示', () => {
    const descriptors = ['edu-0', 'edu-1', 'edu-2'].map((recordInstanceId, index) => descriptor({
      fieldId: `school-${index}`,
      label: '学校名称',
      section: 'education',
      recordInstanceId,
    }));
    const scan = scanOf(descriptors, {
      recordInstances: ['edu-0', 'edu-1', 'edu-2'].map((recordInstanceId, order) => ({
        section: 'education' as const,
        sectionInstanceId: 'sec-0',
        recordInstanceId,
        degreeHint: null,
        identityHint: null,
        order,
      })),
      orderFallbackSections: ['education'],
    });
    const plan = planRun({ scan, profile: demoProfile, rules: [] });
    expect(plan.excessEmptyRecordInstanceIds).toEqual(['edu-2']);
    expect(plan.recordBindingNotes).toContain(
      '教育经历：网页多出 1 条完全空白的记录，履历中没有对应经历；详情已按记录折叠，请在网页删除空记录或手动补充。',
    );
    expect(plan.results).toEqual([
      expect.objectContaining({ fieldId: 'school-2', reasonCode: 'SOURCE_MISSING' }),
    ]);
  });

  it('网页已经勾选至今时不再重复报告同一条记录的空结束日期', () => {
    const endDate = descriptor({
      fieldId: 'project-end',
      label: '结束时间',
      section: 'projects',
      controlKind: 'date-picker',
      recordInstanceId: 'project-0',
    });
    const checkedPresent = {
      ...descriptor({
        fieldId: 'project-present',
        label: '结束时间至今',
        section: 'projects',
        controlKind: 'checkbox',
        recordInstanceId: 'project-0',
        empty: false,
      }),
      disabled: true,
    };
    const scan = scanOf([endDate, checkedPresent], {
      recordInstances: [{
        section: 'projects',
        sectionInstanceId: 'sec-0',
        recordInstanceId: 'project-0',
        degreeHint: null,
        identityHint: null,
        order: 0,
      }],
      orderFallbackSections: ['projects'],
    });
    const plan = planRun({ scan, profile: demoProfile, rules: [] });
    expect(plan.results.map((result) => result.fieldId)).toEqual(['project-present']);
  });

  it('本轮计划勾选至今也会去掉同记录无来源的禁用结束日期提示', () => {
    const endDate = {
      ...descriptor({
        fieldId: 'project-end',
        label: '结束时间',
        section: 'projects',
        controlKind: 'date-picker',
        recordInstanceId: 'project-0',
        datePart: { edge: 'end' as const, unit: 'month' as const },
      }),
      disabled: true,
    };
    const present = descriptor({
      fieldId: 'project-present',
      label: '结束时间至今',
      section: 'projects',
      controlKind: 'checkbox',
      recordInstanceId: 'project-0',
    });
    const scan = scanOf([endDate, present], {
      adapterBindings: [
        { fieldId: 'project-end', section: 'projects', field: 'endDate' },
        { fieldId: 'project-present', section: 'projects', field: 'endDate' },
      ],
      recordInstances: [{
        section: 'projects',
        sectionInstanceId: 'sec-0',
        recordInstanceId: 'project-0',
        degreeHint: null,
        identityHint: null,
        order: 0,
      }],
      orderFallbackSections: ['projects'],
    });
    const plan = planRun({ scan, profile: demoProfile, rules: [] });
    expect(plan.actions).toEqual([
      expect.objectContaining({ fieldId: 'project-present', kind: 'checkbox', value: true }),
    ]);
    expect(plan.results.map((result) => result.fieldId)).not.toContain('project-end');
  });

  it('计划里不含任何模型调用或可执行片段', () => {
    const descriptors = [descriptor({ fieldId: 'f1', label: '姓名', section: 'personal' })];
    const plan = planRun({ scan: scanOf(descriptors), profile: demoProfile, rules: [] });
    const serialized = JSON.stringify(plan.actions);
    expect(serialized).not.toMatch(/function|=>|javascript:|querySelector/);
  });
});


describe('手动重试的来源和值保持一致', () => {
  const target = descriptor({ fieldId: 'school', label: '学校', section: 'education', recordInstanceId: 'edu-slot' });
  const scan = scanOf([target], {
    recordInstances: [{ section: 'education', sectionInstanceId: 'sec-0', recordInstanceId: 'edu-slot', degreeHint: null, identityHint: null, order: 0 }],
    orderFallbackSections: ['education'],
  });
  it('选定第二条经历时读取第二条的值，不仅替换报告中的 ID', () => {
    const selected = demoProfile.data.education[1]!;
    const plan = planFieldRetry({ scan, profile: demoProfile, fieldId: 'school', source: { section: 'education', recordId: selected.id, field: 'school' }, overwriteExisting: false });
    expect(plan.actions).toEqual([expect.objectContaining({ source: { section: 'education', recordId: selected.id, field: 'school' }, value: selected.school })]);
    expect(plan.actions[0]!.value).not.toBe(demoProfile.data.education[0]!.school);
  });
  it('选定不存在的经历时不回退到第一条', () => {
    const plan = planFieldRetry({ scan, profile: demoProfile, fieldId: 'school', source: { section: 'education', recordId: 'deleted', field: 'school' }, overwriteExisting: false });
    expect(plan.actions).toHaveLength(0);
    expect(plan.results[0]?.reasonCode).toBe('SOURCE_MISSING');
  });
  it('指定另一条经历也不能绕过敏感字段保护', () => {
    const plan = planFieldRetry({ scan: { ...scan, descriptors: [{ ...target, sensitive: true }] }, profile: demoProfile, fieldId: 'school', source: { section: 'education', recordId: demoProfile.data.education[1]!.id, field: 'school' }, overwriteExisting: true });
    expect(plan.actions).toHaveLength(0);
    expect(plan.results[0]?.reasonCode).toBe('REQUIRES_USER_ACTION');
  });
});


describe('V2 标准字段策略即时生效', () => {
  it.each([
    { fillPolicy: 'manual' as const },
    { fillPolicy: 'confirm' as const },
    { confirmedAt: null },
    { sensitive: true },
    { applicableDomains: ['other.example.com'] },
  ])('自动计划和手动重试不能忽略配置 %j', (overrides) => {
    const profile = structuredClone(demoProfile);
    profile.data.fieldAuthorizations = [{ source: { section: 'personal', field: 'fullName' }, fillPolicy: 'auto', confirmedAt: '2026-11-18T00:00:00.000Z', sensitive: false, decisionField: false, applicableDomains: [], ...overrides }];
    const scan = scanOf([descriptor({ fieldId: 'name', label: '姓名', section: 'personal' })]);
    const plan = planRun({ scan, profile, rules: [] });
    expect(plan.actions).toHaveLength(0);
    expect(plan.results[0]?.reasonCode).toBe('REQUIRES_USER_ACTION');
    const retry = planFieldRetry({ scan, profile, fieldId: 'name', source: { section: 'personal', field: 'fullName' }, overwriteExisting: true });
    expect(retry.actions).toHaveLength(0);
  });
  it('已确认的普通字段允许 auto，但不能降低敏感字段下限', () => {
    const profile = structuredClone(demoProfile);
    const base = { fillPolicy: 'auto' as const, confirmedAt: '2026-11-18T00:00:00.000Z', sensitive: false, decisionField: false, applicableDomains: [] };
    profile.data.fieldAuthorizations = [
      { source: { section: 'personal', field: 'fullName' }, ...base },
      { source: { section: 'personal', field: 'identityNumber' }, ...base },
    ];
    const scan = scanOf([
      descriptor({ fieldId: 'name', label: '姓名', section: 'personal' }),
      descriptor({ fieldId: 'id', label: '证件号码', section: 'personal', sensitive: true }),
    ], { adapterBindings: [{ fieldId: 'id', section: 'personal', field: 'identityNumber' }] });
    const plan = planRun({ scan, profile, rules: [] });
    expect(plan.actions.map((action) => action.fieldId)).toEqual(['name']);
    expect(plan.results[0]?.reasonCode).toBe('REQUIRES_USER_ACTION');
  });
});

describe('自定义答案匹配与授权', () => {
  const policy = { fillPolicy: 'auto' as const, confirmedAt: '2026-11-18T00:00:00.000Z', sensitive: false, decisionField: false, applicableDomains: [] as string[] };
  function setup() {
    const profile = structuredClone(demoProfile);
    profile.data.customFields = [{ ...policy, id: 'count', label: '任务次数', aliases: ['执行次数'], type: 'number', value: 0 }];
    const scan = scanOf([descriptor({ fieldId: 'count-control', label: '执行次数' })]);
    return { profile, scan };
  }
  it('精确别名匹配读取稳定 ID 的 0 值', () => {
    const { profile, scan } = setup();
    const plan = planRun({ profile, scan, rules: [] });
    expect(plan.actions).toEqual([expect.objectContaining({ source: { section: 'customFields', recordId: 'count', field: 'value' }, value: '0' })]);
  });
  it.each([{ fillPolicy: 'manual' as const }, { fillPolicy: 'confirm' as const }, { confirmedAt: null }, { sensitive: true }, { decisionField: true }, { applicableDomains: ['elsewhere.example.com'] }])('自动和手动重试遵循同一授权 %j', (overrides) => {
    const { profile, scan } = setup();
    Object.assign(profile.data.customFields[0]!, overrides);
    expect(planRun({ profile, scan, rules: [] }).actions).toHaveLength(0);
    expect(planFieldRetry({ profile, scan, fieldId: 'count-control', source: { section: 'customFields', recordId: 'count', field: 'value' }, overwriteExisting: true }).actions).toHaveLength(0);
  });
  it('自定义答案 false 可以选择否，不当成缺失', () => {
    const { profile } = setup();
    profile.data.customFields = [{ ...policy, id: 'can', label: '是否参加活动', aliases: [], type: 'boolean', value: false }];
    const scan = scanOf([descriptor({ fieldId: 'bool', label: '是否参加活动', controlKind: 'select', options: [{ label: '是', value: 'yes' }, { label: '否', value: 'no' }] })]);
    expect(planRun({ profile, scan, rules: [] }).actions[0]?.value).toBe('no');
  });
  it('多个自定义候选及与标准字段冲突均不自动选择', () => {
    const { profile, scan } = setup();
    profile.data.customFields.push({ ...profile.data.customFields[0]!, id: 'another' });
    expect(planRun({ profile, scan, rules: [] }).results[0]?.reasonCode).toBe('AMBIGUOUS_FIELD');
    profile.data.customFields = [{ ...policy, id: 'name', label: '姓名', aliases: [], type: 'text', value: '不能覆盖的自定义值' }];
    const name = scanOf([descriptor({ fieldId: 'name', label: '姓名', section: 'personal' })]);
    expect(planRun({ profile, scan: name, rules: [] }).results[0]?.reasonCode).toBe('AMBIGUOUS_FIELD');
  });
  it('历史映射保留自定义 ID，且不能跨档案或绕过删除', () => {
    const { profile, scan } = setup();
    const rule = { id: 'r', origin: scan.origin, routeKey: scan.routeKey, formFingerprint: scan.formFingerprint, section: 'customFields' as const, fieldLabel: '执行次数', controlKind: 'text' as const, fieldFingerprint: scan.descriptors[0]!.semanticFingerprint, sourceField: 'value', recordSelector: { kind: 'record' as const, profileId: profile.profileId, recordId: 'count' }, createdAt: profile.createdAt, updatedAt: profile.createdAt, lastVerifiedAt: profile.createdAt };
    expect(planRun({ profile, scan, rules: [rule] }).actions[0]?.source.recordId).toBe('count');
    expect(planRun({ profile: { ...profile, profileId: 'different' }, scan, rules: [rule] }).results[0]?.reasonCode).toBe('RULE_STALE');
    profile.data.customFields = [];
    expect(planRun({ profile, scan, rules: [rule] }).results[0]?.reasonCode).toBe('RULE_STALE');
  });
  it('自定义年月不能补成具体日；日期精度规则继续生效', () => {
    const { profile } = setup();
    profile.data.customFields = [{ ...policy, id: 'date', label: '活动日期', aliases: [], type: 'date', value: { year: 2026, month: 11 } }];
    const scan = scanOf([descriptor({ fieldId: 'date', label: '活动日期', controlKind: 'date' })]);
    expect(planRun({ profile, scan, rules: [] }).results[0]?.reasonCode).toBe('PRECISION_MISMATCH');
  });
});

describe('单次确认规划只放宽本次确认，不放宽拒绝条件', () => {
  it.each([{ fillPolicy: 'manual' as const }, { confirmedAt: null }, { applicableDomains: ['other.example.com'] }])('确认路径不能绕过 %j', (overrides) => {
    const profile = structuredClone(demoProfile);
    profile.data.customFields = [{ id: 'c', label: '待确认答案', aliases: [], type: 'text', value: '虚构答案', fillPolicy: 'confirm', confirmedAt: '2026-11-18T00:00:00.000Z', sensitive: false, decisionField: false, applicableDomains: [], ...overrides }];
    const scan = scanOf([descriptor({ fieldId: 'c', label: '待确认答案' })]);
    expect(planFieldRetry({ profile, scan, fieldId: 'c', source: { section: 'customFields', recordId: 'c', field: 'value' }, overwriteExisting: false, confirmedOnce: true }).actions).toHaveLength(0);
  });
  it('已核对的 confirm 字段仅在内部单次确认路径生成动作，不修改长期策略', () => {
    const profile = structuredClone(demoProfile);
    profile.data.customFields = [{ id: 'c', label: '待确认答案', aliases: [], type: 'text', value: '虚构答案', fillPolicy: 'confirm', confirmedAt: '2026-11-18T00:00:00.000Z', sensitive: true, decisionField: false, applicableDomains: [] }];
    const scan = scanOf([descriptor({ fieldId: 'c', label: '待确认答案' })]);
    const input = { profile, scan, fieldId: 'c', source: { section: 'customFields' as const, recordId: 'c', field: 'value' }, overwriteExisting: false };
    expect(planFieldRetry(input).actions).toHaveLength(0);
    expect(planFieldRetry({ ...input, confirmedOnce: true }).actions[0]?.value).toBe('虚构答案');
    expect(profile.data.customFields[0]!.fillPolicy).toBe('confirm');
  });
});

describe('无隐式授权回退', () => {
  it('缺失或部分策略的旧档案在自动计划、历史映射和单次重试均不能绕过事实核对', () => {
    const profile = structuredClone(demoProfile); profile.data.fieldAuthorizations = [];
    const field = descriptor({ fieldId: 'legacy-name', label: '姓名', section: 'personal' });
    const scan = scanOf([field]);
    expect(planRun({ scan, profile, rules: [] }).actions).toEqual([]);
    expect(planFieldRetry({ scan, profile, fieldId: field.fieldId, source: { section: 'personal', field: 'fullName' }, overwriteExisting: true, confirmedOnce: true }).actions).toEqual([]);
    const rule = { id: 'old', origin: scan.origin, routeKey: scan.routeKey, formFingerprint: scan.formFingerprint, section: 'personal' as const, fieldLabel: field.label, controlKind: field.controlKind, fieldFingerprint: field.semanticFingerprint, sourceField: 'fullName', recordSelector: { kind: 'single' as const }, createdAt: profile.createdAt, updatedAt: profile.createdAt, lastVerifiedAt: profile.createdAt };
    expect(planRun({ scan, profile, rules: [rule] }).actions).toEqual([]);
    profile.data.fieldAuthorizations = demoProfile.data.fieldAuthorizations.filter((policy) => policy.source.field === 'email');
    expect(planRun({ scan, profile, rules: [] }).actions).toEqual([]);
  });
  it('即使文件把敏感及决策策略降为 auto，后台目录仍要求单次确认', () => {
    const profile = structuredClone(demoProfile);
    for (const policy of profile.data.fieldAuthorizations) { policy.fillPolicy = 'auto'; policy.sensitive = false; policy.decisionField = false; }
    const field = descriptor({ fieldId: 'availability', label: '到岗时间', section: 'preferences' });
    const scan = scanOf([field]);
    expect(planRun({ scan, profile, rules: [] }).actions).toEqual([]);
    expect(planFieldRetry({ scan, profile, fieldId: field.fieldId, source: { section: 'preferences', field: 'availabilityText' }, overwriteExisting: false, confirmedOnce: true }).actions).toHaveLength(1);
  });
});


describe('新增网页经历也受授权约束', () => {
  const scan = scanOf([], { addActions: [{ section: 'projects', sectionInstanceId: 'projects', label: '新增项目' }, { section: 'selfIntroduction', sectionInstanceId: 'intro', label: '新增自我介绍' }] });
  it.each(['missing', 'unconfirmed', 'manual', 'confirm', 'domain'])('%s 策略不能触发新增按钮', (kind) => {
    const profile = structuredClone(demoProfile);
    if (kind === 'missing') profile.data.fieldAuthorizations = [];
    for (const policy of profile.data.fieldAuthorizations) {
      if (kind === 'unconfirmed') policy.confirmedAt = null;
      if (kind === 'manual' || kind === 'confirm') policy.fillPolicy = kind;
      if (kind === 'domain') policy.applicableDomains = ['elsewhere.example.com'];
    }
    expect(planRun({ scan, profile, rules: [] }).addRequests).toEqual([]);
  });
  it('有已核对可自动填写事实时才能新增；部分记录未核对不重新排序或多建空记录', () => {
    const profile = structuredClone(demoProfile);
    expect(planRun({ scan, profile, rules: [] }).addRequests.map((item) => item.section)).toEqual(['projects', 'selfIntroduction']);
    const id = profile.data.projects[0]!.id;
    for (const policy of profile.data.fieldAuthorizations) if (policy.source.section === 'projects' && policy.source.recordId === id) policy.confirmedAt = null;
    expect(planRun({ scan, profile, rules: [] }).addRequests.map((item) => item.section)).toEqual(['selfIntroduction']);
  });
});

it('空档案提示先补充资料，保留页面已有内容，不要求选择不存在的经历', () => {
  const profile = structuredClone(demoProfile); profile.data.projects = [];
  const empty = descriptor({ fieldId: 'empty-project', label: '项目名称', section: 'projects', recordInstanceId: 'p-blank' });
  const existing = descriptor({ fieldId: 'existing-project', label: '项目名称', section: 'projects', recordInstanceId: 'p-existing', empty: false });
  const scan = scanOf([empty, existing], { recordInstances: [
    { section: 'projects', sectionInstanceId: 'sec', recordInstanceId: 'p-blank', degreeHint: null, identityHint: null, order: 0 },
    { section: 'projects', sectionInstanceId: 'sec', recordInstanceId: 'p-existing', degreeHint: null, identityHint: '网页已有内容', order: 1 },
  ] });
  const plan = planRun({ scan, profile, rules: [] });
  expect(plan.actions).toEqual([]); expect(plan.addRequests).toEqual([]);
  expect(plan.results.every((field) => field.reasonCode === 'SOURCE_MISSING')).toBe(true);
  expect(plan.recordBindingNotes.every((note) => !note.includes('手动指定'))).toBe(true);
  expect(plan.recordBindingNotes.join(' ')).toContain('档案中补充并核对');
  expect(plan.excessEmptyRecordInstanceIds).toEqual(['p-blank']);
});

it('application-scoped questionnaire is isolated for auto plans, manual binding and confirmed retry', () => {
  const profile=structuredClone(demoProfile);
  const key='a'.repeat(64),other='b'.repeat(64);
  profile.data.customFields=[{id:'scoped-answer',label:'为何报考本行',aliases:[],type:'text',value:'A单位答案',fillPolicy:'auto',confirmedAt:profile.createdAt,sensitive:false,decisionField:false,applicableDomains:[],scope:{kind:'application',key,label:'A单位'}}];
  const scan=scanOf([descriptor({fieldId:'q1',label:'为何报考本行'})]);
  expect(planRun({scan,profile,rules:[],scopeKeys:[key]}).actions).toHaveLength(1);
  profile.data.customFields.push({...profile.data.customFields[0]!,id:'general-answer',type:'text',scope:undefined,value:'已明确通用的答案'});
  expect(planRun({scan,profile,rules:[],scopeKeys:[key]}).actions[0]!.source.recordId).toBe('scoped-answer');
  profile.data.customFields.pop();
  expect(planRun({scan,profile,rules:[],scopeKeys:[other]}).actions).toHaveLength(0);
  const source={section:'customFields' as const,recordId:'scoped-answer',field:'value'};
  expect(planFieldRetry({scan,profile,fieldId:'q1',source,overwriteExisting:true,confirmedOnce:true,scopeKeys:[other]}).actions).toHaveLength(0);
  expect(planFieldRetry({scan,profile,fieldId:'q1',source,overwriteExisting:false,scopeKeys:[key]}).actions).toHaveLength(1);
  profile.data.customFields[0]!.scope={kind:'unbound'};
  expect(planRun({scan,profile,rules:[],scopeKeys:[key]}).actions).toHaveLength(0);
  delete profile.data.customFields[0]!.scope;
  expect(planRun({scan,profile,rules:[]}).actions).toHaveLength(1);
});
