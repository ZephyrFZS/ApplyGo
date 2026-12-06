import { test, expect, type Page } from '@playwright/test';
import { buildSync } from 'esbuild';
import path from 'node:path';
import { ROOT, DEMO_ORIGIN } from './helpers';
const bundle=path.join(ROOT,'.test-dist/tencent-harness.js');
test.describe.skip('腾讯专项草稿：用户要求后置，未注册到生产适配器',()=>{
test.beforeAll(()=>buildSync({entryPoints:[path.join(ROOT,'tests/fixtures/tencent-harness.ts')],bundle:true,format:'iife',globalName:'TencentHarness',outfile:bundle}));
// Reconstructed from Tencent's public Vue render functions; no user resume data or downloaded code runs here.
const row=(label:string,control:string)=>`<div class="info_box"><div class="subtitle">${label}</div><div class="input_box">${control}</div></div>`;
const input=(id:string,extra='')=>`<input id="${id}" class="el-input__inner" ${extra}>`;
const name=(id:string)=>`<div class="select">${input(id,'class="inp el-input__inner" maxlength="100"')}</div>`.replace('class="el-input__inner" class="inp el-input__inner"','class="inp el-input__inner"');
const dates=(prefix:string)=>`<div class="el-date-editor el-date-editor--date">${input(prefix+'-start','placeholder="选择日期"')}</div><span>-</span><div class="el-date-editor el-date-editor--date">${input(prefix+'-end','placeholder="选择日期"')}</div>`;
const education=(suffix='')=>`<div class="experience_box"><div class="experience_title">${suffix?'先前教育经历':'当前教育经历'}<div class="currentEducationtText">请提供你当前在读的教育信息，如属于已毕业状态，则提供你最高学历的教育信息。</div></div><div class="info_list">${row('学校名称*',name('school'+suffix))}${row('专业*',name('major'+suffix))}${row('院系*',input('department'+suffix))}${row('起止时间*',dates('edu'+suffix))}${row('GPA-GPA',input('gpa'+suffix))}${row('GPA-BASE',input('base'+suffix))}${row('论文','<textarea></textarea>')}</div></div>`;
async function setup(page:Page,extraEducation=false){
 await page.route('**/tencent-structure.html',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8"><style>input,textarea{display:inline-block;width:150px;height:24px}.el-select-dropdown{position:fixed;top:10px;right:10px;background:white}.selected{font-weight:bold}</style><ul class="send_list"><li class="send_box" id="page-resume-sections2"><div class="send_title">基础信息</div><div class="send_content"><div class="info_list"><div class="info_box phone"><div class="subtitle">手机号码*</div><div class="phone-tip">如您是中国大陆籍，建议您使用+86的中国手机号码注册简历</div><div class="input_box"><div class="el-select my-selent-phone">${input('prefix','readonly value="+86"')}</div>${input('phone')}</div></div><div class="info_box"><div class="subtitle">邮箱*</div><div class="phone-tip">建议填写常用的QQ邮箱</div><div class="input_box">${input('email')}</div></div>${row('国家/地区*',`<div class="el-select" id="country-select">${input('country','readonly')}</div>`)}${row('感兴趣的事业群',`<div class="el-select is-disabled">${input('disabled','readonly disabled')}</div>`)}</div></div></li><li class="send_box educationBox" id="page-resume-sections4"><div class="send_title"><span>教育经历</span></div><div class="send_content">${education()}${extraEducation?education('-prior'):''}</div></li><li class="send_box" id="page-resume-sections5"><div class="send_title">实习经历</div><div class="send_content"><div class="experience_box"><div class="info_list"><div class="experience_title">实习经历-1</div>${row('公司*',name('company'))}${row('职位*',input('job'))}${row('描述','<textarea id="intern-description"></textarea>')}</div></div></div></li><li class="send_box" id="page-resume-sections3">${row('期望工作城市*',`<div class="el-select"><div class="el-select__tags"></div>${input('cities','readonly')}</div>`)}</li></ul><label>产品 应届毕业生<input type="checkbox"></label><div class="el-select-dropdown" id="foreign-menu"><li class="el-select-dropdown__item">中国</li></div><div class="el-select-dropdown" id="country-menu" style="display:none"><li class="el-select-dropdown__item">中国</li><li class="el-select-dropdown__item">英国</li></div>`}));
 await page.goto(`${DEMO_ORIGIN}/tencent-structure.html`);
 await page.evaluate(()=>{
  (window as any).model={};
  document.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('input:not([readonly]),textarea').forEach(node=>{
   node.addEventListener('input',()=>{if(!node.closest('.el-date-editor'))(window as any).model[node.id]=node.value;});
   node.addEventListener('change',()=>{if(node.closest('.el-date-editor')&&/^\d{4}-\d{2}-\d{2}$/.test(node.value))(window as any).model[node.id]=node.value;});
  });
  const root=document.querySelector('#country-select')!,menu=document.querySelector<HTMLElement>('#country-menu')!,field=document.querySelector<HTMLInputElement>('#country')!;
  root.addEventListener('click',()=>{menu.style.display=menu.style.display==='none'?'block':'none';});
  menu.querySelectorAll('li').forEach(option=>option.addEventListener('click',()=>{field.value=option.textContent!;(window as any).model.country=field.value;option.classList.add('selected');menu.style.display='none';}));
 });
 await page.addScriptTag({path:bundle});
}
async function inspect(page:Page){return page.evaluate(()=>(window as any).TencentHarness.inspect());}
async function fill(page:Page,fullDates=false){const view=await inspect(page);const records=view.recordInstances.filter((record:any)=>record.section==='education');const bindings=Object.fromEntries(records.map((record:any,index:number)=>[record.recordInstanceId,view.education[index]?.id]));return page.evaluate(([b,dates])=>(window as any).TencentHarness.fill(b,dates),[bindings,fullDates]);}

test('真实选择器恢复教育整组、正确标签和文本搜索框；排除表单外控件',async({page})=>{
 await setup(page);const view=await inspect(page);expect(view.selected).toBe(true);expect(view.wrongHost).toBe(false);
 const fields=view.descriptors;expect(fields.some((field:any)=>field.label==='产品 应届毕业生')).toBe(false);
 expect(fields.find((field:any)=>field.label==='邮箱*').evidence.labelSource).toBe('site-adapter');expect(fields.some((field:any)=>field.label.startsWith('建议填写'))).toBe(false);
 const school=fields.find((field:any)=>field.label==='学校名称*'),major=fields.find((field:any)=>field.label==='专业*'),paper=fields.find((field:any)=>field.label==='论文');
 expect(school.section).toBe('education');expect(school.recordInstanceId).toBeTruthy();expect(major.recordInstanceId).toBe(school.recordInstanceId);expect(paper.section).toBe('education');expect(paper.recordInstanceId).toBe(school.recordInstanceId);expect(school.controlKind).toBe('text');expect(school.evidence.componentId).toBe('tencent-name-search-text');
 expect(view.recordInstances.filter((record:any)=>record.section==='education')).toHaveLength(1);
 const country=fields.find((field:any)=>field.label==='国家/地区*');expect(country.readOnly).toBe(false);expect(country.evidence.componentId).toBe('element-ui-single-select');expect(fields.find((field:any)=>field.label==='感兴趣的事业群').disabled).toBe(true);expect(fields.find((field:any)=>field.label==='期望工作城市*').readOnly).toBe(true);
});
test('明确整组绑定后填写手机、邮箱、学校、公司；日精度不足保持待处理',async({page})=>{
 await setup(page);const outcome=await fill(page);await expect(page.locator('#phone')).toHaveValue('00000000000');await expect(page.locator('#email')).toHaveValue('lin@example.com');await expect(page.locator('#company')).not.toHaveValue('');await expect(page.locator('#school')).not.toHaveValue('');
 const model=await page.evaluate(()=>(window as any).model);expect(model.phone).toBe('00000000000');expect(model.school).toBe(await page.locator('#school').inputValue());expect(model.country).toBe('中国');
 expect(outcome.results.some((field:any)=>field.reasonCode==='PRECISION_MISMATCH')).toBe(true);await expect(page.locator('#edu-start')).toHaveValue('');await expect(page.locator('#prefix')).toHaveValue('+86');await expect(page.locator('#disabled')).toHaveValue('');
});
test('完整日期走组件change提交；两段教育不合并，不按页面顺序自动绑定',async({page})=>{
 await setup(page,true);const view=await inspect(page);const records=view.recordInstances.filter((record:any)=>record.section==='education');expect(records).toHaveLength(2);expect(records[0].recordInstanceId).not.toBe(records[1].recordInstanceId);
 const pending=await page.evaluate(()=>(window as any).TencentHarness.preview());expect(pending.some((field:any)=>field.reasonCode==='AMBIGUOUS_RECORD')).toBe(true);
 await fill(page,true);expect((await page.locator('#edu-start').inputValue())).toMatch(/^\d{4}-\d{2}-15$/);expect((await page.locator('#edu-prior-start').inputValue())).toMatch(/^\d{4}-\d{2}-15$/);const model=await page.evaluate(()=>(window as any).model);expect(model['edu-start']).toBe(await page.locator('#edu-start').inputValue());
});
test('不选已有外来菜单；选项歧义不写，已有值不覆盖',async({page})=>{
 await setup(page);await page.locator('#country-menu').evaluate(menu=>menu.append(menu.firstElementChild!.cloneNode(true)));await fill(page);await expect(page.locator('#country')).toHaveValue('');
 await page.locator('#phone').fill('保留已有号码');await fill(page);await expect(page.locator('#phone')).toHaveValue('保留已有号码');
});

});
