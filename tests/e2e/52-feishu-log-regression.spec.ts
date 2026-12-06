import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {launchExtension,appUrl,importDemoProfile,getState,DEMO_ORIGIN,findDemoTab,runFill} from './helpers';

// Semantic reproductions from the user-exported 0.16.50 Formily/UD diagnostic.
// This fixture is not an exported production DOM or a live-site acceptance claim.
test('获奖短标题和精通程度从真实日志复现，写入后回读，作品描述不得串入奖项',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-feishu-log-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);
  const profile=(await getState(app)).activeProfileVersionId!;
  const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');
  await site.setContent(`<main><form>
   <section><div>获奖</div><div><label>获奖名称<input id="award-name"></label><label>获奖时间<input type="month" id="award-date"></label><label>描述<textarea id="award-desc"></textarea></label></div></section>
   <section><div>作品</div><label>作品链接<input id="portfolio"></label><label>描述<textarea id="portfolio-desc"></textarea></label></section>
   <section><div>语言能力</div><div><label>语言<input id="language"></label><label>精通程度<select id="proficiency"><option value="">请选择</option><option value="熟练">熟练</option><option value="精通">精通</option></select></label></div></section>
  </form></main>`);
  const tab=await findDemoTab(app,'edge-cases.html');const {snapshot}=await runFill(app,tab.tabId,profile,'fill');
  const award=snapshot.report.fields.find(f=>f.label==='获奖名称')!;
  expect(award).toMatchObject({outcome:'filled',source:{section:'awards',field:'name'}});
  expect(snapshot.descriptors.find(f=>f.label==='获奖名称')).toMatchObject({section:'awards',recordInstanceId:expect.any(String)});
  await expect(site.locator('#award-name')).toHaveValue('示例创新实践奖（虚构）');
  await expect(site.locator('#award-date')).not.toHaveValue('');
  await expect(site.locator('#award-desc')).not.toHaveValue('');
  expect(snapshot.report.fields.find(f=>f.label==='精通程度')).toMatchObject({outcome:'filled',source:{section:'languages',field:'proficiency'}});
  await expect(site.locator('#proficiency')).toHaveValue('熟练');
  await expect(site.locator('#portfolio')).toHaveValue('');await expect(site.locator('#portfolio-desc')).toHaveValue('');
 }finally{await f.context.close()}
});

test('UD下拉层标签不能当作孤儿字段，真正的手机号只读展示仍报告人工处理',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-ud-portal-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);
  const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');
  await site.setContent(`<main><form><section><div>基本信息</div>
   <div class="ud-formily-item"><div class="ud-formily-item-label">姓名</div><input></div>
   <div class="ud-formily-item"><div class="ud-formily-item-label">手机号码</div><div>账号固定号码</div></div>
   <div class="ud__select__dropdown"><div><div class="option-label">中国大陆</div><span>+86</span></div><div><div class="option-label">中国香港</div><span>+852</span></div></div>
  </section></form></main>`);
  const tab=await findDemoTab(app,'edge-cases.html');const {snapshot}=await runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!,'scan');
  expect(snapshot.report.fields.some(f=>/中国大陆|中国香港/.test(f.label))).toBe(false);
  expect(snapshot.report.fields.find(f=>f.label==='手机号码')).toMatchObject({reasonCode:'UNSUPPORTED_WIDGET'});
  expect(snapshot.descriptors).toHaveLength(2);
 }finally{await f.context.close()}
});
