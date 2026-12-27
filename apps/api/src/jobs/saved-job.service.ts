import {
  AIProviderError,
  type InterviewPrepGenerator,
  type NonSensitiveProfileForStar,
  type OutreachGenerator,
  type SalaryPrepGenerator,
  type StarPrepGenerator,
} from '@applymate/ai-provider';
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
import type {
  GenerateInterviewPrepRequest,
  GenerateOutreachRequest,
  GenerateSalaryPrepRequest,
  GenerateStarPrepRequest,
  UpdateInterviewChecklistRequest,
  UpdateSavedJobRequest,
} from '@applymate/validation';
import { AppError } from '../http/errors.js';

export interface SavedJobServiceDeps {
  savedJobRepository: SavedJobRepository;
  resumeRepository?: ResumeRepository;
  profileRepository?: UserProfileRepository;
  outreachGenerator?: OutreachGenerator;
  interviewPrepGenerator?: InterviewPrepGenerator;
  starPrepGenerator?: StarPrepGenerator;
  salaryPrepGenerator?: SalaryPrepGenerator;
  logger: Logger;
}

/**
 * Phase 11 strict allowlist sanitizer.
 * Extracts ONLY non-sensitive `skills`, `experience`, and `projects` entries.
 * All personal/contact/demographic/compensation/auth/customAnswers fields are
 * strictly stripped in backend code regardless of Field Registry settings.
 */
export function extractNonSensitiveProfileForStarMapping(profile: UserProfile | null): {
  nonSensitiveProfile: NonSensitiveProfileForStar;
  usedProfileSections: string[];
} {
  if (!profile) {
    return {
      nonSensitiveProfile: { skills: [], experience: [], projects: [] },
      usedProfileSections: [],
    };
  }

  const skills = profile.skills
    .filter((s) => s.name.trim().length > 0)
    .map((s) => ({
      name: s.name.trim(),
      ...(s.proficiency ? { proficiency: s.proficiency } : {}),
      ...(s.yearsOfExperience !== undefined ? { yearsOfExperience: s.yearsOfExperience } : {}),
    }));

  const experience = profile.experience
    .filter((e) => e.company.trim().length > 0 || e.title.trim().length > 0)
    .map((e) => ({
      company: e.company.trim(),
      title: e.title.trim(),
      ...(e.startDate?.trim() ? { startDate: e.startDate.trim() } : {}),
      ...(e.endDate?.trim() ? { endDate: e.endDate.trim() } : {}),
      ...(e.description?.trim() ? { description: e.description.trim() } : {}),
      ...(e.highlights && e.highlights.length > 0
        ? { highlights: e.highlights.map((h) => h.trim()).filter(Boolean) }
        : {}),
    }));

  const projects = profile.projects
    .filter((p) => p.name.trim().length > 0)
    .map((p) => ({
      name: p.name.trim(),
      ...(p.role?.trim() ? { role: p.role.trim() } : {}),
      ...(p.technologies && p.technologies.length > 0
        ? { technologies: p.technologies.map((t) => t.trim()).filter(Boolean) }
        : {}),
      ...(p.description?.trim() ? { description: p.description.trim() } : {}),
    }));

  const usedProfileSections: string[] = [];
  if (skills.length > 0) usedProfileSections.push('skills');
  if (experience.length > 0) usedProfileSections.push('experience');
  if (projects.length > 0) usedProfileSections.push('projects');

  return {
    nonSensitiveProfile: { skills, experience, projects },
    usedProfileSections,
  };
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
  private readonly interviewPrepGenerator: InterviewPrepGenerator | undefined;
  private readonly starPrepGenerator: StarPrepGenerator | undefined;
  private readonly salaryPrepGenerator: SalaryPrepGenerator | undefined;
  private readonly logger: Logger;

  constructor(deps: SavedJobServiceDeps) {
    this.savedJobRepository = deps.savedJobRepository;
    this.resumeRepository = deps.resumeRepository;
    this.profileRepository = deps.profileRepository;
    this.outreachGenerator = deps.outreachGenerator;
    this.interviewPrepGenerator = deps.interviewPrepGenerator;
    this.starPrepGenerator = deps.starPrepGenerator;
    this.salaryPrepGenerator = deps.salaryPrepGenerator;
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

  /**
   * Phase 10: Generates a web-grounded Interview Brief & Prep Pack when status === 'INTERVIEWING'.
   * Privacy invariant: NEVER reads or forwards user profile values to AI.
   */
  async generateInterviewPrep(
    userId: string,
    jobId: string,
    input: GenerateInterviewPrepRequest,
  ): Promise<SavedJobSummary> {
    if (!this.interviewPrepGenerator) {
      throw new AppError(
        503,
        'INTERNAL_ERROR',
        'AI interview prep is not configured. Set GEMINI_API_KEY in the API environment.',
      );
    }

    const existing = await this.savedJobRepository.findByIdForUser(jobId, userId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }

    if (existing.status !== 'INTERVIEWING') {
      throw new AppError(
        409,
        'CONFLICT',
        'Interview Prep can only be generated when job status is set to Interviewing.',
      );
    }

    let hostFallback = 'Company';
    try {
      hostFallback = new URL(existing.applicationUrl).hostname.replace(/^www\./, '');
    } catch {
      // Keep default fallback
    }

    const companyName =
      input.companyName?.trim() || existing.jobAnalysis?.companyName || hostFallback;
    const roleTitle = input.roleTitle?.trim() || existing.jobAnalysis?.roleTitle || 'Target Role';

    const hasExplicitJd = input.jobDescription !== undefined;
    const nextJobDescription = hasExplicitJd
      ? input.jobDescription && input.jobDescription.length > 0
        ? input.jobDescription
        : null
      : (existing.jobDescription ?? null);

    let interviewPrep;
    try {
      interviewPrep = await this.interviewPrepGenerator.generateInterviewPrep({
        companyName,
        roleTitle,
        applicationUrl: existing.applicationUrl,
        ...(existing.jobAnalysis ? { jobAnalysis: existing.jobAnalysis } : {}),
        ...(nextJobDescription ? { jobDescription: nextJobDescription } : {}),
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
      throw new AppError(502, 'INTERNAL_ERROR', 'Unable to generate interview prep right now.');
    }

    const updated = await this.savedJobRepository.updateForUser(jobId, userId, {
      ...(hasExplicitJd ? { jobDescription: nextJobDescription } : {}),
      interviewPrep,
    });

    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }

    this.logger.info(
      {
        userId,
        jobId,
        provider: interviewPrep.provider,
        model: interviewPrep.model,
        groundedWithSearch: interviewPrep.groundedWithSearch,
        companySourcesFound: interviewPrep.companySourcesFound,
        checklistCount: interviewPrep.checklist.length,
        event: 'saved_job.interview_prep_generated',
      },
      'Generated interview prep pack for saved job',
    );
    return updated;
  }

  async updateInterviewChecklist(
    userId: string,
    jobId: string,
    input: UpdateInterviewChecklistRequest,
  ): Promise<SavedJobSummary> {
    const existing = await this.savedJobRepository.findByIdForUser(jobId, userId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }
    if (!existing.interviewPrep) {
      throw new AppError(404, 'NOT_FOUND', 'No interview prep pack found for this job.');
    }

    const updatesById = new Map(input.items.map((item) => [item.id, item.completed]));
    const nextChecklist = existing.interviewPrep.checklist.map((item) =>
      updatesById.has(item.id) ? { ...item, completed: Boolean(updatesById.get(item.id)) } : item,
    );

    const updated = await this.savedJobRepository.updateForUser(jobId, userId, {
      interviewPrep: {
        ...existing.interviewPrep,
        checklist: nextChecklist,
      },
    });
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }

    this.logger.info(
      {
        userId,
        jobId,
        completedCount: nextChecklist.filter((c) => c.completed).length,
        totalCount: nextChecklist.length,
        event: 'saved_job.interview_checklist_updated',
      },
      'Updated interview prep checklist',
    );
    return updated;
  }

  /**
   * Phase 11: Compares strictly non-sensitive skills, experience, and projects against the JD.
   * Requires explicit user opt-in (`confirmOptIn === true`) and `status === 'INTERVIEWING'`.
   */
  async generateStarPrep(
    userId: string,
    jobId: string,
    input: GenerateStarPrepRequest,
  ): Promise<SavedJobSummary> {
    if (!this.starPrepGenerator) {
      throw new AppError(
        503,
        'INTERNAL_ERROR',
        'AI STAR story mapping is not configured. Set GEMINI_API_KEY in the API environment.',
      );
    }

    if (input.confirmOptIn !== true) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Explicit opt-in confirmation is required before sharing non-sensitive profile data with AI.',
      );
    }

    const existing = await this.savedJobRepository.findByIdForUser(jobId, userId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }

    if (existing.status !== 'INTERVIEWING') {
      throw new AppError(
        409,
        'CONFLICT',
        'STAR Story & Gap Mapping can only be generated when job status is set to Interviewing.',
      );
    }

    const profile = this.profileRepository
      ? await this.profileRepository.findByUserId(userId)
      : null;
    const { nonSensitiveProfile, usedProfileSections } =
      extractNonSensitiveProfileForStarMapping(profile);

    if (usedProfileSections.length === 0) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Add at least one skill, experience entry, or project in your profile before running STAR & Gap Mapping.',
      );
    }

    let hostFallback = 'Company';
    try {
      hostFallback = new URL(existing.applicationUrl).hostname.replace(/^www\./, '');
    } catch {
      // Keep default fallback
    }

    const companyName =
      input.companyName?.trim() || existing.jobAnalysis?.companyName || hostFallback;
    const roleTitle = input.roleTitle?.trim() || existing.jobAnalysis?.roleTitle || 'Target Role';

    const hasExplicitJd = input.jobDescription !== undefined;
    const nextJobDescription = hasExplicitJd
      ? input.jobDescription && input.jobDescription.length > 0
        ? input.jobDescription
        : null
      : (existing.jobDescription ?? null);

    let starPrep;
    try {
      starPrep = await this.starPrepGenerator.generateStarPrep({
        companyName,
        roleTitle,
        applicationUrl: existing.applicationUrl,
        ...(existing.jobAnalysis ? { jobAnalysis: existing.jobAnalysis } : {}),
        ...(nextJobDescription ? { jobDescription: nextJobDescription } : {}),
        nonSensitiveProfile,
        usedProfileSections,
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
      throw new AppError(502, 'INTERNAL_ERROR', 'Unable to generate STAR stories right now.');
    }

    const updated = await this.savedJobRepository.updateForUser(jobId, userId, {
      ...(hasExplicitJd ? { jobDescription: nextJobDescription } : {}),
      starPrep,
    });
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }

    this.logger.info(
      {
        userId,
        jobId,
        provider: starPrep.provider,
        model: starPrep.model,
        usedProfileSectionCount: usedProfileSections.length,
        storyCount: starPrep.starStories.length,
        event: 'saved_job.star_prep_generated',
      },
      'Generated STAR story & gap mapping for saved job',
    );
    return updated;
  }

  /**
   * Phase 12: Generates a public web-grounded Salary & Offer Prep Card.
   * Privacy invariant: NEVER reads profileRepository or forwards personal salary fields.
   */
  async generateSalaryPrep(
    userId: string,
    jobId: string,
    input: GenerateSalaryPrepRequest,
  ): Promise<SavedJobSummary> {
    if (!this.salaryPrepGenerator) {
      throw new AppError(
        503,
        'INTERNAL_ERROR',
        'AI salary prep is not configured. Set GEMINI_API_KEY in the API environment.',
      );
    }

    const existing = await this.savedJobRepository.findByIdForUser(jobId, userId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }

    if (existing.status !== 'INTERVIEWING') {
      throw new AppError(
        409,
        'CONFLICT',
        'Salary & Offer Prep can only be generated when job status is set to Interviewing.',
      );
    }

    let hostFallback = 'Company';
    try {
      hostFallback = new URL(existing.applicationUrl).hostname.replace(/^www\./, '');
    } catch {
      // Keep default fallback
    }

    const companyName =
      input.companyName?.trim() || existing.jobAnalysis?.companyName || hostFallback;
    const roleTitle = input.roleTitle?.trim() || existing.jobAnalysis?.roleTitle || 'Target Role';
    const locationHint = input.locationHint?.trim();

    let salaryPrep;
    try {
      salaryPrep = await this.salaryPrepGenerator.generateSalaryPrep({
        companyName,
        roleTitle,
        ...(locationHint ? { locationHint } : {}),
        applicationUrl: existing.applicationUrl,
        ...(existing.jobAnalysis ? { jobAnalysis: existing.jobAnalysis } : {}),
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
      throw new AppError(502, 'INTERNAL_ERROR', 'Unable to generate salary prep right now.');
    }

    const updated = await this.savedJobRepository.updateForUser(jobId, userId, { salaryPrep });
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Saved job not found.');
    }

    this.logger.info(
      {
        userId,
        jobId,
        provider: salaryPrep.provider,
        model: salaryPrep.model,
        groundedWithSearch: salaryPrep.groundedWithSearch,
        companySourcesFound: salaryPrep.companySourcesFound,
        event: 'saved_job.salary_prep_generated',
      },
      'Generated salary & offer prep card for saved job',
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
