import { describe, expect, it } from 'vitest';
import { formatRegion, parseRegion } from '../../src/shared/china-regions';

describe('china regions', () => {
  it('formats and parses province+city', () => {
    expect(formatRegion('江苏', '苏州市')).toBe('江苏苏州市');
    expect(parseRegion('江苏苏州市')).toEqual({ province: '江苏', city: '苏州市', unmatched: false, raw: '江苏苏州市' });
    expect(parseRegion('苏州市')).toMatchObject({ province: '江苏', city: '苏州市', unmatched: false });
    expect(parseRegion('北京市')).toEqual({ province: '北京', city: '北京市', unmatched: false, raw: '北京市' });
  });

  it('marks legacy free text as unmatched', () => {
    expect(parseRegion('吴中区')).toEqual({ province: null, city: null, unmatched: true, raw: '吴中区' });
  });
});
