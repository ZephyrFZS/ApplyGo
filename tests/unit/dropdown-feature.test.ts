import { describe, expect, it } from 'vitest';
import { parseDropdownFeature } from '../../src/shared/dropdown-feature';
import { contentMessageSchema, uiMessageSchema } from '../../src/shared/protocol';

describe('独立下拉开关', () => {
  it('缺省、损坏、未知属性都关闭', () => {
    for (const value of [undefined, null, true, {enabled: true}, {enabled: 'true', revision:'x'}, {enabled:true, revision:'x', extra:1}]) {
      expect(parseDropdownFeature(value).enabled).toBe(false);
    }
    expect(parseDropdownFeature({enabled:true,revision:'r'})).toEqual({enabled:true,revision:'r'});
  });
  it('内容脚本只能读开关，UI可写且拒绝额外载荷', () => {
    expect(contentMessageSchema.safeParse({type:'GET_DROPDOWN_FEATURE',payload:{}}).success).toBe(true);
    expect(contentMessageSchema.safeParse({type:'SET_DROPDOWN_FEATURE',payload:{enabled:true}}).success).toBe(false);
    expect(uiMessageSchema.safeParse({type:'SET_DROPDOWN_FEATURE',payload:{enabled:true}}).success).toBe(true);
    expect(uiMessageSchema.safeParse({type:'SET_DROPDOWN_FEATURE',payload:{enabled:true,script:'x'}}).success).toBe(false);
  });
});
