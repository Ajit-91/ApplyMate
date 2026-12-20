import {
  API_ERROR_CODES,
  FIELD_SENSITIVITIES,
  HEALTH_STATUSES,
  READINESS_CHECK_STATUSES,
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
  B2_ENDPOINT: optionalUrlString,
  B2_BUCKET: optionalNonEmptyString,
  B2_KEY_ID: optionalNonEmptyString,
  B2_APPLICATION_KEY: optionalNonEmptyString,
  WORKER_SERVICE_TOKEN: optionalNonEmptyString,
  REMOTE_VIEW_ENABLED: booleanFromEnv.default(false),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export const workerEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema.default('development'),
  LOG_LEVEL: logLevelSchema.default('info'),
  API_BASE_URL: z.url().default('http://localhost:3000'),
  WORKER_SERVICE_TOKEN: optionalNonEmptyString,
  REMOTE_VIEW_ENABLED: booleanFromEnv.default(false),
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

export const profilePersonalSchema = z
  .object({
    fullName: shortTextSchema(120).optional(),
    firstName: shortTextSchema(80).optional(),
    lastName: shortTextSchema(80).optional(),
    email: emailSchema.optional(),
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
    endDate: isoDateStringSchema.optional(),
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
    endDate: isoDateStringSchema.optional(),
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
    endDate: isoDateStringSchema.optional(),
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

export const putProfileRequestSchema = z
  .object({
    personal: profilePersonalSchema,
    education: z.array(educationEntrySchema).max(30),
    experience: z.array(experienceEntrySchema).max(50),
    skills: z.array(skillEntrySchema).max(150),
    projects: z.array(projectEntrySchema).max(50),
    customAnswers: z.array(customAnswerEntrySchema).max(100),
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
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one profile section must be provided.',
  });

export type PatchProfileRequest = z.infer<typeof patchProfileRequestSchema>;
