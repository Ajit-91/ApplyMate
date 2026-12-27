import { resolveAllowedProfileValue } from '@applymate/automation-engine';
import type {
  ResumeRepository,
  SavedJobRepository,
  UserProfileRepository,
} from '@applymate/database';
import { getFieldPolicy } from '@applymate/field-registry';
import type { Logger } from '@applymate/logger';
import type {
  ExtensionFieldFillItem,
  ExtensionMapRequest,
  ExtensionMapResponse,
  ExtensionMarkAppliedRequest,
  FormSnapshot,
  MappingResult,
  ProfileFieldAiPolicy,
  ResumeDownloadResponse,
  SavedJobSummary,
  UserProfile,
} from '@applymate/shared-types';
import { AppError } from '../http/errors.js';
import type { ResumeService } from '../resumes/resume.service.js';

export interface ExtensionMappingProvider {
  mapFormSnapshot(
    snapshot: FormSnapshot,
    options?: {
      fallbackToUnresolved?: boolean;
      fieldPolicyOverrides?: Readonly<Record<string, ProfileFieldAiPolicy>>;
    },
  ): Promise<MappingResult>;
}

export interface ExtensionServiceDeps {
  profileRepository: UserProfileRepository;
  resumeRepository?: ResumeRepository;
  resumeService?: ResumeService;
  savedJobRepository: SavedJobRepository;
  mappingProvider?: ExtensionMappingProvider;
  logger: Logger;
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
    createdAt: now,
    updatedAt: now,
  };
}

const CONSENT_PATTERN =
  /\b(consent|declaration|terms\s+and\s+conditions|privacy\s+policy|agree)\b/i;

/**
 * Server-side fallback mapping for sensitive/scalar fields that AI intentionally leaves unresolved.
 * Sensitive keys are NEVER sent to Gemini; they are resolved strictly on the server and remain
 * unchecked by default in the extension preview until explicitly approved by the user.
 */
function matchFallbackKeyByLabel(label: string): string | null {
  const normalized = label.trim();
  if (!normalized) return null;
  if (CONSENT_PATTERN.test(normalized)) return null;
  if (/\bgender\b|\bsex\b/i.test(normalized)) return 'personal.gender';
  if (/\bdate\s*of\s*birth\b|\bdob\b|\bbirth\s*date\b/i.test(normalized)) {
    return 'personal.dateOfBirth';
  }
  if (
    /\bcurrency\b/i.test(normalized) &&
    /\bsalary|ctc|compensation|expected|current\b/i.test(normalized)
  ) {
    return 'personal.salaryCurrency';
  }
  if (/\bcurrent\s*(salary|ctc|compensation)\b/i.test(normalized)) {
    return 'personal.currentSalary';
  }
  if (/\bexpected\s*(salary|ctc|compensation)\b/i.test(normalized)) {
    return 'personal.salaryExpectation';
  }
  if (/\b(work\s*)?experience.*months?\b|\bmonths?\s*of\s*experience\b/i.test(normalized)) {
    return 'personal.totalExperienceMonths';
  }
  if (/\b(total\s*)?(work\s*)?experience\b/i.test(normalized) && !/\bmonths?\b/i.test(normalized)) {
    return 'personal.totalExperienceYears';
  }
  if (/\blocation\s*preference\b|\bpreferred\s*location/i.test(normalized)) {
    return 'personal.preferredLocations';
  }
  if (/\b(country|dial|calling|isd|phone)\s*code\b/i.test(normalized)) {
    return 'personal.phoneCountryCode';
  }
  if (/\bcurrent\s*location\b/i.test(normalized)) return 'personal.city';
  if (/\bavailable\s*to\s*join\b|\bnotice\s*period\b/i.test(normalized)) {
    return 'personal.noticePeriod';
  }
  if (/\bwork\s*auth|\bauthorized\s*to\s*work|\blegally\s*authorized\b/i.test(normalized)) {
    return 'personal.workAuthorization';
  }
  if (/\bsponsorship\b|\brequire\s*.*visa\b|\bvisa\s*sponsorship\b/i.test(normalized)) {
    return 'personal.requiresSponsorship';
  }
  if (/\bskills?\b/i.test(normalized)) return 'skills';
  return null;
}

export class ExtensionService {
  private readonly profileRepository: UserProfileRepository;
  private readonly resumeRepository: ResumeRepository | undefined;
  private readonly resumeService: ResumeService | undefined;
  private readonly savedJobRepository: SavedJobRepository;
  private readonly mappingProvider: ExtensionMappingProvider | undefined;
  private readonly logger: Logger;

  constructor(deps: ExtensionServiceDeps) {
    this.profileRepository = deps.profileRepository;
    this.resumeRepository = deps.resumeRepository;
    this.resumeService = deps.resumeService;
    this.savedJobRepository = deps.savedJobRepository;
    this.mappingProvider = deps.mappingProvider;
    this.logger = deps.logger;
  }

  async mapAndResolve(userId: string, input: ExtensionMapRequest): Promise<ExtensionMapResponse> {
    const profile = (await this.profileRepository.findByUserId(userId)) ?? emptyProfile(userId);
    const startMs = Date.now();

    let mappingResult: MappingResult;
    if (this.mappingProvider && input.snapshot.fields.length > 0) {
      mappingResult = await this.mappingProvider.mapFormSnapshot(input.snapshot, {
        fallbackToUnresolved: true,
        ...(profile.fieldPolicyOverrides
          ? { fieldPolicyOverrides: profile.fieldPolicyOverrides }
          : {}),
      });
    } else {
      mappingResult = {
        suggestions: input.snapshot.fields.map((f) => ({
          fieldId: f.fieldId,
          profileKey: null,
          mappingKind: 'UNRESOLVED' as const,
          confidence: 0,
          requiresReview: true,
          reviewReason: this.mappingProvider ? 'NO_FIELDS' : 'AI_NOT_CONFIGURED',
        })),
        rejectedCount: 0,
        telemetry: {
          provider: 'none',
          model: 'none',
          latencyMs: Date.now() - startMs,
        },
      };
    }

    const suggestionById = new Map(mappingResult.suggestions.map((s) => [s.fieldId, s]));
    const fields: ExtensionFieldFillItem[] = input.snapshot.fields.map((field) => {
      if (field.type === 'password') {
        return {
          fieldId: field.fieldId,
          label: field.label,
          fieldType: field.type,
          required: field.required,
          locatorHint: field.locatorHint,
          profileKey: null,
          mappingKind: 'UNRESOLVED',
          confidence: 0,
          resolvedValue: null,
          requiresApproval: true,
          checkedByDefault: false,
          reason: 'PASSWORD_FIELD_NEVER_AUTOFILLED',
        };
      }

      if (field.type === 'file') {
        return {
          fieldId: field.fieldId,
          label: field.label,
          fieldType: field.type,
          required: field.required,
          locatorHint: field.locatorHint,
          profileKey: 'resume.selected',
          mappingKind: 'DIRECT',
          confidence: 1,
          resolvedValue: null,
          requiresApproval: false,
          checkedByDefault: true,
        };
      }

      const suggestion = suggestionById.get(field.fieldId);
      const isConsentField = CONSENT_PATTERN.test(field.label);
      let mappedKey: string | null =
        suggestion && suggestion.profileKey && suggestion.mappingKind !== 'UNRESOLVED'
          ? suggestion.profileKey
          : null;
      let mappingKind = suggestion?.mappingKind ?? 'UNRESOLVED';

      // Upgrade unresolved/sensitive labels using server-side deterministic rules (never sends
      // sensitive keys or values to AI). Also refine experience.months & location preference.
      if (!isConsentField) {
        const fallbackKey = matchFallbackKeyByLabel(field.label);
        if (
          !mappedKey ||
          (mappedKey === 'experience' && fallbackKey === 'personal.totalExperienceMonths') ||
          (mappedKey === 'personal.city' && fallbackKey === 'personal.preferredLocations')
        ) {
          if (fallbackKey) {
            mappedKey = fallbackKey;
            mappingKind = 'DIRECT';
          }
        }
      }

      if (isConsentField) {
        return {
          fieldId: field.fieldId,
          label: field.label,
          fieldType: field.type,
          required: field.required,
          locatorHint: field.locatorHint,
          profileKey: null,
          mappingKind: 'UNRESOLVED',
          confidence: 0,
          resolvedValue: null,
          requiresApproval: true,
          checkedByDefault: false,
          reason: 'CONSENT_REQUIRES_MANUAL_REVIEW',
        };
      }

      if (!mappedKey) {
        return {
          fieldId: field.fieldId,
          label: field.label,
          fieldType: field.type,
          required: field.required,
          locatorHint: field.locatorHint,
          profileKey: null,
          mappingKind: 'UNRESOLVED',
          confidence: suggestion?.confidence ?? 0,
          resolvedValue: null,
          requiresApproval: true,
          checkedByDefault: false,
          reason: suggestion?.reviewReason ?? 'NO_SAFE_MAPPING',
        };
      }

      const policy = getFieldPolicy(mappedKey);
      const userOverride = profile.fieldPolicyOverrides?.[mappedKey];
      const effectiveRequiresApproval = userOverride
        ? userOverride.requiresUserApproval
        : policy.aiPolicy.requiresUserApproval;
      const requiresApproval = effectiveRequiresApproval || Boolean(suggestion?.requiresReview);
      const resolved = resolveAllowedProfileValue(profile, mappedKey, {
        allowApprovalRequired: true,
      });

      if (!resolved.resolved || resolved.value === undefined) {
        return {
          fieldId: field.fieldId,
          label: field.label,
          fieldType: field.type,
          required: field.required,
          locatorHint: field.locatorHint,
          profileKey: mappedKey,
          mappingKind,
          confidence: suggestion?.confidence ?? 0.9,
          resolvedValue: null,
          requiresApproval,
          checkedByDefault: false,
          reason: resolved.reason ?? 'PROFILE_VALUE_MISSING',
        };
      }

      return {
        fieldId: field.fieldId,
        label: field.label,
        fieldType: field.type,
        required: field.required,
        locatorHint: field.locatorHint,
        profileKey: mappedKey,
        mappingKind,
        confidence: suggestion?.confidence ?? 0.9,
        resolvedValue: resolved.value,
        requiresApproval,
        // Sensitive / approval-required values stay unchecked until user explicitly ticks them.
        checkedByDefault: !requiresApproval,
        ...(requiresApproval ? { reason: 'APPROVAL_REQUIRED' } : {}),
      };
    });

    let resume: ResumeDownloadResponse | null = null;
    if (this.resumeService && this.resumeRepository) {
      let targetResumeId = input.resumeId;
      if (!targetResumeId) {
        const list = await this.resumeRepository.listActiveByUser(userId);
        const preferred =
          list.find((r) => r.isDefault && r.status === 'READY') ??
          list.find((r) => r.status === 'READY');
        targetResumeId = preferred?.id;
      }
      if (targetResumeId) {
        try {
          resume = await this.resumeService.getDownloadUrl(userId, targetResumeId);
        } catch {
          resume = null;
        }
      }
    }

    this.logger.info(
      {
        userId,
        event: 'extension.form_mapped',
        fieldCount: fields.length,
        resolvedCount: fields.filter((f) => f.resolvedValue !== null).length,
        rejectedCount: mappingResult.rejectedCount,
        latencyMs: mappingResult.telemetry.latencyMs,
      },
      'Mapped and resolved form for Chrome extension',
    );

    return {
      pageUrl: input.pageUrl,
      stepTitle: input.snapshot.stepTitle,
      fields,
      experience: profile.experience.slice(0, 5),
      education: profile.education.slice(0, 5),
      resume,
      aiProvider: mappingResult.telemetry.provider,
      aiModel: mappingResult.telemetry.model,
      latencyMs: mappingResult.telemetry.latencyMs,
      rejectedCount: mappingResult.rejectedCount,
    };
  }

  async markApplied(
    userId: string,
    input: ExtensionMarkAppliedRequest,
  ): Promise<{ job: SavedJobSummary }> {
    if (input.resumeId && this.resumeRepository) {
      const resume = await this.resumeRepository.findByIdForUser(input.resumeId, userId);
      if (!resume || resume.status !== 'READY') {
        throw new AppError(404, 'NOT_FOUND', 'Selected resume not found.');
      }
    }

    const existing = await this.savedJobRepository.findByUrlForUser(userId, input.applicationUrl);
    if (existing) {
      const updated = await this.savedJobRepository.updateForUser(existing.jobId, userId, {
        status: 'APPLIED',
        appliedAt: existing.appliedAt ? new Date(existing.appliedAt) : new Date(),
        ...(input.resumeId ? { selectedResumeId: input.resumeId } : {}),
        ...(input.notes !== undefined
          ? {
              notes: existing.notes
                ? `${existing.notes}\n${input.notes}`.slice(0, 1000)
                : input.notes,
            }
          : {}),
      });
      if (updated) {
        this.logger.info(
          { userId, jobId: updated.jobId, event: 'extension.marked_applied_existing' },
          'Updated existing saved job to APPLIED from Chrome extension',
        );
        return { job: updated };
      }
    }

    const job = await this.savedJobRepository.create({
      userId,
      applicationUrl: input.applicationUrl,
      source: 'extension',
      status: 'APPLIED',
      selectedResumeId: input.resumeId ?? null,
      notes: input.notes ?? null,
      appliedAt: new Date(),
    });
    this.logger.info(
      { userId, jobId: job.jobId, event: 'extension.marked_applied' },
      'Recorded user-submitted application in saved_jobs from Chrome extension',
    );
    return { job };
  }
}
