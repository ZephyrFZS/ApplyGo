import {expect,it} from 'vitest';
import {dateDisplayMatches} from '../../src/shared/dates';
import {readFieldValue} from '../../src/shared/field-catalog';
import {profileFileImportSchema} from '../../src/shared/schemas';
import profile from '../../fixtures/profile.demo.json';
it('月精度回显只核对年月，不把24岁当24日',()=>{
 expect(dateDisplayMatches('2002-03 (24岁)','2002-03-12','month')).toBe(true);
 expect(dateDisplayMatches('2002-03 (24岁)','2002-03-24','day')).toBe(false);
 expect(dateDisplayMatches('2002-04 (24岁)','2002-03-12','month')).toBe(false);
});
it('日精度仍核对日，兼容中文、斜杠和原有age后缀',()=>{
 for(const v of ['2002-03-12 (24岁)','2002/3/12','2002年3月12日','2002-03-12 (age)'])expect(dateDisplayMatches(v,'2002-03-12','day')).toBe(true);
 expect(dateDisplayMatches('2002-03-11','2002-03-12','day')).toBe(false);
 expect(dateDisplayMatches('2002-03','2002-03-12','day')).toBe(false);
});
it('精确年数只增加同值空格写法，不增加区间或推断年数',()=>{
 const p=profileFileImportSchema.parse(profile);p.data.personal.workExperience='1年';
 expect(readFieldValue(p.data,{section:'personal',field:'workExperience'})).toMatchObject({kind:'enum',equivalents:['1年','1 年']});
});
