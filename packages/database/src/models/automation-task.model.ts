import { Schema, model, type Model, type Types } from 'mongoose';
import {
  SUBMISSION_STATUSES,
  TASK_STATUSES,
  type ApprovalStatus,
  type SubmissionStatus,
  type TaskStatus,
} from '@applymate/shared-types';
import { jobAnalysisSubdocumentSchema, type JobAnalysisSubdocument } from './job-analysis.model.js';

export interface AutomationTaskDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  applicationUrl: string;
  status: TaskStatus;
  selectedResumeId: Types.ObjectId | null;
  currentStep: number;
  totalSteps: number | null;
  reviewVersion: number;
  idempotencyKey: string | null;
  workerId: string | null;
  browserSessionId: string | null;
  failureCategory: string | null;
  safeFailureMessage: string | null;
  lastActivityAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  approval: {
    status: ApprovalStatus;
    approvedBy: Types.ObjectId | null;
    approvedAt: Date | null;
    approvalVersion: number;
  };
  submission: {
    status: SubmissionStatus;
    attemptedAt: Date | null;
    verifiedAt: Date | null;
    confirmationReference: string | null;
    attemptCount: number;
  };
  jobAnalysis?: JobAnalysisSubdocument | null;
  createdAt: Date;
  updatedAt: Date;
}

const automationTaskSchema = new Schema<AutomationTaskDocument>(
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
    status: {
      type: String,
      enum: TASK_STATUSES,
      default: 'QUEUED',
      required: true,
    },
    selectedResumeId: {
      type: Schema.Types.ObjectId,
      ref: 'Resume',
      default: null,
    },
    currentStep: {
      type: Number,
      default: 0,
      required: true,
      min: 0,
    },
    totalSteps: {
      type: Number,
      default: null,
    },
    reviewVersion: {
      type: Number,
      default: 1,
      required: true,
      min: 1,
    },
    idempotencyKey: {
      type: String,
      default: null,
      maxlength: 128,
    },
    workerId: {
      type: String,
      default: null,
    },
    browserSessionId: {
      type: String,
      default: null,
    },
    failureCategory: {
      type: String,
      default: null,
    },
    safeFailureMessage: {
      type: String,
      default: null,
      maxlength: 500,
    },
    lastActivityAt: {
      type: Date,
      default: () => new Date(),
      required: true,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    approval: {
      status: {
        type: String,
        enum: ['PENDING', 'APPROVED', 'EXPIRED'],
        default: 'PENDING',
        required: true,
      },
      approvedBy: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      approvedAt: {
        type: Date,
        default: null,
      },
      approvalVersion: {
        type: Number,
        default: 0,
        required: true,
      },
    },
    submission: {
      status: {
        type: String,
        enum: SUBMISSION_STATUSES,
        default: 'NOT_STARTED',
        required: true,
      },
      attemptedAt: {
        type: Date,
        default: null,
      },
      verifiedAt: {
        type: Date,
        default: null,
      },
      confirmationReference: {
        type: String,
        default: null,
        maxlength: 200,
      },
      attemptCount: {
        type: Number,
        default: 0,
        required: true,
        min: 0,
      },
    },
    jobAnalysis: {
      type: jobAnalysisSubdocumentSchema,
      default: null,
    },
  },
  {
    collection: 'automation_tasks',
    timestamps: true,
    versionKey: false,
  },
);

automationTaskSchema.index({ userId: 1, createdAt: -1 });
automationTaskSchema.index({ status: 1, updatedAt: -1 });
automationTaskSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  },
);

export const AutomationTaskModel: Model<AutomationTaskDocument> =
  (globalThis as { __applymateAutomationTaskModel?: Model<AutomationTaskDocument> })
    .__applymateAutomationTaskModel ||
  model<AutomationTaskDocument>('AutomationTask', automationTaskSchema);

(
  globalThis as { __applymateAutomationTaskModel?: Model<AutomationTaskDocument> }
).__applymateAutomationTaskModel = AutomationTaskModel;
