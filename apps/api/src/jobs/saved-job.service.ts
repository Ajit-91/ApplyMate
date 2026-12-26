import { AIProviderError, type OutreachGenerator } from '@applymate/ai-provider';
import type {
  ResumeRepository,
  SavedJobRepository,
  UserProfileRepository,
} from '@applymate/database';
import { FIELD_REGISTRY } from '@applymate/field-registry';
import type { Logger } from '@applymate/logger';
import type {
  SavedJobOutreach,
  SavedJobStatus,
  SavedJobSummary,
  UserProfile,
} from '@applymate/shared-types';
import type { GenerateOutreachRequest, UpdateSavedJobRequest } from '@applymate/validation';
import { AppError } from '../http/errors.js';

export interface SavedJobServiceDeps {
  savedJobRepository: SavedJobRepository;
  resumeRepository?: ResumeRepository;
  profileRepository?: UserProfileRepository;
  outreachGenerator?: OutreachGenerator;
  logger: Logger;
}

/**
 * Extracts ONLY profile fields where the user has strictly opted in
 * (`canUseForAnswerGeneration === true` after merging user overrides onto
 * FIELD_REGISTRY defaults, which are all `false`).
 */
export function extractAllowedProfileForGeneration(profile: UserProfile | null): {
  allowedProfileDetails: Record<string, unknown>;
  usedProfileKeys: string[];
} {
  if (!profile) {
    return { allowedProfileDetails: {}, usedProfileKeys: [] };
  }

  const allowedProfileDetails: Record<string, unknown> = {};
  const personalOut: Record<string, unknown> = {};
  const usedProfileKeys: string[] = [];

  for (const def of FIELD_REGISTRY) {
    const effectivePolicy = profile.fieldPolicyOverrides?.[def.key] ?? def.aiPolicy;
    if (!effectivePolicy.canUseForAnswerGeneration) {
      continue;
    }

    if (def.key.startsWith('personal.')) {
      const prop = def.key.slice('personal.'.length) as keyof UserProfile['personal'];
      const val = profile.personal[prop];
      if (typeof val === 'boolean') {
        personalOut[prop] = val;
        usedProfileKeys.push(def.key);
      } else if (typeof val === 'string' && val.trim().length > 0) {
        personalOut[prop] = val.trim();
        usedProfileKeys.push(def.key);
      }
      continue;
    }

    if (def.key === 'education' && profile.education.length > 0) {
      allowedProfileDetails.education = profile.education.map(({ id: _id, ...rest }) => rest);
      usedProfileKeys.push(def.key);
      continue;
    }

    if (def.key === 'experience' && profile.experience.length > 0) {
      allowedProfileDetails.experience = profile.experience.map(({ id: _id, ...rest }) => rest);
      usedProfileKeys.push(def.key);
      continue;
    }

    if (def.key === 'skills' && profile.skills.length > 0) {
      allowedProfileDetails.skills = profile.skills.map(({ id: _id, ...rest }) => rest);
      usedProfileKeys.push(def.key);
      continue;
    }

    if (def.key === 'projects' && profile.projects.length > 0) {
      allowedProfileDetails.projects = profile.projects.map(({ id: _id, ...rest }) => rest);
      usedProfileKeys.push(def.key);
      continue;
    }

    if (def.key === 'customAnswers') {
      const answers = profile.customAnswers
        .filter((item) => item.answer.trim().length > 0)
        .map(({ key, question, answer }) => ({ key, question, answer }));
      if (answers.length > 0) {
        allowedProfileDetails.customAnswers = answers;
        usedProfileKeys.push(def.key);
      }
    }
  }

  if (Object.keys(personalOut).length > 0) {
    allowedProfileDetails.personal = personalOut;
  }

  return { allowedProfileDetails, usedProfileKeys };
}

export class SavedJobService {
  private readonly savedJobRepository: SavedJobRepository;
  private readonly resumeRepository: ResumeRepository | undefined;
  private readonly profileRepository: UserProfileRepository | undefined;
  private readonly outreachGenerator: OutreachGenerator | undefined;
  private readonly logger: Logger;

  constructor(deps: SavedJobServiceDeps) {
    this.savedJobRepository = deps.savedJobRepository;
    this.resumeRepository = deps.resumeRepository;
    this.profileRepository = deps.profileRepository;
    this.outreachGenerator = deps.outreachGenerator;
    this.logger = deps.logger;
  }

  async listJobs(userId: string, status?: SavedJobStatus): Promise<SavedJobSummary[]> {
    return this.savedJobRepository.listByUser(userId, status ? { status } : undefined);
  }

  async getJob(userId: string, jobId: string): Promise<SavedJobSummary> {
    const job = await this.savedJobRepository.findByIdForUser(jobId, userId);
    if (!job) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }
    return job;
  }

  async updateJob(
    userId: string,
    jobId: string,
    input: UpdateSavedJobRequest,
  ): Promise<SavedJobSummary> {
    const existing = await this.savedJobRepository.findByIdForUser(jobId, userId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }

    if (input.selectedResumeId && this.resumeRepository) {
      const resume = await this.resumeRepository.findByIdForUser(input.selectedResumeId, userId);
      if (!resume || resume.status !== 'READY') {
        throw new AppError(404, 'NOT_FOUND', 'Selected resume not found.');
      }
    }

    const appliedAt =
      input.status === 'APPLIED' && !existing.appliedAt
        ? new Date()
        : input.status === 'SAVED'
          ? null
          : undefined;

    const updated = await this.savedJobRepository.updateForUser(jobId, userId, {
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(input.jobDescription !== undefined ? { jobDescription: input.jobDescription } : {}),
      ...(input.selectedResumeId !== undefined ? { selectedResumeId: input.selectedResumeId } : {}),
      ...(appliedAt !== undefined ? { appliedAt } : {}),
    });

    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }

    this.logger.info(
      { userId, jobId, status: updated.status, event: 'saved_job.updated' },
      'Updated saved job',
    );
    return updated;
  }

  async generateOutreach(
    userId: string,
    jobId: string,
    input: GenerateOutreachRequest,
  ): Promise<SavedJobSummary> {
    if (!this.outreachGenerator) {
      throw new AppError(
        503,
        'INTERNAL_ERROR',
        'AI outreach generation is not configured. Set GEMINI_API_KEY in the API environment.',
      );
    }

    const existing = await this.savedJobRepository.findByIdForUser(jobId, userId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }

    const profile = this.profileRepository
      ? await this.profileRepository.findByUserId(userId)
      : null;
    const { allowedProfileDetails, usedProfileKeys } = extractAllowedProfileForGeneration(profile);

    const hasExplicitJd = input.jobDescription !== undefined;
    const nextJobDescription = hasExplicitJd
      ? input.jobDescription && input.jobDescription.length > 0
        ? input.jobDescription
        : null
      : (existing.jobDescription ?? null);

    let generated;
    try {
      generated = await this.outreachGenerator.generateOutreach({
        target: input.target,
        applicationUrl: existing.applicationUrl,
        ...(existing.jobAnalysis ? { jobAnalysis: existing.jobAnalysis } : {}),
        ...(nextJobDescription ? { jobDescription: nextJobDescription } : {}),
        allowedProfileDetails,
      });
    } catch (error) {
      if (error instanceof AIProviderError) {
        const statusCode =
          error.category === 'RATE_LIMITED' || error.category === 'QUOTA_EXHAUSTED' ? 429 : 502;
        throw new AppError(
          statusCode,
          statusCode === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR',
          error.message,
        );
      }
      throw new AppError(502, 'INTERNAL_ERROR', 'Unable to generate outreach right now.');
    }

    const previous = existing.outreach;
    const mergedOutreach: SavedJobOutreach = {
      linkedinConnectionNote:
        generated.linkedinConnectionNote ?? previous?.linkedinConnectionNote ?? '',
      linkedinDm: generated.linkedinDm ?? previous?.linkedinDm ?? '',
      emailSubject: generated.emailSubject ?? previous?.emailSubject ?? '',
      emailBody: generated.emailBody ?? previous?.emailBody ?? '',
      usedProfileKeys,
      provider: generated.provider,
      model: generated.model,
      generatedAt: new Date().toISOString(),
    };

    const updated = await this.savedJobRepository.updateForUser(jobId, userId, {
      ...(hasExplicitJd ? { jobDescription: nextJobDescription } : {}),
      outreach: mergedOutreach,
    });

    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }

    this.logger.info(
      {
        userId,
        jobId,
        target: input.target,
        provider: generated.provider,
        model: generated.model,
        usedProfileKeyCount: usedProfileKeys.length,
        event: 'saved_job.outreach_generated',
      },
      'Generated recruiter outreach for saved job',
    );
    return updated;
  }

  async deleteJob(userId: string, jobId: string): Promise<{ deleted: true; jobId: string }> {
    const deleted = await this.savedJobRepository.deleteForUser(jobId, userId);
    if (!deleted) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }
    this.logger.info({ userId, jobId, event: 'saved_job.deleted' }, 'Deleted saved job');
    return { deleted: true, jobId };
  }
}
