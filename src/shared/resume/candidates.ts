import {resumeBlocks,classifyResumeHeading,type ResumeBlock,type ParsedResumeRecord} from './structure';
import {extractAcademicScore} from './grades';
import { normalizeResumeLongText } from './paragraphs';
import { createProfileDraft } from '../profile-draft';
import type { ProfileData, DegreeLevel } from '../types';
import { layoutHeader, inferLayoutFields, isResumePresent, isDatedResumeRole } from './layout';
import { parseResumeDateToken } from './dates';
import { mapAdditionalResume, isAdditionalResumeHeading } from './additional';
import { shouldContinueAcrossPage } from './cross-page';
import { MAX_DOCUMENT_TEXT } from './limits';
export interface ResumeCandidate { id: string; section: 'personal' | 'education' | 'workExperiences' | 'internships' | 'projects' | 'preferences' | 'customFields' | 'awards' | 'certificates' | 'languages' | 'selfIntroduction'; field?: string; recordId?: string; label: string; summary: string; quote: string }
export interface ResumeProposal { data: ProfileData; candidates: ResumeCandidate[]; warnings: string[]; records:ParsedResumeRecord[]; unresolvedBlocks:ResumeBlock[] }
function date(text: string | undefined) {
  return parseResumeDateToken(text);
}
function normalizeDegree(value: string | undefined): DegreeLevel | undefined {
  const text = value?.trim().toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ') ?? '';
  const aliases: Record<string, DegreeLevel> = { bachelor: 'bachelor', master: 'master', phd: 'doctor', 'ph.d.': 'doctor', doctor: 'doctor', doctorate: 'doctor', associate: 'associate', other: 'other', 本科: 'bachelor', 学士: 'bachelor', 本科学历: 'bachelor', 学士学位: 'bachelor', 硕士: 'master', 硕士研究生: 'master', 硕士学位: 'master', 博士: 'doctor', 博士研究生: 'doctor', 博士学位: 'doctor', 大专: 'associate', 专科: 'associate', 其他: 'other' };
  if (aliases[text]) return aliases[text];
  if (/^bachelor(?:'s)? (?:degree|of [a-z][a-z &-]*)$/.test(text)) return 'bachelor';
  if (/^master(?:'s)? (?:degree|of [a-z][a-z &-]*)$/.test(text)) return 'master';
  if (/^doctor of [a-z][a-z &-]*$/.test(text)) return 'doctor';
  if (/^associate(?:'s)? (?:degree|of [a-z][a-z &-]*)$/.test(text)) return 'associate';
  return undefined;
}
export function proposeResume(text: string, sourceBlocks:ResumeBlock[]=resumeBlocks(text)): ResumeProposal {
  if (text.length > MAX_DOCUMENT_TEXT) throw new Error('校正文超过 20 万字符。');
  const data = createProfileDraft(); const candidates: ResumeCandidate[] = []; const warnings: string[] = [];
  const blocks=sourceBlocks.filter(block=>block.text.trim());
  const lines=blocks.map(block=>block.text.trim().replace(/[ \t\u00a0]+/g,' '));
  const records:ParsedResumeRecord[]=[],unresolvedBlocks:ResumeBlock[]=[];
  let crossPageContinued = false;
  const add = (field: 'fullName' | 'email' | 'phone', label: string, values: string[]) => {
    const unique = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
    if (unique.length === 1) {
      data.personal[field] = unique[0]!;
      candidates.push({ id: `personal-${field}`, section: 'personal', field, label, summary: unique[0]!, quote: lines.find((line) => line.includes(unique[0]!)) ?? unique[0]! });
    } else if (unique.length > 1) warnings.push(`${label}存在多个候选，未自动选择，请在编辑器核对。`);
  };
  const labelledNames = lines.flatMap((line) => {
    const match = line.match(/^(?:姓名|Name)\s*[:：|｜]\s*([^|｜;；:：@]{1,80})$/i);
    return match ? [match[1]!.trim()] : [];
  });
  const first = (lines[0] ?? '').replace(/^(?:个人简历|简历|Curriculum Vitae|Resume)\s*[|｜:：-]?\s*/i, '');
  const headerName = first.split(/[|｜]/)[0]?.trim() ?? '';
  const hasContact = lines.slice(0, 5).some((line) => /@|(?:\+?\d[\d() -]{6,}\d)|1[3-9]\d{9}/.test(line));
  const bareChinese = hasContact && /^[\u4e00-\u9fff]{2,4}$/.test(headerName) && !/(?:简历|经历|技能|信息|资料|介绍|简介|履历|背景|经理|工程|大学|学院|求职)/.test(headerName) ? [headerName] : [];
  const bareEnglish = hasContact && /^[A-Z][a-z]+(?:[ '-][A-Z][a-z]+){1,3}$/.test(headerName) && !/(?:University|College|Company|Inc|Ltd|Resume|Curriculum)/i.test(headerName) ? [headerName] : [];
  add('fullName', '姓名', labelledNames.length ? labelledNames : [...bareChinese, ...bareEnglish]);
  add('email', '邮箱', text.match(/(?<![A-Z0-9._%+-])[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,253}\.[A-Z]{2,63}(?![A-Z0-9.-])/gi) ?? []);
  const labelledPhones = lines.flatMap((line) => {
    const match = line.match(/(?:^|[|｜;；])\s*(?:手机(?:号码)?|电话(?:号码)?|Phone|Mobile|Tel|Contact)\s*[:：|｜]\s*(\+?[\d() -]{6,30})(?=\s*(?:[|｜;；]|$))/i);
    return match ? [match[1]!.trim()] : [];
  });
  const intlPhones = text.match(/(?<!\d)\+[1-9]\d{0,2}(?:[\s-]?\(?\d{1,4}\)?[\s-]?){1,5}\d{2,4}(?!\d)/g) ?? [];
  const phones = new Map<string, string>();
  for (const value of [...labelledPhones, ...(text.match(/(?<!\d)(?:\+86[- ]?)?1[3-9]\d{9}(?!\d)/g) ?? []), ...intlPhones]) {
    let key = value.replace(/\D/g, ''); if (key.length === 13 && key.startsWith('86')) key = key.slice(2);
    if (key.length < 8) continue;
    if (!phones.has(key)) phones.set(key, value.trim());
  }
  add('phone', '手机号', [...phones.values()]);
  type Section = 'education' | 'workExperiences' | 'internships' | 'projects';
  let section: Section | null = null; let block: string[] = [];let blockSources:ResumeBlock[]=[];let unresolvedSection=false;
  const flush = () => {
    if (!section || !block.length) { block = []; return; }
    const record:ParsedResumeRecord={section,label:block[0]!,fields:{},sourceBlockIds:blockSources.map(b=>b.id),issues:[],sourceText:block.join('\n')};records.push(record);blockSources=[];
    const fields = new Map<string, string>(); const options:Record<string,string[]>=Object.create(null);let conflict = false;
    for (const line of block) { const match = line.match(/^([^:：|｜]{1,20})\s*(?:[:：]|[|｜])\s*(.+)$/); if (match) { const originalKey = match[1]!.trim(); const aliases: Record<string,string> = { school: '学校', university: '学校', degree: '学历', major: '专业', department: '部门', 'start date': '开始时间', 'end date': '结束时间', company: '公司', title: '职位', role: '角色', 'project name': '项目名称', description: '描述' }; const key = aliases[originalKey.toLowerCase()] ?? originalKey; const value = match[2]!.trim(); (options[key]??=[]).push(value);if (fields.has(key) && fields.get(key) !== value) conflict = true; fields.set(key, value); } }
    record.fields=Object.fromEntries(fields);record.conflicts=Object.fromEntries(Object.entries(options).filter(([,values])=>new Set(values).size>1));
    if (conflict) { record.issues.push('同一字段存在冲突');warnings.push('同一经历存在冲突标签，未自动生成，请对照原文补充。'); block = []; return; }
    const inferred = inferLayoutFields(section, block,record.issues);
    const explicitDescription = fields.get('描述') ?? fields.get('项目描述') ?? fields.get('职责');
    if (explicitDescription && inferred.has('描述')) fields.set('描述', `${explicitDescription}\n${inferred.get('描述')!}`);
    for (const [key, value] of inferred) if (!fields.has(key)) fields.set(key, value);
    if(section==='education'){const explicit=fields.get('学历')??fields.get('学位'),derived=inferred.get('学历');if(explicit&&derived&&normalizeDegree(explicit)!==normalizeDegree(derived))record.issues.push(`显式学历与原文冲突：${explicit} / ${derived}`);}
    record.fields=Object.fromEntries(fields);
    if(record.issues.length){warnings.push(...record.issues);block=[];return;}
    const title = section === 'education' ? fields.get('学校') ?? fields.get('学校名称') : section === 'projects' ? fields.get('项目名称') : fields.get('公司') ?? fields.get('公司名称');
    if (!title) { record.issues.push('未能识别标题');warnings.push('有经历段落未能识别标题，请对照原文补充。'); block = []; return; }
    record.label=title;
    const targetSection = section === 'workExperiences' && /实习|\bintern(?:ship)?\b/i.test(fields.get('职位') ?? '') ? 'internships' : section;
    const list = data[targetSection] ?? [];
    if (list.length >= 20) { warnings.push(`${section === 'education' ? '教育' : '经历'}超过 20 条，超出部分请人工整理。`); block = []; return; }
    const id = `document-${targetSection}-${list.length + 1}`;
    const startText = fields.get('开始时间') ?? fields.get('入学时间');
    const endText = fields.get('结束时间') ?? fields.get('毕业时间');
    const startDate = date(startText); const endDate = date(endText); const present = isResumePresent(endText);
    if ((startText && !startDate) || (endText && !endDate && !present)) warnings.push(`「${title}」的日期未能可靠识别，已留空，请核对。`);
    if (section === 'education') {
      const degreeLevel = normalizeDegree(fields.get('学历') ?? fields.get('学位'));
      if (!degreeLevel) { record.issues.push('缺少明确学历');warnings.push(`「${title}」缺少明确学历，未生成教育条目，请在编辑器补充。`); block = []; return; }
      data.education.push({ id, school: title, department: fields.get('院系') ?? null, degreeLevel, academicDegree: fields.get('学位') ?? null, enrollmentStatus: present ? 'enrolled' : null, major: fields.get('专业') ?? null, startDate, endDate: present ? { present: true } : endDate, gpa: fields.get('GPA') ?? null, gpaScale: null, ...(extractAcademicScore(block.join('\n'))??{}), description: fields.get('描述') ?? null });
    } else if (section === 'projects') data.projects.push({ id, name: title, role: fields.get('角色') ?? fields.get('项目角色') ?? null, startDate, endDate: present ? { present: true } : endDate, url: null, description: fields.get('描述') ?? fields.get('项目描述') ?? null });
    else (data[targetSection as 'workExperiences' | 'internships'] ??= []).push({ id, company: title, department: fields.get('部门') ?? null, title: fields.get('职位') ?? fields.get('岗位') ?? null, city: fields.get('城市') ?? fields.get('工作地点') ?? fields.get('city') ?? null, startDate, endDate: present ? { present: true } : endDate, description: fields.get('描述') ?? fields.get('职责') ?? null });
    candidates.push({ id, section: targetSection, recordId: id, label: section === 'education' ? '教育经历' : section === 'projects' ? '项目经历' : targetSection === 'internships' ? '实习经历' : '工作经历', summary: title, quote: block.join('\n') });
    block = [];
  };
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const heading=classifyResumeHeading(line);
    if(heading&&heading.kind!=='subheading'){flush();section=heading.kind==='known'?heading.section:null;unresolvedSection=heading.kind==='boundary'&&!isAdditionalResumeHeading(line);if(unresolvedSection)unresolvedBlocks.push(blocks[index]!);continue;}
    if (isAdditionalResumeHeading(line)) { flush(); section = null;unresolvedSection=false; continue; }
    if(unresolvedSection)unresolvedBlocks.push(blocks[index]!);
    if (section) {
      const boundary = section === 'education' ? /^(?:学校|学校名称|school|university)\s*[:：]/i : section === 'projects' ? /^(?:项目名称|project name)\s*[:：]/i : /^(?:公司|公司名称|company)\s*[:：]/i;
      const roleContinuation = section === 'projects' && block.length === 1 && !layoutHeader('projects', block[0] ?? '')?.has('开始时间') && isDatedResumeRole(line);
      const looksLikeNew = !roleContinuation && (boundary.test(line) || Boolean(layoutHeader(section, line, lines[index + 1] ?? '', lines.slice(index + 2, index + 4))))
        && (block.some((item, blockIndex) => boundary.test(item) || layoutHeader(section!, item, block[blockIndex + 1] ?? '', block.slice(blockIndex + 2, blockIndex + 4))) || (section === 'projects' && inferLayoutFields(section, block).has('项目名称')));
      const continueAcross = looksLikeNew && shouldContinueAcrossPage(section, block, blockSources, blocks[index]!, line, lines.slice(index + 1, index + 4));
      if (continueAcross) crossPageContinued = true;
      else if (looksLikeNew) flush();
      block.push(line);blockSources.push(blocks[index]!);
    }
  }
  flush();
  mapAdditionalResume(lines, data, candidates, warnings);
  for(const record of records)if(record.issues.length)warnings.push(`待补全「${record.label}」：${record.issues.join('、')}。已识别字段与原文仍可在识别预览中查看。`);
  if(unresolvedBlocks.length)warnings.push('有暂未支持的分区已单独保留，请对照原文补充；不会并入上一段经历。');
  if (crossPageContinued) warnings.push('检测到经历跨页，已尝试续接同一段；若两段被并在一起请对照原件拆分核对。');
  warnings.push('已自动填入可识别内容，请逐项核对。常见分区、日期范围和经历标题支持无标签排版；复杂排版及未识别内容请对照原文补充，技能原文位于专业技能补充字段。导入不会自动确认事实。');
  return { data:normalizeResumeLongText(data).data, candidates, warnings,records,unresolvedBlocks };
}
export function selectResumeCandidates(proposal: ResumeProposal, selected: Set<string>): ProfileData {
  const data = createProfileDraft();
  for (const candidate of proposal.candidates) if (selected.has(candidate.id)) {
    if ((candidate.section === 'personal' || candidate.section === 'preferences') && candidate.field) (data[candidate.section] as unknown as Record<string, unknown>)[candidate.field] = structuredClone((proposal.data[candidate.section] as unknown as Record<string, unknown>)[candidate.field]);
    else if (candidate.section === 'selfIntroduction') data.selfIntroduction = proposal.data.selfIntroduction;
    else if (candidate.recordId && candidate.section !== 'personal' && candidate.section !== 'preferences') {
      const record = (proposal.data[candidate.section] ?? []).find((item) => item.id === candidate.recordId);
      if (record) ((data[candidate.section] ??= []) as unknown[]).push(structuredClone(record));
    }
  }
  return data;
}
