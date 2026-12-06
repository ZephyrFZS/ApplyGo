import { describe, expect, it } from 'vitest';
import { acceptableRepresentations } from '../../src/shared/projection';

describe('text representations for school/major selects', () => {
  it('keeps original text and adds parenthesis-stripped variants', () => {
    expect(acceptableRepresentations({
      kind: 'text',
      value: '信息技术（计算机科学）',
    })).toEqual(['信息技术（计算机科学）', '信息技术']);
  });

  it('splits slash alternatives without inventing new majors', () => {
    expect(acceptableRepresentations({
      kind: 'text',
      value: '软件工程 / Software Engineering',
    })).toEqual([
      '软件工程 / Software Engineering',
      '软件工程',
    ]);
  });
});
