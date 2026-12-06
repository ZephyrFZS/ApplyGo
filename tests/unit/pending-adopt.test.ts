import { expect, it } from 'vitest';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { proposeResume } from '../../src/shared/resume/candidates';
import {
  analyzePendingRecord,
  applyPendingAdopt,
  describePendingAdoptPreview,
  pendingRecordHeadline,
  reassignPendingRecordSection,
  undoPendingAdopt,
} from '../../src/shared/resume/pending-adopt';
import { pendingImportReview, type ParsedResumeRecord } from '../../src/shared/resume/structure';

function eduPending(overrides: Partial<ParsedResumeRecord> = {}): ParsedResumeRecord {
  return {
    section: 'education',
    label: '待补学院',
    fields: { 学校: '待补学院', 学历: '本科' },
    sourceBlockIds: ['source-line-3'],
    issues: ['同一字段存在冲突'],
    sourceText: '学校：待补学院\n学历：本科\n学历：硕士',
    conflicts: { 学历: ['本科', '硕士'] },
    ...overrides,
  };
}

it('lists school as writable and keeps conflicting degree as still missing', () => {
  const data = createProfileDraft();
  const analysis = analyzePendingRecord(eduPending(), data, null);
  expect(analysis.writable.map((item) => item.key)).toContain('school');
  expect(analysis.writable.map((item) => item.key)).not.toContain('degreeLevel');
  expect(analysis.conflicts.some((item) => item.key === 'degreeLevel')).toBe(true);
  expect(analysis.conflicts[0]!.candidates).toEqual(['本科', '硕士']);
  expect(analysis.stillMissing.some((text) => /学历/.test(text))).toBe(true);
  expect(pendingRecordHeadline(eduPending(), data).canWriteCount).toBeGreaterThanOrEqual(1);
  expect(pendingRecordHeadline(eduPending(), data).canOpenFlow).toBe(true);
});

it('writes empty school into a new education only when degree is also selected', () => {
  const data = createProfileDraft();
  const record = eduPending({
    issues: ['缺少明确学历'],
    conflicts: undefined,
    fields: { 学校: '待补学院', 学历: '本科' },
  });
  const blocked = applyPendingAdopt({
    data,
    records: [record],
    recordIndex: 0,
    targetId: '__new__',
    selectedKeys: ['school'],
  });
  expect('error' in blocked).toBe(true);

  const ok = applyPendingAdopt({
    data,
    records: [record],
    recordIndex: 0,
    targetId: '__new__',
    selectedKeys: ['school', 'degreeLevel'],
  });
  if ('error' in ok) throw new Error(ok.error);
  expect(ok.data.education).toHaveLength(1);
  expect(ok.data.education[0]!.school).toBe('待补学院');
  expect(ok.data.education[0]!.degreeLevel).toBe('bachelor');
  expect(ok.result.writtenLabels).toEqual(expect.arrayContaining(['学校', '学历']));
});

it('writes a conflict degree only after an explicit candidate choice', () => {
  const data = createProfileDraft();
  const record = eduPending();
  const blocked = applyPendingAdopt({
    data,
    records: [record],
    recordIndex: 0,
    targetId: '__new__',
    selectedKeys: ['school', 'degreeLevel'],
  });
  expect('error' in blocked).toBe(true);

  const ok = applyPendingAdopt({
    data,
    records: [record],
    recordIndex: 0,
    targetId: '__new__',
    selectedKeys: ['school', 'degreeLevel'],
    conflictChoices: { degreeLevel: '硕士' },
  });
  if ('error' in ok) throw new Error(ok.error);
  expect(ok.data.education[0]!.degreeLevel).toBe('master');
  expect(ok.data.education[0]!.school).toBe('待补学院');
  expect(ok.result.writtenLabels).toEqual(expect.arrayContaining(['学校', '学历']));
  expect(ok.records).toHaveLength(0);

  const preview = describePendingAdoptPreview({
    analysis: analyzePendingRecord(record, data, null),
    selectedKeys: ['school', 'degreeLevel'],
    conflictChoices: { degreeLevel: '硕士' },
    replaceKeys: [],
  });
  expect(preview.writeCount).toBe(2);
  expect(preview.buttonLabel).toContain('含学历');
});

it('keeps conflicting degree in still-missing when school is written alone', () => {
  const data = createProfileDraft();
  data.education = [{
    id: 'edu-1', school: '', department: null, degreeLevel: 'bachelor', academicDegree: null,
    enrollmentStatus: null, major: null, startDate: null, endDate: null, gpa: null, gpaScale: null, description: null,
  }];
  const record = eduPending();
  const ok = applyPendingAdopt({
    data,
    records: [record],
    recordIndex: 0,
    targetId: 'edu-1',
    selectedKeys: ['school'],
  });
  if ('error' in ok) throw new Error(ok.error);
  expect(ok.data.education[0]!.school).toBe('待补学院');
  expect(ok.result.keepPending).toBe(true);
  expect(ok.result.stillMissing.some((text) => /学历/.test(text))).toBe(true);
});

it('parses the e2e conflict fixture into a writable school pending record', () => {
  const text = [
    '姓名：虚构待补用户',
    '教育经历',
    '学校：待补学院',
    '学历：本科',
    '学历：硕士',
    '工作经历',
    '公司：示例雇主',
    '负责产品上线。',
    '业务背景',
    '服务客户示例科技有限公司',
    '建设客户后台。',
  ].join('\n');
  const proposal = proposeResume(text);
  const review = pendingImportReview(proposal);
  expect(review?.records).toHaveLength(1);
  expect(proposal.data.education).toHaveLength(0);
  expect(proposal.data.workExperiences?.length).toBe(1);
  const headline = pendingRecordHeadline(review!.records[0]!, createProfileDraft());
  expect(headline.canWriteCount).toBeGreaterThanOrEqual(1);
  expect(headline.canWriteLine).toContain('学校');
  expect(analyzePendingRecord(review!.records[0]!, createProfileDraft(), null).conflicts.length).toBeGreaterThan(0);
});

it('does not overwrite an existing hand-edited company unless replace is explicit', () => {
  const data = createProfileDraft();
  data.workExperiences = [{
    id: 'work-1', company: '我手改的公司', department: null, title: null, city: null,
    startDate: null, endDate: null, description: null,
  }];
  const record: ParsedResumeRecord = {
    section: 'workExperiences',
    label: '示例雇主',
    fields: { 公司: '示例雇主', 职位: '产品经理' },
    sourceBlockIds: ['source-line-8'],
    issues: ['未能识别标题'],
    sourceText: '公司：示例雇主',
  };
  const analysis = analyzePendingRecord(record, data, 'work-1');
  expect(analysis.replaceable.some((item) => item.key === 'company')).toBe(true);
  expect(analysis.writable.some((item) => item.key === 'title')).toBe(true);

  const kept = applyPendingAdopt({
    data,
    records: [record],
    recordIndex: 0,
    targetId: 'work-1',
    selectedKeys: ['title'],
  });
  if ('error' in kept) throw new Error(kept.error);
  expect(kept.data.workExperiences?.[0]!.company).toBe('我手改的公司');
  expect(kept.data.workExperiences?.[0]!.title).toBe('产品经理');

  const replaced = applyPendingAdopt({
    data,
    records: [record],
    recordIndex: 0,
    targetId: 'work-1',
    selectedKeys: ['company', 'title'],
    replaceKeys: ['company'],
  });
  if ('error' in replaced) throw new Error(replaced.error);
  expect(replaced.data.workExperiences?.[0]!.company).toBe('示例雇主');
});

it('can undo a create and reassign section before writing', () => {
  const data = createProfileDraft();
  const record: ParsedResumeRecord = {
    section: 'workExperiences',
    label: '示例雇主',
    fields: { 公司: '示例雇主', 职位: '产品经理' },
    sourceBlockIds: ['source-line-8'],
    issues: ['未能识别标题'],
    sourceText: '公司：示例雇主',
  };
  const reassigned = reassignPendingRecordSection(record, 'internships');
  expect(reassigned.section).toBe('internships');
  expect(reassigned.fields.公司).toBe('示例雇主');

  const created = applyPendingAdopt({
    data,
    records: [reassigned],
    recordIndex: 0,
    targetId: '__new__',
    selectedKeys: ['company', 'title'],
  });
  if ('error' in created) throw new Error(created.error);
  expect(created.data.internships).toHaveLength(1);
  expect(created.data.workExperiences ?? []).toHaveLength(0);
  const undone = undoPendingAdopt({
    data: created.data,
    records: created.records,
    undo: created.result.undo,
  });
  expect(undone.data.internships ?? []).toHaveLength(0);
  expect(undone.records).toHaveLength(1);
  expect(undone.records[0]!.section).toBe('internships');
  expect(undone.records[0]!.fields.公司).toBe('示例雇主');
});

it('undo preserves later edits, restores only withdrawn sources, and apply never mutates its input', () => {
  const data = createProfileDraft();
  const record = eduPending({fields:{学校:'待补学院',学历:'本科',专业:'软件工程'},conflicts:undefined,issues:[]});
  const created = applyPendingAdopt({data,records:[record],recordIndex:0,targetId:'__new__',selectedKeys:['school','degreeLevel']});
  if('error' in created) throw Error(created.error);
  expect(data.education).toHaveLength(0);
  const id = created.result.recordId;
  const withManualEdit = structuredClone(created.data);
  withManualEdit.education[0]!.description = '用户后补内容';
  const blocked = undoPendingAdopt({data:withManualEdit,records:created.records,undo:created.result.undo});
  expect(blocked.data.education[0]!.description).toBe('用户后补内容');
  expect(blocked.revertedLabels).toHaveLength(0);

  created.data.education[0]!.major = null;
  const more = eduPending({fields:{专业:'软件工程',描述:'原始职责'},conflicts:undefined,issues:[]});
  const applied = applyPendingAdopt({data:created.data,records:[more],recordIndex:0,targetId:id,selectedKeys:['major','description']});
  if('error' in applied) throw Error(applied.error);
  expect(created.data.education[0]!.major).toBeNull();
  applied.data.education[0]!.major = '后来手改的专业';
  applied.data.education[0]!.school = '后来改的学校';
  const restored = undoPendingAdopt({data:applied.data,records:applied.records,undo:applied.result.undo});
  expect(restored.data.education[0]).toMatchObject({school:'后来改的学校',major:'后来手改的专业',description:null});
  expect(restored.preservedLabels).toContain('专业');
  expect(restored.revertedLabels).toHaveLength(1);
  expect(restored.records[0]!.fields).not.toHaveProperty('专业');
  expect(restored.records[0]!.fields.描述).toBe('原始职责');
});
