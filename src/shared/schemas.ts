import {feedbackDetailSchema} from './feedback-detail';
import { profileMetadata } from './profile-metadata';
import type { ProfileData } from './types';
import { z } from 'zod';
import { normalizeDomain } from './applygo/authorization';
import { validateFieldRef, isRepeatedSection } from './field-catalog';
import { normalizeLabel } from './normalize';
import {
  EMPLOYMENT_STATUS_VALUES, POLITICAL_STATUS_VALUES, MARITAL_STATUS_VALUES,
  ID_DOCUMENT_TYPE_VALUES, NATIONALITY_VALUES, ETHNICITY_VALUES,
  FAMILY_RELATION_VALUES, EMERGENCY_RELATION_VALUES, SCHOOL_CATEGORY_VALUES,
  LANGUAGE_PROFICIENCY_VALUES, LEAVE_REASON_VALUES,
} from './profile-enums';

/** 持久化与交换格式的运行时校验。与 types.ts 的结构合同保持一致。 */

export const MAX_TEXT = 10_000;
export const MAX_RECORDS_PER_SECTION = 20;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
/** A full backup wraps a state of up to 7 MiB; it must not inherit the single-profile limit. */
export const MAX_BACKUP_IMPORT_BYTES = 8 * 1024 * 1024;

const text = (max = MAX_TEXT) => z.string().max(max, `文本超过 ${max} 字符上限`);
const nullableText = (max = MAX_TEXT) => text(max).nullable();

const isoDateTime = z.string().refine(
  (v) => !Number.isNaN(Date.parse(v)) && /\d{4}-\d{2}-\d{2}T/.test(v),
  '需要 UTC ISO 时间字符串',
);

const httpUrl = z
  .string()
  .max(2048)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, '只接受 http/https 链接');

const email = z
  .string()
  .max(320)
  .refine((v) => /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(v), '邮箱格式不正确');

const phone = z
  .string()
  .max(32)
  .refine((v) => /^[+]?[0-9][0-9\s()-]{4,}$/.test(v), '电话号码格式不正确');

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export const partialDateSchema = z
  .object({
    year: z.number().int().min(1900).max(2100),
    month: z.number().int().min(1).max(12).optional(),
    day: z.number().int().min(1).max(31).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.day !== undefined && value.month === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['day'], message: '有“日”必须同时有“月”' });
      return;
    }
    if (value.day !== undefined && value.month !== undefined) {
      if (value.day > daysInMonth(value.year, value.month)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['day'], message: '该月份不存在这一天' });
      }
    }
  });

export const presentSchema = z.object({ present: z.literal(true) }).strict();
export const endDateSchema = z.union([partialDateSchema, presentSchema]);

export const degreeLevelSchema = z.enum(['bachelor', 'master', 'doctor', 'associate', 'other']);
export const genderSchema = z.enum(['male', 'female', 'other']);
export const employmentStatusSchema = z.enum(EMPLOYMENT_STATUS_VALUES);
export const politicalStatusSchema = z.enum(POLITICAL_STATUS_VALUES);
export const maritalStatusSchema = z.enum(MARITAL_STATUS_VALUES);
export const idDocumentTypeSchema = z.enum(ID_DOCUMENT_TYPE_VALUES);
export const nationalityValueSchema = z.enum(NATIONALITY_VALUES);
export const ethnicitySchema = z.enum(ETHNICITY_VALUES);
export const familyRelationSchema = z.enum(FAMILY_RELATION_VALUES);
export const emergencyRelationSchema = z.enum(EMERGENCY_RELATION_VALUES);
export const schoolCategorySchema = z.enum(SCHOOL_CATEGORY_VALUES);
export const languageProficiencySchema = z.enum(LANGUAGE_PROFICIENCY_VALUES);
export const leaveReasonSchema = z.enum(LEAVE_REASON_VALUES);
/** Legacy free-text values remain readable; editor writes controlled enums. */
const legacyOr = <T extends z.ZodType>(schema: T, max = 100) => z.union([schema, nullableText(max)]).nullable();

export const idSchema = z.string().min(1).max(120).regex(/^[A-Za-z0-9._:-]+$/, 'ID 只允许字母、数字与 . _ : -');

function uniqueIds<T extends { id: string }>(label: string) {
  return (records: T[], ctx: z.RefinementCtx) => {
    const seen = new Set<string>();
    records.forEach((record, index) => {
      if (seen.has(record.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'id'], message: `${label} 中存在重复 ID` });
      }
      seen.add(record.id);
    });
  };
}

const listOf = <T extends z.ZodTypeAny>(schema: T, label: string) =>
  z.array(schema).max(MAX_RECORDS_PER_SECTION, `${label} 最多 ${MAX_RECORDS_PER_SECTION} 条`);

export const educationSchema = z
  .object({
    id: idSchema,
    primary: z.boolean().optional(),
    school: text(200).min(1, '学校不能为空'),
    department: nullableText(200),
    degreeLevel: degreeLevelSchema,
    academicDegree: nullableText(100).optional(),
    enrollmentStatus: z.enum(['enrolled', 'graduated']).nullable(),
    major: nullableText(200),
    startDate: partialDateSchema.nullable(),
    endDate: endDateSchema.nullable(),
    gpa: nullableText(32),
    gpaScale: nullableText(32),
    description: nullableText(),
    educationType: z.enum(['fullTimeUnified', 'fullTime', 'partTime', 'other']).nullable().optional(),
    majorRanking: nullableText(50).optional(),
    lab: nullableText(300).optional(),
    researchDirection: nullableText(300).optional(),
    advisor: nullableText(100).optional(),
    advisorResearchDirection: nullableText(300).optional(),
    studentNumber: nullableText(100).optional(),
    city: nullableText(100).optional(),
    schoolingYears: z.number().int().min(1).max(8).nullable().optional(),
    schoolCategory: schoolCategorySchema.nullable().optional(),
    majorCohortSize: nullableText(50).optional(),
    overseasEducation: z.boolean().nullable().optional(),
    diplomaNumber: nullableText(100).optional(),
  })
  .strict();

export const internshipSchema = z
  .object({
    id: idSchema,
    primary: z.boolean().optional(),
    company: text(200).min(1, '公司不能为空'),
    department: nullableText(200),
    title: nullableText(200),
    city: nullableText(100),
    startDate: partialDateSchema.nullable(),
    endDate: endDateSchema.nullable(),
    description: nullableText(),
    industry: nullableText(100).optional(),
    achievements: nullableText().optional(),
    refereeName: nullableText(100).optional(),
    refereeTitle: nullableText(100).optional(),
    refereeContact: nullableText(100).optional(),
  })
  .strict();

export const projectSchema = z
  .object({
    id: idSchema,
    primary: z.boolean().optional(),
    name: text(200).min(1, '项目名称不能为空'),
    role: nullableText(200),
    startDate: partialDateSchema.nullable(),
    endDate: endDateSchema.nullable(),
    url: httpUrl.nullable(),
    description: nullableText(),
  })
  .strict();

export const languageSchema = z
  .object({
    id: idSchema,
    primary: z.boolean().optional(),
    language: text(100).min(1, '语言不能为空'),
    certificate: nullableText(100),
    score: nullableText(50),
    examDate: partialDateSchema.nullable(),
    proficiency: legacyOr(languageProficiencySchema, 50).optional(),
    listeningSpeaking: legacyOr(languageProficiencySchema, 50).optional(),
    readingWriting: legacyOr(languageProficiencySchema, 50).optional(),
  })
  .strict();

export const workExperienceSchema = z
  .object({
    id: idSchema,
    primary: z.boolean().optional(),
    company: text(200).min(1, '公司不能为空'),
    department: nullableText(200),
    title: nullableText(200),
    city: nullableText(100),
    startDate: partialDateSchema.nullable(),
    endDate: endDateSchema.nullable(),
    description: nullableText(),
    industry: nullableText(100).optional(),
    achievements: nullableText().optional(),
    refereeName: nullableText(100).optional(),
    refereeTitle: nullableText(100).optional(),
    refereeContact: nullableText(100).optional(),
    leaveReason: leaveReasonSchema.nullable().optional(),
  })
  .strict();

export const familyMemberSchema = z
  .object({
    id: idSchema,
    primary: z.boolean().optional(),
    name: text(100).min(1, '家庭成员姓名不能为空'),
    relation: familyRelationSchema.nullable(),
    birthDate: partialDateSchema.nullable().optional(),
    gender: genderSchema.nullable().optional(),
    phone: phone.nullable().optional(),
    employer: nullableText(200).optional(),
    occupation: nullableText(100).optional(),
    title: nullableText(100).optional(),
    politicalStatus: politicalStatusSchema.nullable().optional(),
    educationLevel: degreeLevelSchema.nullable().optional(),
    retired: z.boolean().nullable().optional(),
    financialIndustry: z.boolean().nullable().optional(),
    worksAtTargetEmployer: z.boolean().nullable().optional(),
  })
  .strict();

export const campusRoleSchema = z
  .object({
    id: idSchema,
    primary: z.boolean().optional(),
    organization: text(200).min(1, '组织名称不能为空'),
    title: nullableText(200),
    startDate: partialDateSchema.nullable(),
    endDate: endDateSchema.nullable(),
    description: nullableText(),
  })
  .strict();

export const awardSchema = z
  .object({
    id: idSchema,
    primary: z.boolean().optional(),
    name: text(300).min(1, '奖项名称不能为空'),
    date: partialDateSchema.nullable(),
    issuer: nullableText(200),
    description: nullableText(),
  })
  .strict();

export const publicationSchema = z
  .object({
    id: idSchema,
    primary: z.boolean().optional(),
    name: text(500).min(1, '论文或专著名称不能为空'),
    publishedAt: partialDateSchema.nullable(),
    description: nullableText(),
  })
  .strict();

export const certificateSchema = z
  .object({
    id: idSchema,
    primary: z.boolean().optional(),
    name: text(300).min(1, '证书名称不能为空'),
    obtainedAt: partialDateSchema.nullable(),
    description: nullableText(),
  })
  .strict();

function atMostOnePrimary<T extends { primary?: boolean }>(label: string) {
  return (records: T[], ctx: z.RefinementCtx) => {
    if (records.filter((record) => record.primary === true).length > 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label}只能设定一条默认记录` });
    }
  };
}

const repeated = <T extends z.ZodType<{ id: string; primary?: boolean }>>(schema: T, label: string) =>
  listOf(schema, label).superRefine(uniqueIds(label)).superRefine(atMostOnePrimary(label));

export const profileDataV1Schema = z
  .object({
    personal: z
      .object({
        fullName: text(100).min(1, '姓名不能为空'),
        englishName: nullableText(100),
        email: email.nullable(),
        phone: phone.nullable(),
        birthDate: partialDateSchema.nullable(),
        currentCity: nullableText(100),
        nativePlace: nullableText(100).optional(),
        homepage: httpUrl.nullable(),
        github: httpUrl.nullable(),
        gender: genderSchema.nullable().optional(),
        workExperience: nullableText(50).optional(),
        recentCompany: nullableText(200).optional(),
        nationality: nullableText(100).optional(),
        wechat: nullableText(100).optional(),
        identityNumber: nullableText(100).optional(),
        emergencyContactName: nullableText(100).optional(),
        emergencyContactPhone: nullableText(50).optional(),
        emergencyContactRelation: nullableText(50).optional(),
      })
      .strict(),
    preferences: z
      .object({
        targetRoles: z.array(text(100)).max(20),
        preferredCities: z.array(text(100)).max(20),
        availabilityText: nullableText(200),
        internshipMonths: z.number().int().min(0).max(120).nullable(),
        daysPerWeek: z.number().int().min(1).max(7).nullable(),
        acceptsRelocation: z.boolean().nullable(),
        primaryPreferredCity: nullableText(100).optional(),
        currentSalary: nullableText(100).optional(),
        expectedSalary: nullableText(100).optional(),
        developmentLanguages: z.array(text(100)).max(20).optional(),
      })
      .strict()
      .superRefine((preferences, ctx) => {
        if (preferences.primaryPreferredCity && !preferences.preferredCities.includes(preferences.primaryPreferredCity)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['primaryPreferredCity'],
            message: '默认意向城市必须同时出现在意向城市列表中',
          });
        }
      }),
    education: repeated(educationSchema, '教育经历'),
    workExperiences: repeated(workExperienceSchema, '工作经历').optional(),
    internships: repeated(internshipSchema, '实习经历'),
    projects: repeated(projectSchema, '项目经历'),
    languages: repeated(languageSchema, '语言能力'),
    awards: repeated(awardSchema, '获奖经历').optional(),
    publications: repeated(publicationSchema, '论文或专著').optional(),
    certificates: repeated(certificateSchema, '证书').optional(),
    selfIntroduction: nullableText(),
  })
  .strict();

export const profileFileV1Schema = z
  .object({
    kind: z.literal('applygo-profile'),
    schemaVersion: z.literal(1, { error: '不支持的 schemaVersion，仅支持 1' }),
    profileId: idSchema,
    profileVersionId: idSchema,
    name: text(200).min(1),
    createdAt: isoDateTime,
    source: z
      .object({
        type: z.enum(['demo', 'manual', 'import']),
        status: z.enum(['fictional', 'user-reviewed']),
        note: nullableText(500),
      })
      .strict(),
    data: profileDataV1Schema,
  })
  .strict();

export const applicationStatusSchema = z.enum([
  'planned', 'filling', 'ready', 'applied', 'assessment', 'interview', 'offer', 'rejected', 'closed',
]);
export const blockerSchema = z.enum(['none', 'missing_information', 'site_restriction']);

export const submissionEvidenceSchema = z
  .object({
    kind: z.enum(['user-confirmed', 'imported']),
    confirmedAt: isoDateTime,
    successSeen: z.literal(true),
    note: nullableText(500),
  })
  .strict();

export const timelineEventSchema = z
  .object({
    at: isoDateTime,
    from: applicationStatusSchema.nullable(),
    to: applicationStatusSchema,
    reason: nullableText(300),
  })
  .strict();

export const applicationRecordBaseSchema = z
  .object({
    id: idSchema,
    company: text(200).min(1, '公司不能为空'),
    role: text(200).min(1, '岗位不能为空'),
    location: nullableText(120),
    sourceUrl: httpUrl.nullable(),
    canonicalUrl: httpUrl.nullable(),
    externalJobId: nullableText(200),
    dedupeKey: z.string().regex(/^sha256:[0-9a-f]{64}$/, 'dedupeKey 必须是 sha256:<64 位十六进制>'),
    profileVersionId: idSchema.nullable(),
    status: applicationStatusSchema,
    blocker: blockerSchema,
    createdAt: isoDateTime,
    updatedAt: isoDateTime,
    appliedAt: isoDateTime.nullable(),
    nextAction: nullableText(500),
    followUpDate: z.iso.date().nullable().optional(),
    notes: nullableText(),
    submissionEvidence: submissionEvidenceSchema.nullable(),
    timeline: z.array(timelineEventSchema).max(200),
  })
  .strict();

export const applicationRecordSchema = applicationRecordBaseSchema
  .superRefine((record, ctx) => {
    const submitted = ['applied', 'assessment', 'interview', 'offer', 'rejected'];
    if (submitted.includes(record.status)) {
      if (!record.appliedAt) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['appliedAt'], message: `状态 ${record.status} 需要 appliedAt` });
      }
      if (!record.submissionEvidence) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['submissionEvidence'],
          message: `状态 ${record.status} 需要提交证据`,
        });
      }
    }
  });

export const applicationsFileSchema = z
  .object({
    kind: z.literal('applygo-applications'),
    schemaVersion: z.literal(1, { error: '不支持的 schemaVersion，仅支持 1' }),
    exportedAt: isoDateTime,
    records: z.array(applicationRecordSchema).max(5000),
  })
  .strict();

export const sectionKindV1Schema = z.enum([
  'personal', 'preferences', 'education', 'workExperiences', 'internships', 'projects', 'languages', 'awards', 'publications', 'certificates', 'selfIntroduction', 'unknown',
]);
export const knownSectionV1Schema = z.enum([
  'personal', 'preferences', 'education', 'workExperiences', 'internships', 'projects', 'languages', 'awards', 'publications', 'certificates', 'selfIntroduction',
]);
export const sectionKindSchema = z.enum([...sectionKindV1Schema.options, 'customFields', 'familyMembers', 'campusRoles']);
export const knownSectionSchema = z.enum([...knownSectionV1Schema.options, 'customFields', 'familyMembers', 'campusRoles']);
export const controlKindSchema = z.enum([
  'text', 'textarea', 'select', 'radio', 'checkbox', 'date', 'month', 'date-picker', 'combobox', 'unsupported',
]);

export const fieldRefV1Schema = z
  .object({
    section: knownSectionV1Schema,
    recordId: idSchema.optional(),
    field: z.string().min(1).max(60).regex(/^[A-Za-z][A-Za-z0-9]*$/, '字段名只允许字母与数字'),
  })
  .strict();

export const fieldRefSchema = fieldRefV1Schema.extend({ section: knownSectionSchema });

export const recordSelectorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('single') }).strict(),
  z.object({ kind: z.literal('degree'), level: degreeLevelSchema }).strict(),
  z.object({ kind: z.literal('record'), profileId: idSchema, recordId: idSchema }).strict(),
]);

export const savedMappingSchema = z
  .object({
    id: idSchema,
    origin: z.string().min(1).max(300),
    routeKey: z.string().max(500),
    formFingerprint: z.string().min(1).max(200),
    section: sectionKindSchema,
    fieldLabel: text(300),
    controlKind: controlKindSchema,
    fieldFingerprint: z.string().min(1).max(200),
    sourceField: z.string().min(1).max(60),
    recordSelector: recordSelectorSchema,
    createdAt: isoDateTime,
    updatedAt: isoDateTime,
    lastVerifiedAt: isoDateTime,
  })
  .strict();

export const fieldResultSchema = z
  .object({
    stage:z.enum(['plan','execute','verify']).optional(),
    detail: feedbackDetailSchema.optional(),
    fieldId: z.string().min(1).max(120),
    section: sectionKindSchema,
    source: fieldRefSchema.nullable(),
    outcome: z.enum(['ready', 'filled', 'unchanged', 'preserved', 'pending', 'failed']),
    reasonCode: z.enum([
      'READY_TO_FILL', 'FILLED_VERIFIED', 'VALUE_ALREADY_EQUAL', 'EXISTING_VALUE', 'SOURCE_MISSING',
      'AMBIGUOUS_FIELD', 'AMBIGUOUS_RECORD', 'AMBIGUOUS_OPTION', 'UNSUPPORTED_WIDGET',
      'PRECISION_MISMATCH', 'TEXT_TOO_LONG', 'REQUIRES_USER_ACTION', 'STALE_PAGE',
      'VALIDATION_FAILED', 'TIMEOUT', 'USER_CANCELLED', 'NO_MATCH', 'RULE_STALE',
    ]),
    label: text(300),
    elapsedMs: z.number().int().min(0),
    authorizationReason: z.enum(['CONFIRMATION_REQUIRED', 'MANUAL_ONLY', 'UNCONFIRMED', 'DOMAIN_MISMATCH', 'SOURCE_MISSING', 'BLOCKED_TARGET']).optional(),
    userResolved: z.literal('page-done').optional(),
    reviewDecision: z.enum(['keep-web','skip']).optional(),
  })
  .strict();

export const runReportSchema = z
  .object({
    homeDismissed: z.boolean().optional(),
    homePageKey: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    id: idSchema,
    profileVersionId: idSchema,
    applicationId: idSchema.nullable(),
    origin: z.string().max(300),
    routeKey: z.string().max(500),
    phase: z.enum(['scanning', 'planned', 'filling', 'completed', 'cancelled', 'interrupted', 'failed']),
    startedAt: isoDateTime,
    finishedAt: isoDateTime.nullable(),
    modelCalls: z.number().int().min(0),
    modelUsage: z.object({knownInputTokens:z.number().int().min(0),knownOutputTokens:z.number().int().min(0),unreportedRequests:z.number().int().min(0)}).strict().optional(),
    fields: z.array(fieldResultSchema).max(400),
  })
  .strict();

const savedMappingV1Schema = savedMappingSchema.extend({ section: sectionKindV1Schema });
const fieldResultV1Schema = fieldResultSchema.extend({ section: sectionKindV1Schema, source: fieldRefV1Schema.nullable() });
const runReportV1Schema = runReportSchema.extend({ fields: z.array(fieldResultV1Schema).max(400) });

export const appStateV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    revision: z.number().int().min(0),
    activeProfileVersionId: idSchema.nullable(),
    profiles: z.array(profileFileV1Schema).max(200),
    applications: z.array(applicationRecordSchema).max(5000),
    mappings: z.array(savedMappingV1Schema).max(2000),
    recentRuns: z.array(runReportV1Schema).max(50),
    processedMutations: z
      .array(z.object({ requestId: z.string().max(120), revision: z.number().int().min(0) }).strict())
      .max(100),
    settings: z.object({ timezone: z.string().min(1).max(80) }).strict(),
  })
  .strict();

export const backupFileV1Schema = z
  .object({
    kind: z.literal('applygo-backup'),
    schemaVersion: z.literal(1, { error: '不支持的 schemaVersion，仅支持 1' }),
    exportedAt: isoDateTime,
    state: appStateV1Schema,
  })
  .strict();

/** V2 is canonical. Legacy schemas above remain strict and frozen for lossless migration. */
export const MAX_CUSTOM_FIELDS = 100;
export const MAX_FIELD_AUTHORIZATIONS = 2000;

const domainSchema = text(253)
  .refine((value) => normalizeDomain(value) !== null, '适用网站只接受精确 hostname，不接受 URL 或通配符')
  .transform((value) => normalizeDomain(value)!);

export const fieldAuthorizationSchema = z.object({
  fillPolicy: z.enum(['auto', 'confirm', 'manual']),
  confirmedAt: z.iso.datetime().nullable(),
  sensitive: z.boolean(),
  decisionField: z.boolean(),
  applicableDomains: z.array(domainSchema).max(50).superRefine((domains, ctx) => {
    if (new Set(domains).size !== domains.length) ctx.addIssue({ code: 'custom', message: '适用网站存在重复 hostname' });
  }),
}).strict();

export const questionScopeSchema = z.union([
  z.object({ kind: z.literal('application'), key: z.string().regex(/^[a-f0-9]{64}$/), label: text(300) }).strict(),
  z.object({ kind: z.literal('run'), key: idSchema, label: text(300) }).strict(),
  z.object({ kind: z.literal('unbound') }).strict(),
]);
const customBase = fieldAuthorizationSchema.extend({
  scope: questionScopeSchema.optional(),
  id: idSchema,
  label: text(200).refine((value) => normalizeLabel(value).length > 0, '字段名称不能为空'),
  aliases: z.array(text(200).refine((value) => normalizeLabel(value).length > 0, '别名不能为空')).max(20),
});
export const customFieldSchema = z.discriminatedUnion('type', [
  customBase.extend({ type: z.literal('text'), value: nullableText() }).strict(),
  customBase.extend({ type: z.literal('number'), value: z.number().finite().nullable() }).strict(),
  customBase.extend({ type: z.literal('boolean'), value: z.boolean().nullable() }).strict(),
  customBase.extend({ type: z.literal('date'), value: partialDateSchema.nullable() }).strict(),
  customBase.extend({ type: z.literal('choice'), value: nullableText(300), choices: z.array(text(300).min(1)).min(1).max(100) }).strict(),
]).superRefine((field, ctx) => {
  const aliases = field.aliases.map((value) => normalizeLabel(value).toLowerCase());
  if (new Set(aliases).size !== aliases.length) ctx.addIssue({ code: 'custom', path: ['aliases'], message: '字段别名重复' });
  if (field.type === 'choice') {
    if (new Set(field.choices).size !== field.choices.length) ctx.addIssue({ code: 'custom', path: ['choices'], message: '选项重复' });
    if (field.value !== null && !field.choices.includes(field.value)) ctx.addIssue({ code: 'custom', path: ['value'], message: '答案不在已保存的选项中' });
  }
});

export const academicEducationSchema=educationSchema.extend({scoreType:z.enum(['gpa','wam','average','other']).nullable().optional(),score:nullableText(32).optional(),scoreScale:nullableText(32).optional()}).strict();

export const profileDataSchema = profileDataV1Schema.extend({
  education: repeated(academicEducationSchema, '教育经历'),
  personal: profileDataV1Schema.shape.personal.extend({
    noWorkExperience: z.boolean().nullable().optional(),
    employmentStatus: legacyOr(employmentStatusSchema, 50).optional(),
    highestEducationRecordId: idSchema.nullable().optional(),
    obtainedEducationRecordId: idSchema.nullable().optional(),
    englishLanguageRecordId: idSchema.nullable().optional(),
    sourcePlace: nullableText(100).optional(),
    hukouPlace: nullableText(100).optional(),
    currentAddress: nullableText(300).optional(),
    ethnicity: ethnicitySchema.nullable().optional(),
    politicalStatus: politicalStatusSchema.nullable().optional(),
    maritalStatus: maritalStatusSchema.nullable().optional(),
    idDocumentType: idDocumentTypeSchema.nullable().optional(),
    freshGraduate: z.boolean().nullable().optional(),
    graduationYear: z.number().int().min(1950).max(2100).nullable().optional(),
    qq: nullableText(50).optional(),
    nationality: legacyOr(nationalityValueSchema, 100).optional(),
    emergencyContactRelation: legacyOr(emergencyRelationSchema, 50).optional(),
  }).strict(),
  preferences: profileDataV1Schema.shape.preferences.extend({
    expectedAnnualSalary: nullableText(100).optional(),
    currentSalaryMonths: z.number().int().min(1).max(24).nullable().optional(),
    expectedSalaryMonths: z.number().int().min(1).max(24).nullable().optional(),
    interviewCity: nullableText(100).optional(),
    acceptsTransfer: z.boolean().nullable().optional(),
    acceptsDepartmentTransfer: z.boolean().nullable().optional(),
  }).strict(),
  workExperiences: repeated(workExperienceSchema, '工作经历').optional(),
  internships: repeated(internshipSchema, '实习经历'),
  languages: repeated(languageSchema, '语言能力'),
  familyMembers: repeated(familyMemberSchema, '家庭成员').optional(),
  campusRoles: repeated(campusRoleSchema, '干部任职').optional(),
  customFields: z.array(customFieldSchema).max(MAX_CUSTOM_FIELDS).superRefine(uniqueIds('自定义字段')),
  fieldAuthorizations: z.array(fieldAuthorizationSchema.extend({ source: fieldRefSchema, derivationVersion: z.number().int().min(1).optional() }).strict()).max(MAX_FIELD_AUTHORIZATIONS),
}).superRefine((data, ctx) => {
  const seen = new Set<string>();
  data.fieldAuthorizations.forEach((authorization, index) => {
    const ref = authorization.source;
    const valid = ref.section === 'customFields' ? { ok: false as const, message: '自定义字段的授权必须保存在该字段内' } : validateFieldRef(ref);
    if (!valid.ok) ctx.addIssue({ code: 'custom', path: ['fieldAuthorizations', index, 'source'], message: valid.message });
    else if (isRepeatedSection(ref.section)) {
      const records = (data as unknown as Record<string, unknown>)[ref.section];
      if (!Array.isArray(records) || !records.some((record: { id?: string }) => record.id === ref.recordId)) {
        ctx.addIssue({ code: 'custom', path: ['fieldAuthorizations', index, 'source', 'recordId'], message: '授权引用的经历不存在' });
      }
    }
    const key = JSON.stringify([ref.section, ref.recordId ?? null, ref.field]);
    if (seen.has(key)) ctx.addIssue({ code: 'custom', path: ['fieldAuthorizations', index, 'source'], message: '同一标准字段存在重复授权配置' });
    seen.add(key);
  });
});

/** Drafts may contain empty required names and unfinished numeric dates, but retain strict structure and limits. */
export const profileDraftDataSchema = z.custom<ProfileData>((value) => {
  try {
    const copy = structuredClone(value) as ProfileData;
    if (copy.personal.fullName === '') copy.personal.fullName = '草稿';
    // Validate a structural copy only. The original incomplete values are retained verbatim.
    const pendingText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
    for (const [field, schema, max, sample] of [['email', email, 320, 'draft@example.invalid'], ['phone', phone, 32, '10000000000'], ['homepage', httpUrl, 2048, 'https://draft.invalid'], ['github', httpUrl, 2048, 'https://draft.invalid']] as const) {
      const actual = copy.personal[field]; if (pendingText(actual, max) && !schema.safeParse(actual).success) copy.personal[field] = sample;
    }
    if (pendingText(copy.preferences.primaryPreferredCity, 100) && copy.preferences.primaryPreferredCity && Array.isArray(copy.preferences.preferredCities) && !copy.preferences.preferredCities.includes(copy.preferences.primaryPreferredCity)) copy.preferences.primaryPreferredCity = null;
    for (const key of ['internshipMonths', 'daysPerWeek'] as const) if (typeof copy.preferences[key] === 'number' && Number.isFinite(copy.preferences[key])) copy.preferences[key] = 1;
    const pendingDomains = (field: { applicableDomains: string[] }) => { if (Array.isArray(field.applicableDomains)) field.applicableDomains = field.applicableDomains.map((domain, index) => pendingText(domain, 253) ? `draft-${index}.invalid` : domain); };
    for (const policy of copy.fieldAuthorizations) pendingDomains(policy);
    for (const field of copy.customFields) {
      pendingDomains(field);
      if (pendingText(field.label, 200)) field.label = '草稿字段';
      if (Array.isArray(field.aliases)) field.aliases = field.aliases.map((alias,index) => pendingText(alias,200) ? `草稿别名${index}` : alias);
      if (field.type === 'choice' && Array.isArray(field.choices)) {
        field.choices = field.choices.map((choice,index) => pendingText(choice,300) ? `草稿选项${index}` : choice);
        if (!field.choices.length) field.choices = ['草稿选项'];
        if (pendingText(field.value,300)) field.value = field.choices[0]!;
      }
    }
    const groups = { education: 'school', workExperiences: 'company', internships: 'company', projects: 'name', languages: 'language', awards: 'name', publications: 'name', certificates: 'name', familyMembers: 'name', campusRoles: 'organization', customFields: 'label' };
    for (const [section, field] of Object.entries(groups)) {
      const records = (copy as unknown as Record<string, Array<Record<string, unknown>>>)[section] ?? [];
      for (const record of records) if (record[field] === '') record[field] = '草稿';
    }
    const dates = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      const record = node as Record<string, unknown>;
      if ('year' in record && Object.keys(record).every((key) => ['year', 'month', 'day'].includes(key)) && Object.values(record).every((part) => typeof part === 'number' && Number.isFinite(part))) {
        record['year'] = 2000; if ('month' in record) record['month'] = 1; if ('day' in record) record['day'] = 1;
      } else Object.values(record).forEach(dates);
    };
    dates(copy);
    return profileDataSchema.safeParse(copy).success && JSON.stringify(value).length <= MAX_IMPORT_BYTES;
  } catch { return false; }
}, '草稿结构无效或超过容量限制');
export const resumeImportReviewSchema=z.object({
 records:z.array(z.object({section:z.enum(['education','workExperiences','internships','projects']),label:z.string().max(10000),fields:z.record(z.string().max(200),z.string().max(10000)),sourceBlockIds:z.array(z.string().max(80)).max(5000),issues:z.array(z.string().max(2000)).max(100),sourceText:z.string().max(200000).optional(),conflicts:z.record(z.string().max(200),z.array(z.string().max(10000)).max(100)).optional()}).strict()).max(200),
 unresolvedBlocks:z.array(z.object({
  id:z.string().max(80),
  text:z.string().max(200000),
  source:z.object({
    format:z.enum(['pdf','docx','image','text']),
    line:z.number().int().min(1),
    page:z.number().int().min(1).optional(),
    column:z.number().int().min(0).max(8).optional(),
    bbox:z.object({x:z.number(),y:z.number(),w:z.number().optional(),h:z.number().optional()}).strict().optional(),
    table:z.object({index:z.number().int().min(0),row:z.number().int().min(0),col:z.number().int().min(0)}).strict().optional(),
  }).strict(),
 }).strict()).max(5000),
}).strict().refine(value=>new TextEncoder().encode(JSON.stringify(value)).length<=256*1024,'待补全信息超过256KiB，请拆分文件');
export const editorDraftInputSchema = z.object({
  importReview:resumeImportReviewSchema.optional(),
  fictional: z.boolean().optional(), id: idSchema, expectedDraftRevision: z.number().int().min(0).nullable(), name: text(200), data: profileDraftDataSchema,
  profileId: idSchema.nullable(), baseVersionId: idSchema.nullable(), sourceVersionId: idSchema.optional(),
  documentSource: z.object({ name: text(200).min(1), format: z.enum(['pdf', 'docx', 'image']) }).strict().optional(),
}).strict();
export const editorDraftSchema = editorDraftInputSchema.omit({ expectedDraftRevision: true }).extend({ revision: z.number().int().min(1), updatedAt: isoDateTime }).strict();

export const profileFileSchema = profileFileV1Schema.extend({
  schemaVersion: z.literal(2),
  data: profileDataSchema,
}).strict();
export const appStateV2Schema = appStateV1Schema.extend({
  schemaVersion: z.literal(2),
  profiles: z.array(profileFileSchema).max(200),
  editorDraft: editorDraftSchema.optional(),
  mappings: z.array(savedMappingSchema).max(2000),
  recentRuns: z.array(runReportSchema).max(50),
}).strict();
export const backupFileV2Schema = backupFileV1Schema.extend({ schemaVersion: z.literal(2), state: appStateV2Schema }).strict();
export const profileTrashEntrySchema = z.object({
  requestId: z.string().min(1).max(120).optional(), id: idSchema, profileId: idSchema, kind: z.enum(['profile', 'version']), versionIds: z.array(idSchema).min(1).max(200), deletedAt: isoDateTime,
  previousActiveVersionId: idSchema.nullable(), activeAfterDeletion: idSchema.nullable(), undoSelectionEpoch: z.number().int().min(0),
}).strict();
const appStateV3Object = appStateV2Schema.extend({
  schemaVersion: z.literal(3), versionNumbers: z.record(idSchema, z.number().int().positive()).default({}), versionCounters: z.record(idSchema, z.number().int().min(0)).default({}),
  trash: z.array(profileTrashEntrySchema).max(200).default([]), selectionEpoch: z.number().int().min(0).default(0),
}).strict();
export const appStateV3Schema = appStateV3Object;
export const appStateV4Schema = appStateV3Object.omit({ editorDraft: true }).extend({
  schemaVersion: z.literal(4), editorDrafts: z.array(editorDraftSchema).max(20).default([]),
}).strict();
export const appStateSchema = appStateV4Schema.extend({
  schemaVersion: z.literal(5), applicationTrash: z.array(z.object({ recordId: idSchema, deletedAt: isoDateTime }).strict()).max(10000).default([]),
}).strict().transform((state) => ({ ...state, ...profileMetadata(state) })).superRefine((state, ctx) => {
  if (new Set(state.applications.map((record) => record.id)).size !== state.applications.length) ctx.addIssue({ code: 'custom', message: '投递记录 ID 重复' });
  const deletedRecords = new Set<string>();
  for (const entry of state.applicationTrash) { if (deletedRecords.has(entry.recordId) || !state.applications.some((record) => record.id === entry.recordId)) ctx.addIssue({ code: 'custom', message: '投递回收站重复或引用无效' }); deletedRecords.add(entry.recordId); }
  if (new Set(state.editorDrafts.map((draft) => draft.id)).size !== state.editorDrafts.length) ctx.addIssue({ code: 'custom', message: '草稿 ID 重复' });
  const seen = new Set<string>(), entries = new Set<string>(), versions = new Set<string>(), numbers = new Set<string>();
  for (const profile of state.profiles) { if (versions.has(profile.profileVersionId)) ctx.addIssue({ code: 'custom', message: '履历版本 ID 重复' }); versions.add(profile.profileVersionId); const key = `${profile.profileId}:${state.versionNumbers[profile.profileVersionId]}`; if (numbers.has(key)) ctx.addIssue({ code: 'custom', message: '同一履历的展示版本号重复' }); numbers.add(key); }
  for (const entry of state.trash) {
    if (entries.has(entry.id)) ctx.addIssue({ code: 'custom', message: '回收站批次重复' }); entries.add(entry.id);
    for (const id of entry.versionIds) {
      if (seen.has(id) || !state.profiles.some((p) => p.profileVersionId === id && p.profileId === entry.profileId)) ctx.addIssue({ code: 'custom', message: '回收站版本重复或引用无效' });
      seen.add(id);
    }
  }
  if (state.activeProfileVersionId && (!versions.has(state.activeProfileVersionId) || seen.has(state.activeProfileVersionId))) ctx.addIssue({ code: 'custom', message: '当前填写版本已删除或不存在' });
});
const backupFileV3Schema = backupFileV1Schema.extend({ schemaVersion: z.literal(3), state: appStateV3Schema }).strict();
const backupFileV4Schema = backupFileV1Schema.extend({ schemaVersion: z.literal(4), state: appStateV4Schema }).strict();
export const backupFileSchema = backupFileV1Schema.extend({ schemaVersion: z.literal(5), state: appStateSchema }).strict();
export const profileExportSchema = z.object({ kind: z.literal('applygo-profile-export'), schemaVersion: z.literal(1), exportedAt: isoDateTime, profile: profileFileSchema }).strict();
export const draftsExportSchema = z.object({
  kind: z.literal('applygo-drafts-export'),
  schemaVersion: z.literal(1),
  exportedAt: isoDateTime,
  drafts: z.array(editorDraftSchema).max(20),
}).strict();
export const draftsExportImportSchema = draftsExportSchema;

/** Rename known file discriminators only; never rewrite user values, IDs or confirmations. */
export function normalizeLegacyFileKinds(input: unknown, depth = 0): unknown {
  if (depth > 2 || !input || typeof input !== 'object' || Array.isArray(input)) return input;
  const record = input as Record<string, unknown>;
  const aliases: Record<string, string> = { 'applykit-profile': 'applygo-profile', 'applyflow-profile': 'applygo-profile', 'applykit-backup': 'applygo-backup', 'applyflow-backup': 'applygo-backup', 'applykit-applications': 'applygo-applications', 'applyflow-applications': 'applygo-applications' };
  const kind = typeof record['kind'] === 'string' ? aliases[record['kind']] ?? record['kind'] : undefined;
  const result: Record<string, unknown> = { ...record, ...(kind ? { kind } : {}) };
  if (Array.isArray(record['profiles'])) result['profiles'] = record['profiles'].map((profile) => normalizeLegacyFileKinds(profile, depth + 1));
  if (kind === 'applygo-backup' && record['state']) result['state'] = normalizeLegacyFileKinds(record['state'], depth + 1);
  return result;
}

/** One explicit version gate per format: validate the old input BEFORE converting, then validate V2. */
function versionedInput<Legacy, Current>(legacySchema: z.ZodType<Legacy>, currentSchema: z.ZodType<Current>, upgrade: (value: Legacy) => unknown) {
  return z.unknown().transform((input, ctx): Current => {
    input = normalizeLegacyFileKinds(input);
    const version = input && typeof input === 'object' ? (input as { schemaVersion?: unknown }).schemaVersion : undefined;
    if (version !== 1 && version !== 2) {
      ctx.addIssue({ code: 'custom', path: ['schemaVersion'], message: '不支持的 schemaVersion，仅支持 1 和 2' });
      return z.NEVER;
    }
    const parsed = (() => {
      if (version === 1) {
        const legacy = legacySchema.safeParse(input);
        if (!legacy.success) return legacy;
        return currentSchema.safeParse(upgrade(legacy.data));
      }
      return currentSchema.safeParse(input);
    })();
    if (!parsed.success) {
      for (const issue of parsed.error.issues) ctx.addIssue({ code: 'custom', path: [...issue.path], message: issue.message });
      return z.NEVER;
    }
    return parsed.data;
  });
}

const upgradeProfile = (profile: z.infer<typeof profileFileV1Schema>) => ({
  ...profile,
  schemaVersion: 2 as const,
  // No invented per-field consent or confirmation timestamps.
  data: { ...profile.data, customFields: [], fieldAuthorizations: [] },
});
const upgradeState = (state: z.infer<typeof appStateV1Schema>) => ({
  ...state, schemaVersion: 2 as const, profiles: state.profiles.map(upgradeProfile),
});
export const profileFileImportSchema = versionedInput(profileFileV1Schema, profileFileSchema, upgradeProfile);
export const appStateImportSchema = z.unknown().transform((input, ctx): z.infer<typeof appStateSchema> => {
  input = normalizeLegacyFileKinds(input);
  const version = input && typeof input === 'object' ? (input as { schemaVersion?: unknown }).schemaVersion : null;
  const parsed = version === 5 ? appStateSchema.safeParse(input) : version === 4 ? (() => { const old = appStateV4Schema.safeParse(input); return old.success ? appStateSchema.safeParse({ ...old.data, schemaVersion: 5 }) : old; })() : (() => {
    const old = version === 3 ? appStateV3Schema.safeParse(input) : versionedInput(appStateV1Schema, appStateV2Schema, upgradeState).safeParse(input);
    if (!old.success) return old;
    const { editorDraft, ...state } = old.data;
    return appStateSchema.safeParse({ ...state, schemaVersion: 5, editorDrafts: editorDraft ? [editorDraft] : [] });
  })();
  if (!parsed.success) { for (const issue of parsed.error.issues) ctx.addIssue({ code: 'custom', path: [...issue.path], message: issue.message }); return z.NEVER; }
  return parsed.data as z.infer<typeof appStateSchema>;
});
export const backupFileImportSchema = z.unknown().transform((input, ctx): z.infer<typeof backupFileSchema> => {
  input = normalizeLegacyFileKinds(input);
  const version = input && typeof input === 'object' ? (input as { schemaVersion?: unknown }).schemaVersion : null;
  if (version === 5) { const result = backupFileSchema.safeParse(input); if (result.success) return result.data; for (const issue of result.error.issues) ctx.addIssue({ code: 'custom', path: [...issue.path], message: issue.message }); return z.NEVER; }
  const old = version === 1 ? backupFileV1Schema.safeParse(input) : version === 3 ? backupFileV3Schema.safeParse(input) : version === 4 ? backupFileV4Schema.safeParse(input) : backupFileV2Schema.safeParse(input);
  if (!old.success) { for (const issue of old.error.issues) ctx.addIssue({ code: 'custom', path: [...issue.path], message: issue.message }); return z.NEVER; }
  const state = appStateImportSchema.safeParse(old.data.state);
  if (!state.success) { for (const issue of state.error.issues) ctx.addIssue({ code: 'custom', path: ['state', ...issue.path], message: issue.message }); return z.NEVER; }
  return { ...old.data, schemaVersion: 5, state: state.data };
});

export interface ParseFailure {
  ok: false;
  errors: Array<{ path: string; message: string }>;
}
export type ParseResult<T> = { ok: true; value: T } | ParseFailure;

export function formatIssues(error: z.ZodError): Array<{ path: string; message: string }> {
  return error.issues.slice(0, 30).map((issue) => ({
    path: issue.path.length > 0 ? issue.path.join('.') : '(根)',
    message: issue.message,
  }));
}

export function parseWith<T>(schema: z.ZodType<T>, input: unknown): ParseResult<T> {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, errors: formatIssues(result.error) };
}

/** 先识别 kind，再按对应 schema 校验，避免把记录文件当履历导入。 */
export type ImportKind = 'applygo-profile' | 'applygo-applications' | 'applygo-backup';

export function detectKind(input: unknown): ImportKind | null {
  if (!input || typeof input !== 'object') return null;
  const kind = (normalizeLegacyFileKinds(input) as { kind?: unknown }).kind;
  if (kind === 'applygo-profile' || kind === 'applygo-applications' || kind === 'applygo-backup') return kind;
  return null;
}

export function parseImportText(raw: string, expected: ImportKind): ParseResult<unknown> {
  const bytes = new TextEncoder().encode(raw).length;
  const limit = expected === 'applygo-backup' ? MAX_BACKUP_IMPORT_BYTES : MAX_IMPORT_BYTES;
  if (bytes > limit) {
    return { ok: false, errors: [{ path: '(文件)', message: `文件 ${(bytes / 1024 / 1024).toFixed(2)} MiB 超过 ${limit / 1024 / 1024} MiB 上限` }] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return { ok: false, errors: [{ path: '(文件)', message: `JSON 解析失败：${(error as Error).message}` }] };
  }
  const kind = detectKind(parsed);
  if (kind === null) {
    return { ok: false, errors: [{ path: 'kind', message: '缺少或无法识别 kind 字段' }] };
  }
  if (kind !== expected) {
    return { ok: false, errors: [{ path: 'kind', message: `这是${kind === 'applygo-profile' ? '履历' : kind === 'applygo-applications' ? '投递记录' : '完整备份'}文件，当前入口需要${expected === 'applygo-profile' ? '履历' : expected === 'applygo-applications' ? '投递记录' : '完整备份'}文件` }] };
  }
  switch (expected) {
    case 'applygo-profile':
      return parseWith(profileFileImportSchema, parsed);
    case 'applygo-applications':
      return parseWith(applicationsFileSchema, normalizeLegacyFileKinds(parsed));
    case 'applygo-backup':
      return parseWith(backupFileImportSchema, parsed);
  }
}
