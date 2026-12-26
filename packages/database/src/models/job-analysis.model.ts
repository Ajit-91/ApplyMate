import { Schema, model, type Model, type Types } from 'mongoose';
import type { JobAnalysis, JobAnalysisSource } from '@applymate/shared-types';

export interface JobAnalysisSubdocument {
  companyName: string;
  roleTitle: string;
  companySize: string;
  fundingAndOutlook: string;
  reviewsAndRatings: string;
  onlinePresenceAndTrust: string;
  companyOverviewAndGoals: string;
  recommendation: string;
  score: number;
  sources: Array<{ title: string; url: string; kind?: 'company' | 'platform' }>;
  groundedWithSearch: boolean;
  companySourcesFound?: boolean;
  provider: string;
  model: string;
  analyzedAt: Date;
}

const jobAnalysisSourceSchema = new Schema<{
  title: string;
  url: string;
  kind?: 'company' | 'platform';
}>(
  {
    title: { type: String, required: true, maxlength: 200 },
    url: { type: String, required: true, maxlength: 2000 },
    kind: { type: String, enum: ['company', 'platform'], required: false },
  },
  { _id: false },
);

export const jobAnalysisSubdocumentSchema = new Schema<JobAnalysisSubdocument>(
  {
    companyName: { type: String, required: true, maxlength: 160 },
    roleTitle: { type: String, required: true, maxlength: 200 },
    companySize: { type: String, required: true, maxlength: 500 },
    fundingAndOutlook: { type: String, required: true, maxlength: 600 },
    reviewsAndRatings: { type: String, required: true, maxlength: 600 },
    onlinePresenceAndTrust: { type: String, required: true, maxlength: 600 },
    companyOverviewAndGoals: { type: String, required: true, maxlength: 700 },
    recommendation: { type: String, required: true, maxlength: 500 },
    score: { type: Number, required: true, min: 1, max: 10 },
    sources: { type: [jobAnalysisSourceSchema], default: [] },
    groundedWithSearch: { type: Boolean, required: true, default: false },
    companySourcesFound: { type: Boolean, required: false },
    provider: { type: String, required: true, maxlength: 60 },
    model: { type: String, required: true, maxlength: 100 },
    analyzedAt: { type: Date, required: true },
  },
  { _id: false },
);

export function toJobAnalysis(sub: JobAnalysisSubdocument): JobAnalysis {
  const sources: JobAnalysisSource[] = (sub.sources ?? []).map((s) => ({
    title: s.title,
    url: s.url,
    ...(s.kind ? { kind: s.kind } : {}),
  }));
  return {
    companyName: sub.companyName,
    roleTitle: sub.roleTitle,
    companySize: sub.companySize,
    fundingAndOutlook: sub.fundingAndOutlook,
    reviewsAndRatings: sub.reviewsAndRatings,
    onlinePresenceAndTrust: sub.onlinePresenceAndTrust,
    companyOverviewAndGoals: sub.companyOverviewAndGoals,
    recommendation: sub.recommendation,
    score: sub.score,
    sources,
    groundedWithSearch: sub.groundedWithSearch,
    ...(sub.companySourcesFound !== undefined
      ? { companySourcesFound: sub.companySourcesFound }
      : {}),
    provider: sub.provider,
    model: sub.model,
    analyzedAt:
      sub.analyzedAt instanceof Date ? sub.analyzedAt.toISOString() : String(sub.analyzedAt),
  };
}

export function toJobAnalysisSubdocument(analysis: JobAnalysis): JobAnalysisSubdocument {
  return {
    companyName: analysis.companyName,
    roleTitle: analysis.roleTitle,
    companySize: analysis.companySize,
    fundingAndOutlook: analysis.fundingAndOutlook,
    reviewsAndRatings: analysis.reviewsAndRatings,
    onlinePresenceAndTrust: analysis.onlinePresenceAndTrust,
    companyOverviewAndGoals: analysis.companyOverviewAndGoals,
    recommendation: analysis.recommendation,
    score: analysis.score,
    sources: analysis.sources.map((s) => ({
      title: s.title,
      url: s.url,
      ...(s.kind ? { kind: s.kind } : {}),
    })),
    groundedWithSearch: analysis.groundedWithSearch,
    ...(analysis.companySourcesFound !== undefined
      ? { companySourcesFound: analysis.companySourcesFound }
      : {}),
    provider: analysis.provider,
    model: analysis.model,
    analyzedAt: new Date(analysis.analyzedAt),
  };
}

export interface JobAnalysisDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  applicationUrl: string;
  jobDescription?: string | null;
  analysis: JobAnalysisSubdocument;
  savedJobId: Types.ObjectId | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const jobAnalysisSchema = new Schema<JobAnalysisDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    applicationUrl: {
      type: String,
      required: true,
      maxlength: 2000,
    },
    jobDescription: {
      type: String,
      default: null,
      maxlength: 4000,
    },
    analysis: {
      type: jobAnalysisSubdocumentSchema,
      required: true,
    },
    savedJobId: {
      type: Schema.Types.ObjectId,
      ref: 'SavedJob',
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    collection: 'job_analyses',
    timestamps: true,
    versionKey: false,
  },
);

jobAnalysisSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
jobAnalysisSchema.index({ userId: 1, createdAt: -1 });

export const JobAnalysisModel: Model<JobAnalysisDocument> =
  (globalThis as { __applymateJobAnalysisModel?: Model<JobAnalysisDocument> })
    .__applymateJobAnalysisModel || model<JobAnalysisDocument>('JobAnalysis', jobAnalysisSchema);

(
  globalThis as { __applymateJobAnalysisModel?: Model<JobAnalysisDocument> }
).__applymateJobAnalysisModel = JobAnalysisModel;
