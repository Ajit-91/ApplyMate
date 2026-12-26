import {
  ALLOWED_RESUME_MIME_TYPES,
  API_ERROR_CODES,
  DETECTED_BUTTON_KINDS,
  DETECTED_FIELD_TYPES,
  FIELD_SENSITIVITIES,
  HEALTH_STATUSES,
  MAPPING_KINDS,
  MAX_RESUME_SIZE_BYTES,
  OUTREACH_TARGETS,
  READINESS_CHECK_STATUSES,
  SAVED_JOB_STATUSES,
  SERVICE_NAMES,
} from '@applymate/shared-types';
import { z } from 'zod';

export const nodeEnvSchema = z.enum(['development', 'test', 'production']);
export type NodeEnv = z.infer<typeof nodeEnvSchema>;

export const logLevelSchema = z.enum([
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
]);
export type LogLevel = z.infer<typeof logLevelSchema>;

const optionalNonEmptyString = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}, z.string().min(1).optional());

const optionalUrlString = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}, z.url().optional());

const booleanFromEnv = z.preprocess((value) => {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') {
      return true;
    }
    if (normalized === 'false' || normalized === '0' || normalized === '') {
      return false;
    }
  }
  return value;
}, z.boolean());

const intFromEnv = (defaultValue: number, min: number, max: number) =>
  z.preprocess((value) => {
    if (
      value === undefined ||
      value === null ||
      (typeof value === 'string' && value.trim() === '')
    ) {
      return defaultValue;
    }
    if (typeof value === 'string') {
      return Number(value);
    }
    return value;
  }, z.number().int().min(min).max(max));

export const apiEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema.default('development'),
  LOG_LEVEL: logLevelSchema.default('info'),
  PORT: intFromEnv(3000, 1, 65535),
  PUBLIC_APP_URL: z.url().default('http://localhost:5173'),
  API_BASE_URL: z.url().default('http://localhost:3000'),
  MONGODB_URI: optionalNonEmptyString,
  REDIS_URL: optionalNonEmptyString,
  AUTH_SESSION_SECRET: optionalNonEmptyString,
  JWT_ACCESS_SECRET: optionalNonEmptyString,
  JWT_REFRESH_SECRET: optionalNonEmptyString,
  JWT_ACCESS_TTL_SECONDS: intFromEnv(900, 60, 3600),
  JWT_REFRESH_TTL_SECONDS: intFromEnv(604800, 300, 2592000),
  BCRYPT_COST: intFromEnv(12, 4, 15),
  AUTH_RATE_LIMIT_WINDOW_MS: intFromEnv(900000, 1000, 3600000),
  AUTH_RATE_LIMIT_MAX: intFromEnv(20, 1, 1000),
  GEMINI_API_KEY: optionalNonEmptyString,
  GEMINI_MODEL: optionalNonEmptyString,
  GEMINI_FALLBACK_MODELS: optionalNonEmptyString,
  GEMINI_TIMEOUT_MS: intFromEnv(15000, 1000, 60000),
  GEMINI_MAX_RETRIES: intFromEnv(2, 0, 5),
  TAVILY_API_KEY: optionalNonEmptyString,
  GROQ_API_KEY: optionalNonEmptyString,
  GROQ_MODEL: optionalNonEmptyString,
  OPENROUTER_API_KEY: optionalNonEmptyString,
  OPENROUTER_MODEL: optionalNonEmptyString,
  AI_MAPPING_CONFIDENCE_THRESHOLD: z.preprocess((value) => {
    if (
      value === undefined ||
      value === null ||
      (typeof value === 'string' && value.trim() === '')
    ) {
      return 0.75;
    }
    if (typeof value === 'string') {
      return Number(value);
    }
    return value;
  }, z.number().min(0).max(1)),
  B2_ENDPOINT: optionalUrlString,
  B2_REGION: optionalNonEmptyString,
  B2_BUCKET: optionalNonEmptyString,
  B2_KEY_ID: optionalNonEmptyString,
  B2_APPLICATION_KEY: optionalNonEmptyString,
  RESUME_UPLOAD_URL_TTL_SECONDS: intFromEnv(300, 60, 900),
  RESUME_DOWNLOAD_URL_TTL_SECONDS: intFromEnv(120, 30, 600),
  WORKER_SERVICE_TOKEN: optionalNonEmptyString,
  TELEGRAM_BOT_TOKEN: optionalNonEmptyString,
  TELEGRAM_SERVICE_TOKEN: optionalNonEmptyString,
  TELEGRAM_LINK_TTL_SECONDS: intFromEnv(600, 60, 1800),
  REMOTE_VIEW_ENABLED: booleanFromEnv.default(false),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export const workerEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema.default('development'),
  LOG_LEVEL: logLevelSchema.default('info'),
  API_BASE_URL: z.url().default('http://localhost:3000'),
  REDIS_URL: optionalNonEmptyString,
  WORKER_SERVICE_TOKEN: optionalNonEmptyString,
  GEMINI_API_KEY: optionalNonEmptyString,
  GEMINI_MODEL: optionalNonEmptyString,
  GEMINI_FALLBACK_MODELS: optionalNonEmptyString,
  GEMINI_TIMEOUT_MS: intFromEnv(15000, 1000, 60000),
  GEMINI_MAX_RETRIES: intFromEnv(2, 0, 5),
  TAVILY_API_KEY: optionalNonEmptyString,
  GROQ_API_KEY: optionalNonEmptyString,
  GROQ_MODEL: optionalNonEmptyString,
  OPENROUTER_API_KEY: optionalNonEmptyString,
  OPENROUTER_MODEL: optionalNonEmptyString,
  AI_MAPPING_CONFIDENCE_THRESHOLD: z.preprocess((value) => {
    if (
      value === undefined ||
      value === null ||
      (typeof value === 'string' && value.trim() === '')
    ) {
      return 0.75;
    }
    if (typeof value === 'string') {
      return Number(value);
    }
    return value;
  }, z.number().min(0).max(1)),
  TELEGRAM_BOT_TOKEN: optionalNonEmptyString,
  TELEGRAM_SERVICE_TOKEN: optionalNonEmptyString,
  TELEGRAM_LINK_TTL_SECONDS: intFromEnv(600, 60, 1800),
  BROWSER_HEADLESS: booleanFromEnv.default(true),
  BROWSER_SESSION_TIMEOUT_MS: intFromEnv(180000, 1000, 900000),
  BROWSER_IDLE_TIMEOUT_MS: intFromEnv(60000, 1000, 600000),
  MAX_CONCURRENT_SESSIONS: intFromEnv(1, 1, 1),
  CHROMIUM_EXECUTABLE_PATH: optionalNonEmptyString,
  REMOTE_VIEW_ENABLED: booleanFromEnv.default(false),
  REMOTE_VIEW_DISPLAY: z
    .string()
    .trim()
    .regex(/^:\d+$/, 'REMOTE_VIEW_DISPLAY must look like :99')
    .default(':99'),
  REMOTE_VIEW_VNC_PORT: intFromEnv(5999, 1024, 65535),
  REMOTE_VIEW_WEBSOCKIFY_PORT: intFromEnv(6099, 1024, 65535),
});

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export class EnvValidationError extends Error {
  public readonly invalidKeys: readonly string[];

  constructor(scope: 'api' | 'worker', invalidKeys: string[]) {
    const uniqueKeys = [...new Set(invalidKeys)].sort();
    super(`Invalid ${scope} environment configuration for keys: ${uniqueKeys.join(', ')}`);
    this.name = 'EnvValidationError';
    this.invalidKeys = uniqueKeys;
  }
}

export function parseApiEnv(env: Record<string, string | undefined>): ApiEnv {
  const result = apiEnvSchema.safeParse(env);
  if (!result.success) {
    const keys = result.error.issues.map((issue) => issue.path.join('.') || 'root');
    throw new EnvValidationError('api', keys);
  }
  return result.data;
}

export function parseWorkerEnv(env: Record<string, string | undefined>): WorkerEnv {
  const result = workerEnvSchema.safeParse(env);
  if (!result.success) {
    const keys = result.error.issues.map((issue) => issue.path.join('.') || 'root');
    throw new EnvValidationError('worker', keys);
  }
  return result.data;
}

export function assertProductionApiEnv(env: ApiEnv): void {
  if (env.NODE_ENV !== 'production') {
    return;
  }
  const missingOrWeak: string[] = [];
  if (!env.MONGODB_URI) {
    missingOrWeak.push('MONGODB_URI');
  }
  if (!env.JWT_ACCESS_SECRET || env.JWT_ACCESS_SECRET.length < 32) {
    missingOrWeak.push('JWT_ACCESS_SECRET');
  }
  if (env.BCRYPT_COST < 10) {
    missingOrWeak.push('BCRYPT_COST');
  }
  if (missingOrWeak.length > 0) {
    throw new EnvValidationError('api', missingOrWeak);
  }
}

export const healthResponseSchema = z.object({
  status: z.enum(HEALTH_STATUSES),
  service: z.enum(SERVICE_NAMES),
  version: z.string().min(1),
  timestamp: z.iso.datetime(),
});

export const readinessResponseSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  service: z.enum(SERVICE_NAMES),
  version: z.string().min(1),
  timestamp: z.iso.datetime(),
  checks: z.record(z.string(), z.enum(READINESS_CHECK_STATUSES)),
});

export const apiErrorDetailSchema = z.object({
  path: z.string(),
  message: z.string(),
});

export const apiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.enum(API_ERROR_CODES),
    message: z.string().min(1),
    requestId: z.string().min(1),
    details: z.array(apiErrorDetailSchema),
  }),
});

// ---- Phase 1: Auth validation schemas ----

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Must be a valid email address.')
  .max(254, 'Email must not exceed 254 characters.');

const passwordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters.')
  .refine((val) => Buffer.byteLength(val, 'utf8') <= 72, {
    message: 'Password must not exceed 72 UTF-8 bytes.',
  });

export const registerRequestSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    displayName: z
      .string()
      .trim()
      .min(1, 'Display name is required.')
      .max(100, 'Display name must not exceed 100 characters.'),
  })
  .strict();

export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, 'Password is required.').max(128, 'Invalid credentials.'),
  })
  .strict();

export type LoginRequest = z.infer<typeof loginRequestSchema>;

// ---- Phase 1: Profile validation schemas ----

const safeHttpUrlSchema = z
  .url('Must be a valid URL.')
  .max(500, 'URL must not exceed 500 characters.')
  .refine((value) => value.startsWith('https://') || value.startsWith('http://'), {
    message: 'URL must use http or https scheme.',
  });

const shortTextSchema = (max: number) => z.string().trim().max(max);

const entryIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(
    /^[a-zA-Z0-9_-]+$/,
    'ID must contain only alphanumeric characters, hyphens, or underscores.',
  );

const isoDateStringSchema = z
  .string()
  .trim()
  .regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, 'Date must use YYYY, YYYY-MM, or YYYY-MM-DD format.');

const endDateOrPresentSchema = z
  .string()
  .trim()
  .regex(
    /^(\d{4}(-\d{2}(-\d{2})?)?|present|current)$/i,
    'Date must use YYYY, YYYY-MM, YYYY-MM-DD, or Present.',
  );

export const profilePersonalSchema = z
  .object({
    fullName: shortTextSchema(120).optional(),
    firstName: shortTextSchema(80).optional(),
    middleName: shortTextSchema(80).optional(),
    lastName: shortTextSchema(80).optional(),
    email: emailSchema.optional(),
    phoneCountryCode: z
      .string()
      .trim()
      .regex(/^\+\d{1,4}$/, 'Country code must start with + followed by 1 to 4 digits (e.g. +91).')
      .optional(),
    phone: shortTextSchema(40).optional(),
    location: shortTextSchema(160).optional(),
    city: shortTextSchema(100).optional(),
    state: shortTextSchema(100).optional(),
    country: shortTextSchema(100).optional(),
    postalCode: shortTextSchema(24).optional(),
    linkedinUrl: safeHttpUrlSchema.optional(),
    githubUrl: safeHttpUrlSchema.optional(),
    portfolioUrl: safeHttpUrlSchema.optional(),
    websiteUrl: safeHttpUrlSchema.optional(),
    summary: shortTextSchema(2000).optional(),
    workAuthorization: shortTextSchema(160).optional(),
    requiresSponsorship: z.boolean().optional(),
    willingToRelocate: z.boolean().optional(),
    salaryExpectation: shortTextSchema(120).optional(),
    currentSalary: shortTextSchema(120).optional(),
    salaryCurrency: shortTextSchema(16).optional(),
    totalExperienceYears: z
      .string()
      .trim()
      .regex(/^\d{1,2}(\.\d{1,2})?$/, 'Enter experience years as a number (e.g. 2 or 2.5).')
      .optional(),
    totalExperienceMonths: z
      .string()
      .trim()
      .regex(/^(0|[1-9]|1[01])$/, 'Enter experience months from 0 to 11.')
      .optional(),
    preferredLocations: shortTextSchema(240).optional(),
    gender: shortTextSchema(60).optional(),
    dateOfBirth: isoDateStringSchema.optional(),
    earliestStartDate: isoDateStringSchema.optional(),
    noticePeriod: shortTextSchema(80).optional(),
    pronouns: shortTextSchema(40).optional(),
  })
  .strict();

export const educationEntrySchema = z
  .object({
    id: entryIdSchema,
    institution: z.string().trim().min(1).max(200),
    degree: z.string().trim().min(1).max(160),
    fieldOfStudy: shortTextSchema(160).optional(),
    location: shortTextSchema(160).optional(),
    startDate: isoDateStringSchema.optional(),
    endDate: endDateOrPresentSchema.optional(),
    currentlyStudying: z.boolean().optional(),
    gpa: shortTextSchema(20).optional(),
    description: shortTextSchema(2000).optional(),
  })
  .strict();

export const experienceEntrySchema = z
  .object({
    id: entryIdSchema,
    company: z.string().trim().min(1).max(200),
    title: z.string().trim().min(1).max(160),
    employmentType: shortTextSchema(60).optional(),
    location: shortTextSchema(160).optional(),
    startDate: isoDateStringSchema.optional(),
    endDate: endDateOrPresentSchema.optional(),
    currentlyWorking: z.boolean().optional(),
    description: shortTextSchema(4000).optional(),
    highlights: z.array(shortTextSchema(500)).max(20).optional(),
  })
  .strict();

export const skillEntrySchema = z
  .object({
    id: entryIdSchema,
    name: z.string().trim().min(1).max(100),
    category: shortTextSchema(80).optional(),
    proficiency: z.enum(['beginner', 'intermediate', 'advanced', 'expert']).optional(),
    yearsOfExperience: z.number().min(0).max(80).optional(),
  })
  .strict();

export const projectEntrySchema = z
  .object({
    id: entryIdSchema,
    name: z.string().trim().min(1).max(160),
    role: shortTextSchema(120).optional(),
    url: safeHttpUrlSchema.optional(),
    repositoryUrl: safeHttpUrlSchema.optional(),
    startDate: isoDateStringSchema.optional(),
    endDate: endDateOrPresentSchema.optional(),
    description: shortTextSchema(3000).optional(),
    technologies: z.array(shortTextSchema(60)).max(30).optional(),
  })
  .strict();

export const customAnswerEntrySchema = z
  .object({
    id: entryIdSchema,
    key: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z][a-z0-9_]*$/, 'Custom answer key must be snake_case starting with a letter.'),
    question: z.string().trim().min(1).max(500),
    answer: z.string().trim().max(4000),
    category: shortTextSchema(80).optional(),
    sensitivity: z.enum(FIELD_SENSITIVITIES).optional(),
    requiresApproval: z.boolean().optional(),
  })
  .strict();

export const profileFieldAiPolicySchema = z
  .object({
    canShareWithAI: z.boolean(),
    canUseForAnswerGeneration: z.boolean(),
    requiresUserApproval: z.boolean(),
  })
  .strict();

export const fieldPolicyOverridesSchema = z
  .record(z.string().trim().min(1).max(120), profileFieldAiPolicySchema)
  .refine((obj) => Object.keys(obj).length <= 100, {
    message: 'Too many field policy overrides.',
  });

export const putProfileRequestSchema = z
  .object({
    personal: profilePersonalSchema,
    education: z.array(educationEntrySchema).max(30),
    experience: z.array(experienceEntrySchema).max(50),
    skills: z.array(skillEntrySchema).max(150),
    projects: z.array(projectEntrySchema).max(50),
    customAnswers: z.array(customAnswerEntrySchema).max(100),
    fieldPolicyOverrides: fieldPolicyOverridesSchema.optional(),
  })
  .strict();

export type PutProfileRequest = z.infer<typeof putProfileRequestSchema>;

export const patchProfileRequestSchema = z
  .object({
    personal: profilePersonalSchema.optional(),
    education: z.array(educationEntrySchema).max(30).optional(),
    experience: z.array(experienceEntrySchema).max(50).optional(),
    skills: z.array(skillEntrySchema).max(150).optional(),
    projects: z.array(projectEntrySchema).max(50).optional(),
    customAnswers: z.array(customAnswerEntrySchema).max(100).optional(),
    fieldPolicyOverrides: fieldPolicyOverridesSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one profile section must be provided.',
  });

export type PatchProfileRequest = z.infer<typeof patchProfileRequestSchema>;

// ---- Phase 2: Resume validation schemas & helpers ----

const PDF_MAGIC_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]); // "%PDF-"

export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < PDF_MAGIC_BYTES.length) {
    return false;
  }
  for (let i = 0; i < PDF_MAGIC_BYTES.length; i += 1) {
    if (bytes[i] !== PDF_MAGIC_BYTES[i]) {
      return false;
    }
  }
  return true;
}

export function sanitizeDisplayFilename(raw: string): string {
  // Take only the basename across both POSIX and Windows separators, strip control/unsafe chars.
  const withoutPath = raw.split(/[/\\]/).pop() ?? 'resume.pdf';
  let cleaned = '';
  for (const ch of withoutPath) {
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f || '"<>:|?*'.includes(ch)) {
      cleaned += '_';
    } else {
      cleaned += ch;
    }
  }
  const trimmed = cleaned.trim();
  if (!trimmed) {
    return 'resume.pdf';
  }
  return trimmed.slice(0, 180);
}

export function isB2Configured(env: ApiEnv): boolean {
  return Boolean(env.B2_ENDPOINT && env.B2_BUCKET && env.B2_KEY_ID && env.B2_APPLICATION_KEY);
}

export const resumeIdSchema = z
  .string()
  .trim()
  .min(1, 'Resume ID is required.')
  .max(64, 'Invalid resume ID.')
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid resume ID format.');

export const resumeUploadIntentSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Resume name is required.')
      .max(120, 'Resume name must not exceed 120 characters.'),
    originalFilename: z
      .string()
      .trim()
      .min(1, 'Filename is required.')
      .max(200, 'Filename must not exceed 200 characters.')
      .refine((value) => !value.includes('..'), {
        message: 'Filename must not contain path traversal segments.',
      })
      .refine((value) => value.toLowerCase().endsWith('.pdf'), {
        message: 'Only PDF resumes (.pdf) are supported.',
      }),
    mimeType: z.enum(ALLOWED_RESUME_MIME_TYPES),
    size: z
      .number()
      .int('File size must be an integer number of bytes.')
      .min(1, 'Resume file cannot be empty.')
      .max(MAX_RESUME_SIZE_BYTES, 'Resume file must not exceed 5 MB.'),
  })
  .strict();

export type ResumeUploadIntentRequest = z.infer<typeof resumeUploadIntentSchema>;

export const resumeCompleteSchema = z
  .object({
    resumeId: resumeIdSchema,
  })
  .strict();

export type ResumeCompleteRequest = z.infer<typeof resumeCompleteSchema>;

export const resumePatchSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Resume name cannot be empty.')
      .max(120, 'Resume name must not exceed 120 characters.')
      .optional(),
    isDefault: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided.',
  });

export type ResumePatchRequest = z.infer<typeof resumePatchSchema>;

// ---- Phase 4: Form detection schemas ----

export const detectedFieldOptionSchema = z.object({
  value: z.string().max(200),
  label: z.string().max(200),
});

export const detectedFieldLocatorHintSchema = z.object({
  htmlId: z.string().max(120).optional(),
  name: z.string().max(120).optional(),
  role: z.string().max(60).optional(),
  label: z.string().max(240).optional(),
  formIndex: z.number().int().min(0),
  nthOfType: z.number().int().min(0).optional(),
});

export const detectedFieldSchema = z.object({
  fieldId: z.string().regex(/^fld_[a-f0-9]{16}$/),
  type: z.enum(DETECTED_FIELD_TYPES),
  supported: z.boolean(),
  unsupportedReason: z.string().max(80).optional(),
  label: z.string().max(240),
  description: z.string().max(400).optional(),
  placeholder: z.string().max(160).optional(),
  groupLabel: z.string().max(200).optional(),
  required: z.boolean(),
  disabled: z.boolean(),
  readOnly: z.boolean(),
  visible: z.boolean(),
  accept: z.string().max(200).optional(),
  multiple: z.boolean().optional(),
  options: z.array(detectedFieldOptionSchema).max(200).optional(),
  validationMessage: z.string().max(300).optional(),
  hasValue: z.boolean(),
  locatorHint: detectedFieldLocatorHintSchema,
});

export const detectedButtonSchema = z.object({
  buttonId: z.string().regex(/^btn_[a-f0-9]{16}$/),
  label: z.string().max(160),
  kind: z.enum(DETECTED_BUTTON_KINDS),
  disabled: z.boolean(),
  visible: z.boolean(),
});

export const formSnapshotSchema = z.object({
  snapshotId: z.string().regex(/^snp_[a-f0-9]{16}$/),
  stepKey: z.string().min(1).max(160),
  stepTitle: z.string().max(200),
  fields: z.array(detectedFieldSchema).max(300),
  buttons: z.array(detectedButtonSchema).max(100),
  hasPasswordField: z.boolean(),
  hasFileInput: z.boolean(),
  detectedAt: z.iso.datetime(),
});

export const formReinspectionDiffSchema = z.object({
  previousSnapshotId: z.string().min(1),
  currentSnapshotId: z.string().min(1),
  stepChanged: z.boolean(),
  addedFieldIds: z.array(z.string()),
  removedFieldIds: z.array(z.string()),
  changedFieldIds: z.array(z.string()),
  unchangedFieldIds: z.array(z.string()),
});

// ---- Phase 5: AI mapping schemas ----

/**
 * Strict schema for untrusted model output.
 * Rejects any unexpected keys such as selector, script, value, command, or code.
 */
export const aiMappingSuggestionSchema = z
  .object({
    fieldId: z.string().regex(/^fld_[a-f0-9]{16}$/),
    profileKey: z.string().min(1).max(120).nullable(),
    mappingKind: z.enum(MAPPING_KINDS),
    confidence: z.number().min(0).max(1),
    requiresReview: z.boolean().optional(),
  })
  .strict();

export const aiRawMappingResponseSchema = z
  .object({
    mappings: z.array(aiMappingSuggestionSchema).max(300),
  })
  .strict();

export type AiRawMappingSuggestion = z.infer<typeof aiMappingSuggestionSchema>;
export type AiRawMappingResponse = z.infer<typeof aiRawMappingResponseSchema>;

// ---- Phase 7: Review and approval schemas ----

export const taskIdSchema = z
  .string()
  .trim()
  .min(1, 'Task ID is required.')
  .max(64, 'Invalid task ID.')
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid task ID format.');

export const approveSubmissionSchema = z
  .object({
    reviewVersion: z.number().int().min(1, 'A valid review version is required.'),
    confirmExplicitApproval: z.literal(true, {
      message: 'Explicit approval confirmation is required.',
    }),
  })
  .strict();

export type ApproveSubmissionRequest = z.infer<typeof approveSubmissionSchema>;

// ---- Phase 8: Task API, Worker Protocol & Telegram schemas ----

export const createTaskRequestSchema = z
  .object({
    applicationUrl: z
      .url('Must be a valid URL.')
      .max(2000, 'URL must not exceed 2000 characters.')
      .refine((v) => v.startsWith('https://') || v.startsWith('http://'), {
        message: 'Only HTTP/HTTPS URLs are supported.',
      }),
    resumeId: resumeIdSchema.optional(),
    idempotencyKey: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-zA-Z0-9._:-]+$/, 'Invalid idempotency key format.')
      .optional(),
  })
  .strict();

export type CreateTaskRequest = z.infer<typeof createTaskRequestSchema>;

export const workerClaimTaskSchema = z
  .object({
    workerId: z.string().trim().min(1).max(128),
    browserSessionId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const workerUpdateStatusSchema = z
  .object({
    status: z.enum([
      'STARTING',
      'INSPECTING',
      'MAPPING',
      'FILLING',
      'VERIFYING',
      'READY_FOR_REVIEW',
      'PAUSED_FOR_USER',
      'RECOVERING',
      'FAILED',
      'SUBMISSION_UNKNOWN',
    ]),
    currentStep: z.number().int().min(0).optional(),
    totalSteps: z.number().int().min(1).nullable().optional(),
    safeFailureMessage: z.string().trim().max(500).optional(),
    summary: z.string().trim().max(300).optional(),
  })
  .strict();

export const workerCheckpointSchema = z
  .object({
    version: z.number().int().min(1),
    status: z.enum([
      'STARTING',
      'INSPECTING',
      'MAPPING',
      'FILLING',
      'VERIFYING',
      'READY_FOR_REVIEW',
      'PAUSED_FOR_USER',
      'RECOVERING',
      'FAILED',
      'EXPIRED',
      'SUBMISSION_UNKNOWN',
    ]),
    currentStep: z.number().int().min(0),
    totalSteps: z.number().int().min(1).nullable(),
    steps: z.array(z.record(z.string(), z.unknown())).max(50),
    completedFieldIds: z.array(z.string().max(64)).max(500),
    browserSessionId: z.string().max(128).nullable(),
    safeFailureMessage: z.string().max(500).optional(),
  })
  .strict();

export const telegramCompleteLinkSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(6)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid linking code format.'),
    telegramUserId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^\d+$/, 'Telegram user ID must be numeric.'),
  })
  .strict();

export const telegramTaskActionSchema = z
  .object({
    telegramUserId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^\d+$/, 'Telegram user ID must be numeric.'),
  })
  .strict();

export const telegramBotEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema.default('development'),
  LOG_LEVEL: logLevelSchema.default('info'),
  API_BASE_URL: z.url().default('http://localhost:3000'),
  PUBLIC_APP_URL: z.url().default('http://localhost:5173'),
  TELEGRAM_BOT_TOKEN: optionalNonEmptyString,
  TELEGRAM_SERVICE_TOKEN: optionalNonEmptyString,
});

export type TelegramBotEnv = z.infer<typeof telegramBotEnvSchema>;

export function parseTelegramBotEnv(env: Record<string, string | undefined>): TelegramBotEnv {
  const result = telegramBotEnvSchema.safeParse(env);
  if (!result.success) {
    const keys = result.error.issues.map((issue) => issue.path.join('.') || 'root');
    throw new EnvValidationError('worker', keys);
  }
  return result.data;
}

// ---- Chrome Extension (MV3) schemas ----

export const extensionRefreshSchema = z
  .object({
    refreshToken: z.string().trim().min(16).max(512),
  })
  .strict();

export const extensionLogoutSchema = z
  .object({
    refreshToken: z.string().trim().min(1).max(512).optional(),
  })
  .strict();

export const extensionMapRequestSchema = z
  .object({
    pageUrl: z
      .url('Must be a valid page URL.')
      .max(2000)
      .refine((v) => v.startsWith('https://') || v.startsWith('http://'), {
        message: 'Only HTTP/HTTPS page URLs are supported.',
      }),
    snapshot: formSnapshotSchema,
    resumeId: resumeIdSchema.optional(),
  })
  .strict();

export const extensionMarkAppliedSchema = z
  .object({
    applicationUrl: z
      .url('Must be a valid URL.')
      .max(2000)
      .refine((v) => v.startsWith('https://') || v.startsWith('http://'), {
        message: 'Only HTTP/HTTPS URLs are supported.',
      }),
    resumeId: resumeIdSchema.optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

// ---- AI Job Analysis schemas ----

export const analysisIdSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, 'Invalid analysis ID format.');

export const jobAnalysisSourceSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    url: z
      .url()
      .max(2000)
      .refine((v) => v.startsWith('https://') || v.startsWith('http://'), {
        message: 'Source URL must use http or https.',
      }),
    kind: z.enum(['company', 'platform']).optional(),
  })
  .strict();

export const jobAnalysisModelOutputSchema = z
  .object({
    companyName: z.string().trim().min(1).max(160),
    roleTitle: z.string().trim().min(1).max(200),
    companySize: z.string().trim().min(1).max(500),
    fundingAndOutlook: z.string().trim().min(1).max(600),
    reviewsAndRatings: z.string().trim().min(1).max(600),
    onlinePresenceAndTrust: z.string().trim().min(1).max(600),
    companyOverviewAndGoals: z.string().trim().min(1).max(700),
    recommendation: z.string().trim().min(1).max(500),
    score: z.number().finite().min(1).max(10),
  })
  .strict();

export const jobAnalysisSchema = jobAnalysisModelOutputSchema
  .extend({
    sources: z.array(jobAnalysisSourceSchema).max(8),
    groundedWithSearch: z.boolean(),
    companySourcesFound: z.boolean().optional(),
    provider: z.string().trim().min(1).max(60),
    model: z.string().trim().min(1).max(100),
    analyzedAt: z.iso.datetime(),
  })
  .strict();

export const analyzeJobRequestSchema = z
  .object({
    applicationUrl: z
      .url('Must be a valid job URL.')
      .max(2000)
      .refine((v) => v.startsWith('https://'), {
        message: 'Only HTTPS job URLs are supported.',
      }),
  })
  .strict();

export const saveAnalyzedJobRequestSchema = z
  .object({
    analysisId: analysisIdSchema,
    resumeId: resumeIdSchema.optional(),
  })
  .strict();

export const telegramAnalyzeJobSchema = z
  .object({
    telegramUserId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^\d+$/, 'Telegram user ID must be numeric.'),
    applicationUrl: z
      .url('Must be a valid job URL.')
      .max(2000)
      .refine((v) => v.startsWith('https://'), {
        message: 'Only HTTPS job URLs are supported.',
      }),
  })
  .strict();

export const telegramSaveAnalyzedJobSchema = z
  .object({
    telegramUserId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^\d+$/, 'Telegram user ID must be numeric.'),
    analysisId: analysisIdSchema,
  })
  .strict();

export type AnalyzeJobRequest = z.infer<typeof analyzeJobRequestSchema>;
export type SaveAnalyzedJobRequest = z.infer<typeof saveAnalyzedJobRequestSchema>;

// ---- Saved Jobs schemas ----

export const savedJobIdSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, 'Invalid saved job ID format.');

export const savedJobStatusSchema = z.enum(SAVED_JOB_STATUSES);

export const updateSavedJobRequestSchema = z
  .object({
    status: savedJobStatusSchema.optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    jobDescription: z.string().trim().max(4000).nullable().optional(),
    selectedResumeId: resumeIdSchema.nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided.',
  });

export type UpdateSavedJobRequest = z.infer<typeof updateSavedJobRequestSchema>;

export const generateOutreachRequestSchema = z
  .object({
    target: z.enum(OUTREACH_TARGETS).default('all'),
    jobDescription: z.string().trim().max(4000).optional(),
  })
  .strict();

export type GenerateOutreachRequest = z.infer<typeof generateOutreachRequestSchema>;

export const outreachModelOutputSchema = z
  .object({
    linkedinConnectionNote: z.string().trim().min(1).max(300).optional(),
    linkedinDm: z.string().trim().min(1).max(1600).optional(),
    emailSubject: z.string().trim().min(1).max(160).optional(),
    emailBody: z.string().trim().min(1).max(2500).optional(),
  })
  .strict();
