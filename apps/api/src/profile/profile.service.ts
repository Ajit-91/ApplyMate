import type { UpsertUserProfileInput, UserProfileRepository } from '@applymate/database';
import { getFieldDefinition, getFieldRegistryResponse } from '@applymate/field-registry';
import type { Logger } from '@applymate/logger';
import type {
  FieldRegistryResponse,
  ProfileFieldAiPolicy,
  UserProfile,
} from '@applymate/shared-types';
import type { PatchProfileRequest, PutProfileRequest } from '@applymate/validation';
import { AppError } from '../http/errors.js';

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result as Partial<T>;
}

function normalizeEntries<T extends Record<string, unknown>>(entries: T[]): T[] {
  return entries.map((entry) => stripUndefined(entry) as T);
}

export function applyComputedFullName(
  personal: UpsertUserProfileInput['personal'],
): UpsertUserProfileInput['personal'] {
  const parts = [personal.firstName, personal.middleName, personal.lastName]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return personal;
  }
  return {
    ...personal,
    fullName: parts.join(' ').slice(0, 120),
  };
}

function validatePolicyOverrides(
  overrides: Record<string, ProfileFieldAiPolicy> | undefined,
): Record<string, ProfileFieldAiPolicy> {
  if (!overrides) {
    return {};
  }
  const clean: Record<string, ProfileFieldAiPolicy> = {};
  for (const [key, policy] of Object.entries(overrides)) {
    if (!getFieldDefinition(key)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Unknown field registry key in policy overrides: ${key}`,
      );
    }
    clean[key] = {
      canShareWithAI: policy.canShareWithAI,
      canUseForAnswerGeneration: policy.canUseForAnswerGeneration,
      requiresUserApproval: policy.requiresUserApproval,
    };
  }
  return clean;
}

function emptyProfile(userId: string): UserProfile {
  const now = new Date().toISOString();
  return {
    userId,
    personal: {},
    education: [],
    experience: [],
    skills: [],
    projects: [],
    customAnswers: [],
    fieldPolicyOverrides: {},
    createdAt: now,
    updatedAt: now,
  };
}

export class ProfileService {
  private readonly profileRepository: UserProfileRepository;
  private readonly logger: Logger;

  constructor(profileRepository: UserProfileRepository, logger: Logger) {
    this.profileRepository = profileRepository;
    this.logger = logger;
  }

  async getProfile(userId: string): Promise<UserProfile> {
    const profile = await this.profileRepository.findByUserId(userId);
    if (profile) {
      return profile;
    }
    return emptyProfile(userId);
  }

  async replaceProfile(userId: string, input: PutProfileRequest): Promise<UserProfile> {
    const normalized: UpsertUserProfileInput = {
      personal: applyComputedFullName(
        stripUndefined(input.personal) as UpsertUserProfileInput['personal'],
      ),
      education: normalizeEntries(input.education) as UpsertUserProfileInput['education'],
      experience: normalizeEntries(input.experience) as UpsertUserProfileInput['experience'],
      skills: normalizeEntries(input.skills) as UpsertUserProfileInput['skills'],
      projects: normalizeEntries(input.projects) as UpsertUserProfileInput['projects'],
      customAnswers: normalizeEntries(
        input.customAnswers,
      ) as UpsertUserProfileInput['customAnswers'],
      fieldPolicyOverrides: validatePolicyOverrides(input.fieldPolicyOverrides),
    };

    const saved = await this.profileRepository.upsertByUserId(userId, normalized);
    this.logger.info(
      {
        userId,
        event: 'profile.replaced',
        educationCount: saved.education.length,
        experienceCount: saved.experience.length,
        skillsCount: saved.skills.length,
        projectsCount: saved.projects.length,
        customAnswersCount: saved.customAnswers.length,
      },
      'User profile replaced',
    );
    return saved;
  }

  async patchProfile(userId: string, input: PatchProfileRequest): Promise<UserProfile> {
    const existing = (await this.profileRepository.findByUserId(userId)) ?? emptyProfile(userId);
    const merged: UpsertUserProfileInput = {
      personal: applyComputedFullName(
        input.personal
          ? ({
              ...existing.personal,
              ...stripUndefined(input.personal),
            } as UpsertUserProfileInput['personal'])
          : existing.personal,
      ),
      education: input.education
        ? (normalizeEntries(input.education) as UpsertUserProfileInput['education'])
        : existing.education,
      experience: input.experience
        ? (normalizeEntries(input.experience) as UpsertUserProfileInput['experience'])
        : existing.experience,
      skills: input.skills
        ? (normalizeEntries(input.skills) as UpsertUserProfileInput['skills'])
        : existing.skills,
      projects: input.projects
        ? (normalizeEntries(input.projects) as UpsertUserProfileInput['projects'])
        : existing.projects,
      customAnswers: input.customAnswers
        ? (normalizeEntries(input.customAnswers) as UpsertUserProfileInput['customAnswers'])
        : existing.customAnswers,
      fieldPolicyOverrides: input.fieldPolicyOverrides
        ? {
            ...(existing.fieldPolicyOverrides ?? {}),
            ...validatePolicyOverrides(input.fieldPolicyOverrides),
          }
        : (existing.fieldPolicyOverrides ?? {}),
    };

    const saved = await this.profileRepository.upsertByUserId(userId, merged);
    this.logger.info(
      {
        userId,
        event: 'profile.patched',
        updatedSections: Object.keys(input).sort(),
      },
      'User profile updated',
    );
    return saved;
  }

  getFieldRegistry(): FieldRegistryResponse {
    return getFieldRegistryResponse();
  }

  async getFieldRegistryForUser(userId: string): Promise<FieldRegistryResponse> {
    const base = getFieldRegistryResponse();
    const profile = await this.profileRepository.findByUserId(userId);
    const overrides = profile?.fieldPolicyOverrides;
    if (!overrides || Object.keys(overrides).length === 0) {
      return base;
    }
    return {
      version: base.version,
      fields: base.fields.map((field) => {
        const override = overrides[field.key];
        return override ? { ...field, aiPolicy: { ...override } } : field;
      }),
    };
  }
}
