import { layoutHeader, inferLayoutFields } from './layout';
import { parseResumeDateToken, isResumePresent } from './dates';
import type { ResumeBlock, ResumeSection } from './structure';

function normalizeTitle(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '').replace(/[（(].*?[）)]/g, '');
}

function openTitle(section: ResumeSection, block: string[]): string | null {
  if (!block.length) return null;
  const labelled = section === 'education'
    ? block.find((line) => /^(?:学校|学校名称|school|university)\s*[:：]/i.test(line))
    : section === 'projects'
      ? block.find((line) => /^(?:项目名称|project name)\s*[:：]/i.test(line))
      : block.find((line) => /^(?:公司|公司名称|company)\s*[:：]/i.test(line));
  if (labelled) {
    const value = labelled.split(/[:：]/).slice(1).join(':').trim();
    return value ? normalizeTitle(value) : null;
  }
  const header = layoutHeader(section, block[0] ?? '', block[1] ?? '', block.slice(2, 4));
  if (!header) return null;
  const key = section === 'education' ? '学校' : section === 'projects' ? '项目名称' : '公司';
  const value = header.get(key);
  return value ? normalizeTitle(value) : null;
}

function incomingTitle(section: ResumeSection, line: string, nextLine: string, following: string[]): string | null {
  const labelled = section === 'education'
    ? line.match(/^(?:学校|学校名称|school|university)\s*[:：]\s*(.+)$/i)
    : section === 'projects'
      ? line.match(/^(?:项目名称|project name)\s*[:：]\s*(.+)$/i)
      : line.match(/^(?:公司|公司名称|company)\s*[:：]\s*(.+)$/i);
  if (labelled?.[1]) return normalizeTitle(labelled[1]);
  const header = layoutHeader(section, line, nextLine, following);
  if (!header) return null;
  const key = section === 'education' ? '学校' : section === 'projects' ? '项目名称' : '公司';
  const value = header.get(key);
  return value ? normalizeTitle(value) : null;
}

/** True when the current line sits on a later page than the open record's last source block. */
export function isPageBoundary(openSources: ResumeBlock[], next: ResumeBlock | undefined): boolean {
  if (!next?.source.page || !openSources.length) return false;
  const previous = openSources[openSources.length - 1]!.source.page;
  return Boolean(previous && next.source.page !== previous);
}

/**
 * Suppress flush across a page break when the new line repeats the same employer/school/project
 * (common running headers) or only continues an incomplete header (dates/role on the next page).
 */
export function shouldContinueAcrossPage(
  section: ResumeSection,
  openBlock: string[],
  openSources: ResumeBlock[],
  nextBlock: ResumeBlock,
  nextLine: string,
  followingLines: string[],
): boolean {
  if (!isPageBoundary(openSources, nextBlock) || !openBlock.length) return false;
  if (/^[•●·*\-]/.test(nextLine.trim())) return true;

  const current = openTitle(section, openBlock);
  const incoming = incomingTitle(section, nextLine, followingLines[0] ?? '', followingLines.slice(1, 3));
  if (current && incoming && current === incoming) {
    const previous=inferLayoutFields(section,openBlock);
    const next=inferLayoutFields(section,[nextLine,...followingLines]);
    // Same employer/school is not sufficient: promotions and repeated degrees
    // may have new roles, subjects or dates. Never merge explicit conflicts.
    for(const key of ['职位','角色','学历','专业','开始时间','结束时间']){
      const a=previous.get(key),b=next.get(key);if(!a||!b)continue;
      const normalize=(value:string)=>key.endsWith('时间')
        ? JSON.stringify(isResumePresent(value)?{present:true}:parseResumeDateToken(value)) : normalizeTitle(value);
      if(normalize(a)!==normalize(b))return false;
    }
    return true;
  }

  const header = layoutHeader(section, nextLine, followingLines[0] ?? '', followingLines.slice(1, 3));
  if (!header) return false;
  // Date- or role-only style lines without a new title belong to the open record when title already set.
  if (current && !incoming) {
    const titleKey = section === 'education' ? '学校' : section === 'projects' ? '项目名称' : '公司';
    if (!header.has(titleKey)) return true;
  }
  return false;
}
