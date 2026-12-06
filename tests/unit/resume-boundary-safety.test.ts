import {validateResumeAi} from '../../src/shared/resume/ai';
import {it,expect} from 'vitest';
import {proposeResume} from '../../src/shared/resume/candidates';
import {pendingImportReview} from '../../src/shared/resume/structure';
import {resumeImportReviewSchema,editorDraftInputSchema} from '../../src/shared/schemas';
import {createEmptyState} from '../../src/background/migrations';
import {saveEditorDraft,finishEditorDraft} from '../../src/background/drafts';
const prefix='姓名：虚构用户\n';
it.each(['业务背景','项目背景','行业概况'])('内部小标题%s保留在工作职责中，不截断后续正文',heading=>{
 const r=proposeResume(prefix+'工作经历\n公司：示例雇主\n职位：产品经理\n负责产品交付。\n'+heading+'\n负责客户后台，完成三项功能交付。');expect(r.data.workExperiences).toHaveLength(1);expect(r.data.workExperiences![0]!.description).toContain('完成三项功能交付');expect(r.unresolvedBlocks).toHaveLength(0);
});
it.each(['服务客户示例科技有限公司','客户示例科技有限公司','合作方示例科技有限公司'])('正文%s不成为第二个雇主',client=>{
 const r=proposeResume(prefix+'工作经历\n公司：示例雇主\n职位：产品经理\n负责产品交付。\n'+client+'\n建设客户后台。');expect(r.data.workExperiences).toHaveLength(1);expect(r.data.workExperiences![0]!.description).toContain(client);expect(r.data.workExperiences![0]!.description).toContain('建设客户后台');
});
it.each(['未获得硕士学位','未获硕士学位','尚未取得硕士学位','不是硕士','准备申请硕士'])('否定或计划学历%s不生成硕士',line=>{
 const r=proposeResume(prefix+'教育经历\n示例大学\n'+line+'\n2024–2026');expect(r.data.education).toHaveLength(0);expect(r.records[0]!.sourceText).toContain(line);expect(r.records[0]!.issues.length).toBeGreaterThan(0);
});
it('荣誉不填专业，正文后的岗位不填职位',()=>{
 const r=proposeResume(prefix+'教育背景\n示例大学\n硕士\n获校级一等奖\n2024–2026');expect(r.data.education[0]!.major).toBeNull();expect(r.data.education[0]!.description).toContain('获校级一等奖');
 const w=proposeResume(prefix+'工作经历\n公司：示例雇主\n负责产品上线。\n协同团队完成交付。\n培训面向岗位\n产品经理');expect(w.data.workExperiences![0]!.title).toBeNull();expect(w.data.workExperiences![0]!.description).toContain('产品经理');
});
it('显式与推导学历冲突都保留证据并待核对，重复标签可看见双方值',()=>{
 for(const text of ['学校：示例大学\n学历：本科\n硕士','学校：示例大学\n学历：本科\n学历：硕士']){const r=proposeResume(prefix+'教育经历\n'+text);expect(r.data.education).toHaveLength(0);expect(r.records[0]!.fields['学校']).toBe('示例大学');expect(r.records[0]!.issues.join('')).toContain('冲突');expect(r.records[0]!.sourceText).toContain('本科');expect(r.records[0]!.sourceText).toContain('硕士');}
 const r=proposeResume(prefix+'教育经历\n学校：示例大学\n学历：本科\n学历：硕士');expect(r.records[0]!.conflicts!['学历']).toEqual(['本科','硕士']);
});
it('待补片段进入草稿、元信息变化使版本更新，正式保存后仍保留待补草稿',()=>{
 const proposal=proposeResume(prefix+'教育背景\n待补学院（未知学历）\n计算机科学\n2024–2026'),review=pendingImportReview(proposal)!;expect(resumeImportReviewSchema.safeParse(review).success).toBe(true);
 const input={id:'pending-draft',expectedDraftRevision:null,name:'待补测试',data:proposal.data,profileId:null,baseVersionId:null,importReview:review};expect(editorDraftInputSchema.safeParse(input).success).toBe(true);const state=createEmptyState();const saved=saveEditorDraft(state,input);expect(saved.importReview!.records[0]!.fields['学校']).toBe('待补学院');
 const changed=structuredClone(review);changed.records[0]!.issues.push('本人待核对');const next=saveEditorDraft(state,{...input,expectedDraftRevision:saved.revision,importReview:changed});expect(next.revision).toBe(saved.revision+1);
 finishEditorDraft(state,next.id,undefined,undefined,next.revision);expect(state.editorDrafts).toHaveLength(1);expect(state.editorDrafts[0]!.name).toContain('待补全');
 const cleared=saveEditorDraft(state,{...input,expectedDraftRevision:state.editorDrafts[0]!.revision,importReview:{records:[],unresolvedBlocks:[]}});finishEditorDraft(state,cleared.id,undefined,undefined,cleared.revision);expect(state.editorDrafts).toHaveLength(0);
});
it('不接受超限片段，不授予待补字段填写授权',()=>{
 expect(resumeImportReviewSchema.safeParse({records:[],unresolvedBlocks:[{id:'line',text:'字'.repeat(100000),source:{format:'docx',line:1}}]}).success).toBe(false);
 const r=proposeResume(prefix+'教育经历\n学校：示例大学');const state=createEmptyState();saveEditorDraft(state,{id:'partial',name:'',data:r.data,profileId:null,baseVersionId:null,expectedDraftRevision:null,importReview:pendingImportReview(r)});expect(state.editorDrafts[0]!.data.education).toHaveLength(0);
});

it('AI同样不能把否定学历或带客户前缀的文本当成事实',()=>{
 const result=validateResumeAi({entries:[{section:'education',record:'edu',field:'school',value:'示例大学',quote:'学校：示例大学'},{section:'education',record:'edu',field:'degreeLevel',value:'硕士',quote:'未获得硕士学位'},{section:'workExperiences',record:'work',field:'company',value:'服务客户示例科技有限公司',quote:'服务客户示例科技有限公司'}]},'教育经历\n学校：示例大学\n未获得硕士学位\n工作经历\n服务客户示例科技有限公司');expect(result.entries.map(e=>e.field)).toEqual(['school']);
});
