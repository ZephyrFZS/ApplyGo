import { it, expect } from 'vitest';
import { orderPdfPageGlyphs } from '../../src/shared/resume/reading-order';
import { proposeResume } from '../../src/shared/resume/candidates';
import type { ResumeBlock } from '../../src/shared/resume/structure';

it('single-column employers with right-aligned dates are not split into two reading columns',()=>{
 const r=orderPdfPageGlyphs([
  {str:'Work Experience',x:60,y:730,width:140},
  {str:'Example Labs Inc | Product Manager',x:60,y:700,width:260},
  {str:'Jan 2023 - Jun 2024',x:430,y:700,width:130},
  {str:'• Delivered a fictional search feature.',x:60,y:675,width:280},
  {str:'Sample Studio Inc | Product Analyst',x:60,y:630,width:270},
  {str:'Jul 2024 - Present',x:430,y:630,width:125},
 ],612,1);
 expect(r.reordered).toBe(false);
 expect(r.text.indexOf('Jan 2023')).toBeLessThan(r.text.indexOf('Delivered'));
});
it('full-width footer stays after both columns rather than inside the left column',()=>{
 const r=orderPdfPageGlyphs([
  {str:'FICTIONAL ENGLISH RESUME',x:60,y:760,width:490},
  {str:'Education',x:60,y:700,width:80},{str:'Skills',x:350,y:700,width:50},
  {str:'Example University',x:60,y:670,width:150},{str:'Python and SQL',x:350,y:670,width:120},
  {str:'Full-width summary and references available for this fictional example.',x:60,y:100,width:490},
 ],612,1);
 expect(r.reordered).toBe(true);
 expect(r.text.split('\n').at(-1)).toMatch(/^Full-width summary/);
 expect(r.text.split('\n')[0]).toBe('FICTIONAL ENGLISH RESUME');
});
it('long glyphs crossing the proposed gutter do not get silently cut into columns',()=>{
 const r=orderPdfPageGlyphs([
  {str:'Company and role with a long body line',x:60,y:700,width:390},
  {str:'2024',x:480,y:700,width:32},
  {str:'Another full sentence with many English words',x:60,y:670,width:390},
  {str:'2025',x:480,y:670,width:32},
 ],612,1);
 expect(r.reordered).toBe(false);
});
it('same-company promotion across pages remains two records when dates or role differ',()=>{
 const lines=['Work Experience','Example Labs Inc | Product Analyst | Jan 2021 - Dec 2022','• Analysed fictional requirements.','Example Labs Inc | Product Manager | Jan 2023 - Jun 2024','• Delivered a fictional feature.'];
 const blocks:ResumeBlock[]=lines.map((text,i)=>({id:`line-${i}`,text,source:{format:'pdf',line:i+1,page:i<3?1:2}}));
 const r=proposeResume(lines.join('\n'),blocks);
 expect(r.data.workExperiences).toHaveLength(2);
 expect(r.data.workExperiences![0]!.title).toBe('Product Analyst');
 expect(r.data.workExperiences![1]!.title).toBe('Product Manager');
});

it('stable two-page sidebar layout keeps the continuing main work column together',async()=>{
 const {joinReadingOrderPages}=await import('../../src/shared/resume/reading-order');
 const p1=orderPdfPageGlyphs([
  {str:'Technical Skills',x:50,y:700,width:130},{str:'Python and SQL',x:50,y:670,width:120},
  {str:'Work Experience',x:300,y:700,width:140},
  {str:'Example Labs Inc Product Manager Jan 2023 - Present',x:300,y:670,width:270},
  {str:'• Built a fictional workflow.',x:300,y:640,width:200},
 ],612,1);
 const p2=orderPdfPageGlyphs([
  {str:'Awards',x:50,y:700,width:80},{str:'Fictional campus prize',x:50,y:670,width:150},
  {str:'• Reduced duplicate steps in the same fictional project.',x:300,y:700,width:270},
  {str:'• Documented the same workflow.',x:300,y:670,width:210},
 ],612,2);
 const joined=joinReadingOrderPages([p1,p2]);const p=proposeResume(joined.text,joined.blocks);
 expect(p.data.workExperiences).toHaveLength(1);
 expect(p.data.workExperiences![0]!.description).toContain('Reduced duplicate steps');
 expect(p.data.workExperiences![0]!.description).not.toContain('campus prize');
 expect(joined.warnings.join('')).toMatch(/跨页主栏/);
 expect(joined.blocks.map(b=>b.source.page)).toContain(2);
});
it('changing gutters do not trigger cross-page column concatenation',async()=>{
 const {joinReadingOrderPages}=await import('../../src/shared/resume/reading-order');
 const pages=[1,2].map(page=>orderPdfPageGlyphs([
  {str:'Skills',x:50,y:700,width:60},{str:'Python',x:50,y:670,width:60},
  {str:page===1?'Work Experience':'• Continued',x:page===1?300:420,y:700,width:100},
  {str:'• Sample content',x:page===1?300:420,y:670,width:120},
 ],612,page));
 const joined=joinReadingOrderPages(pages);expect(joined.warnings.join('')).not.toMatch(/跨页主栏/);
 expect(joined.blocks.map(b=>b.source.page)).toEqual([1,1,1,1,2,2,2,2]);
});
it('same company and role with a different date range still opens a separate job',()=>{
 const lines=['Work Experience','Example Labs Inc Product Manager Jan 2021 - Dec 2022','- Fictional first tenure.','Example Labs Inc Product Manager Jan 2023 - Jun 2024','- Fictional second tenure.'];
 const blocks:ResumeBlock[]=lines.map((text,i)=>({id:`date-${i}`,text,source:{format:'pdf',line:i+1,page:i<3?1:2}}));
 const p=proposeResume(lines.join('\n'),blocks);expect(p.data.workExperiences).toHaveLength(2);
 expect(p.data.workExperiences![0]!.description).not.toContain('second tenure');
});
