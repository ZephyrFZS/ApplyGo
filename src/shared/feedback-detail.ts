import {z} from 'zod';
/** No free text, page values, dates, labels or record IDs may enter persisted details. */
const stage=z.enum(['plan','execute','verify']);
export const feedbackDetailSchema=z.discriminatedUnion('code',[
 z.object({code:z.literal('date_precision'),stage,required:z.enum(['month','day']),available:z.enum(['year','month'])}).strict(),
 z.object({code:z.literal('text_length'),stage,length:z.number().int().min(0).max(2000000),limit:z.number().int().min(0).max(2000000)}).strict(),
 z.object({code:z.enum(['value_missing','source_unavailable','readonly','disabled','not_visible','sensitive_target','score_system_mismatch','present_date','multiple_values','option_missing','option_multiple','readback_mismatch','page_validation','unsupported_control']),stage}).strict(),
]).superRefine((detail,ctx)=>{
 if(detail.code==='date_precision'&&detail.required==='month'&&detail.available!=='year')ctx.addIssue({code:'custom',message:'日期精度细因不一致'});
 if(detail.code==='text_length'&&detail.length<=detail.limit)ctx.addIssue({code:'custom',message:'长度未超过限制'});
});
export type FeedbackDetail=z.infer<typeof feedbackDetailSchema>;
export const coverageNoticeSchema=z.discriminatedUnion('code',[
 z.object({code:z.literal('unexpanded_section'),section:z.enum(['personal','preferences','education','workExperiences','internships','projects','languages','awards','publications','certificates','familyMembers','campusRoles','selfIntroduction','customFields'])}).strict(),
 z.object({code:z.enum(['embedded_form','scan_limit'])}).strict(),
]);
export type CoverageNotice=z.infer<typeof coverageNoticeSchema>;
