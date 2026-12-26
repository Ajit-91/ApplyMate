import type { JobAnalysis } from '@applymate/shared-types';
import { Types } from 'mongoose';
import {
  JobAnalysisModel,
  toJobAnalysis,
  toJobAnalysisSubdocument,
} from './models/job-analysis.model.js';

export interface StoredJobAnalysisRecord {
  analysisId: string;
  userId: string;
  applicationUrl: string;
  jobDescription?: string | null;
  analysis: JobAnalysis;
  savedJobId: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface JobAnalysisRepository {
  create(input: {
    userId: string;
    applicationUrl: string;
    jobDescription?: string | null;
    analysis: JobAnalysis;
    expiresAt: Date;
  }): Promise<StoredJobAnalysisRecord>;
  findByIdForUser(analysisId: string, userId: string): Promise<StoredJobAnalysisRecord | null>;
  markSavedJob(
    analysisId: string,
    userId: string,
    jobId: string,
  ): Promise<StoredJobAnalysisRecord | null>;
}

function toStoredRecord(doc: {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  applicationUrl: string;
  jobDescription?: string | null;
  analysis: Parameters<typeof toJobAnalysis>[0];
  savedJobId: Types.ObjectId | null;
  expiresAt: Date;
  createdAt: Date;
}): StoredJobAnalysisRecord {
  return {
    analysisId: doc._id.toHexString(),
    userId: doc.userId.toHexString(),
    applicationUrl: doc.applicationUrl,
    ...(doc.jobDescription !== undefined ? { jobDescription: doc.jobDescription } : {}),
    analysis: toJobAnalysis(doc.analysis),
    savedJobId: doc.savedJobId ? doc.savedJobId.toHexString() : null,
    expiresAt: doc.expiresAt.toISOString(),
    createdAt: doc.createdAt.toISOString(),
  };
}

export class MongooseJobAnalysisRepository implements JobAnalysisRepository {
  async create(input: {
    userId: string;
    applicationUrl: string;
    jobDescription?: string | null;
    analysis: JobAnalysis;
    expiresAt: Date;
  }): Promise<StoredJobAnalysisRecord> {
    const created = await JobAnalysisModel.create({
      userId: new Types.ObjectId(input.userId),
      applicationUrl: input.applicationUrl,
      jobDescription: input.jobDescription ?? null,
      analysis: toJobAnalysisSubdocument(input.analysis),
      savedJobId: null,
      expiresAt: input.expiresAt,
    });
    return toStoredRecord(created);
  }

  async findByIdForUser(
    analysisId: string,
    userId: string,
  ): Promise<StoredJobAnalysisRecord | null> {
    if (!Types.ObjectId.isValid(analysisId) || !Types.ObjectId.isValid(userId)) {
      return null;
    }
    const doc = await JobAnalysisModel.findOne({
      _id: new Types.ObjectId(analysisId),
      userId: new Types.ObjectId(userId),
    })
      .lean()
      .exec();
    return doc ? toStoredRecord(doc) : null;
  }

  async markSavedJob(
    analysisId: string,
    userId: string,
    jobId: string,
  ): Promise<StoredJobAnalysisRecord | null> {
    if (
      !Types.ObjectId.isValid(analysisId) ||
      !Types.ObjectId.isValid(userId) ||
      !Types.ObjectId.isValid(jobId)
    ) {
      return null;
    }
    const doc = await JobAnalysisModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(analysisId),
        userId: new Types.ObjectId(userId),
      },
      { $set: { savedJobId: new Types.ObjectId(jobId) } },
      { new: true },
    )
      .lean()
      .exec();
    return doc ? toStoredRecord(doc) : null;
  }
}
