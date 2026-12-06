import {expect,it} from 'vitest';
import {createFullCoverageProfiles,coverageReport} from '../../fixtures/full-coverage';
import {profileFileImportSchema} from '../../src/shared/schemas';
import {readFieldValue} from '../../src/shared/field-catalog';
import {projectValue} from '../../src/shared/projection';
import {getCatalogField} from '../../src/shared/field-catalog';
import {fullCoveragePage} from '../../fixtures/full-coverage-page';
const profiles=createFullCoverageProfiles();
it('当前161类字段全部有可用测试来源，文件合法独立且没有伪造核对时间',()=>{
 const report=coverageReport(profiles);expect(report.catalogFields).toBe(161);expect(report.covered).toBe(161);expect(report.uncovered).toEqual([]);
 const ids=new Set<string>();for(const p of Object.values(profiles)){expect(profileFileImportSchema.safeParse(p).success).toBe(true);expect(p.source).toMatchObject({type:'demo',status:'fictional'});expect(p.name).toContain('虚构勿投递');expect(ids.has(p.profileId)).toBe(false);ids.add(p.profileId);expect(p.data.fieldAuthorizations.every(a=>a.confirmedAt===null)).toBe(true);expect(p.data.customFields.every(c=>c.confirmedAt===null)).toBe(true);}
});
it('成绩体系和学历事实不混填，不为在读硕士造毕业证',()=>{
 const p=profiles.baseline!;const master=p.data.education[0]!,bachelor=p.data.education[1]!;
 expect(master.scoreType).toBe('wam');expect(readFieldValue(p.data,{section:'education',recordId:master.id,field:'wamScore'})).toMatchObject({kind:'text',value:'82.5'});expect(readFieldValue(p.data,{section:'education',recordId:master.id,field:'gpa'}).kind).toBe('missing');expect(master.diplomaNumber).toBeNull();expect(bachelor.diplomaNumber).toContain('TEST-');
 const avg=profiles.average!;expect(readFieldValue(avg.data,{section:'education',recordId:master.id,field:'averageScore'})).toMatchObject({kind:'text',value:'86'});expect(readFieldValue(avg.data,{section:'education',recordId:master.id,field:'wamScore'}).kind).toBe('missing');
});
it('在读/已取得、正式工作/实习、缺月/至今分支互不伪装；false和多值可测试',()=>{
 const p=profiles.baseline!;expect(readFieldValue(p.data,{section:'personal',field:'highestEnrolledDegree'})).toMatchObject({kind:'enum',value:'master'});expect(readFieldValue(p.data,{section:'personal',field:'highestObtainedDegree'})).toMatchObject({kind:'enum',value:'bachelor'});expect(readFieldValue(p.data,{section:'personal',field:'recentCompany'})).toMatchObject({value:'示例产品科技1（虚构）'});expect(readFieldValue(p.data,{section:'personal',field:'recentInternshipCompany'})).toMatchObject({value:'示例实习科技（虚构）'});
 expect(profiles.precision!.data.education[0]!.endDate).toEqual({year:2027});expect(profiles.precision!.data.workExperiences![0]!.endDate).toEqual({present:true});expect(profiles.graduate!.data.workExperiences).toEqual([]);expect(readFieldValue(profiles.graduate!.data,{section:'personal',field:'recentCompany'}).kind).toBe('missing');expect(readFieldValue(profiles.graduate!.data,{section:'personal',field:'noWorkExperience'})).toMatchObject({kind:'boolean',value:true});expect(p.data.preferences.acceptsRelocation).toBe(false);expect(profiles.graduate!.data.preferences.acceptsRelocation).toBe(true);
 expect(p.data.customFields.map(c=>c.type).sort()).toEqual(['boolean','choice','date','number','text']);
});
it('合成表单有全量字段标记但无提交或远程资源，必须单独核验扫描/匹配/写入',()=>{
 const html=fullCoveragePage(profiles.baseline!);expect((html.match(/data-source=/g)??[]).length).toBeGreaterThan(160);expect(html).not.toMatch(/type="submit"|<script|src="https?:|action="https?:/);expect(html).toContain('不能证明真实招聘站适配度');
});
