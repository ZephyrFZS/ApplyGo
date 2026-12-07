import { expect, it } from 'vitest';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { applyReviews, canonical, catalogDigest, descriptor, digest, e0, e1, prelabel, requestExport, evaluate, freeze, gold, sampleDigest, summary, validateDataset, type Dataset } from '../../scripts/ai-eval/core';
import { createSeed } from '../../scripts/ai-eval/seed';
import { reviewPage } from '../../scripts/ai-eval/review-page';
const seed=()=>createSeed();
// Fictional reviewer records used ONLY inside unit fixtures, never exported as real human evidence.
function approved(data:Dataset){const copy=structuredClone(data);for(const s of copy.samples)for(const reviewer of ['fixture-only-A','fixture-only-B'])s.reviews.push({reviewer,actorType:'human',at:'2026-12-07T00:00:00.000Z',verdict:'approve',label:s.proposal,note:'Synthetic test record; not a real human review'});return copy;}
function predictions(data:Dataset,split='development'){return{kind:'applygo-ai-eval-predictions',version:1,experiment:'E1',datasetDigest:digest(data),catalogDigest:data.catalogDigest,split,runner:{kind:'recorded-model',name:'fictional test artifact',promptDigest:digest('fixture'),at:'2026-12-07T00:00:00.000Z'},predictions:data.samples.filter(s=>s.split===split).map(s=>({id:s.id,decision:s.proposal.decision,source:s.proposal.source}))};}
it('seed generation is deterministic; all32 are synthetic proposals with zero human gold',()=>{
 expect(digest(seed())).toBe(digest(seed()));expect(summary(seed())).toMatchObject({total:32,humanApproved:0,provenance:{synthetic:32,'redacted-real':0}});
 expect(validateDataset(JSON.parse(readFileSync('fixtures/ai-eval/m4-seed.json','utf8')))).toEqual(seed());
});
it.each(['family','group','context'] as const)('rejects cross-split %s leakage despite different sample IDs',kind=>{
 const d=seed(),a=d.samples[0]!,b=d.samples[16]!;
 if(kind==='context')b.descriptor={...a.descriptor,fieldId:b.id,semanticFingerprint:b.id};else b.provenance[kind]=a.provenance[kind];
 expect(()=>validateDataset(d)).toThrow('泄漏');
});
it('rejects duplicate IDs and stale catalog contracts',()=>{
 const d=seed();d.samples[1]!.id=d.samples[0]!.id;expect(()=>validateDataset(d)).toThrow('重复');
 expect(()=>validateDataset({...seed(),catalogDigest:'0'.repeat(64)})).toThrow('目录');
});
it('a high-risk sample requires two distinct reviewers; disagreement is never gold',()=>{
 const s=approved(seed()).samples[8]!;s.reviews.pop();expect(gold(s).status).toBe('second-review-required');
 s.reviews.push({...s.reviews[0]!,reviewer:'fixture-only-B',label:{decision:'match',source:{section:'personal',field:'phone'},handling:'suggest',reason:'fictional disputed test'}});
 expect(gold(s).status).toBe('disputed');
});
it('imports only context-bound reviews and retains the superseded audit trail',()=>{
 const d=seed(),s=d.samples[0]!;
 const file={kind:'applygo-ai-eval-reviews',version:1,datasetDigest:digest(d),entries:[{id:s.id,sampleDigest:sampleDigest(s),review:{reviewer:'fixture-only-A',actorType:'human',at:'2026-12-07T00:00:00.000Z',verdict:'approve',label:s.proposal,note:'Synthetic test; not human evidence'}}]};
 const next=applyReviews(d,file);expect(gold(next.samples[0]!).status).toBe('approved');expect(d.samples[0]!.reviews).toHaveLength(0);
 const later=structuredClone(file);later.datasetDigest=digest(next);later.entries[0]!.review.at='2026-12-07T00:01:00.000Z';const revised=applyReviews(next,later);expect(revised.samples[0]!.reviews).toHaveLength(2);
 expect(()=>applyReviews(next,file)).toThrow('旧数据');
 expect(()=>applyReviews(d,{...file,entries:[...file.entries,...file.entries]})).toThrow('重复');
 expect(()=>applyReviews(d,{...file,entries:[{...file.entries[0],sampleDigest:'0'.repeat(64)}]})).toThrow('过期');
});
it('pending proposals produce no precision/coverage claims; malformed review actors are rejected',()=>{
 const d=seed(),r=evaluate(d,predictions(d));expect(r.status).toBe('NO_HUMAN_GOLD');expect(r.metrics.precision.value).toBeNull();expect(r.metrics.samples).toBe(0);
 const bad=seed();(bad.samples[0]!.reviews as any).push({reviewer:'model',actorType:'AI',at:new Date().toISOString(),verdict:'approve',label:bad.samples[0]!.proposal,note:'not human'});expect(()=>validateDataset(bad)).toThrow();
});
it('precision, answerable coverage, abstention and source conflict use independent denominators',()=>{
 const d=approved(seed());d.samples=[d.samples[0]!,d.samples[1]!,d.samples[8]!];const p=predictions(d);
 p.predictions[1]!.source={section:'personal',field:'email'};p.predictions[2]={id:d.samples[2]!.id,decision:'match',source:{section:'personal',field:'phone'}};
 const r=evaluate(d,p);expect(r.metrics.precision).toEqual({numerator:1,denominator:3,value:1/3});expect(r.metrics.correctMatchCoverage.value).toBe(.5);expect(r.metrics.correctAbstention.value).toBe(0);expect(r.metrics.sourceConflicts).toBe(1);expect(r.endToEndCoverage).toBeNull();
});
it('errors do not masquerade as correct abstentions; simulation is explicitly marked',()=>{
 const d=approved(seed()),p=predictions(d);p.runner.kind='simulation';
 const r=evaluate(d,{...p,predictions:p.predictions.map(s=>({...s,decision:'error',source:null}))});expect(r.status).toBe('SIMULATION_ONLY');expect(r.metrics.errors).toBe(16);expect(r.metrics.correctAbstention.numerator).toBe(0);
});
it('rejects missing, duplicated, unknown and cross-split predictions and changed data',()=>{
 const d=approved(seed()),p=predictions(d);
 expect(()=>evaluate(d,{...p,predictions:p.predictions.slice(1)})).toThrow('遗漏');
 expect(()=>evaluate(d,{...p,predictions:[...p.predictions,p.predictions[0]]})).toThrow('遗漏');
 expect(()=>evaluate(d,{...p,datasetDigest:'0'.repeat(64)})).toThrow('版本');
 const unknown=structuredClone(p);unknown.predictions[0]!.id='foreign';expect(()=>evaluate(d,unknown)).toThrow('未知');
});
it('holdout requires a fully reviewed immutable freeze and explicit final; changes invalidate it',()=>{
 expect(()=>freeze(seed())).toThrow('待审');const d=approved(seed()),lock=freeze(d),p=predictions(d,'holdout');
 expect(()=>evaluate(d,p)).toThrow('保留');expect(evaluate(d,p,{freeze:lock,final:true}).metrics.samples).toBe(8);
 const changed=structuredClone(d);changed.samples[0]!.reviews[0]!.note='changed';expect(()=>evaluate(changed,{...p,datasetDigest:digest(changed)},{freeze:lock,final:true})).toThrow('保留');
});
it('E0 runs the current cold matcher and emits only abstract sources, never resume values',()=>{
 const d=seed(),profile=JSON.parse(readFileSync('fixtures/profile.demo.json','utf8'));const p=e0(d,'development',profile);
 expect(p.predictions).toHaveLength(16);expect(p.predictions[0]).toMatchObject({decision:'match',source:{section:'personal',field:'fullName'}});
 expect(JSON.stringify(p)).not.toContain(profile.data.personal.fullName);expect(JSON.stringify(p)).not.toContain('recordId');
});
it('review HTML escapes script-ending metadata and never displays holdout proposals',()=>{
 const d=seed();d.samples[0]!.descriptor=descriptor(d.samples[0]!.id,'</script><img src=x onerror=alert(1)>');
 const html=reviewPage(d,'development');expect(html).not.toContain('</script><img');
 const payload=JSON.parse(html.match(/<script>const data=(.*);\n/)![1]!);expect(payload.samples[0].descriptor.label).toBe('</script><img src=x onerror=alert(1)>');expect(payload.samples.find((s:any)=>s.risk==='high')).not.toHaveProperty('proposal');
 expect(html).toContain("connect-src 'none'");expect(reviewPage(d,'holdout')).not.toContain('合成候选');
});
it('CLI validates, refuses frozen holdout shortcuts and will not overwrite an existing output',()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'applygo-eval-cli-')),out=path.join(dir,'report.json');
 try{
  const args=['scripts/ai-eval.mjs','validate','--dataset','fixtures/ai-eval/m4-seed.json','--out',out];execFileSync(process.execPath,args);
  expect(JSON.parse(readFileSync(out,'utf8')).humanApproved).toBe(0);expect(spawnSync(process.execPath,args).status).toBe(1);
  expect(spawnSync(process.execPath,['scripts/ai-eval.mjs','e0','--dataset','fixtures/ai-eval/m4-seed.json','--split','holdout','--final','false']).status).toBe(1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
it('E1 only combines eligible recorded predictions and cannot replace reliable local sources',()=>{
 const d=seed(),profile=JSON.parse(readFileSync('fixtures/profile.demo.json','utf8')),request=requestExport(d,'development',profile);
 expect(request.targets.length).toBeGreaterThan(0);const raw=predictions(d);raw.predictions=request.targets.map(t=>({id:t.id,decision:'abstain',source:null}));
 const combined=e1(d,'development',profile,raw);expect(combined.predictions).toHaveLength(16);expect(combined.predictions[0]).toMatchObject({source:{section:'personal',field:'fullName'}});
 const extra={...raw,predictions:[...raw.predictions,{id:d.samples[0]!.id,decision:'match',source:{section:'personal',field:'email'}}]};
 expect(()=>e1(d,'development',profile,extra)).toThrow('本地可靠');
 const text=JSON.stringify(request);expect(text).not.toMatch(/"(?:proposal|reviews|reviewer|handling)"\s*:/);expect(text).not.toContain(profile.data.personal.fullName);
});

it('recorded-model prelabels preserve provenance, never approve, and cannot replace reviewed or holdout answers',()=>{
 const d=seed(),p=predictions(d);p.runner.kind='simulation';const next=prelabel(d,p);
 expect(summary(next).humanApproved).toBe(0);expect(next.prelabelHistory?.[0]?.artifactDigest).toBe(digest(p));
 expect(()=>prelabel(approved(d),{...p,datasetDigest:digest(approved(d))})).toThrow('人工');
 expect(()=>prelabel(d,predictions(d,'holdout'))).toThrow('保留');
});

it('targeted re-review keeps the full dataset digest and human-only sensitive catalog',()=>{
 const data=seed(),html=reviewPage(data,'development',['m4-3-3','m4-4-3']);
 const payload=JSON.parse(html.match(/<script>const data=(.*);\n/)![1]!);
 expect(payload.datasetDigest).toBe(digest(data));expect(payload.samples.map((s:any)=>s.id)).toEqual(['m4-3-3','m4-4-3']);
 expect(payload.catalog.find((s:any)=>s.section==='personal').fields.find((f:any)=>f.field==='emergencyContactName')).toMatchObject({sensitive:true});
 expect(()=>reviewPage(data,'development',['m4-8-1'])).toThrow('当前集合');
 expect(()=>reviewPage(data,'development',['m4-3-3','m4-3-3'])).toThrow('重复');
});
