import { Schema, model, type Model, type Types } from 'mongoose';
import {
  SAVED_JOB_SOURCES,
  SAVED_JOB_STATUSES,
  type SavedJobSource,
  type SavedJobStatus,
} from '@applymate/shared-types';
import { jobAnalysisSubdocumentSchema, type JobAnalysisSubdocument } from './job-analysis.model.js';

export interface SavedJobOutreachSubdocument {
  linkedinConnectionNote: string;
  linkedinDm: string;
  emailSubject: string;
  emailBody: string;
  usedProfileKeys: string[];
  provider: string;
  model: string;
  generatedAt: Date;
}

const savedJobOutreachSchema = new Schema<SavedJobOutreachSubdocument>(
  {
    linkedinConnectionNote: { type: String, default: '', maxlength: 300 },
    linkedinDm: { type: String, default: '', maxlength: 1600 },
    emailSubject: { type: String, default: '', maxlength: 160 },
    emailBody: { type: String, default: '', maxlength: 2500 },
    usedProfileKeys: { type: [String], default: [] },
    provider: { type: String, required: true, maxlength: 60 },
    model: { type: String, required: true, maxlength: 100 },
    generatedAt: { type: Date, required: true },
  },
  { _id: false },
);

export interface SavedJobDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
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
}

const savedJobSchema = new Schema<SavedJobDocument>(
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
    source: {
      type: String,
      enum: SAVED_JOB_SOURCES,
      default: 'web',
      required: true,
    },
    status: {
      type: String,
      enum: SAVED_JOB_STATUSES,
      default: 'SAVED',
      required: true,
    },
    selectedResumeId: {
      type: Schema.Types.ObjectId,
      ref: 'Resume',
      default: null,
    },
    notes: {
      type: String,
      default: null,
      maxlength: 1000,
    },
    jobDescription: {
      type: String,
      default: null,
      maxlength: 4000,
    },
    jobAnalysis: {
      type: jobAnalysisSubdocumentSchema,
      default: null,
    },
    outreach: {
      type: savedJobOutreachSchema,
      default: null,
    },
    appliedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'saved_jobs',
    timestamps: true,
    versionKey: false,
  },
);

savedJobSchema.index({ userId: 1, createdAt: -1 });
savedJobSchema.index({ userId: 1, status: 1, updatedAt: -1 });

export const SavedJobModel: Model<SavedJobDocument> =
  (globalThis as { __applymateSavedJobModel?: Model<SavedJobDocument> }).__applymateSavedJobModel ||
  model<SavedJobDocument>('SavedJob', savedJobSchema);

(globalThis as { __applymateSavedJobModel?: Model<SavedJobDocument> }).__applymateSavedJobModel =
  SavedJobModel;
