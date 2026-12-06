/** Logical blocks retain original line references; optional page/table/column come from layout-aware extract. */
export interface ResumeBlockSource {
  format: 'pdf' | 'docx' | 'image' | 'text';
  line: number;
  page?: number;
  column?: number;
  bbox?: { x: number; y: number; w?: number; h?: number };
  table?: { index: number; row: number; col: number };
}
export interface ResumeBlock { id: string; text: string; source: ResumeBlockSource }
export type ResumeSection='education'|'workExperiences'|'internships'|'projects';
export interface ParsedResumeRecord {section:ResumeSection;label:string;fields:Record<string,string>;sourceBlockIds:string[];issues:string[];sourceText?:string;conflicts?:Record<string,string[]>}
export function resumeBlocks(text:string,format:ResumeBlock['source']['format']='text'):ResumeBlock[]{return text.split(/\r?\n/).map((text,index)=>({id:`source-line-${index+1}`,text,source:{format,line:index+1}}));}
export function headingKey(text:string){return text.trim().replace(/^[（(]?[一二三四五六七八九十\d]+[、.．)）]\s*/,'').replace(/[:：]$/,'').replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g,'$1').toLowerCase();}
const sections:Record<string,ResumeSection>={教育经历:'education',教育背景:'education',学习经历:'education',工作经历:'workExperiences',工作经验:'workExperiences',职业经历:'workExperiences',实习经历:'internships',项目经历:'projects',项目经验:'projects',毕业设计:'projects',毕业设计项目:'projects',硕士毕业设计项目:'projects',本科毕业设计项目:'projects',education:'education','academic background':'education','work experience':'workExperiences','work experiences':'workExperiences','professional experience':'workExperiences',employment:'workExperiences','work history':'workExperiences',internships:'internships','internship experience':'internships',projects:'projects','project experience':'projects'};
export function classifyResumeHeading(text:string):{kind:'known';section:ResumeSection}|{kind:'boundary'}|{kind:'subheading'}|null{
 const key=headingKey(text);if(/^(?:(?:业务|项目|工作|行业)(?:背景|概况)|主要职责|个人职责|工作职责|项目职责|项目目标|项目成果|工作成果)$/.test(key))return {kind:'subheading'};if(sections[key])return {kind:'known',section:sections[key]!};
 if(/^(?:技能|专业技能|其他技能及专业|技能特长|技能证书|语言能力|语言技能|获奖经历|获奖情况|荣誉奖项|自我评价|自我介绍|个人简介|求职意向|个人信息|基本信息|证书|资格证书|证书资质|其他信息|校园经历|在校任职与荣誉|校园任职|综合素质|职业意向|作品集|联系方式|skills|technical skills|certificates|certifications|awards|summary|summary statement|profile|contact information|extra-curricular activities)[:：]?$/i.test(key)||/^其他说明[:：]/.test(key))return {kind:'boundary'};
 // Unknown short section titles form a boundary, never become the previous employer's duties.
 if(/^[\u4e00-\u9fff]{2,14}(?:经历|背景|荣誉|素质|技能|概况)[:：]?$/.test(key))return {kind:'boundary'};
 return null;
}

export interface ResumeImportReview {records:ParsedResumeRecord[];unresolvedBlocks:ResumeBlock[]}
export function pendingImportReview(proposal:{records:ParsedResumeRecord[];unresolvedBlocks:ResumeBlock[]}):ResumeImportReview|undefined {
 const value={records:proposal.records.filter(record=>record.issues.length),unresolvedBlocks:proposal.unresolvedBlocks};
 if(!value.records.length&&!value.unresolvedBlocks.length)return undefined;
 if(value.records.length>200||value.unresolvedBlocks.length>5000||value.records.some(record=>record.sourceBlockIds.length>5000))throw new Error('待补片段过多，请拆分文件；不会截断原文。');
 if(new TextEncoder().encode(JSON.stringify(value)).length>256*1024)throw new Error('待补全信息超过256KiB，请拆分文件；不会丢弃片段或覆盖资料。');
 return structuredClone(value);
}
