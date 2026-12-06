import { describe, expect, it } from 'vitest';

/** 与 date-picker.ensureThronePanelInteractive 判定一致的纯函数，便于无 DOM 单测。 */
function thronePanelStuck(input: {
  opacity: string;
  pointerEvents: string;
  parentClassName: string;
  top: number;
  left: number;
}): boolean {
  return (
    input.opacity === '0' ||
    input.pointerEvents === 'none' ||
    /appear-prepare|appear-start/.test(input.parentClassName) ||
    input.top < -500 ||
    input.left < -500
  );
}

describe('throne panel interactive gate', () => {
  it('treats appear-prepare + opacity 0 + pointer-events none as stuck (xiaopeng end)', () => {
    expect(thronePanelStuck({
      opacity: '0',
      pointerEvents: 'none',
      parentClassName: 'ud__dropdown ud-slide-up-appear ud-slide-up-appear-prepare ud-slide-up',
      top: -11524,
      left: -10075,
    })).toBe(true);
  });

  it('does not force when panel is already interactive on-screen', () => {
    expect(thronePanelStuck({
      opacity: '1',
      pointerEvents: 'auto',
      parentClassName: 'ud__dropdown ud-slide-up-enter-done',
      top: 200,
      left: 400,
    })).toBe(false);
  });
});
