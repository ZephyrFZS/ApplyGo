import {expect,it} from 'vitest';
import {reasonLabels,authorizationLabels,userFieldReason} from '../../src/shared/user-feedback';
import {fieldTodoReason} from '../../src/shared/run-feedback';
it('18类原因和6类授权都有用户可理解的提示，两个入口统一解释',()=>{
 expect(Object.keys(reasonLabels)).toHaveLength(18);expect(Object.keys(authorizationLabels)).toHaveLength(6);
 for(const [reasonCode,text] of Object.entries(reasonLabels)){expect(text.length).toBeGreaterThan(5);expect(text).not.toMatch(/dp=|part=|ro=|combobox/);const f={reasonCode:reasonCode as keyof typeof reasonLabels};expect(fieldTodoReason(f)).toBe(userFieldReason(f));}
});
it('不将未知结果说成未写入，不将单次确认说成敏感资料',()=>{
 expect(reasonLabels.TIMEOUT).toContain('检查网页');expect(reasonLabels.TIMEOUT).not.toMatch(/没写上|未写入/);
 expect(reasonLabels.VALIDATION_FAILED).toContain('无法确认');expect(reasonLabels.VALIDATION_FAILED).not.toContain('网页没有接受');
 expect(authorizationLabels.CONFIRMATION_REQUIRED).not.toContain('敏感');expect(authorizationLabels.UNCONFIRMED).not.toContain('勾选');
 expect(reasonLabels.PRECISION_MISMATCH).not.toMatch(/缺少月份|缺少日期|精确到日/);expect(reasonLabels.SOURCE_MISSING).not.toContain('没有这项');
});
it('授权原因优先，旧记录没有细因仍可给出保守说明',()=>{
 expect(userFieldReason({reasonCode:'REQUIRES_USER_ACTION',authorizationReason:'DOMAIN_MISMATCH'})).toContain('当前网站');expect(userFieldReason({reasonCode:'REQUIRES_USER_ACTION'})).toContain('查看网页');
});
