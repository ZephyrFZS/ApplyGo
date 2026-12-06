import demo from '../../fixtures/profile.demo.json';
import { profileFileImportSchema } from '../../src/shared/schemas';
import { synchronizeStandardPolicies } from '../../src/shared/profile-draft';
import { tencentCampusAdapter } from '../../src/content/adapters/tencent-campus';
import { scanPage, type ScanOutput } from '../../src/content/scanner';
import { planRun } from '../../src/background/planner';
import { executePlan } from '../../src/content/executor';
import type { ProfileFile } from '../../src/shared/types';
let output: ScanOutput;
const scan = () => (output = scanPage({document, adapter:tencentCampusAdapter, adapterFallbackReason:null}));
function profile(fullDates=false) {
 const file=profileFileImportSchema.parse(structuredClone(demo)) as ProfileFile;
 file.data.personal.nationality='中国';
 if(fullDates)for(const record of file.data.education){if(record.startDate?.month)record.startDate.day=15;if(record.endDate && 'year' in record.endDate && record.endDate.month)record.endDate.day=15;}
 synchronizeStandardPolicies(file.data);for(const policy of file.data.fieldAuthorizations)policy.confirmedAt=file.createdAt;
 return file;
}
export function inspect(){const result=scan().result;return {...result,selected:tencentCampusAdapter.matches({origin:'https://join.qq.com',pathname:'/resumeedit.html',document}),wrongHost:tencentCampusAdapter.matches({origin:'https://example.test',pathname:'/resumeedit.html',document}),education:profile().data.education.map(record=>({id:record.id,school:record.school,department:record.department,major:record.major}))};}
export async function fill(bindings: Record<string,string>, fullDates=false){
 const file=profile(fullDates),current=scan(),plan=planRun({scan:current.result,profile:file,rules:[],userRecordBindings:new Map(Object.entries(bindings))});
 const summary=await executePlan({runId:'synthetic-tencent',actions:plan.actions,addRequests:[],budgetMs:10000,getScan:()=>output,rescan:scan,onProgress:()=>{},isCancelled:()=>false,isStale:()=>false});
 return {results:plan.results,actions:plan.actions.map(action=>({fieldId:action.fieldId,source:action.source,kind:action.kind,value:action.value})),summary};
}
export function preview(){const current=scan();return planRun({scan:current.result,profile:profile(),rules:[]}).results;}
