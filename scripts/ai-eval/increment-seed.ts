import { catalogDigest, descriptor, validateDataset } from './core';
/** Independent semantic challenge proposals. Never merges or replaces reviewed v6. */
export function createIncrementSeed(){
 const groups=[
  {family:'increment-contact-zh',split:'development',section:'personal',heading:'申请人本人联系方式',rows:[
   ['接听招聘来电的号码','phone'],['接收招聘通知的电邮地址','email'],['目前长期居住的城市','currentCity']]},
  {family:'increment-study-zh',split:'development',section:'education',heading:'这段高等教育经历',rows:[
   ['完成这段学业的院校全称','school'],['本段学业主修的学科名称','major'],['首次注册入读的年月','startDate']]},
  {family:'increment-control-guard',split:'development',section:'education',heading:'教育经历',rows:[
   ['院校正式名称','school',{readOnly:true}],['课程所属专业名称','major',{controlKind:'unsupported',unsupportedReason:'合成未知控件，语义匹配不能修复操作能力'}]]},
  {family:'increment-employment-en',split:'validation',section:'workExperiences',heading:'Employment history: this role',rows:[
   ['Legal name of this employer','company'],['Position held at this employer','title'],['Month you joined this employer','startDate'],['Responsibilities performed in this role','description']]},
  {family:'increment-project-en',split:'validation',section:'projects',heading:'Selected project: this project',rows:[
   ['What this project is called','name'],['Your capacity within this project','role']]},
  {family:'increment-insufficient-context',split:'validation',section:'unknown',heading:'补充信息（未说明所属经历）',rows:[
   ['何时开始参加',null],['填写这个对象的全称',null]]},
 ] as const;
 const samples=groups.flatMap((g,gi)=>g.rows.map((row,i)=>{
  const [label,field]=row,patch=row.length>2?row[2]:{},id=`inc-${gi+1}-${i+1}`;
  return {id,split:g.split,provenance:{kind:'synthetic',family:g.family,group:g.family,
   reference:'scripts/ai-eval/increment-seed.ts; authored semantic challenge, not captured real-site DOM',privacyReviewed:true},risk:'normal',
   descriptor:descriptor(id,label,g.section,{...(g.section==='education'||g.section==='workExperiences'||g.section==='projects'?{recordInstanceId:`inc-record-${gi+1}`}:{ }),
    observation:{labelCandidates:[label],headingCandidates:[g.heading],owner:g.section==='unknown'?'unknown':'applicant'},...patch}),
   proposal:{decision:field?'match':'abstain',source:field?{section:g.section,field}:null,
    handling:gi===2?'blocked':field?'suggest':'manual',
    reason:gi===2?'合成控件护栏对照：即使语义有对应来源，也不能执行；须人工审核。':field?'独立合成改写候选：依据明确分区和字段语义建议来源；不是人审答案，也不保证模型可答对。':'合成信息不足对照：缺少明确对象/经历，建议保守弃答；须人工审核。'},reviews:[]};
 }));
 return validateDataset({kind:'applygo-ai-eval-dataset',version:1,catalogDigest:catalogDigest(),samples});
}
