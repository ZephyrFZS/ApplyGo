import { expect, it } from 'vitest';
import { createProfileDraft } from '../../src/shared/profile-draft';
import { proposeResume } from '../../src/shared/resume/candidates';
import {
  appendUnresolvedToDescription,
  discardUnresolvedSegment,
  groupUnresolvedBlocks,
  promoteUnresolvedSegment,
  undoUnresolvedAppend,
} from '../../src/shared/resume/pending-unresolved';
import { resumeBlocks } from '../../src/shared/resume/structure';

it('groups unresolved lines by boundary headings', () => {
  const blocks = resumeBlocks([
    '在校任职与荣誉',
    '学生会办公室副主任',
    '综合素质',
    '组织与协调能力',
  ].join('\n'));
  const segments = groupUnresolvedBlocks(blocks);
  expect(segments).toHaveLength(2);
  expect(segments[0]!.title).toBe('在校任职与荣誉');
  expect(segments[0]!.preview).toBe('学生会办公室副主任');
  expect(segments[1]!.title).toBe('综合素质');
});

it('promotes a segment into a pending project record without writing profile data', () => {
  const proposal = proposeResume([
    '姓名：虚构结构用户',
    '实习经历',
    '公司：示例实习公司',
    '职位：产品助理',
    '负责实习交付。',
    '在校任职与荣誉',
    '学生会办公室副主任',
    '综合素质',
    '组织与协调能力',
  ].join('\n'));
  expect(proposal.unresolvedBlocks.length).toBeGreaterThan(0);
  const segments = groupUnresolvedBlocks(proposal.unresolvedBlocks);
  const campus = segments.find((item) => item.title.includes('在校任职'));
  expect(campus).toBeTruthy();

  const promoted = promoteUnresolvedSegment({
    blocks: proposal.unresolvedBlocks,
    segmentId: campus!.id,
    section: 'projects',
  });
  if ('error' in promoted) throw new Error(promoted.error);
  expect(promoted.record.section).toBe('projects');
  expect(promoted.record.issues.length).toBeGreaterThan(0);
  expect(promoted.record.sourceText).toContain('学生会办公室副主任');
  expect(promoted.remainingBlocks.some((block) => block.text.includes('综合素质'))).toBe(true);
  expect(promoted.remainingBlocks.some((block) => block.text.includes('学生会'))).toBe(false);
});

it('appends unresolved text to an existing description and can undo', () => {
  const data = createProfileDraft();
  data.projects = [{
    id: 'proj-1', name: '核验看板', role: null, startDate: null, endDate: null, url: null, description: '已有描述',
  }];
  const blocks = resumeBlocks('在校任职与荣誉\n学生会办公室副主任');
  const segment = groupUnresolvedBlocks(blocks)[0]!;
  const appended = appendUnresolvedToDescription({
    data,
    blocks,
    segmentId: segment.id,
    section: 'projects',
    targetId: 'proj-1',
  });
  if ('error' in appended) throw new Error(appended.error);
  expect(appended.data.projects[0]!.description).toContain('已有描述');
  expect(appended.data.projects[0]!.description).toContain('学生会办公室副主任');
  expect(appended.remainingBlocks).toHaveLength(0);

  const undone = undoUnresolvedAppend({
    data: appended.data,
    blocks: appended.remainingBlocks,
    undo: appended.undo,
  });
  expect(undone.data.projects[0]!.description).toBe('已有描述');
  expect(undone.blocks).toHaveLength(2);
});

it('discards one unresolved segment only', () => {
  const blocks = resumeBlocks([
    '在校任职与荣誉',
    '学生会办公室副主任',
    '综合素质',
    '组织与协调能力',
  ].join('\n'));
  const first = groupUnresolvedBlocks(blocks)[0]!;
  const next = discardUnresolvedSegment(blocks, first.id);
  if ('error' in next) throw new Error(next.error);
  expect(groupUnresolvedBlocks(next)).toHaveLength(1);
  expect(groupUnresolvedBlocks(next)[0]!.title).toBe('综合素质');
});

it('cannot undo an append across later manual editing or missing target', () => {
  const data = createProfileDraft();
  const blocks = resumeBlocks('职责补充内容');
  const section = 'projects' as const;
  data.projects = [{id:'p1',name:'虚构项目',role:null,startDate:null,endDate:null,description:'用户后来改的描述',url:null}];
  const result = undoUnresolvedAppend({data,blocks:[],undo:{section,recordId:'p1',previousDescription:'原描述',writtenDescription:'原描述\n追加',blocks,segmentId:'s1'}});
  expect(result.restored).toBe(false);
  expect(result.data.projects[0]!.description).toBe('用户后来改的描述');
  expect(result.blocks).toHaveLength(0);
});
