import { describe, expect, it } from 'vitest';
import { orderedActions } from '../../src/content/executor';
import type { FillAction, FieldRef } from '../../src/shared/types';

function action(
  fieldId: string,
  kind: FillAction['kind'],
  source: FieldRef,
): FillAction {
  return {
    fieldId,
    kind,
    expectedFingerprint: 'f',
    overwrite: false,
    source,
    value: 'x',
  };
}

describe('orderedActions', () => {
  it('fills plain text before combobox and date-picker; email last among text', () => {
    const actions = [
      action('marital', 'combobox', { section: 'personal', field: 'maritalStatus' }),
      action('dates', 'date-picker', { section: 'education', recordId: 'e1', field: 'startDate' }),
      action('email', 'text', { section: 'personal', field: 'email' }),
      action('name', 'text', { section: 'personal', field: 'fullName' }),
      action('company', 'text', { section: 'workExperiences', recordId: 'w1', field: 'company' }),
    ];
    expect(orderedActions(actions).map((item) => item.fieldId)).toEqual([
      'name',
      'company',
      'email',
      'marital',
      'dates',
    ]);
  });
});
