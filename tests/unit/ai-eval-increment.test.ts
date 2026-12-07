import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createIncrementSeed } from '../../scripts/ai-eval/increment-seed';
import { digest, freeze, requestExport, summary } from '../../scripts/ai-eval/core';
const profile=JSON.parse(readFileSync('fixtures/profile.demo.json','utf8'));
it('supplement is reproducible and contains no human labels or claimed real captures',()=>{
 const d=createIncrementSeed();expect(d).toEqual(JSON.parse(readFileSync('fixtures/ai-eval/m4-increment-v1.json','utf8')));
 expect(digest(d)).toBe(digest(createIncrementSeed()));expect(summary(d)).toMatchObject({total:16,humanApproved:0,splits:{development:8,validation:8,holdout:0},provenance:{synthetic:16,'redacted-real':0}});
 expect(d.samples.every(s=>s.reviews.length===0)).toBe(true);
});
it('retains positive proposals, ambiguous controls and blocked-component controls independently',()=>{
 const samples=createIncrementSeed().samples;
 expect(samples.filter(s=>s.proposal.handling==='suggest')).toHaveLength(12);
 expect(samples.filter(s=>s.proposal.decision==='abstain')).toHaveLength(2);
 expect(samples.filter(s=>s.proposal.handling==='blocked')).toHaveLength(2);
 expect(()=>freeze(createIncrementSeed())).toThrow('待审');
});
it('request exports enforce existing control guards and never expose proposed answers',()=>{
 const d=createIncrementSeed();for(const split of ['development','validation'] as const){
  const r=requestExport(d,split,profile),text=JSON.stringify(r);
  expect(r.targets.some(t=>d.samples.find(s=>s.id===t.id)?.proposal.handling==='blocked')).toBe(false);
  for(const key of ['proposal','reviews','data','apiKey'])expect(text).not.toContain(`"${key}":`);
 }
});
