import { expect, it } from 'vitest';
import {
  emptyFillMessage,
  fieldTodoReason,
  isOpenTodo,
  pendingReasonBuckets,
  showFieldMappingControls,
  todoGroupCounts,
  todoGroupForField,
} from '../../src/shared/run-feedback';

it('distinguishes no discovery from no writable actions', () => {
  expect(emptyFillMessage([])).toContain('未识别到可填写字段');
  expect(emptyFillMessage([{ reasonCode: 'NO_MATCH' }])).toContain('已识别 1 个字段');
  expect(emptyFillMessage([{ reasonCode: 'NO_MATCH' }])).toContain('对应关系待处理');
});

it('unreviewed facts receive a concrete review/save/rescan path', () => {
  const message = emptyFillMessage([
    { reasonCode: 'REQUIRES_USER_ACTION', authorizationReason: 'UNCONFIRMED' },
    { reasonCode: 'AMBIGUOUS_RECORD' },
    { reasonCode: 'UNSUPPORTED_WIDGET' },
    { reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' },
  ]);
  expect(message).toContain('1 项资料待核对');
  expect(message).toContain('1 项资料待检查');
  expect(message).toContain('保存后');
  expect(message).toContain('重新扫描');
  expect(message).toContain('1 项经历待绑定');
  expect(message).toContain('1 项控件暂不支持');
  expect(message).not.toContain('0/0');
});

it('existing values and restrictions are not called a matching failure or successful write', () => {
  const message = emptyFillMessage([
    { reasonCode: 'EXISTING_VALUE' },
    { reasonCode: 'REQUIRES_USER_ACTION', authorizationReason: 'BLOCKED_TARGET' },
  ]);
  expect(message).toContain('未执行填写');
  expect(message).toContain('已有值');
  expect(message).not.toContain('填写成功');
  expect(message).not.toContain('对应关系待处理');
});

it('pending buckets and todo groups split unconfirmed from missing and timeout', () => {
  const buckets = pendingReasonBuckets([
    { outcome: 'pending', reasonCode: 'REQUIRES_USER_ACTION', authorizationReason: 'UNCONFIRMED' },
    { outcome: 'pending', reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' },
    { outcome: 'filled', reasonCode: 'READY_TO_FILL' },
  ]);
  expect(buckets).toEqual([
    { bucket: 'unconfirmed', label: '资料待核对', count: 1 },
    { bucket: 'missing', label: '履历缺资料', count: 1 },
  ]);
  expect(pendingReasonBuckets([{ outcome: 'pending', reasonCode: 'EXISTING_VALUE' }])[0]?.label).toBe('请在网页完成');
  expect(pendingReasonBuckets([{ outcome: 'failed', reasonCode: 'TIMEOUT' }])[0]?.bucket).toBe('retryable');
  expect(todoGroupForField({ reasonCode: 'TIMEOUT' })).toBe('unwritten');
  expect(todoGroupForField({ reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' })).toBe('profile');
  expect(todoGroupForField({ reasonCode: 'REQUIRES_USER_ACTION', authorizationReason: 'CONFIRMATION_REQUIRED' })).toBe('confirm');
  expect(todoGroupForField({ reasonCode: 'UNSUPPORTED_WIDGET' })).toBe('page');
  expect(todoGroupCounts([
    { outcome: 'failed', reasonCode: 'TIMEOUT' },
    { outcome: 'pending', reasonCode: 'REQUIRES_USER_ACTION', authorizationReason: 'CONFIRMATION_REQUIRED' },
    { outcome: 'pending', reasonCode: 'SOURCE_MISSING', authorizationReason: 'SOURCE_MISSING' },
    { outcome: 'pending', reasonCode: 'UNSUPPORTED_WIDGET' },
    { outcome: 'failed', reasonCode: 'TIMEOUT', userResolved: 'page-done' },
  ])).toEqual([
    { group: 'unwritten', label: '检查网页填写结果', count: 1 },
    { group: 'confirm', label: '确认后写入', count: 1 },
    { group: 'profile', label: '检查资料或对应关系', count: 1 },
    { group: 'page', label: '请在网页完成', count: 1 },
  ]);
});

it('todo copy and mapping gates follow usability v2', () => {
  expect(fieldTodoReason({ reasonCode: 'TIMEOUT' })).toBe('未在规定时间内确认完成，请先检查网页，避免重复填写。');
  expect(showFieldMappingControls({ reasonCode: 'TIMEOUT' })).toBe(false);
  expect(showFieldMappingControls({ reasonCode: 'NO_MATCH' })).toBe(true);
  expect(showFieldMappingControls({ reasonCode: 'NO_MATCH', label: '现从事职业' })).toBe(false);
  expect(todoGroupForField({ reasonCode: 'NO_MATCH', label: '期望从事行业' })).toBe('page');
  expect(isOpenTodo({ outcome: 'failed', reasonCode: 'TIMEOUT' })).toBe(true);
  expect(isOpenTodo({ outcome: 'failed', reasonCode: 'TIMEOUT', userResolved: 'page-done' })).toBe(false);
});
