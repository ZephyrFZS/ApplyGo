import type {ResumeImportReview} from './resume/structure';
import type { FieldAuthorization } from './applygo/authorization';
import type {
  EmploymentStatus, PoliticalStatus, MaritalStatus, IdDocumentType, NationalityValue,
  Ethnicity, FamilyRelation, EmergencyRelation, SchoolCategory, LanguageProficiency, LeaveReason,
} from './profile-enums';

/** 全局类型合同。持久化、消息与内容脚本都以本文件为准。 */

export type PartialDate = { year: number; month?: number; day?: number };
export type EndDate = PartialDate | { present: true };
export type DegreeLevel = 'bachelor' | 'master' | 'doctor' | 'associate' | 'other';
export type Gender = 'male' | 'female' | 'other';
export type {
  EmploymentStatus, PoliticalStatus, MaritalStatus, IdDocumentType, NationalityValue,
  Ethnicity, FamilyRelation, EmergencyRelation, SchoolCategory, LanguageProficiency, LeaveReason,
};

export interface EducationRecord {
  id: string;
  /** 多条记录只容纳一条时优先使用；同一分区最多一条。 */
  primary?: boolean;
  school: string;
  department: string | null;
  degreeLevel: DegreeLevel;
  /** 用户明确保存的学位，与学历层级独立；未知时不推断。 */
  academicDegree?: string | null;
  enrollmentStatus: 'enrolled' | 'graduated' | null;
  major: string | null;
  startDate: PartialDate | null;
  endDate: EndDate | null;
  gpa: string | null;
  gpaScale: string | null;
  scoreType?: 'gpa' | 'wam' | 'average' | 'other' | null;
  score?: string | null;
  scoreScale?: string | null;
  description: string | null;
  educationType?: 'fullTimeUnified' | 'fullTime' | 'partTime' | 'other' | null;
  majorRanking?: string | null;
  lab?: string | null;
  researchDirection?: string | null;
  advisor?: string | null;
  advisorResearchDirection?: string | null;
  /** 学校分配的学籍编号；各学历记录分别保存，未知时留空。 */
  studentNumber?: string | null;
  city?: string | null;
  schoolingYears?: number | null;
  schoolCategory?: SchoolCategory | null;
  majorCohortSize?: string | null;
  overseasEducation?: boolean | null;
  diplomaNumber?: string | null;
}

export interface InternshipRecord {
  id: string;
  primary?: boolean;
  company: string;
  department: string | null;
  title: string | null;
  city: string | null;
  startDate: PartialDate | null;
  endDate: EndDate | null;
  description: string | null;
  industry?: string | null;
  achievements?: string | null;
  refereeName?: string | null;
  refereeTitle?: string | null;
  refereeContact?: string | null;
}

export interface ProjectRecord {
  id: string;
  primary?: boolean;
  name: string;
  role: string | null;
  startDate: PartialDate | null;
  endDate: EndDate | null;
  url: string | null;
  description: string | null;
}

export interface LanguageRecord {
  id: string;
  primary?: boolean;
  language: string;
  certificate: string | null;
  score: string | null;
  examDate: PartialDate | null;
  proficiency?: LanguageProficiency | string | null;
  listeningSpeaking?: LanguageProficiency | string | null;
  readingWriting?: LanguageProficiency | string | null;
}

export interface WorkExperienceRecord {
  id: string;
  primary?: boolean;
  company: string;
  department: string | null;
  title: string | null;
  city: string | null;
  startDate: PartialDate | null;
  endDate: EndDate | null;
  description: string | null;
  industry?: string | null;
  achievements?: string | null;
  refereeName?: string | null;
  refereeTitle?: string | null;
  refereeContact?: string | null;
  leaveReason?: LeaveReason | null;
}

export interface FamilyMemberRecord {
  id: string;
  primary?: boolean;
  name: string;
  relation: FamilyRelation | null;
  birthDate?: PartialDate | null;
  gender?: Gender | null;
  phone?: string | null;
  employer?: string | null;
  occupation?: string | null;
  title?: string | null;
  politicalStatus?: PoliticalStatus | null;
  educationLevel?: DegreeLevel | null;
  retired?: boolean | null;
  financialIndustry?: boolean | null;
  worksAtTargetEmployer?: boolean | null;
}

export interface CampusRoleRecord {
  id: string;
  primary?: boolean;
  organization: string;
  title: string | null;
  startDate: PartialDate | null;
  endDate: EndDate | null;
  description: string | null;
}

export interface AwardRecord {
  id: string;
  primary?: boolean;
  name: string;
  date: PartialDate | null;
  issuer: string | null;
  description: string | null;
}

export interface PublicationRecord {
  id: string;
  primary?: boolean;
  name: string;
  publishedAt: PartialDate | null;
  description: string | null;
}

export interface CertificateRecord {
  id: string;
  primary?: boolean;
  name: string;
  obtainedAt: PartialDate | null;
  description: string | null;
}

export interface StandardProfileData {
  personal: {
    fullName: string;
    englishName: string | null;
    email: string | null;
    phone: string | null;
    birthDate: PartialDate | null;
    currentCity: string | null;
    /** 籍贯按用户确认的行政区保存，可比网站支持的粒度更详细。 */
    nativePlace?: string | null;
    /** 生源地；与籍贯分开保存，不互相代替。 */
    sourcePlace?: string | null;
    /** 户籍所在地；敏感，默认需确认。 */
    hukouPlace?: string | null;
    /** 当前居住地详细地址；敏感。 */
    currentAddress?: string | null;
    homepage: string | null;
    github: string | null;
    gender?: Gender | null;
    ethnicity?: Ethnicity | null;
    politicalStatus?: PoliticalStatus | null;
    maritalStatus?: MaritalStatus | null;
    idDocumentType?: IdDocumentType | null;
    freshGraduate?: boolean | null;
    graduationYear?: number | null;
    qq?: string | null;
    /** 保存招聘网站使用的明确选项，例如「在校生」「应届毕业生」「3 年」。 */
    workExperience?: string | null;
    recentCompany?: string | null;
    noWorkExperience?: boolean | null;
    employmentStatus?: EmploymentStatus | string | null;
    highestEducationRecordId?: string | null;
    obtainedEducationRecordId?: string | null;
    englishLanguageRecordId?: string | null;
    nationality?: NationalityValue | string | null;
    wechat?: string | null;
    /** 用户主动保存的证件号码；只允许经过站点适配器明确绑定的字段读取。 */
    identityNumber?: string | null;
    emergencyContactName?: string | null;
    emergencyContactPhone?: string | null;
    emergencyContactRelation?: EmergencyRelation | string | null;
  };
  preferences: {
    targetRoles: string[];
    preferredCities: string[];
    availabilityText: string | null;
    internshipMonths: number | null;
    daysPerWeek: number | null;
    acceptsRelocation: boolean | null;
    /** 单选城市字段使用；为空时把 preferredCities 第一项视为最高优先级。 */
    primaryPreferredCity?: string | null;
    currentSalary?: string | null;
    expectedSalary?: string | null;
    expectedAnnualSalary?: string | null;
    /** 当前月薪对应发放月数（可选，用于年包预览；不默认 12）。 */
    currentSalaryMonths?: number | null;
    /** 期望月薪对应发放月数（可选）。 */
    expectedSalaryMonths?: number | null;
    interviewCity?: string | null;
    acceptsTransfer?: boolean | null;
    acceptsDepartmentTransfer?: boolean | null;
    developmentLanguages?: string[];
  };
  education: EducationRecord[];
  workExperiences?: WorkExperienceRecord[];
  internships: InternshipRecord[];
  projects: ProjectRecord[];
  languages: LanguageRecord[];
  awards?: AwardRecord[];
  publications?: PublicationRecord[];
  certificates?: CertificateRecord[];
  familyMembers?: FamilyMemberRecord[];
  campusRoles?: CampusRoleRecord[];
  selfIntroduction: string | null;
}

/** Standard facts retain their existing shape and stable record IDs. */
export interface StandardFieldAuthorization extends FieldAuthorization {
  derivationVersion?: number;
  source: FieldRef;
}

export type QuestionScope = { kind: 'application' | 'run'; key: string; label: string } | { kind: 'unbound' };
export type CustomField = FieldAuthorization & {
  scope?: QuestionScope;
  id: string;
  label: string;
  aliases: string[];
} & (
  | { type: 'text'; value: string | null }
  | { type: 'number'; value: number | null }
  | { type: 'boolean'; value: boolean | null }
  | { type: 'date'; value: PartialDate | null }
  | { type: 'choice'; value: string | null; choices: string[] }
);

export interface ProfileData extends StandardProfileData {
  customFields: CustomField[];
  fieldAuthorizations: StandardFieldAuthorization[];
}

export interface ProfileFile {
  kind: 'applygo-profile';
  schemaVersion: 2;
  profileId: string;
  profileVersionId: string;
  name: string;
  createdAt: string;
  source: {
    type: 'demo' | 'manual' | 'import';
    status: 'fictional' | 'user-reviewed';
    note: string | null;
  };
  data: ProfileData;
}

export type ApplicationStatus =
  | 'planned' | 'filling' | 'ready' | 'applied'
  | 'assessment' | 'interview' | 'offer' | 'rejected' | 'closed';
export type Blocker = 'none' | 'missing_information' | 'site_restriction';

export interface TimelineEvent {
  at: string;
  from: ApplicationStatus | null;
  to: ApplicationStatus;
  reason: string | null;
}

export interface SubmissionEvidence {
  kind: 'user-confirmed' | 'imported';
  confirmedAt: string;
  successSeen: true;
  note: string | null;
}

export interface ApplicationRecord {
  id: string;
  company: string;
  role: string;
  location: string | null;
  sourceUrl: string | null;
  canonicalUrl: string | null;
  externalJobId: string | null;
  dedupeKey: string;
  profileVersionId: string | null;
  status: ApplicationStatus;
  blocker: Blocker;
  createdAt: string;
  updatedAt: string;
  appliedAt: string | null;
  nextAction: string | null;
  followUpDate?: string | null;
  notes: string | null;
  submissionEvidence: SubmissionEvidence | null;
  timeline: TimelineEvent[];
}

export interface ApplicationsFile {
  kind: 'applygo-applications';
  schemaVersion: 1;
  exportedAt: string;
  records: ApplicationRecord[];
}

export type SectionKind = 'personal' | 'preferences' | 'education' | 'workExperiences' |
  'internships' | 'projects' | 'languages' | 'awards' | 'publications' | 'certificates' |
  'familyMembers' | 'campusRoles' | 'selfIntroduction' | 'customFields' | 'unknown';

export type KnownSection = Exclude<SectionKind, 'unknown'>;

export interface FieldRef {
  section: KnownSection;
  recordId?: string;
  field: string;
}

export type ControlKind = 'text' | 'textarea' | 'select' | 'radio' |
  'checkbox' | 'date' | 'month' | 'date-picker' | 'combobox' | 'unsupported';

export interface FieldOption {
  label: string;
  value: string;
}

export interface FieldDescriptor {
  fieldId: string;
  section: SectionKind;
  sectionInstanceId: string;
  recordInstanceId: string | null;
  label: string;
  normalizedLabel: string;
  observation?: import('./ai').PageObservation;
  /** 本轮扫描证据；旧版描述符缺失时不得推测。 */
  evidence?: {
    labelSource: string;
    sectionSource: 'adapter' | 'heading' | 'field-label' | 'none';
    sectionHeading: string | null;
    componentId: string | null;
    /** 白名单表单项根种类；用于诊断组件代际，不含页面随意 class。旧描述符可缺省。 */
    formItemRoot?: 'ud-formily-item' | 'atsx-form-item' | 'form-item' | 'am-list-item' | 'none' | null;
  };
  nameHint: string | null;
  placeholderHint: string | null;
  controlKind: ControlKind;
  required: boolean;
  disabled: boolean;
  readOnly: boolean;
  visible: boolean;
  empty: boolean;
  maxLength: number | null;
  options: FieldOption[];
  semanticFingerprint: string;
  /** 分拆年/月控件的角色：同一经历的 start/end + year/month 组合。 */
  datePart: DatePart | null;
  /** 适配器确认的自定义日期选择器精度。 */
  datePrecision: 'year' | 'month' | 'day' | null;
  /** 日期选择器能确定性表达进行中状态时，保存其页面文案。 */
  datePresentValue: string | null;
  /** 页面明确标注的学历层级，用于重复经历绑定。 */
  degreeHint: DegreeLevel | null;
  /** 页面已存在的记录身份文本（学校名/项目名），仅用于本轮绑定。 */
  recordIdentityHint: string | null;
  /** 不能自动处理时的具体原因，用于给用户看得懂的说明。 */
  unsupportedReason: string | null;
  /** 敏感信息字段：默认不自动填写；只有本地白名单字段可由精确站点适配器使用。 */
  sensitive: boolean;
}

export interface DatePart {
  edge: 'start' | 'end' | 'single';
  unit: 'year' | 'month';
}

export type MatchReason =
  | 'user-rule'
  | 'site-adapter'
  | 'section-alias'
  | 'placeholder-hint'
  | 'name-hint'
  | 'manual-binding'
  | 'custom-alias'
  | 'ai-semantic';

export interface MatchCandidate {
  source: FieldRef;
  score: number;
  reasons: MatchReason[];
}

export type FillOutcome = 'ready' | 'filled' | 'unchanged' | 'preserved' | 'pending' | 'failed';

export type ReasonCode =
  | 'READY_TO_FILL' | 'FILLED_VERIFIED' | 'VALUE_ALREADY_EQUAL' | 'EXISTING_VALUE' | 'SOURCE_MISSING'
  | 'AMBIGUOUS_FIELD' | 'AMBIGUOUS_RECORD' | 'AMBIGUOUS_OPTION' | 'UNSUPPORTED_WIDGET'
  | 'PRECISION_MISMATCH' | 'TEXT_TOO_LONG' | 'REQUIRES_USER_ACTION' | 'STALE_PAGE'
  | 'VALIDATION_FAILED' | 'TIMEOUT' | 'USER_CANCELLED' | 'NO_MATCH' | 'RULE_STALE';

export interface FillAction {
  fieldId: string;
  source: FieldRef;
  expectedFingerprint: string;
  kind: ControlKind;
  value: string | boolean | string[];
  overwrite: false | 'user-approved';
  confirmationStamp?: string;
}

export interface FieldResult {
  stage?: 'plan'|'execute'|'verify';
  detail?: import('./feedback-detail').FeedbackDetail;
  fieldId: string;
  section: SectionKind;
  source: FieldRef | null;
  outcome: FillOutcome;
  reasonCode: ReasonCode;
  authorizationReason?: 'CONFIRMATION_REQUIRED' | 'MANUAL_ONLY' | 'UNCONFIRMED' | 'DOMAIN_MISMATCH' | 'SOURCE_MISSING' | 'BLOCKED_TARGET';
  label: string;
  elapsedMs: number;
  /** 用户确认已在网页自行处理；移出待办，不改网页值。 */
  userResolved?: 'page-done';
  /** 本轮本人决定，不改变网页、履历或执行核验结果。 */
  reviewDecision?: 'keep-web' | 'skip';
}

export type RunPhase = 'scanning' | 'planned' | 'filling' | 'completed' |
  'cancelled' | 'interrupted' | 'failed';

export interface RunReport {
  homeDismissed?: boolean;
  homePageKey?: string;
  id: string;
  profileVersionId: string;
  applicationId: string | null;
  origin: string;
  routeKey: string;
  phase: RunPhase;
  startedAt: string;
  finishedAt: string | null;
  modelCalls: number;
  modelUsage?: { knownInputTokens: number; knownOutputTokens: number; unreportedRequests: number };
  fields: FieldResult[];
}

export type RecordSelector =
  | { kind: 'single' }
  | { kind: 'degree'; level: DegreeLevel }
  | { kind: 'record'; profileId: string; recordId: string };

export interface SavedMapping {
  id: string;
  origin: string;
  routeKey: string;
  formFingerprint: string;
  section: SectionKind;
  fieldLabel: string;
  controlKind: ControlKind;
  fieldFingerprint: string;
  sourceField: string;
  recordSelector: RecordSelector;
  createdAt: string;
  updatedAt: string;
  lastVerifiedAt: string;
}

export interface AppSettings {
  timezone: string;
}

export interface EditorDraft {
  importReview?: ResumeImportReview;
  fictional?: boolean;
  id: string;
  revision: number;
  name: string;
  data: ProfileData;
  profileId: string | null;
  baseVersionId: string | null;
  sourceVersionId?: string;
  updatedAt: string;
  documentSource?: { name: string; format: 'pdf' | 'docx' | 'image' };
}

export interface ProfileTrashEntry {
  requestId?: string;
  id: string;
  profileId: string;
  kind: 'profile' | 'version';
  versionIds: string[];
  deletedAt: string;
  previousActiveVersionId: string | null;
  activeAfterDeletion: string | null;
  undoSelectionEpoch: number;
}
export interface AppState {
  schemaVersion: 5;
  versionNumbers: Record<string, number>;
  versionCounters: Record<string, number>;
  trash: ProfileTrashEntry[];
  selectionEpoch: number;
  revision: number;
  activeProfileVersionId: string | null;
  profiles: ProfileFile[];
  applications: ApplicationRecord[];
  applicationTrash: Array<{ recordId: string; deletedAt: string }>;
  mappings: SavedMapping[];
  recentRuns: RunReport[];
  processedMutations: Array<{ requestId: string; revision: number }>;
  settings: AppSettings;
  editorDrafts: EditorDraft[];
}

export interface BackupFile {
  kind: 'applygo-backup';
  schemaVersion: 5;
  exportedAt: string;
  state: AppState;
}

export interface JobCandidate {
  company: string | null;
  role: string | null;
  location: string | null;
  externalJobId: string | null;
  sourceUrl: string | null;
  evidence: 'json-ld' | 'adapter' | 'heuristic';
}

export interface ActiveRunMeta {
  runId: string;
  tabId: number;
  documentId: string;
  nonce: string;
  lastSeq: number;
  lastSeenAt: string;
  planRevision: number;
}
