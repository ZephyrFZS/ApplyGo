import type { ProfileData } from '../types';
import { inferLayoutFields } from './layout';
import { classifyResumeHeading, type ParsedResumeRecord, type ResumeBlock, type ResumeSection } from './structure';
import { pendingSectionLabel } from './pending-adopt';

export interface UnresolvedSegment {
  id: string;
  blockIds: string[];
  title: string;
  preview: string;
  text: string;
  lines: string[];
}

export interface UnresolvedAppendUndo {
  section: ResumeSection;
  recordId: string;
  previousDescription: string | null;
  writtenDescription?: string;
  blocks: ResumeBlock[];
  segmentId: string;
}

function isSegmentBoundaryLine(text: string): boolean {
  const heading = classifyResumeHeading(text);
  return heading?.kind === 'boundary' || heading?.kind === 'known';
}

/** 将连续未归类行按分区标题切成段；无标题时整段合并。 */
export function groupUnresolvedBlocks(blocks: ResumeBlock[]): UnresolvedSegment[] {
  const segments: UnresolvedSegment[] = [];
  let current: ResumeBlock[] = [];

  const flush = () => {
    if (!current.length) return;
    const lines = current.map((item) => item.text);
    const title = (lines[0] ?? '未命名原文').trim() || '未命名原文';
    const rest = lines.slice(1).map((line) => line.trim()).filter(Boolean);
    const preview = rest[0] ?? '';
    segments.push({
      id: current[0]!.id,
      blockIds: current.map((item) => item.id),
      title,
      preview,
      text: lines.join('\n'),
      lines,
    });
    current = [];
  };

  for (const block of blocks) {
    if (current.length && isSegmentBoundaryLine(block.text)) flush();
    current.push(block);
  }
  flush();
  return segments;
}

function bodyLinesForParse(lines: string[]): string[] {
  if (lines.length > 1 && isSegmentBoundaryLine(lines[0] ?? '')) return lines.slice(1);
  return lines;
}

/** 用户指定分区后，把一段未归类原文变成待补记录（不写入草稿字段）。 */
export function promoteUnresolvedSegment(input: {
  blocks: ResumeBlock[];
  segmentId: string;
  section: ResumeSection;
}): { record: ParsedResumeRecord; remainingBlocks: ResumeBlock[]; summary: string } | { error: string } {
  const segments = groupUnresolvedBlocks(input.blocks);
  const segment = segments.find((item) => item.id === input.segmentId);
  if (!segment) return { error: '找不到这段未归类原文' };

  const parseLines = bodyLinesForParse(segment.lines);
  const sourceText = segment.text;
  const fields = new Map<string, string>();
  const options: Record<string, string[]> = Object.create(null);
  let conflict = false;
  for (const line of parseLines) {
    const match = line.match(/^([^:：]{1,20})\s*[:：]\s*(.+)$/);
    if (!match) continue;
    const originalKey = match[1]!.trim();
    const aliases: Record<string, string> = {
      school: '学校', university: '学校', degree: '学历', major: '专业', department: '部门',
      'start date': '开始时间', 'end date': '结束时间', company: '公司', title: '职位', role: '角色',
      'project name': '项目名称', description: '描述',
    };
    const key = aliases[originalKey.toLowerCase()] ?? originalKey;
    const value = match[2]!.trim();
    (options[key] ??= []).push(value);
    if (fields.has(key) && fields.get(key) !== value) conflict = true;
    fields.set(key, value);
  }

  const issues: string[] = [];
  if (conflict) issues.push('同一字段存在冲突');
  const inferred = inferLayoutFields(input.section, parseLines.length ? parseLines : segment.lines, issues);
  const explicitDescription = fields.get('描述') ?? fields.get('项目描述') ?? fields.get('职责');
  if (explicitDescription && inferred.has('描述')) fields.set('描述', `${explicitDescription}\n${inferred.get('描述')!}`);
  for (const [key, value] of inferred) if (!fields.has(key)) fields.set(key, value);

  if (!fields.size && parseLines.length) {
    fields.set('描述', parseLines.join('\n'));
  } else if (!fields.size) {
    fields.set('描述', segment.text);
  }

  const title =
    input.section === 'education' ? fields.get('学校') ?? fields.get('学校名称') :
      input.section === 'projects' ? fields.get('项目名称') :
        fields.get('公司') ?? fields.get('公司名称');
  if (!title) issues.push('未能识别标题');
  if (input.section === 'education' && !(fields.get('学历') ?? fields.get('学位'))) issues.push('缺少明确学历');

  const label = title ?? segment.title;
  const record: ParsedResumeRecord = {
    section: input.section,
    label,
    fields: Object.fromEntries(fields),
    sourceBlockIds: segment.blockIds.slice(),
    issues: issues.length ? issues : ['由未归类原文归入，请对照后写入'],
    sourceText,
    conflicts: Object.fromEntries(Object.entries(options).filter(([, values]) => new Set(values).size > 1)),
  };
  if (!Object.keys(record.conflicts ?? {}).length) delete record.conflicts;

  const idSet = new Set(segment.blockIds);
  const remainingBlocks = input.blocks.filter((block) => !idSet.has(block.id));
  return {
    record,
    remainingBlocks,
    summary: `已归入「${pendingSectionLabel(input.section)}」待补：${label}`,
  };
}

function recordList(data: ProfileData, section: ResumeSection): Array<Record<string, unknown>> {
  const list = data[section];
  return Array.isArray(list) ? (list as unknown as Array<Record<string, unknown>>) : [];
}

/** 显式把未归类原文追加到已有经历描述末尾。 */
export function appendUnresolvedToDescription(input: {
  data: ProfileData;
  blocks: ResumeBlock[];
  segmentId: string;
  section: ResumeSection;
  targetId: string;
}): {
  data: ProfileData;
  remainingBlocks: ResumeBlock[];
  summary: string;
  undo: UnresolvedAppendUndo;
} | { error: string } {
  const segments = groupUnresolvedBlocks(input.blocks);
  const segment = segments.find((item) => item.id === input.segmentId);
  if (!segment) return { error: '找不到这段未归类原文' };
  const list = recordList(input.data, input.section);
  const target = list.find((item) => item.id === input.targetId);
  if (!target) return { error: '目标经历不存在，请重新选择' };

  const previousDescription = typeof target.description === 'string' ? target.description : null;
  const addition = segment.text.trim();
  if (!addition) return { error: '这段原文是空的' };
  const nextDescription = previousDescription?.trim()
    ? `${previousDescription.trim()}\n\n${addition}`
    : addition;

  const nextData = structuredClone(input.data);
  const nextList = recordList(nextData, input.section);
  const index = nextList.findIndex((item) => item.id === input.targetId);
  if (index < 0) return { error: '目标经历不存在，请重新选择' };
  nextList[index] = { ...nextList[index]!, description: nextDescription };
  (nextData as ProfileData)[input.section] = nextList as never;

  const idSet = new Set(segment.blockIds);
  const remainingBlocks = input.blocks.filter((block) => !idSet.has(block.id));
  const label =
    input.section === 'education' ? String(target.school || '未命名学校') :
      input.section === 'projects' ? String(target.name || '未命名项目') :
        String(target.company || '未命名公司');

  return {
    data: nextData,
    remainingBlocks,
    summary: `已追加到「${pendingSectionLabel(input.section)} · ${label}」的描述`,
    undo: {
      section: input.section,
      recordId: input.targetId,
      previousDescription,
      writtenDescription: nextDescription,
      blocks: structuredClone(segment.blockIds.map((id) => input.blocks.find((block) => block.id === id)!).filter(Boolean)),
      segmentId: segment.id,
    },
  };
}

export function undoUnresolvedAppend(input: {
  data: ProfileData;
  blocks: ResumeBlock[];
  undo: UnresolvedAppendUndo;
}): { data: ProfileData; blocks: ResumeBlock[]; restored: boolean } {
  const nextData = structuredClone(input.data);
  const list = recordList(nextData, input.undo.section);
  const index = list.findIndex((item) => item.id === input.undo.recordId);
  if (index < 0 || input.undo.writtenDescription === undefined || list[index]!.description !== input.undo.writtenDescription) {
    return { data: nextData, blocks: input.blocks, restored: false };
  }
  if (index >= 0) {
    list[index] = { ...list[index]!, description: input.undo.previousDescription };
    (nextData as ProfileData)[input.undo.section] = list as never;
  }
  const existing = new Set(input.blocks.map((block) => block.id));
  const restored = input.undo.blocks.filter((block) => !existing.has(block.id));
  return { data: nextData, blocks: [...restored, ...input.blocks], restored: true };
}

export function discardUnresolvedSegment(blocks: ResumeBlock[], segmentId: string): ResumeBlock[] | { error: string } {
  const segments = groupUnresolvedBlocks(blocks);
  const segment = segments.find((item) => item.id === segmentId);
  if (!segment) return { error: '找不到这段未归类原文' };
  const idSet = new Set(segment.blockIds);
  return blocks.filter((block) => !idSet.has(block.id));
}
