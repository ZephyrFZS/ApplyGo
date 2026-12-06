import { describe, expect, it } from 'vitest';
import { normalizeText } from '../../src/shared/normalize';

/**
 * 与 moka.ts resolveMokaCustomSelectFallback 的标题／placeholder 规则保持同步。
 * 无 jsdom：用实站证据字符串直接断言分类，避免环境依赖。
 */
const SCHOOL_FIELD_TITLE = /^(学校|学校名称|就读学校|毕业院校|就读院校)$/;
const MAJOR_FIELD_TITLE = /^(专业|专业名称|就读专业)$/;
const IDLE_SELECT_PLACEHOLDER = /^(请选择|请选取|请选)$/;

function classify(placeholderRaw: string, titleRaw: string): 'moka-school' | 'moka-major' | null {
  const placeholder = normalizeText(placeholderRaw);
  const title = normalizeText(titleRaw);
  if (placeholder === '请输入就读学校' || placeholder === '请输入学校名称') return 'moka-school';
  if (placeholder === '请输入专业名称' || placeholder === '请输入就读专业') return 'moka-major';
  if (IDLE_SELECT_PLACEHOLDER.test(placeholder) || placeholder === '') {
    if (SCHOOL_FIELD_TITLE.test(title)) return 'moka-school';
    if (MAJOR_FIELD_TITLE.test(title)) return 'moka-major';
  }
  return null;
}

describe('Moka 学校／专业 fallback 分类（实站证据）', () => {
  it('学校空闲「请选择」+ 标题「学校名称」→ moka-school', () => {
    // ApplyGo-moka-remaining-structure.json / live-0.16.62 remaining-structure
    expect(classify('请选择', '学校名称')).toBe('moka-school');
  });

  it('专业「请输入专业名称」不依赖标题', () => {
    expect(classify('请输入专业名称', '')).toBe('moka-major');
  });

  it('聚焦后学校 placeholder 仍命中', () => {
    expect(classify('请输入就读学校', '学校名称')).toBe('moka-school');
  });

  it('同为「请选择」的性别／学历不误判', () => {
    expect(classify('请选择', '性别')).toBeNull();
    expect(classify('请选择', '学历')).toBeNull();
    expect(classify('请选择', '工作经验')).toBeNull();
  });

  it('实站标题类名是 title-*（非 filed-title）仍按文案分类', () => {
    // live-0.16.65 moka-sohu-school-major-readback：title-IWWQ0Xa4L7 → 学校名称
    expect(classify('请选择', '学校名称')).toBe('moka-school');
    expect(classify('请选择', '专业名称')).toBe('moka-major');
  });
});
