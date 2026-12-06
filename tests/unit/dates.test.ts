import { describe, expect, it } from 'vitest';
import {
  fromDateInputValue,
  fromMonthInputValue,
  toDateInputValue,
  toMonthInputValue,
} from '../../src/shared/dates';

describe('native date/month input helpers', () => {
  it('round-trips full dates for type=date', () => {
    const date = { year: 1998, month: 3, day: 15 };
    expect(toDateInputValue(date)).toBe('1998-03-15');
    expect(fromDateInputValue('1998-03-15')).toEqual(date);
  });

  it('rejects incomplete or invalid date strings without inventing parts', () => {
    expect(toDateInputValue({ year: 1998, month: 3 })).toBeNull();
    expect(fromDateInputValue('1998-03')).toBeNull();
    expect(fromDateInputValue('1998-13-01')).toBeNull();
    expect(fromDateInputValue('')).toBeNull();
  });

  it('round-trips year-month for type=month and never invents day', () => {
    const date = { year: 2024, month: 9 };
    expect(toMonthInputValue(date)).toBe('2024-09');
    expect(fromMonthInputValue('2024-09')).toEqual(date);
    expect(toMonthInputValue({ year: 2024 })).toBeNull();
    expect(fromMonthInputValue('2024-13')).toBeNull();
  });
});
