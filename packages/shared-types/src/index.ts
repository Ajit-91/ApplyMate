export const SERVICE_NAMES = ['api', 'web'] as const;
export type ServiceName = (typeof SERVICE_NAMES)[number];

export const HEALTH_STATUSES = ['ok', 'degraded'] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

export interface HealthResponse {
  status: HealthStatus;
  service: ServiceName;
  version: string;
  timestamp: string;
}

export const READINESS_CHECK_STATUSES = ['ok', 'not_configured', 'error'] as const;
export type ReadinessCheckStatus = (typeof READINESS_CHECK_STATUSES)[number];

export interface ReadinessResponse {
  status: 'ready' | 'not_ready';
  service: ServiceName;
  version: string;
  timestamp: string;
  checks: Record<string, ReadinessCheckStatus>;
}

export const API_ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: ApiErrorCode;
    message: string;
    requestId: string;
    details: ApiErrorDetail[];
  };
}

export const USER_STATUSES = ['active', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface UserPublic {
  id: string;
  email: string;
  displayName: string;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSessionResponse {
  user: UserPublic;
  accessTokenExpiresAt: string;
}

export const FIELD_SENSITIVITIES = ['normal', 'personal', 'sensitive'] as const;
export type FieldSensitivity = (typeof FIELD_SENSITIVITIES)[number];

export interface ProfileFieldAiPolicy {
  canShareWithAI: boolean;
  canUseForAnswerGeneration: boolean;
  requiresUserApproval: boolean;
}

export interface ProfileFieldDefinition {
  key: string;
  description: string;
  category: string;
  aiPolicy: ProfileFieldAiPolicy;
  sensitivity: FieldSensitivity;
}

export interface ProfilePersonal {
  fullName?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  email?: string;
  phoneCountryCode?: string;
  phone?: string;
  location?: string;
  city?: string;
  state?: string;
  country?: string;
  postalCode?: string;
  linkedinUrl?: string;
  githubUrl?: string;
  portfolioUrl?: string;
  websiteUrl?: string;
  summary?: string;
  workAuthorization?: string;
  requiresSponsorship?: boolean;
  willingToRelocate?: boolean;
  salaryExpectation?: string;
  currentSalary?: string;
  salaryCurrency?: string;
  totalExperienceYears?: string;
  totalExperienceMonths?: string;
  preferredLocations?: string;
  gender?: string;
  dateOfBirth?: string;
  earliestStartDate?: string;
  noticePeriod?: string;
  pronouns?: string;
}

export interface EducationEntry {
  id: string;
  institution: string;
  degree: string;
  fieldOfStudy?: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  currentlyStudying?: boolean;
  gpa?: string;
  description?: string;
}

export interface ExperienceEntry {
  id: string;
  company: string;
  title: string;
  employmentType?: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  currentlyWorking?: boolean;
  description?: string;
  highlights?: string[];
}

export interface SkillEntry {
  id: string;
  name: string;
  category?: string;
  proficiency?: 'beginner' | 'intermediate' | 'advanced' | 'expert';
  yearsOfExperience?: number;
}

export interface ProjectEntry {
  id: string;
  name: string;
  role?: string;
  url?: string;
  repositoryUrl?: string;
  startDate?: string;
  endDate?: string;
  description?: string;
  technologies?: string[];
}

export interface CustomAnswerEntry {
  id: string;
  key: string;
  question: string;
  answer: string;
  category?: string;
  sensitivity?: FieldSensitivity;
  requiresApproval?: boolean;
}

export interface UserProfile {
  userId: string;
  personal: ProfilePersonal;
  education: EducationEntry[];
  experience: ExperienceEntry[];
  skills: SkillEntry[];
  projects: ProjectEntry[];
  customAnswers: CustomAnswerEntry[];
  fieldPolicyOverrides?: Record<string, ProfileFieldAiPolicy>;
  createdAt: string;
  updatedAt: string;
}

export interface FieldRegistryResponse {
  version: string;
  fields: ProfileFieldDefinition[];
}

// ---- Phase 2: Resume management ----

export const MAX_RESUME_SIZE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_RESUME_MIME_TYPES = ['application/pdf'] as const;
export type AllowedResumeMimeType = (typeof ALLOWED_RESUME_MIME_TYPES)[number];

export const RESUME_STATUSES = ['PENDING_UPLOAD', 'READY', 'DELETE_PENDING', 'DELETED'] as const;
export type ResumeStatus = (typeof RESUME_STATUSES)[number];

export interface ResumePublic {
  id: string;
  name: string;
  originalFilename: string;
  mimeType: AllowedResumeMimeType;
  size: number;
  isDefault: boolean;
  status: ResumeStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ResumeUploadIntentResponse {
  resume: ResumePublic;
  uploadUrl: string;
  expiresAt: string;
  requiredHeaders: Record<string, string>;
}

export interface ResumeDownloadResponse {
  resumeId: string;
  downloadUrl: string;
  expiresAt: string;
  filename: string;
}

// ---- Phase 4: Form detection ----

export const DETECTED_FIELD_TYPES = [
  'text',
  'email',
  'tel',
  'url',
  'number',
  'date',
  'textarea',
  'select',
  'radio',
  'checkbox',
  'file',
  'password',
  'unsupported',
] as const;

export type DetectedFieldType = (typeof DETECTED_FIELD_TYPES)[number];

export interface DetectedFieldOption {
  value: string;
  label: string;
}

export interface DetectedFieldLocatorHint {
  htmlId?: string;
  name?: string;
  role?: string;
  label?: string;
  formIndex: number;
  nthOfType?: number;
}

export interface DetectedField {
  fieldId: string;
  type: DetectedFieldType;
  supported: boolean;
  unsupportedReason?: string;
  label: string;
  description?: string;
  placeholder?: string;
  groupLabel?: string;
  required: boolean;
  disabled: boolean;
  readOnly: boolean;
  visible: boolean;
  accept?: string;
  multiple?: boolean;
  options?: DetectedFieldOption[];
  validationMessage?: string;
  hasValue: boolean;
  locatorHint: DetectedFieldLocatorHint;
}

export const DETECTED_BUTTON_KINDS = ['next', 'previous', 'submit', 'save_draft', 'other'] as const;
export type DetectedButtonKind = (typeof DETECTED_BUTTON_KINDS)[number];

export interface DetectedButton {
  buttonId: string;
  label: string;
  kind: DetectedButtonKind;
  disabled: boolean;
  visible: boolean;
}

export interface FormSnapshot {
  snapshotId: string;
  stepKey: string;
  stepTitle: string;
  fields: DetectedField[];
  buttons: DetectedButton[];
  hasPasswordField: boolean;
  hasFileInput: boolean;
  detectedAt: string;
}

export interface FormReinspectionDiff {
  previousSnapshotId: string;
  currentSnapshotId: string;
  stepChanged: boolean;
  addedFieldIds: string[];
  removedFieldIds: string[];
  changedFieldIds: string[];
  unchangedFieldIds: string[];
}

// ---- Phase 5: AI mapping ----

export const MAPPING_KINDS = ['DIRECT', 'DERIVED', 'GENERATED', 'UNRESOLVED'] as const;
export type MappingKind = (typeof MAPPING_KINDS)[number];

export const AI_ERROR_CATEGORIES = [
  'TIMEOUT',
  'RATE_LIMITED',
  'QUOTA_EXHAUSTED',
  'INVALID_OUTPUT',
  'PROVIDER_UNAVAILABLE',
  'BAD_REQUEST',
] as const;
export type AiErrorCategory = (typeof AI_ERROR_CATEGORIES)[number];

export interface SanitizedFieldForAI {
  fieldId: string;
  type: DetectedFieldType;
  label: string;
  description?: string;
  groupLabel?: string;
  required: boolean;
  options?: DetectedFieldOption[];
}

export interface SanitizedRegistryKeyForAI {
  key: string;
  description: string;
  category: string;
}

export interface SanitizedMappingInput {
  stepKey: string;
  stepTitle: string;
  fields: SanitizedFieldForAI[];
  allowedKeys: SanitizedRegistryKeyForAI[];
}

export interface MappingSuggestion {
  fieldId: string;
  profileKey: string | null;
  mappingKind: MappingKind;
  confidence: number;
  requiresReview: boolean;
  reviewReason?: string;
}

export interface MappingTelemetry {
  provider: string;
  model: string;
  latencyMs: number;
  promptTokens?: number;
  outputTokens?: number;
  errorCategory?: AiErrorCategory;
}

export interface MappingResult {
  suggestions: MappingSuggestion[];
  rejectedCount: number;
  telemetry: MappingTelemetry;
}

// ---- Phase 6: Form execution engine ----

export const TASK_STATUSES = [
  'SAVED',
  'QUEUED',
  'STARTING',
  'INSPECTING',
  'MAPPING',
  'FILLING',
  'VERIFYING',
  'READY_FOR_REVIEW',
  'PAUSED_FOR_USER',
  'RECOVERING',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
  'SUBMITTING',
  'VERIFYING_SUBMISSION',
  'SUBMITTED',
  'SUBMISSION_UNKNOWN',
] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

export const FIELD_EXECUTION_STATUSES = [
  'PENDING',
  'MAPPED',
  'FILLED',
  'VERIFIED',
  'FAILED',
  'NEEDS_USER_ACTION',
] as const;

export type FieldExecutionStatus = (typeof FIELD_EXECUTION_STATUSES)[number];

export interface TaskFieldState {
  fieldId: string;
  stepKey: string;
  label?: string;
  fieldType?: DetectedFieldType;
  required?: boolean;
  profileKey: string | null;
  mappingKind: MappingKind;
  status: FieldExecutionStatus;
  requiresReview: boolean;
  reason?: string;
}

export interface StepCheckpoint {
  stepIndex: number;
  stepKey: string;
  status: 'IN_PROGRESS' | 'COMPLETED' | 'NEEDS_USER_ACTION';
  fieldIds: string[];
  completedFieldIds: string[];
  fields: TaskFieldState[];
}

export interface TaskCheckpoint {
  taskId: string;
  version: number;
  status: TaskStatus;
  applicationUrl: string;
  currentStep: number;
  totalSteps: number | null;
  steps: StepCheckpoint[];
  completedFieldIds: string[];
  browserSessionId: string | null;
  lastCheckpointAt: string;
  expiresAt: string;
  safeFailureMessage?: string;
}

export type AutomationEventType =
  | 'task.status_changed'
  | 'step.detected'
  | 'field.updated'
  | 'task.needs_user_action'
  | 'task.ready_for_review'
  | 'task.failed';

export interface AutomationEvent {
  taskId: string;
  type: AutomationEventType;
  occurredAt: string;
  stepIndex?: number;
  fieldId?: string;
  status?: TaskStatus | FieldExecutionStatus;
  summary: string;
}

// ---- Phase 7: Recovery and approval ----

export const SUBMISSION_STATUSES = [
  'NOT_STARTED',
  'APPROVED',
  'SUBMITTING',
  'VERIFYING',
  'SUBMITTED',
  'UNKNOWN',
  'FAILED',
] as const;

export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const RECOVERY_ERROR_CATEGORIES = [
  'ELEMENT_NOT_FOUND',
  'INTERACTION_FAILURE',
  'VALIDATION_ERROR',
  'MAPPING_ERROR',
  'NAVIGATION_ERROR',
  'SESSION_EXPIRED',
  'CAPTCHA_OR_ANTIBOT',
  'WEBSITE_ERROR',
  'SUBMISSION_AMBIGUOUS',
  'UNKNOWN',
] as const;

export type RecoveryErrorCategory = (typeof RECOVERY_ERROR_CATEGORIES)[number];

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'EXPIRED';

export interface TaskApprovalRecord {
  status: ApprovalStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  approvalVersion: number;
}

export interface TaskSubmissionRecord {
  status: SubmissionStatus;
  attemptedAt: string | null;
  verifiedAt: string | null;
  confirmationReference?: string;
  attemptCount: number;
}

export interface ReviewFieldSummary {
  fieldId: string;
  stepKey: string;
  label?: string;
  fieldType?: DetectedFieldType;
  required?: boolean;
  profileKey: string | null;
  mappingKind: MappingKind;
  status: FieldExecutionStatus;
  requiresReview: boolean;
  reason?: string;
}

export interface TaskReviewResponse {
  taskId: string;
  status: TaskStatus;
  reviewVersion: number;
  applicationUrl: string;
  currentStep: number;
  totalSteps: number | null;
  fields: ReviewFieldSummary[];
  unresolvedFieldIds: string[];
  approval: TaskApprovalRecord;
  submission: TaskSubmissionRecord;
  expiresAt: string;
}

export const AUDIT_ACTORS = ['USER', 'SYSTEM', 'WORKER'] as const;
export type AuditActor = (typeof AUDIT_ACTORS)[number];

export interface AuditEventRecord {
  id: string;
  userId: string;
  taskId: string;
  eventType: string;
  actor: AuditActor;
  occurredAt: string;
  metadata: Record<string, string | number | boolean | null>;
}

// ---- Phase 8: Automation API, Queue & Telegram ----

export interface JobAnalysisSource {
  title: string;
  url: string;
  kind?: 'company' | 'platform';
}

export interface JobAnalysis {
  companyName: string;
  roleTitle: string;
  companySize: string;
  fundingAndOutlook: string;
  reviewsAndRatings: string;
  onlinePresenceAndTrust: string;
  companyOverviewAndGoals: string;
  recommendation: string;
  score: number;
  sources: JobAnalysisSource[];
  groundedWithSearch: boolean;
  companySourcesFound?: boolean;
  provider: string;
  model: string;
  analyzedAt: string;
}

export interface AnalyzeJobResponse {
  analysisId: string;
  applicationUrl: string;
  analysis: JobAnalysis;
  expiresAt: string;
}

// ---- Saved Jobs (extension-first workflow, separate from legacy automation_tasks) ----

export const SAVED_JOB_STATUSES = [
  'SAVED',
  'APPLIED',
  'INTERVIEWING',
  'REJECTED',
  'SKIPPED',
  'ARCHIVED',
] as const;

export type SavedJobStatus = (typeof SAVED_JOB_STATUSES)[number];

export const SAVED_JOB_SOURCES = ['web', 'telegram', 'extension'] as const;
export type SavedJobSource = (typeof SAVED_JOB_SOURCES)[number];

export interface SavedJobOutreach {
  linkedinConnectionNote: string;
  linkedinDm: string;
  emailSubject: string;
  emailBody: string;
  usedProfileKeys: string[];
  provider: string;
  model: string;
  generatedAt: string;
}

export const OUTREACH_TARGETS = ['all', 'linkedinConnectionNote', 'linkedinDm', 'email'] as const;

export type OutreachTarget = (typeof OUTREACH_TARGETS)[number];

export interface SavedJobSummary {
  jobId: string;
  applicationUrl: string;
  source: SavedJobSource;
  status: SavedJobStatus;
  selectedResumeId: string | null;
  notes: string | null;
  jobDescription?: string | null;
  jobAnalysis?: JobAnalysis;
  outreach?: SavedJobOutreach;
  appliedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SaveJobFromAnalysisResponse {
  job: SavedJobSummary;
  alreadySaved: boolean;
}

export interface TaskSummary {
  taskId: string;
  applicationUrl: string;
  status: TaskStatus;
  selectedResumeId: string | null;
  currentStep: number;
  totalSteps: number | null;
  reviewVersion: number;
  approval: TaskApprovalRecord;
  submission: TaskSubmissionRecord;
  jobAnalysis?: JobAnalysis;
  safeFailureMessage?: string;
  lastActivityAt: string;
  createdAt: string;
  updatedAt: string;
}

export const QUEUE_JOB_ACTIONS = ['START', 'RESUME'] as const;
export type QueueJobAction = (typeof QUEUE_JOB_ACTIONS)[number];

/**
 * Redis/BullMQ job payload MUST contain opaque identifiers only.
 * Never place raw profile values, resume bytes, cookies, or secrets in queue payloads.
 */
export interface TaskQueueJobPayload {
  taskId: string;
  action: QueueJobAction;
  requestedAt: string;
}

export interface TelegramLinkCodeResponse {
  code: string;
  expiresAt: string;
}

export interface TelegramAccountStatusResponse {
  linked: boolean;
  linkedAt: string | null;
}

export interface TelegramNotificationPayload {
  taskId: string;
  status: TaskStatus;
  summary: string;
  reviewUrl?: string;
}

// ---- Chrome Extension (MV3) ----

export interface ExtensionAuthResponse {
  user: UserPublic;
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

export interface ExtensionFieldFillItem {
  fieldId: string;
  label: string;
  fieldType: DetectedFieldType;
  required: boolean;
  locatorHint: DetectedFieldLocatorHint;
  profileKey: string | null;
  mappingKind: MappingKind;
  confidence: number;
  resolvedValue: string | boolean | null;
  requiresApproval: boolean;
  checkedByDefault: boolean;
  reason?: string;
}

export interface ExtensionMapRequest {
  pageUrl: string;
  snapshot: FormSnapshot;
  resumeId?: string;
}

export interface ExtensionMapResponse {
  pageUrl: string;
  stepTitle: string;
  fields: ExtensionFieldFillItem[];
  experience: ExperienceEntry[];
  education: EducationEntry[];
  resume: ResumeDownloadResponse | null;
  aiProvider: string;
  aiModel: string;
  latencyMs: number;
  rejectedCount: number;
}

export interface ExtensionMarkAppliedRequest {
  applicationUrl: string;
  resumeId?: string;
  notes?: string;
}
