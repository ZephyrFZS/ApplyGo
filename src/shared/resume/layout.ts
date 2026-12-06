import type {ResumeSection} from './structure';
export type {ResumeSection} from './structure';
import { isResumePresent, RESUME_DATE_RANGE } from './dates';
export { isResumePresent } from './dates';
/** Common plain-text resume headers. Values always come from source text. */
const RANGE = RESUME_DATE_RANGE;
const DEGREE = /(?:本科|学士|硕士|博士|大专|专科|bachelor|master|phd|doctorate|associate)/i;
export function declaredDegree(text:string):string|null{
 if(/未(?:获(?:得)?|取得|完成|毕业)|(?:无|非)(?:本科|硕士|博士|学士)|没有|并非|不是|尚未|肄业|申请|计划|准备|拟报|\b(?:not|without|no)\b|负责|参与|主导|协同|课程|获奖|竞赛|工具/i.test(text))return null;
 return text.match(DEGREE)?.[0]??null;
}
function plausibleMajor(text:string):boolean{return Boolean(text)&&!/[。；：:]|获|奖|荣誉|负责|参与|主导|协同|计划|申请|未|没有|在读|毕业|课程|排名/.test(text)&&/(?:学|工程|技术|设计|金融|经济|管理|教育|统计|计算机|英语|法语|德语|science|engineering|technology|finance|economics|mathematics)/i.test(text);}
const JOB = /(?:经理|工程师|实习生|设计师|助理|专员|研究员|开发|运营|分析师|负责人|manager|engineer|designer|intern|analyst)/i;
function isJobTitle(value: string): boolean {
  const title = value.replace(/[（(][^）)]*[）)]/g, '').trim();
  if (!title || title.length > 80 || !JOB.test(title) || /[。；;]|负责|参与|实现|完成|协同|协作|搭建|构建|提升|优化|主导|开发了|\b(?:developed|implemented|responsible|built|led|worked)\b/i.test(title)) return false;
  return /(?:经理|工程师|实习生|设计师|助理|专员|研究员|开发|运营|分析师|负责人)(?:实习)?$/.test(title) || /\b(?:manager|engineer|designer|intern|analyst)\b/i.test(title);
}
export function isDatedResumeRole(line: string): boolean { return RANGE.test(line) && isJobTitle(line.replace(RANGE, '').trim()); }
const LABEL = /^[^:：]{1,20}[:：]/;
// Restrict unlabelled locations to a province/city pair at the end of a header.
// A place mentioned in responsibilities must not become the employment city.
const HEADER_LOCATION = /(?:^|\s)(?:北京|天津|上海|重庆|河北|山西|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|海南|四川|贵州|云南|陕西|甘肃|青海|台湾|内蒙古|广西|西藏|宁夏|新疆)(?:省|市|自治区)?\s+([\u4e00-\u9fff]{2,8}市?)$/;
function employmentDetails(details: string[], fields: Map<string, string>): void {
  const remaining: string[] = [];
  for (const [index, value] of details.entries()) {
    const location = index === details.length - 1 ? value.match(HEADER_LOCATION) : null;
    const detail = (location ? value.slice(0, location.index).trim() : value).trim();
    if (location) fields.set('城市', location[1]!);
    if (!detail) continue;
    if (!fields.has('职位') && isJobTitle(detail)) fields.set('职位', detail);
    else if (!fields.has('部门') && detail.length <= 80 && /(?:部|组|中心|团队)$|事业部/.test(detail) && !/[。；;：:]|负责|参与|协同|推动|建设/.test(detail)) fields.set('部门', detail);
    else remaining.push(detail);
  }
  if (remaining.length) fields.set('描述', remaining.join(' ｜ '));
}
function employmentHeaderWindow(lines:string[]):boolean{
 let role=false,dates=false;
 for(const line of lines.slice(0,3)){
  if(isJobTitle(line.replace(RANGE,'').trim())){role=true;if(RANGE.test(line))dates=true;}
  else if(RANGE.test(line)&&!line.replace(RANGE,'').trim())dates=true;
  else if(!HEADER_LOCATION.test(line)||line.replace(HEADER_LOCATION,'').trim())return false;
  if(role&&dates)return true;
 }
 return false;
}
export function layoutHeader(section: ResumeSection, line: string, nextLine = '', following: string[] = []): Map<string, string> | null {
  if (line.length > 180 || LABEL.test(line.replace(/[（(][^）)]*[）)]/g,'')) || /^[•●·*\-]/.test(line)) return null;
  const range = line.match(RANGE);
  const body = line.replace(RANGE, ' ').replace(/^[\s|｜,，;；]+|[\s|｜,，;；]+$/g, '');
  if (/[。；;]/.test(body)) return null;
  const columns = body.split(/[|｜]/).map((value) => value.trim()).filter(Boolean);
  const tokens = body.split(/\s+|[|｜]/).filter(Boolean);
  const fields = new Map<string, string>();
  if (section === 'education') {
    const school = body.match(/^(.{1,70}?(?:大学|学院|学校|\bUniversity|\bCollege))(?=\s|[|｜（(]|$)/i);
    if (!school) return null;
    fields.set('学校', school[1]!.trim());
    const rest = body.slice(school[0].length).trim().replace(/^(?:[（(][^）)]*[）)]\s*)+/, '');
    const degree = declaredDegree(rest);
    if (degree) fields.set('学历', degree);
    const major = rest.replace(DEGREE, '').replace(/^研究生\s*/, '').replace(/^[\s|｜]+|[\s|｜]+$/g, '');
    if (major && major.length <= 80 && plausibleMajor(major)) fields.set('专业', major);
  } else if (section === 'projects') {
    // A dated short title starts a new project; undated body lines are descriptions.
    if (!range || !body || body.length > 100) return null;
    if (columns.length > 1) {
      fields.set('项目名称', columns[0]!);
      const detail = columns.slice(1).join(' ｜ ');
      if (isJobTitle(detail)) fields.set('角色', detail);
      else fields.set('描述', detail);
    } else {
      fields.set('项目名称', tokens[0]!);
      if (tokens.length === 2 && isJobTitle(tokens[1]!)) fields.set('角色', tokens[1]!);
      else if (tokens.length >= 2) fields.set('项目名称', body);
    }
  } else {
    if(/^(?:服务客户|合作客户|客户|合作方|甲方|乙方|服务对象|负责|参与|协同|主导|推动|建设|围绕|针对)|\b(?:client|customer|partner)\b/i.test(body))return null;
    const company = body.match(/^(.{1,70}?(?:公司|集团|研究院|实验室|\bCompany|\b(?:Inc|Ltd|LLC|Corp|Co)\b\.?))(?=\s+[A-Za-z\u4e00-\u9fff]|[|｜]|$)/i);
    // A short first column is a company only with a dated job header on this/next line.
    const splitHeader = columns.length > 1 && columns[0]!.length <= 60 && !JOB.test(columns[0]!) && !/[。；：:]|负责|参与|协同|推动|主导|围绕|针对|实现|完成/.test(columns[0]!) &&
      ((range && columns.slice(1).some(isJobTitle)) || employmentHeaderWindow([nextLine,...following]));
    if (splitHeader) {
      fields.set('公司', columns[0]!);
      const details = columns.slice(1);
      employmentDetails(details, fields);
    } else if (company) {
      fields.set('公司', company[1]!.trim());
      const role = body.slice(company[0].length).replace(/^[\s|｜]+/, '');
      if (role) employmentDetails(role.split(/[|｜]/).map(value => value.trim()).filter(Boolean), fields);
    } else if (range && tokens.length === 2 && isJobTitle(tokens[1]!)) {
      fields.set('公司', tokens[0]!); fields.set('职位', tokens[1]!);
    } else return null;
  }
  if (range) { fields.set('开始时间', range[1]!); fields.set('结束时间', isResumePresent(range[2]!) ? '至今' : range[2]!); }
  return fields;
}
export function inferLayoutFields(section: ResumeSection, block: string[], issues:string[]=[]): Map<string, string> {
  const fields = layoutHeader(section, block[0] ?? '', block[1] ?? '', block.slice(2,4)) ?? new Map<string, string>();
  // Project titles often occupy their own line, followed by a separate date range.
  if (section === 'projects' && !fields.size && block[0] && !LABEL.test(block[0]) && block[0].length <= 100 && !/^[•●·*\-]/.test(block[0])) fields.set('项目名称', block[0]);
  const body: string[] = fields.has('描述') ? [fields.get('描述')!] : [];const headerBodyLength=body.length;let headerOpen=true;
  for (let index = fields.size ? 1 : 0; index < block.length; index++) {
    const original=block[index]!;
    const line=section==='education'?original.replace(/硕\s+士/g,'硕士').replace(/本\s+科/g,'本科').replace(/博\s+士/g,'博士'):original;
    if (LABEL.test(line)) {
      const employmentLocation = (section === 'workExperiences' || section === 'internships') && /^(?:城市|工作地点|city)\s*[:：]/i.test(line);
      if (!employmentLocation && !/^(?:学校|学校名称|学历|学位|专业|院系|公司|公司名称|部门|职位|岗位|角色|项目角色|项目名称|开始时间|结束时间|入学时间|毕业时间|描述|项目描述|职责|GPA|school|university|degree|major|department|company|title|role|project name|start date|end date|description)\s*[:：]/i.test(line)) {body.push(original);headerOpen=false;}
      continue;
    }
    const range = line.match(RANGE);
    const degree=section==='education'?declaredDegree(line):null;
    if(degree&&fields.has('学历')&&fields.get('学历')!.toLowerCase()!==degree.toLowerCase())issues.push(`学历表述冲突：${fields.get('学历')} / ${degree}`);
    if(index<=3&&(section==='workExperiences'||section==='internships')&&body.length===headerBodyLength&&HEADER_LOCATION.test(line)&&!line.replace(HEADER_LOCATION,'').trim()){fields.set('城市',line.match(HEADER_LOCATION)![1]!);continue;}
    if (headerOpen && index <= 3 && section !== 'education' && range && !fields.has('开始时间') && !fields.has(section === 'projects' ? '角色' : '职位') && isJobTitle(line.replace(RANGE, '').trim()) && line.length <= 100) {
      fields.set(section === 'projects' ? '角色' : '职位', line.replace(RANGE, '').trim());
      fields.set('开始时间', range[1]!); fields.set('结束时间', range[2]!); continue;
    }
    if ((headerOpen||section==='education'&&index<=3) && range && line.replace(RANGE, '').trim() === '' && !fields.has('开始时间')) {
      fields.set('开始时间', range[1]!); fields.set('结束时间', range[2]!); continue;
    }
    if (section === 'education' && headerOpen && !fields.has('学历') && degree && line.length <= 80 && !/^[•●·*\-]/.test(line) && !/[。；：:]/.test(line) && !/(?:负责|参与|完成|项目)/.test(line)) {
      fields.set('学历', degree!);
      const major = line.replace(DEGREE, '').replace(/^研究生\s*/, '').replace(/^[\s|｜]+|[\s|｜]+$/g, '');
      if (major&&plausibleMajor(major)) fields.set('专业', major); continue;
    }
    if(section==='education'&&headerOpen&&index<=3&&fields.has('学历')&&!fields.has('专业')&&line.length<=80&&!RANGE.test(line)&&!/^\d{4}(?:[./年-]\d{1,2})?月?$/.test(line)&&!/[。；：:]|^(?:WAM|GPA)\b/i.test(line)&&plausibleMajor(line)&&!layoutHeader('education',line)){fields.set('专业',line);continue;}
    if (headerOpen && index<=3 && section !== 'education' && !fields.has(section === 'projects' ? '角色' : '职位') && isJobTitle(line) && line.length <= 80 && !/^[•●·*\-]/.test(line)) {
      fields.set(section === 'projects' ? '角色' : '职位', line); continue;
    }
    body.push(original);headerOpen=false;
  }
  if (body.length) fields.set('描述', body.join('\n'));
  return fields;
}
