import { describe, expect, it } from 'vitest';

/** 与 date-picker 打开目标选择一致：优先 throne 壳，不能被内层 ud__input 抢先。 */
function resolveThroneOpenTarget(classesFromInputOutward: string[]): string | null {
  const preferred = [
    'throne-biz-date-range-picker-input',
    'ud__picker-inputWrapper',
    'ud__picker-input',
    'ud__input',
  ];
  for (const want of preferred) {
    const hit = classesFromInputOutward.find((cls) => cls.split(/\s+/).includes(want) || cls.includes(want));
    if (hit) return want;
  }
  return null;
}

describe('throne open target', () => {
  it('prefers throne-biz-date-range-picker-input over nearer ud__input', () => {
    // 实站由近及远：placeholder → wrap → ud__input → throne-biz-date-range-picker-input → wrapper
    const hops = [
      'ud__input-input__placeholder__wrapper',
      'ud__input-input-wrap',
      'ud__input ud__input--size-lg',
      'throne-biz-date-range-picker-input',
      'throne-biz-date-range-picker-wrapper',
    ];
    expect(resolveThroneOpenTarget(hops)).toBe('throne-biz-date-range-picker-input');
  });
});
