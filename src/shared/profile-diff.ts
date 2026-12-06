import type { CustomField, ProfileData } from './types';

export interface ProfileFieldDiff {
  path: string;
  label: string;
  before: string;
  after: string;
}

function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return '（空）';
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.length ? value.map((item) => display(item)).join('、') : '（空）';
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if ('year' in record || 'month' in record || 'day' in record) {
      const year = record['year'];
      const month = record['month'];
      const day = record['day'];
      return [year, month, day].filter((part) => part !== null && part !== undefined && part !== '').join('-') || '（空）';
    }
    return JSON.stringify(value);
  }
  return String(value);
}

function pushScalar(
  diffs: ProfileFieldDiff[],
  path: string,
  label: string,
  before: unknown,
  after: unknown,
): void {
  const left = display(before);
  const right = display(after);
  if (left === right) return;
  diffs.push({ path, label, before: left, after: right });
}

function customKey(field: CustomField): string {
  return field.id || field.label;
}

/** Read-only scalar/custom compare for version history — no deep record arrays. */
export function compareProfileScalars(before: ProfileData, after: ProfileData): ProfileFieldDiff[] {
  const diffs: ProfileFieldDiff[] = [];
  const personalKeys: Array<[keyof ProfileData['personal'], string]> = [
    ['fullName', '姓名'],
    ['gender', '性别'],
    ['email', '邮箱'],
    ['phone', '手机'],
    ['nationality', '国籍'],
    ['ethnicity', '民族'],
    ['politicalStatus', '政治面貌'],
    ['maritalStatus', '婚姻状况'],
    ['currentCity', '现居城市'],
    ['nativePlace', '籍贯'],
    ['hukouPlace', '户籍'],
    ['sourcePlace', '生源地'],
  ];
  for (const [key, label] of personalKeys) {
    pushScalar(diffs, `personal.${key}`, label, before.personal[key], after.personal[key]);
  }
  pushScalar(diffs, 'personal.birthDate', '出生日期', before.personal.birthDate, after.personal.birthDate);

  const prefKeys: Array<[keyof ProfileData['preferences'], string]> = [
    ['primaryPreferredCity', '意向城市'],
    ['availabilityText', '到岗时间'],
    ['acceptsTransfer', '是否接受调剂'],
    ['expectedSalary', '期望薪资'],
  ];
  for (const [key, label] of prefKeys) {
    pushScalar(diffs, `preferences.${key}`, label, before.preferences[key], after.preferences[key]);
  }

  const beforeMap = new Map(before.customFields.map((field) => [customKey(field), field]));
  const afterMap = new Map(after.customFields.map((field) => [customKey(field), field]));
  const keys = new Set([...beforeMap.keys(), ...afterMap.keys()]);
  for (const key of keys) {
    const left = beforeMap.get(key);
    const right = afterMap.get(key);
    const label = right?.label || left?.label || '自定义字段';
    if (!left && right) {
      diffs.push({ path: `customFields.${key}`, label, before: '（无）', after: display(right.value) });
      continue;
    }
    if (left && !right) {
      diffs.push({ path: `customFields.${key}`, label, before: display(left.value), after: '（已删除）' });
      continue;
    }
    if (left && right) {
      pushScalar(diffs, `customFields.${key}`, label, left.value, right.value);
      if (left.label !== right.label) {
        diffs.push({ path: `customFields.${key}.label`, label: `${label}（题干）`, before: left.label, after: right.label });
      }
    }
  }

  const countKeys: Array<[keyof ProfileData, string]> = [
    ['education', '教育经历条数'],
    ['workExperiences', '工作经历条数'],
    ['internships', '实习经历条数'],
    ['projects', '项目经历条数'],
  ];
  for (const [key, label] of countKeys) {
    const left = Array.isArray(before[key]) ? (before[key] as unknown[]).length : 0;
    const right = Array.isArray(after[key]) ? (after[key] as unknown[]).length : 0;
    pushScalar(diffs, `${String(key)}.length`, label, left, right);
  }

  return diffs;
}
