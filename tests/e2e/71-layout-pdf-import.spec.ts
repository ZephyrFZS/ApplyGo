import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {launchExtension,appUrl,getState,ROOT} from './helpers';
for(const scenario of ['sidebar-cross-page','right-dates','promotion'])test(`英文实际PDF阅读顺序 ${scenario}`,async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-layout-pdf-')),false);
 try{
  const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));
  await app.locator('#resume-document-file').setInputFiles(path.join(ROOT,`tests/fixtures/documents/resume-en-${scenario}.pdf`));
  await app.locator('#btn-continue-resume').click();await expect(app.locator('#draft-save-status')).toContainText('已自动保存');
  const state=await getState(app);const data=state.editorDrafts[0]!.data;
  expect(state.profiles).toHaveLength(0);expect(data.personal.fullName).toBe('Taylor Sample');
  if(scenario==='sidebar-cross-page'){
   expect(data.workExperiences).toHaveLength(1);expect(data.workExperiences![0]).toMatchObject({company:'Example Labs Inc',title:'Product Manager',startDate:{year:2023,month:1},endDate:{present:true}});
   expect(data.workExperiences![0]!.description).toContain('Reduced duplicate steps');expect(data.workExperiences![0]!.description).not.toContain('campus prize');
  }else{
   expect(data.workExperiences).toHaveLength(2);expect(data.workExperiences![0]).toMatchObject({title:'Product Analyst',startDate:{year:2021,month:1},endDate:{year:2022,month:12}});
   expect(data.workExperiences![1]).toMatchObject({title:'Product Manager',startDate:{year:2023,month:1},endDate:{year:2024,month:6}});
  }
  expect(data.fieldAuthorizations.every(p=>p.confirmedAt===null)).toBe(true);
 }finally{await f.context.close();}
});
