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

export interface InterviewChecklistItemSubdocument {
  id: string;
  label: string;
  completed: boolean;
}

const interviewChecklistItemSchema = new Schema<InterviewChecklistItemSubdocument>(
  {
    id: { type: String, required: true, maxlength: 64 },
    label: { type: String, required: true, maxlength: 240 },
    completed: { type: Boolean, required: true, default: false },
  },
  { _id: false },
);

export interface SavedJobInterviewPrepSubdocument {
  companyName: string;
  roleTitle: string;
  likelyRounds: string[];
  technicalTopics: string[];
  commonQuestions: string[];
  whyThisCompany: string[];
  questionsToAsk: string[];
  checklist: InterviewChecklistItemSubdocument[];
  sources: Array<{ title: string; url: string; kind?: 'company' | 'platform' }>;
  groundedWithSearch: boolean;
  companySourcesFound: boolean;
  provider: string;
  model: string;
  generatedAt: Date;
}

const savedJobInterviewPrepSourceSchema = new Schema(
  {
    title: { type: String, required: true, maxlength: 200 },
    url: { type: String, required: true, maxlength: 2000 },
    kind: { type: String, enum: ['company', 'platform'], required: false },
  },
  { _id: false },
);

const savedJobInterviewPrepSchema = new Schema<SavedJobInterviewPrepSubdocument>(
  {
    companyName: { type: String, required: true, maxlength: 160 },
    roleTitle: { type: String, required: true, maxlength: 200 },
    likelyRounds: { type: [String], default: [] },
    technicalTopics: { type: [String], default: [] },
    commonQuestions: { type: [String], default: [] },
    whyThisCompany: { type: [String], default: [] },
    questionsToAsk: { type: [String], default: [] },
    checklist: { type: [interviewChecklistItemSchema], default: [] },
    sources: { type: [savedJobInterviewPrepSourceSchema], default: [] },
    groundedWithSearch: { type: Boolean, required: true, default: false },
    companySourcesFound: { type: Boolean, required: true, default: false },
    provider: { type: String, required: true, maxlength: 60 },
    model: { type: String, required: true, maxlength: 100 },
    generatedAt: { type: Date, required: true },
  },
  { _id: false },
);

export interface StarHighlightItemSubdocument {
  kind: 'experience' | 'project';
  title: string;
  whyRelevant: string;
}

const starHighlightItemSchema = new Schema<StarHighlightItemSubdocument>(
  {
    kind: { type: String, enum: ['experience', 'project'], required: true },
    title: { type: String, required: true, maxlength: 160 },
    whyRelevant: { type: String, required: true, maxlength: 350 },
  },
  { _id: false },
);

export interface StarStoryItemSubdocument {
  title: string;
  sourceFacts: string;
  situation: string;
  task: string;
  action: string;
  result: string;
}

const starStoryItemSchema = new Schema<StarStoryItemSubdocument>(
  {
    title: { type: String, required: true, maxlength: 160 },
    sourceFacts: { type: String, required: true, maxlength: 500 },
    situation: { type: String, required: true, maxlength: 400 },
    task: { type: String, required: true, maxlength: 400 },
    action: { type: String, required: true, maxlength: 600 },
    result: { type: String, required: true, maxlength: 400 },
  },
  { _id: false },
);

export interface SavedJobStarPrepSubdocument {
  companyName: string;
  roleTitle: string;
  matchingStrengths: string[];
  topHighlights: StarHighlightItemSubdocument[];
  gapsToRevise: string[];
  starStories: StarStoryItemSubdocument[];
  usedProfileSections: string[];
  provider: string;
  model: string;
  generatedAt: Date;
}

const savedJobStarPrepSchema = new Schema<SavedJobStarPrepSubdocument>(
  {
    companyName: { type: String, required: true, maxlength: 160 },
    roleTitle: { type: String, required: true, maxlength: 200 },
    matchingStrengths: { type: [String], default: [] },
    topHighlights: { type: [starHighlightItemSchema], default: [] },
    gapsToRevise: { type: [String], default: [] },
    starStories: { type: [starStoryItemSchema], default: [] },
    usedProfileSections: { type: [String], default: [] },
    provider: { type: String, required: true, maxlength: 60 },
    model: { type: String, required: true, maxlength: 100 },
    generatedAt: { type: Date, required: true },
  },
  { _id: false },
);

export interface SavedJobSalaryPrepSubdocument {
  companyName: string;
  roleTitle: string;
  locationHint?: string;
  compensationRange: string;
  breakdownNotes: string[];
  negotiationPoints: string[];
  disclaimer: string;
  sources: Array<{ title: string; url: string; kind?: 'company' | 'platform' }>;
  groundedWithSearch: boolean;
  companySourcesFound: boolean;
  provider: string;
  model: string;
  generatedAt: Date;
}

const savedJobSalaryPrepSchema = new Schema<SavedJobSalaryPrepSubdocument>(
  {
    companyName: { type: String, required: true, maxlength: 160 },
    roleTitle: { type: String, required: true, maxlength: 200 },
    locationHint: { type: String, required: false, maxlength: 120 },
    compensationRange: { type: String, required: true, maxlength: 300 },
    breakdownNotes: { type: [String], default: [] },
    negotiationPoints: { type: [String], default: [] },
    disclaimer: { type: String, required: true, maxlength: 400 },
    sources: { type: [savedJobInterviewPrepSourceSchema], default: [] },
    groundedWithSearch: { type: Boolean, required: true, default: false },
    companySourcesFound: { type: Boolean, required: true, default: false },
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
  interviewPrep?: SavedJobInterviewPrepSubdocument | null;
  starPrep?: SavedJobStarPrepSubdocument | null;
  salaryPrep?: SavedJobSalaryPrepSubdocument | null;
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
    interviewPrep: {
      type: savedJobInterviewPrepSchema,
      default: null,
    },
    starPrep: {
      type: savedJobStarPrepSchema,
      default: null,
    },
    salaryPrep: {
      type: savedJobSalaryPrepSchema,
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
