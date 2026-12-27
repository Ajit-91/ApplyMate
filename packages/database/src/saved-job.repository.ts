import type {
  JobAnalysis,
  SavedJobOutreach,
  SavedJobSource,
  SavedJobStatus,
  SavedJobSummary,
} from '@applymate/shared-types';
import { Types } from 'mongoose';
import {
  toJobAnalysis,
  toJobAnalysisSubdocument,
  type JobAnalysisSubdocument,
} from './models/job-analysis.model.js';
import { SavedJobModel, type SavedJobOutreachSubdocument } from './models/saved-job.model.js';

export interface CreateSavedJobInput {
  userId: string;
  applicationUrl: string;
  source: SavedJobSource;
  status?: SavedJobStatus;
  selectedResumeId?: string | null;
  notes?: string | null;
  jobDescription?: string | null;
  jobAnalysis?: JobAnalysis;
  appliedAt?: Date | null;
}

export interface UpdateSavedJobInput {
  status?: SavedJobStatus;
  notes?: string | null;
  jobDescription?: string | null;
  selectedResumeId?: string | null;
  outreach?: SavedJobOutreach | null;
  appliedAt?: Date | null;
}

export interface SavedJobRepository {
  create(input: CreateSavedJobInput): Promise<SavedJobSummary>;
  findByIdForUser(jobId: string, userId: string): Promise<SavedJobSummary | null>;
  findByUrlForUser(userId: string, applicationUrl: string): Promise<SavedJobSummary | null>;
  listByUser(
    userId: string,
    options?: { status?: SavedJobStatus; limit?: number },
  ): Promise<SavedJobSummary[]>;
  updateForUser(
    jobId: string,
    userId: string,
    input: UpdateSavedJobInput,
  ): Promise<SavedJobSummary | null>;
  deleteForUser(jobId: string, userId: string): Promise<boolean>;
}

function toOutreach(sub: SavedJobOutreachSubdocument): SavedJobOutreach {
  return {
    linkedinConnectionNote: sub.linkedinConnectionNote,
    linkedinDm: sub.linkedinDm,
    emailSubject: sub.emailSubject,
    emailBody: sub.emailBody,
    usedProfileKeys: [...(sub.usedProfileKeys ?? [])],
    provider: sub.provider,
    model: sub.model,
    generatedAt:
      sub.generatedAt instanceof Date ? sub.generatedAt.toISOString() : String(sub.generatedAt),
  };
}

function toSavedJobSummary(doc: {
  _id: Types.ObjectId;
  applicationUrl: string;
  source: SavedJobSource;
  status: SavedJobStatus;
  selectedResumeId: Types.ObjectId | null;
  notes: string | null;
  jobDescription?: string | null;
  jobAnalysis?: JobAnalysisSubdocument | null;
  outreach?: SavedJobOutreachSubdocument | null;
  appliedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): SavedJobSummary {
  return {
    jobId: doc._id.toHexString(),
    applicationUrl: doc.applicationUrl,
    source: doc.source,
    status: doc.status,
    selectedResumeId: doc.selectedResumeId ? doc.selectedResumeId.toHexString() : null,
    notes: doc.notes ?? null,
    ...(doc.jobDescription !== undefined ? { jobDescription: doc.jobDescription } : {}),
    ...(doc.jobAnalysis ? { jobAnalysis: toJobAnalysis(doc.jobAnalysis) } : {}),
    ...(doc.outreach ? { outreach: toOutreach(doc.outreach) } : {}),
    appliedAt: doc.appliedAt ? doc.appliedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export class MongooseSavedJobRepository implements SavedJobRepository {
  async create(input: CreateSavedJobInput): Promise<SavedJobSummary> {
    const created = await SavedJobModel.create({
      userId: new Types.ObjectId(input.userId),
      applicationUrl: input.applicationUrl,
      source: input.source,
      status: input.status ?? 'SAVED',
      selectedResumeId: input.selectedResumeId ? new Types.ObjectId(input.selectedResumeId) : null,
      notes: input.notes ?? null,
      jobDescription: input.jobDescription ?? null,
      jobAnalysis: input.jobAnalysis ? toJobAnalysisSubdocument(input.jobAnalysis) : null,
      outreach: null,
      appliedAt: input.appliedAt ?? null,
    });
    return toSavedJobSummary(created);
  }

  async findByIdForUser(jobId: string, userId: string): Promise<SavedJobSummary | null> {
    if (!Types.ObjectId.isValid(jobId) || !Types.ObjectId.isValid(userId)) {
      return null;
    }
    const doc = await SavedJobModel.findOne({
      _id: new Types.ObjectId(jobId),
      userId: new Types.ObjectId(userId),
    })
      .lean()
      .exec();
    return doc ? toSavedJobSummary(doc) : null;
  }

  async findByUrlForUser(userId: string, applicationUrl: string): Promise<SavedJobSummary | null> {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }
    const doc = await SavedJobModel.findOne({
      userId: new Types.ObjectId(userId),
      applicationUrl,
    })
      .sort({ updatedAt: -1 })
      .lean()
      .exec();
    return doc ? toSavedJobSummary(doc) : null;
  }

  async listByUser(
    userId: string,
    options?: { status?: SavedJobStatus; limit?: number },
  ): Promise<SavedJobSummary[]> {
    if (!Types.ObjectId.isValid(userId)) {
      return [];
    }
    const filter: Record<string, unknown> = { userId: new Types.ObjectId(userId) };
    if (options?.status) {
      filter.status = options.status;
    }
    const docs = await SavedJobModel.find(filter)
      .sort({ createdAt: -1 })
      .limit(options?.limit ?? 100)
      .lean()
      .exec();
    return docs.map(toSavedJobSummary);
  }

  async updateForUser(
    jobId: string,
    userId: string,
    input: UpdateSavedJobInput,
  ): Promise<SavedJobSummary | null> {
    if (!Types.ObjectId.isValid(jobId) || !Types.ObjectId.isValid(userId)) {
      return null;
    }
    const update: Record<string, unknown> = {};
    if (input.status !== undefined) update.status = input.status;
    if (input.notes !== undefined) update.notes = input.notes;
    if (input.jobDescription !== undefined) update.jobDescription = input.jobDescription;
    if (input.selectedResumeId !== undefined) {
      update.selectedResumeId = input.selectedResumeId
        ? new Types.ObjectId(input.selectedResumeId)
        : null;
    }
    if (input.outreach !== undefined) {
      update.outreach = input.outreach
        ? {
            linkedinConnectionNote: input.outreach.linkedinConnectionNote,
            linkedinDm: input.outreach.linkedinDm,
            emailSubject: input.outreach.emailSubject,
            emailBody: input.outreach.emailBody,
            usedProfileKeys: input.outreach.usedProfileKeys,
            provider: input.outreach.provider,
            model: input.outreach.model,
            generatedAt: new Date(input.outreach.generatedAt),
          }
        : null;
    }
    if (input.appliedAt !== undefined) update.appliedAt = input.appliedAt;
    const doc = await SavedJobModel.findOneAndUpdate(
      { _id: new Types.ObjectId(jobId), userId: new Types.ObjectId(userId) },
      { $set: update },
      { new: true },
    )
      .lean()
      .exec();
    return doc ? toSavedJobSummary(doc) : null;
  }

  async deleteForUser(jobId: string, userId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(jobId) || !Types.ObjectId.isValid(userId)) {
      return false;
    }
    const res = await SavedJobModel.deleteOne({
      _id: new Types.ObjectId(jobId),
      userId: new Types.ObjectId(userId),
    }).exec();
    return res.deletedCount > 0;
  }
}
