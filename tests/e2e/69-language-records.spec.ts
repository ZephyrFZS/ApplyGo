import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { appUrl, callBackground, getState, importDemoProfile, launchExtension, DEMO_ORIGIN, findDemoTab, runFill } from './helpers';
import { synchronizeStandardPolicies } from '../../src/shared/profile-draft';

for (const mode of ['ability', 'exams', 'conflict'] as const) {
  test(`语言空分区按发现的字段新增：${mode}`, async () => {
    const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-language-')),false);
    try {
      const app=await f.context.newPage();await app.goto(appUrl(f.extensionId));await importDemoProfile(app);
      const state=await getState(app);const data=structuredClone(state.profiles.find(p=>p.profileVersionId===state.activeProfileVersionId)!.data);
      data.languages=Array.from({length:4},(_,i)=>({id:`test-exam-${i}`,primary:i===1,language:'英语',certificate:['CET-4','IELTS','CET-6','TOEFL'][i]!,score:String(6+i),examDate:null,proficiency:mode==='conflict'&&i===2?'基础':'熟练',listeningSpeaking:'熟练',readingWriting:'熟练'}));
      synchronizeStandardPolicies(data);data.fieldAuthorizations.forEach(p=>{p.fillPolicy=p.source.section==='languages'?'auto':'manual';p.confirmedAt=p.source.section==='languages'?state.profiles[0]!.createdAt:null;});
      const reviewedSources=data.fieldAuthorizations.filter(p=>p.fillPolicy==='auto'&&data.languages.find(r=>r.id===p.source.recordId)?.[p.source.field as keyof typeof data.languages[number]]!=null).map(p=>p.source);
      const made=await callBackground<{profileVersionId:string}>(app,'CREATE_PROFILE',{name:'语言规划虚构测试',data,reviewedSources,expectedRevision:state.revision});
      const site=await f.context.newPage();await site.goto(DEMO_ORIGIN+'/edge-cases.html');
      await site.setContent('<meta name="applygo-moka-fixture" content="true"><main><section class="apply-block-language"><h2 class="blockTitle-fixture">语言能力</h2><button type="button" id="add-language">添加</button></section></main>');
      await site.evaluate(mode=>{
        let n=0;const add=document.querySelector('#add-language')!;
        add.addEventListener('click',()=>{
          const card=document.createElement('div');card.setAttribute('data-record-section','languages');
          const labels=mode==='exams'?['语言类型','证书','分数']:['语言类型','掌握程度','听说','读写'];
          card.innerHTML=labels.map((label,i)=>`<div><label for="l-${n}-${i}">${label}</label><input id="l-${n}-${i}"></div>`).join('');
          n++;add.before(card);
        });
      },mode);
      const tab=await findDemoTab(app,'edge-cases.html');const {snapshot}=await runFill(app,tab.tabId,made.profileVersionId,'fill');
      await expect(site.locator('[data-record-section=languages]')).toHaveCount(mode==='exams'?4:1);
      if(mode==='conflict'){
        expect(snapshot.report.fields.every(x=>x.reasonCode==='AMBIGUOUS_RECORD')).toBe(true);
        await expect(site.locator('input').first()).toHaveValue('');
      }else{
        expect(snapshot.report.fields.filter(x=>x.outcome==='filled')).toHaveLength(mode==='exams'?12:4);
        await expect(site.locator('input').first()).toHaveValue('英语');
        if(mode==='ability')expect(snapshot.report.fields.every(x=>x.source?.section==='languages')).toBe(true);
        else for(let i=0;i<4;i++)await expect(site.locator('[data-record-section=languages]').nth(i).locator('input').nth(1)).toHaveValue(data.languages[i]!.certificate!);
      }
      expect((await getState(app)).profiles.find(p=>p.profileVersionId===made.profileVersionId)!.data.languages).toEqual(data.languages);
    }finally{await f.context.close();}
  });
}
