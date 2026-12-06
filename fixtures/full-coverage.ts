/** Fictional test assets only. Never imported by production UI or written into a user's library. */
import {readFileSync} from 'node:fs';
import {CATALOG,standardFieldSources,readFieldValue} from '../src/shared/field-catalog';
import {profileDataSchema,profileFileImportSchema} from '../src/shared/schemas';
import {synchronizeStandardPolicies} from '../src/shared/profile-draft';
import type {ProfileFile,ProfileData,FieldRef} from '../src/shared/types';
const date=(year:number,month=6,day=15)=>({year,month,day});
const clone=<T>(value:T):T=>structuredClone(value);
function shape(schema:any):Record<string,unknown>{while(schema.unwrap)schema=schema.unwrap();if(schema.element)schema=schema.element;return schema.shape??{};}
function finish(profile:ProfileFile,key:string,label:string):ProfileFile{
 profile.profileId=`profile-full-test-${key}`;profile.profileVersionId=`profile-full-test-${key}-v1`;
 profile.name=`全量验证 · ${label} · 虚构勿投递`;profile.schemaVersion=2;profile.createdAt='2026-11-23T00:00:00.000Z';
 profile.source={type:'demo',status:'fictional',note:'独立虚构测试资料，仅用于localhost/127.0.0.1；号码和证件故意为无效占位，禁止真实求职。'};
 profile.data.fieldAuthorizations=[];synchronizeStandardPolicies(profile.data);
 for(const policy of profile.data.fieldAuthorizations)policy.confirmedAt=null;
 return profileFileImportSchema.parse(profile) as ProfileFile;
}
export function createFullCoverageProfiles():Record<string,ProfileFile>{
 const base=profileFileImportSchema.parse(JSON.parse(readFileSync('fixtures/profile.demo.json','utf8'))) as ProfileFile;
 const data=base.data;
 data.familyMembers=[{id:'full-family-1',name:'测试亲属',relation:'父亲'}];
 data.campusRoles=[{id:'full-campus-1',organization:'示例学院学生会（虚构）',title:null,startDate:null,endDate:null,description:null}];
 for(const section of CATALOG){
  if(section.section==='selfIntroduction')continue;
  const raw=(data as any)[section.section];const records=Array.isArray(raw)?raw:[raw];const fields=shape((profileDataSchema.shape as any)[section.section]);
  for(const [index,record] of records.entries())for(const field of section.fields){
   if(!record||!(field.field in fields))continue; // derived facts must come from source records, never be stored as fake overrides.
   if(record[field.field]!=null&&!(typeof record[field.field]==='string'&&!record[field.field].trim()))continue;
   record[field.field]=field.valueKind==='boolean'?false:field.valueKind==='number'?4:field.valueKind==='stringList'?['测试选项甲','测试选项乙']:field.valueKind==='date'||field.valueKind==='endDate'?date(2023):field.valueKind==='enum'?Object.keys(field.enumEquivalents??{})[0]??'其他':`${field.label}（虚构${index+1}）`;
  }
 }
 // fullName/emergency names: plain CJK only — Beisen rejects parentheses as「特殊字符」.
 // Fictional status stays on profile.name + source.status/note, not inside the name field.
 Object.assign(data.personal,{fullName:'林全测',englishName:'Example Full Test',email:'full-test@example.test',phone:'00000000000',identityNumber:'TEST-ID-NOT-VALID',idDocumentType:'居民身份证',birthDate:date(2002,3,12),gender:'male',nationality:'中国',ethnicity:'汉族',politicalStatus:'群众',maritalStatus:'未婚',currentCity:'杭州',sourcePlace:'浙江省杭州市',hukouPlace:'浙江省杭州市',nativePlace:'浙江省杭州市',currentAddress:'浙江省杭州市虚构测试路0号（不存在）',homepage:'https://example.test/portfolio',github:'https://example.test/code',wechat:'fictional-test-only',qq:'00000000',employmentStatus:'在校生',freshGraduate:false,graduationYear:2027,workExperience:'1年',recentCompany:null,noWorkExperience:null,emergencyContactName:'林测试亲属',emergencyContactPhone:'00000000001',emergencyContactRelation:'父亲'});
 Object.assign(data.preferences,{targetRoles:['产品经理','用户增长产品经理'],preferredCities:['杭州','上海','北京'],primaryPreferredCity:'杭州',developmentLanguages:['Python','SQL'],availabilityText:'一个月内',internshipMonths:6,daysPerWeek:5,acceptsRelocation:false,acceptsTransfer:false,acceptsDepartmentTransfer:false,currentSalary:'0',expectedSalary:'15k-20k',expectedAnnualSalary:'20-30万',interviewCity:'杭州'});
 const master=data.education[0]!,bachelor=data.education[1]!;
 Object.assign(master,{school:'示例海外理工大学（虚构）',department:'信息系统学院（虚构）',major:'信息系统',degreeLevel:'master',academicDegree:null,enrollmentStatus:'enrolled',primary:true,startDate:date(2025,9,1),endDate:date(2027,6,30),scoreType:'wam',score:'82.5',scoreScale:'100',gpa:null,gpaScale:null,educationType:'fullTime',city:'悉尼',schoolingYears:2,schoolCategory:'其他',overseasEducation:true,diplomaNumber:null,majorRanking:'10/100',majorCohortSize:'100',studentNumber:'TEST-STUDENT-M',lab:'虚构产品研究实验室',researchDirection:'用户增长与产品分析',advisor:'测试导师甲（虚构）',advisorResearchDirection:'人机交互与产品分析'});
 Object.assign(bachelor,{school:'示例工程学院（虚构）',department:'计算机学院（虚构）',major:'软件工程',degreeLevel:'bachelor',academicDegree:'学士',enrollmentStatus:'graduated',primary:false,startDate:date(2020,9,1),endDate:date(2024,6,30),scoreType:'gpa',score:'3.60',scoreScale:'4.00',gpa:'3.60',gpaScale:'4.00',educationType:'fullTimeUnified',city:'杭州',schoolingYears:4,schoolCategory:'普通本科',overseasEducation:false,diplomaNumber:'TEST-DIPLOMA-B-NOT-VALID',majorRanking:'8/120',majorCohortSize:'120',studentNumber:'TEST-STUDENT-B'});
 for(const [i,work] of (data.workExperiences??[]).entries())Object.assign(work,{company:`示例产品科技${i+1}（虚构）`,department:'产品部',title:'产品经理',city:'杭州',industry:'互联网／软件',startDate:date(2024,7,1),endDate:date(2025,8,31),leaveReason:'个人发展',refereeName:'测试证明人甲（虚构）',refereeTitle:'产品负责人（虚构）',refereeContact:'00000000002',description:'【虚构测试】负责社区产品需求分析、原型设计和上线验收。\n（1）完成用户访谈与需求归类。\n（2）设计关注流程并协同研发交付。\n（3）测试指标：关注转化率10%→12%，样本1000。',achievements:'【虚构测试】完成2次产品迭代；数字仅供长文本与回读验证。'});
 for(const internship of data.internships)Object.assign(internship,{company:'示例实习科技（虚构）',title:'产品经理实习生',department:'增长产品部',city:'上海',industry:'互联网／软件',startDate:date(2023,6,1),endDate:date(2023,9,1),refereeName:'测试证明人乙（虚构）',refereeTitle:'产品经理（虚构）',refereeContact:'00000000003',achievements:'【虚构测试】整理20项需求，完成1轮验收。'});
 for(const [i,project] of data.projects.entries())Object.assign(project,{name:`示例产品项目${i+1}（虚构）`,role:i?'需求与验收负责人':'产品负责人',startDate:date(2022+i,3,1),endDate:date(2022+i,6,30),url:`https://example.test/project/${i+1}`,description:`【虚构测试项目${i+1}】\n背景：用户路径存在重复步骤。\n行动：梳理需求、原型和验收规则。\n结果：减少2个操作步骤；不代表真实成果。`});
 data.personal.englishLanguageRecordId='full-language-2';
 data.languages=['CET-4','CET-6','IELTS','TOEFL'].map((exam,i)=>({id:`full-language-${i}`,primary:i===2,language:'英语',certificate:exam,score:['560','520','7.0','100'][i]!,examDate:date(2024,3+i,15),proficiency:'熟练',listeningSpeaking:'熟练',readingWriting:'熟练'}));
 for(const [section,dateField] of [['awards','date'],['publications','publishedAt'],['certificates','obtainedAt']] as const)for(const [i,record] of (data[section]??[]).entries()){Object.assign(record,{name:`${section==='awards'?'产品创新奖':section==='publications'?'产品体验研究论文':'产品分析证书'}${i+1}（虚构）`,[dateField]:date(2023,5,20),description:'仅用于本地测试，不是真实奖项、论文或资质。'});}
 for(const member of data.familyMembers??[])Object.assign(member,{name:'林测试亲属',phone:'00000000001',relation:'父亲',birthDate:date(1975,2,1),gender:'male',employer:'示例非金融单位（虚构）',occupation:'工程技术人员',title:'工程师',politicalStatus:'群众',educationLevel:'bachelor',retired:false,financialIndustry:false,worksAtTargetEmployer:false});
 for(const record of data.campusRoles??[])Object.assign(record,{organization:'示例学院学生会（虚构）',title:'产品实践部负责人',startDate:date(2021,9,1),endDate:date(2022,6,30),description:'【虚构测试】组织产品实践分享、收集需求和安排活动验收。'});
 data.selfIntroduction='【独立虚构测试履历，禁止真实投递】产品经理测试画像，具有软件工程基础、社区与增长产品实践，用于验证结构化资料、多经历和长文本填写。';
 const policy={fillPolicy:'auto' as const,confirmedAt:null,sensitive:false,decisionField:false,applicableDomains:[],aliases:[]};
 data.customFields=[{...policy,id:'full-custom-text',type:'text',label:'测试专用备注',value:'仅本地测试，非真实信息'},{...policy,id:'full-custom-number',type:'number',label:'测试专用数量',value:3},{...policy,id:'full-custom-boolean',type:'boolean',label:'测试专用选择',value:false},{...policy,id:'full-custom-date',type:'date',label:'测试专用日期',value:date(2026,11,1)},{...policy,id:'full-custom-choice',type:'choice',label:'测试专用类型',value:'测试甲',choices:['测试甲','测试乙']}];
 const baseline=finish(base,'baseline','完整资料');
 const average=clone(baseline);Object.assign(average.data.education[0]!,{scoreType:'average',score:'86',scoreScale:'100'});
 const precision=clone(baseline);precision.data.education[0]!.endDate={year:2027};precision.data.workExperiences![0]!.endDate={present:true};precision.data.workExperiences![0]!.leaveReason=null;precision.data.education[0]!.educationType='partTime';precision.data.personal.employmentStatus='在职';precision.data.preferences.currentSalary='15k-20k';
 const graduate=clone(baseline);graduate.data.workExperiences=[];graduate.data.preferences.acceptsRelocation=true;graduate.data.preferences.acceptsTransfer=true;graduate.data.preferences.acceptsDepartmentTransfer=true;graduate.data.customFields.find(c=>c.type==='boolean')!.value=true;Object.assign(graduate.data.personal,{workExperience:'应届毕业生',noWorkExperience:true,freshGraduate:true,recentCompany:null});
 const profiles={baseline,average:finish(average,'average','平均分分支'),precision:finish(precision,'precision','缺月与至今分支'),graduate:finish(graduate,'graduate','无正式工作分支')};
 return profiles;
}
export function coverageReport(profiles:Record<string,ProfileFile>){
 const fields=CATALOG.flatMap(s=>s.fields.map(f=>({section:s.section,field:f.field,label:f.label,valueKind:f.valueKind,coveredBy:Object.entries(profiles).flatMap(([name,p])=>[...standardFieldSources(p.data),...p.data.customFields.map(c=>({section:'customFields' as const,recordId:c.id,field:'value'}))].filter(r=>r.section===s.section&&r.field===f.field&&readFieldValue(p.data,r).kind!=='missing').map(r=>({profile:name,...(r.recordId?{recordId:r.recordId}:{} )})))})));
 return {basis:'catalog source availability, not site compatibility or auto-fill success',catalogFields:fields.length,covered:fields.filter(f=>f.coveredBy.length).length,uncovered:fields.filter(f=>!f.coveredBy.length),fields};
}
