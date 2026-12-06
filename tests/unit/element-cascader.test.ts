import {describe,it,expect} from 'vitest';
import {cascaderPathMatches} from '../../src/content/components/element-cascader';
describe('级联路径比较',()=>{
 it('接受唯一城市的行政后缀及明确父路径',()=>{
  expect(cascaderPathMatches('中国大陆 / 浙江省 / 杭州市','杭州')).toBe(true);
  expect(cascaderPathMatches('中国大陆 / 浙江省 / 杭州市','浙江 / 杭州')).toBe(true);
 });
 it('不丢弃用户明确提供的不同父级',()=>{
  expect(cascaderPathMatches('中国大陆 / 浙江省 / 杭州市','江苏 / 杭州')).toBe(false);
  expect(cascaderPathMatches('中国大陆 / 浙江省 / 杭州市','浙江杭州市')).toBe(false);
 });
 it('不按包含关系误选父级或相似城市',()=>{
  expect(cascaderPathMatches('中国大陆 / 浙江省','杭州')).toBe(false);
  expect(cascaderPathMatches('中国大陆 / 浙江省 / 杭州市','杭')).toBe(false);
 });
 it('拒绝空段及不存在的层级',()=>{
  expect(cascaderPathMatches('中国大陆 / 浙江省 / 杭州市','')).toBe(false);
  expect(cascaderPathMatches('中国大陆 / 浙江省 / 杭州市','浙江 / / 杭州')).toBe(false);
  expect(cascaderPathMatches('杭州市','浙江 / 杭州')).toBe(false);
 });
 it('可精确比较海外候选而不推断其国家',()=>{
  expect(cascaderPathMatches('亚太 / 澳大利亚 / 悉尼','悉尼')).toBe(true);
  expect(cascaderPathMatches('亚太 / 澳大利亚 / 悉尼','新西兰 / 悉尼')).toBe(false);
 });
});
