import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchExtension, appUrl, importDemoProfile, getState, DEMO_ORIGIN, findDemoTab, runFill, callBackground } from './helpers';

// Structure copied by hand from the exported DOM contract; no account data or vendor JS.
function elementPage(scenario: string) {
  return `<!doctype html><html><head><style>input{height:36px;width:300px}li{height:30px}</style></head><body>
  <h2>基本信息</h2><label for="gender">性别</label>
  <div class="el-select ${scenario === 'disabled' ? 'is-disabled' : ''}">
  ${scenario === 'multiple' ? '<div class="el-select__tags"><span></span></div>' : ''}
  <div class="el-input el-input--suffix"><input id="gender" class="el-input__inner" readonly placeholder="请选择性别"></div></div>
  <div id="popup" class="el-select-dropdown el-popper" style="display:none"><ul class="el-select-dropdown__list">
  <li class="el-select-dropdown__item"><span>男</span></li><li class="el-select-dropdown__item"><span>女</span></li></ul></div>
  <script>
  window.picks=0;
  const input=document.querySelector('input'), popup=document.getElementById('popup');
  if(${JSON.stringify(scenario)}==='existing')input.value='女';
  input.onclick=()=>{window.opened=true;
    if(${JSON.stringify(scenario)}==='stop'){setTimeout(()=>popup.style.display='block',700);return;}
    popup.style.display=popup.style.display==='none'?'block':'none';
    if(${JSON.stringify(scenario)}==='ambiguous'){const other=popup.cloneNode(true);other.id='other';document.body.append(other);}
  };
  input.onkeydown=e=>{if(e.key==='Escape')popup.style.display='none'};
  for(const item of popup.querySelectorAll('li'))item.onclick=()=>{
    window.picks++;input.value=item.textContent;item.classList.add('selected');popup.style.display='none';
    if(${JSON.stringify(scenario)}==='rollback')setTimeout(()=>input.value='',100);
  };
  </script></body></html>`;
}
for (const scenario of ['off','normal','existing','multiple','disabled','ambiguous','rollback','stop']) {
  test('Element UI readonly dropdown '+scenario, async () => {
    const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-element-')),false);
    try {
      const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);
      if(scenario!=='off')await callBackground(app,'SET_DROPDOWN_FEATURE',{enabled:true});
      const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');await site.setContent(elementPage(scenario));
      const tab=await findDemoTab(app,'edge-cases.html');
      const filling=runFill(app,tab.tabId,(await getState(app)).activeProfileVersionId!);
      if(scenario==='stop'){
        await expect.poll(()=>site.evaluate(()=>(window as any).opened)).toBe(true);
        await callBackground(app,'SET_DROPDOWN_FEATURE',{enabled:false});
      }
      const {snapshot}=await filling;
      const field=snapshot.report.fields.find(item=>item.label==='性别')!;
      const descriptor=snapshot.descriptors.find(item=>item.label==='性别')!;
      if(scenario==='normal'){
        expect(field.outcome).toBe('filled');expect(descriptor.unsupportedReason).toBeNull();
        await expect(site.locator('#gender')).toHaveValue('男');
        expect(await site.evaluate(()=>(window as any).picks)).toBe(1);
      }else{
        expect(field.outcome).not.toBe('filled');
        expect(await site.evaluate(()=>(window as any).picks)).toBe(scenario==='rollback'?2:0);
        if(scenario==='off')expect(descriptor.unsupportedReason).toContain('只读');
        if(scenario==='multiple')expect(field.reasonCode).toBe('REQUIRES_USER_ACTION');
        if(scenario==='rollback')expect(field.reasonCode).toBe('VALIDATION_FAILED');
        if(scenario==='stop')expect(field.reasonCode).toBe('USER_CANCELLED');
      }
    }finally{await f.context.close();}
  });
}
