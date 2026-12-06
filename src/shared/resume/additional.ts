import {classifyResumeHeading} from './structure';
import type { ProfileData } from '../types';
import type { ResumeCandidate } from './candidates';
import { partialDateSchema, MAX_TEXT } from '../schemas';

const heading = (line: string) => line.replace(/^[一二三四五六七八九十\d]+[、.．)）]\s*/, '').replace(/[:：]$/, '').replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '$1').toLowerCase();
const sections: Record<string, string> = { 技能: 'skills', 专业技能: 'skills', 其他技能及专业: 'skills', 技能特长: 'skills', 技能证书: 'skills', skills: 'skills', 证书: 'certificates', 资格证书: 'certificates', 证书资质: 'certificates', certificates: 'certificates', certifications: 'certificates', 获奖经历: 'awards', 获奖情况: 'awards', 荣誉奖项: 'awards', awards: 'awards', 自我评价: 'summary', 自我介绍: 'summary', 个人简介: 'summary', summary: 'summary', 语言能力: 'languages', 语言技能: 'languages', languages: 'languages', 求职意向: 'preferences' };
export const isAdditionalResumeHeading = (line: string): boolean => Boolean(sections[heading(line)] || sections[heading(line.split(/[:：]/)[0] ?? '')]);
const stop = /^(?:教育经历|教育背景|工作经历|实习经历|项目经历|项目经验|个人信息|基本信息|其他信息|校园经历|作品集|联系方式|education|work experiences?|internships?|internship experience|projects?|project experience|profile|contact information)$/;
const DATE = /(?<!\d)(\d{4})(?:[./年-](\d{1,2})(?:[./月-](\d{1,2})日?)?月?)?(?!\d)/;

/** Only extract a date at a clear record boundary. A standard/model number stays part of the name. */
function recordDate(first: string, labelled: boolean, explicit: string | undefined) {
  let found: RegExpMatchArray | null = null;
  if (explicit) found = explicit.match(DATE);
  else if (!labelled) {
    for (const match of first.matchAll(new RegExp(DATE.source, 'g'))) {
      if (!/^(?:19|20)\d{2}|^2100/.test(match[0])) continue;
      const before = first.slice(0, match.index).trimEnd(); const after = first.slice(match.index! + match[0].length).trim();
      const leading = match.index === 0 && (!after || /^[\s|｜,，、]/.test(first.slice(match[0].length)));
      const trailing = /^(?:[）)])?$/.test(after) && /[\s|｜（(]$/.test(first.slice(0, match.index)) && (match[0].length > 4 || /[|｜（(]$/.test(before));
      if (leading || trailing) { found = match; break; }
    }
  }
  const parsed = found ? partialDateSchema.safeParse({ year: Number(found[1]), ...(found[2] ? { month: Number(found[2]) } : {}), ...(found[3] ? { day: Number(found[3]) } : {}) }) : null;
  const date = parsed?.success ? parsed.data : null;
  const title = date && !explicit && found ? first.slice(0, found.index) + first.slice(found.index! + found[0].length) : first;
  return { date, title, invalid: Boolean((explicit || found) && !date) };
}
const RECORD_START = /^(?:(?:奖项名称|获奖名称|证书名称|名称|Name)\s*[:：]|[•●·*]\s*|[（(]?\d{1,2}[）).、]\s*|(?:19|20)\d{2}(?:[./年-]\d{1,2}(?:[./月-]\d{1,2}日?)?月?)?(?=\s|[|｜,，]))/i;

export function mapAdditionalResume(lines: string[], data: ProfileData, candidates: ResumeCandidate[], warnings: string[]): void {
  const scalar = (section: 'personal' | 'preferences', field: string, label: string, values: string[], list = false) => {
    const unique = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
    if (unique.length > 1) { warnings.push(`${label}有多个不同表述，请人工核对，未自动选择。`); return; }
    if (!unique.length) return;
    const value = unique[0]!;
    (data[section] as unknown as Record<string, unknown>)[field] = list ? value.split(/[,，、;；]/).map((part) => part.trim()).filter(Boolean) : value;
    candidates.push({ id: `${section}-${field}`, section, field, label, summary: value, quote: lines.find((line) => line.includes(value)) ?? value });
  };
  const labels = (expression: RegExp) => lines.flatMap((line) => { const match = line.match(expression); return match ? [match[1]!] : []; });
  scalar('preferences', 'targetRoles', '意向岗位', labels(/^(?:求职意向|意向岗位|目标岗位|Target roles?)\s*[:：]\s*([^|｜]+?)(?=\s*[|｜]|$)/i), true);
  scalar('preferences', 'preferredCities', '意向城市', labels(/^(?:意向城市|期望工作城市|Preferred cities)\s*[:：]\s*([^|｜]+)(?=\s*[|｜]|$)/i), true);
  scalar('preferences', 'availabilityText', '到岗说明', [...labels(/^(?:到岗时间|到岗说明|Availability)\s*[:：]\s*([^|｜]+)(?=\s*[|｜]|$)/i), ...lines.slice(0, 8).flatMap((line) => line.split(/[|｜]/).map((part) => part.trim()).filter((part) => /^(?:随时到岗|立即到岗|\d+\s*(?:周|个?月|天)(?:内|后)?到岗)$/.test(part)))]);
  scalar('personal', 'workExperience', '工作经验', lines.slice(0, 8).flatMap((line) => { const match = line.match(/(?:^|[|｜])\s*(\d+\s*年)(?:工作)?经验\s*(?=[|｜]|$)/); return match ? [match[1]!.replace(/\s+/g, '')] : []; }));
  for (const [field, label] of [['englishName', '英文名'], ['currentCity', '现居城市'], ['wechat', '微信号'], ['homepage', '个人主页'], ['github', 'GitHub']] as const) {
    scalar('personal', field, label, labels(new RegExp(`^${label}\\s*[:：]\\s*([^|｜]+)$`, 'i')));
  }
  let section: string | null = null; let block: string[] = [];
  const flush = () => {
    if (!section || !block.length) { block = []; return; }
    if (section === 'skills') {
      const value = block.join('\n');
      if (value.length + (data.customFields.find((item) => item.id === 'document-skills')?.value?.toString().length ?? 0) > MAX_TEXT) { warnings.push('技能原文过长，请人工整理后补充。'); block = []; return; }
      const existing = data.customFields.find((item) => item.id === 'document-skills');
      if (existing?.type === 'text') existing.value = [existing.value, value].filter(Boolean).join('\n');
      else { data.customFields.push({ id: 'document-skills', label: '专业技能', aliases: ['技能特长', '技能描述', '专业能力'], type: 'text', value, fillPolicy: 'confirm', confirmedAt: null, sensitive: false, decisionField: false, applicableDomains: [] }); candidates.push({ id: 'document-skills', section: 'customFields', recordId: 'document-skills', label: '专业技能', summary: '保留技能原文', quote: value }); }
    } else if (section === 'summary') {
      const value = [data.selfIntroduction, block.join('\n')].filter(Boolean).join('\n');
      if (value.length > MAX_TEXT) { warnings.push('自我介绍过长，请人工整理。'); block = []; return; }
      data.selfIntroduction = value;
      candidates.push({ id: 'selfIntroduction-text', section: 'selfIntroduction', field: 'text', label: '自我介绍', summary: '保留原文', quote: block.join('\n') });
    } else if (section === 'languages') {
      for (const line of block) {
        if (data.languages.length >= 20) { warnings.push('语言条目超过 20 条，请人工整理。'); break; }
        const match = line.match(/^(英语|日语|法语|德语|西班牙语|中文|English|Japanese)\s*(?:[|｜:：]\s*)?(.*)$/i);
        if (!match) { warnings.push('有语言能力内容未能拆分，已保留在原文中。'); continue; }
        const exam = match[2]!.match(/(?:IELTS|TOEFL|CET[- ]?[46]|雅思|托福|英语[四六]级)/i)?.[0] ?? null;
        const score = exam ? match[2]!.slice(match[2]!.indexOf(exam) + exam.length).match(/^[\s:：|｜（(]*(\d+(?:\.\d+)?)/)?.[1] ?? null : null;
        const id = `document-language-${data.languages.length + 1}`;
        data.languages.push({ id, language: match[1]!, certificate: exam, score, examDate: null, proficiency: null });
        candidates.push({ id, section: 'languages', recordId: id, label: '语言能力', summary: match[1]!, quote: line });
      }
    } else if (section === 'certificates' || section === 'awards') {
      const target = section; let record: string[] = [];
      const emit = () => {
        if (!record.length) return;
        if ((data[target]?.length ?? 0) >= 20) { warnings.push('证书或奖项超过 20 条，请人工整理。'); record = []; return; }
        const first = record[0]!.replace(/^\s*(?:[•●·*\-]|[（(]?\d{1,2}[）).、])\s*/, '');
        const labelledName = first.match(/^(?:奖项名称|获奖名称|证书名称|名称|Name)\s*[:：]\s*(.+)$/i)?.[1];
        const dateLine = record.find((line) => /^(?:时间|获奖时间|获得时间|颁发时间|Date)\s*[:：]/i.test(line));
        const parsed = recordDate(first, Boolean(labelledName), dateLine);
        const date = parsed.date;
        if (parsed.invalid) warnings.push('证书或奖项日期无效，原文已保留，请核对。');
        const title = (labelledName ?? parsed.title).replace(/[（(]\s*[）)]/g, '').replace(/^[\s|｜,，-]+|[\s|｜,，-]+$/g, '').split(/[|｜]/)[0]!.trim();
        if (!title) { record = []; return; }
        const id = `document-${target}-${(data[target]?.length ?? 0) + 1}`;
        const details = record.slice(1).filter((line) => !/^(?:时间|获奖时间|获得时间|颁发时间|Date)\s*[:：]/i.test(line));
        const issuer = record.find((line) => /^(?:颁发机构|颁奖单位|Issuer)\s*[:：]/i.test(line))?.replace(/^[^:：]+[:：]\s*/, '') ?? null;
        const extra = first.split(/[|｜]/).slice(1).join(' ｜ ');
        const description = [extra, ...(parsed.invalid && dateLine ? [dateLine] : []), ...details].filter(Boolean).join('\n') || null;
        if (target === 'awards') (data.awards ??= []).push({ id, name: title, date, issuer, description });
        else (data.certificates ??= []).push({ id, name: title, obtainedAt: date, description });
        candidates.push({ id, section: target, recordId: id, label: target === 'awards' ? '获奖经历' : '证书', summary: title, quote: record.join('\n') }); record = [];
      };
      for (const line of block) {
        const detail = /^(?:描述|说明|颁发机构|颁奖单位|时间|获奖时间|获得时间|颁发时间|Date|Issuer|Description)\s*[:：]/i.test(line);
        const markedDescription = /^(?:[•●·*]\s*|[（(]?\d{1,2}[）).、]\s*)(?:负责|参与|主导|完成|承担|担任|设计|协同|组织|成果|说明|职责|Responsible|Participated|Led|Built|Developed)/i.test(line) || (/^[•●·*]/.test(line) && /[。！？.!?]$/.test(line));
        if (!detail && RECORD_START.test(line) && !markedDescription) emit();
        else if (!detail && record.length && !/[。！？.!?]$/.test(line)) warnings.push('证书或获奖续行缺少明确分隔，已保留为描述，请核对是否需要拆分。');
        record.push(line);
      }
      emit();
    }
    block = [];
  };
  for (const line of lines) {
    if (/^(?:其他说明|其他信息)\s*[:：]/.test(line)) { flush(); section = null; continue; }
    const inline = line.match(/^([^:：]{1,25})[:：]\s*(.+)$/);
    if (inline && sections[heading(inline[1]!)]) { flush(); section = sections[heading(inline[1]!)]!; block.push(inline[2]!); continue; }
    const title = heading(line);
    if (sections[title] || stop.test(title)||(classifyResumeHeading(line)&&classifyResumeHeading(line)?.kind!=='subheading')) { flush(); section = sections[title] ?? null; continue; }
    if (section) block.push(line);
  }
  flush();
}
