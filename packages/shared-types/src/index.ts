export const SERVICE_NAMES = ['api', 'web', 'browser-worker'] as const;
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
  lastName?: string;
  email?: string;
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
