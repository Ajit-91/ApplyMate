import type {
  AuditActor,
  AuditEventRecord,
  JobAnalysis,
  SubmissionStatus,
  TaskApprovalRecord,
  TaskCheckpoint,
  TaskStatus,
  TaskSubmissionRecord,
} from '@applymate/shared-types';
import { Types } from 'mongoose';
import { AuditEventModel } from './models/audit-event.model.js';
import { AutomationTaskModel } from './models/automation-task.model.js';
import {
  toJobAnalysis,
  toJobAnalysisSubdocument,
  type JobAnalysisSubdocument,
} from './models/job-analysis.model.js';
import { TaskCheckpointModel } from './models/task-checkpoint.model.js';

export interface AutomationTaskRecord {
  taskId: string;
  userId: string;
  applicationUrl: string;
  status: TaskStatus;
  selectedResumeId: string | null;
  currentStep: number;
  totalSteps: number | null;
  reviewVersion: number;
  approval: TaskApprovalRecord;
  submission: TaskSubmissionRecord;
  jobAnalysis?: JobAnalysis;
  safeFailureMessage?: string;
  lastActivityAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAutomationTaskInput {
  userId: string;
  applicationUrl: string;
  status?: TaskStatus;
  selectedResumeId?: string;
  idempotencyKey?: string;
  jobAnalysis?: JobAnalysis;
}

export interface AutomationTaskRepository {
  create(input: CreateAutomationTaskInput): Promise<AutomationTaskRecord>;
  findByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<AutomationTaskRecord | null>;
  findById(taskId: string): Promise<AutomationTaskRecord | null>;
  findByIdForUser(taskId: string, userId: string): Promise<AutomationTaskRecord | null>;
  listByUser(userId: string, limit?: number): Promise<AutomationTaskRecord[]>;
  updateStatusForUser(params: {
    taskId: string;
    userId: string;
    status: TaskStatus;
    safeFailureMessage?: string;
  }): Promise<AutomationTaskRecord | null>;
  claimByWorker(params: {
    taskId: string;
    workerId: string;
    browserSessionId?: string;
  }): Promise<AutomationTaskRecord | null>;
  updateFromWorker(params: {
    taskId: string;
    status: TaskStatus;
    currentStep?: number;
    totalSteps?: number | null;
    safeFailureMessage?: string;
  }): Promise<AutomationTaskRecord | null>;
  approveAtomic(params: {
    taskId: string;
    userId: string;
    expectedReviewVersion: number;
    approvedAt: Date;
  }): Promise<AutomationTaskRecord | null>;
  claimSubmittingAtomic(params: {
    taskId: string;
    userId: string;
    attemptedAt: Date;
  }): Promise<AutomationTaskRecord | null>;
  updateSubmissionOutcome(params: {
    taskId: string;
    status: TaskStatus;
    submissionStatus: SubmissionStatus;
    verifiedAt: Date | null;
    confirmationReference?: string;
  }): Promise<AutomationTaskRecord | null>;
}

export interface AuditEventRepository {
  record(entry: {
    userId: string;
    taskId: string;
    eventType: string;
    actor: AuditActor;
    occurredAt: Date;
    metadata: Record<string, string | number | boolean | null>;
  }): Promise<AuditEventRecord>;
  listByTaskForUser(taskId: string, userId: string, limit?: number): Promise<AuditEventRecord[]>;
}

export interface TaskCheckpointRepository {
  save(checkpoint: TaskCheckpoint): Promise<TaskCheckpoint>;
  loadLatest(taskId: string): Promise<TaskCheckpoint | null>;
}

function toTaskRecord(doc: {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  applicationUrl: string;
  status: TaskStatus;
  selectedResumeId: Types.ObjectId | null;
  currentStep: number;
  totalSteps: number | null;
  reviewVersion: number;
  safeFailureMessage: string | null;
  lastActivityAt: Date;
  createdAt: Date;
  updatedAt: Date;
  approval: {
    status: 'PENDING' | 'APPROVED' | 'EXPIRED';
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
}): AutomationTaskRecord {
  return {
    taskId: doc._id.toHexString(),
    userId: doc.userId.toHexString(),
    applicationUrl: doc.applicationUrl,
    status: doc.status,
    selectedResumeId: doc.selectedResumeId ? doc.selectedResumeId.toHexString() : null,
    currentStep: doc.currentStep,
    totalSteps: doc.totalSteps,
    reviewVersion: doc.reviewVersion,
    approval: {
      status: doc.approval.status,
      approvedBy: doc.approval.approvedBy ? doc.approval.approvedBy.toHexString() : null,
      approvedAt: doc.approval.approvedAt ? doc.approval.approvedAt.toISOString() : null,
      approvalVersion: doc.approval.approvalVersion,
    },
    submission: {
      status: doc.submission.status,
      attemptedAt: doc.submission.attemptedAt ? doc.submission.attemptedAt.toISOString() : null,
      verifiedAt: doc.submission.verifiedAt ? doc.submission.verifiedAt.toISOString() : null,
      ...(doc.submission.confirmationReference
        ? { confirmationReference: doc.submission.confirmationReference }
        : {}),
      attemptCount: doc.submission.attemptCount,
    },
    ...(doc.jobAnalysis ? { jobAnalysis: toJobAnalysis(doc.jobAnalysis) } : {}),
    ...(doc.safeFailureMessage ? { safeFailureMessage: doc.safeFailureMessage } : {}),
    lastActivityAt: doc.lastActivityAt.toISOString(),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export class MongooseAutomationTaskRepository implements AutomationTaskRepository {
  async create(input: CreateAutomationTaskInput): Promise<AutomationTaskRecord> {
    const created = await AutomationTaskModel.create({
      userId: new Types.ObjectId(input.userId),
      applicationUrl: input.applicationUrl,
      status: input.status ?? 'QUEUED',
      selectedResumeId: input.selectedResumeId ? new Types.ObjectId(input.selectedResumeId) : null,
      idempotencyKey: input.idempotencyKey ?? null,
      jobAnalysis: input.jobAnalysis ? toJobAnalysisSubdocument(input.jobAnalysis) : null,
      lastActivityAt: new Date(),
    });
    return toTaskRecord(created);
  }

  async findByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<AutomationTaskRecord | null> {
    if (!Types.ObjectId.isValid(userId)) return null;
    const doc = await AutomationTaskModel.findOne({
      userId: new Types.ObjectId(userId),
      idempotencyKey,
    })
      .lean()
      .exec();
    return doc ? toTaskRecord(doc) : null;
  }

  async findById(taskId: string): Promise<AutomationTaskRecord | null> {
    if (!Types.ObjectId.isValid(taskId)) return null;
    const doc = await AutomationTaskModel.findById(taskId).lean().exec();
    return doc ? toTaskRecord(doc) : null;
  }

  async findByIdForUser(taskId: string, userId: string): Promise<AutomationTaskRecord | null> {
    if (!Types.ObjectId.isValid(taskId) || !Types.ObjectId.isValid(userId)) {
      return null;
    }
    const doc = await AutomationTaskModel.findOne({
      _id: new Types.ObjectId(taskId),
      userId: new Types.ObjectId(userId),
    })
      .lean()
      .exec();
    return doc ? toTaskRecord(doc) : null;
  }

  async listByUser(userId: string, limit = 50): Promise<AutomationTaskRecord[]> {
    if (!Types.ObjectId.isValid(userId)) return [];
    const docs = await AutomationTaskModel.find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean()
      .exec();
    return docs.map(toTaskRecord);
  }

  async updateStatusForUser(params: {
    taskId: string;
    userId: string;
    status: TaskStatus;
    safeFailureMessage?: string;
  }): Promise<AutomationTaskRecord | null> {
    if (!Types.ObjectId.isValid(params.taskId) || !Types.ObjectId.isValid(params.userId)) {
      return null;
    }
    const update: Record<string, unknown> = {
      status: params.status,
      lastActivityAt: new Date(),
    };
    if (params.safeFailureMessage !== undefined) {
      update.safeFailureMessage = params.safeFailureMessage;
    }
    if (params.status === 'CANCELLED' || params.status === 'EXPIRED') {
      update.completedAt = new Date();
    }
    const doc = await AutomationTaskModel.findOneAndUpdate(
      { _id: new Types.ObjectId(params.taskId), userId: new Types.ObjectId(params.userId) },
      { $set: update },
      { new: true },
    )
      .lean()
      .exec();
    return doc ? toTaskRecord(doc) : null;
  }

  async claimByWorker(params: {
    taskId: string;
    workerId: string;
    browserSessionId?: string;
  }): Promise<AutomationTaskRecord | null> {
    if (!Types.ObjectId.isValid(params.taskId)) return null;
    const now = new Date();
    const doc = await AutomationTaskModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(params.taskId),
        status: { $in: ['QUEUED', 'RECOVERING'] },
      },
      {
        $set: {
          status: 'STARTING',
          workerId: params.workerId,
          ...(params.browserSessionId ? { browserSessionId: params.browserSessionId } : {}),
          startedAt: now,
          lastActivityAt: now,
        },
      },
      { new: true },
    )
      .lean()
      .exec();
    return doc ? toTaskRecord(doc) : null;
  }

  async updateFromWorker(params: {
    taskId: string;
    status: TaskStatus;
    currentStep?: number;
    totalSteps?: number | null;
    safeFailureMessage?: string;
  }): Promise<AutomationTaskRecord | null> {
    if (!Types.ObjectId.isValid(params.taskId)) return null;
    const update: Record<string, unknown> = {
      status: params.status,
      lastActivityAt: new Date(),
    };
    if (params.currentStep !== undefined) update.currentStep = params.currentStep;
    if (params.totalSteps !== undefined) update.totalSteps = params.totalSteps;
    if (params.safeFailureMessage !== undefined) {
      update.safeFailureMessage = params.safeFailureMessage;
    }
    const doc = await AutomationTaskModel.findOneAndUpdate(
      { _id: new Types.ObjectId(params.taskId) },
      { $set: update },
      { new: true },
    )
      .lean()
      .exec();
    return doc ? toTaskRecord(doc) : null;
  }

  async approveAtomic(params: {
    taskId: string;
    userId: string;
    expectedReviewVersion: number;
    approvedAt: Date;
  }): Promise<AutomationTaskRecord | null> {
    if (!Types.ObjectId.isValid(params.taskId) || !Types.ObjectId.isValid(params.userId)) {
      return null;
    }
    const doc = await AutomationTaskModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(params.taskId),
        userId: new Types.ObjectId(params.userId),
        status: 'READY_FOR_REVIEW',
        reviewVersion: params.expectedReviewVersion,
        'submission.status': 'NOT_STARTED',
      },
      {
        $set: {
          'approval.status': 'APPROVED',
          'approval.approvedBy': new Types.ObjectId(params.userId),
          'approval.approvedAt': params.approvedAt,
          'approval.approvalVersion': params.expectedReviewVersion,
          lastActivityAt: params.approvedAt,
        },
      },
      { new: true },
    )
      .lean()
      .exec();
    return doc ? toTaskRecord(doc) : null;
  }

  async claimSubmittingAtomic(params: {
    taskId: string;
    userId: string;
    attemptedAt: Date;
  }): Promise<AutomationTaskRecord | null> {
    if (!Types.ObjectId.isValid(params.taskId) || !Types.ObjectId.isValid(params.userId)) {
      return null;
    }
    const doc = await AutomationTaskModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(params.taskId),
        userId: new Types.ObjectId(params.userId),
        status: 'READY_FOR_REVIEW',
        'approval.status': 'APPROVED',
        'submission.status': 'NOT_STARTED',
        'submission.attemptCount': 0,
      },
      {
        $set: {
          status: 'SUBMITTING',
          'submission.status': 'SUBMITTING',
          'submission.attemptedAt': params.attemptedAt,
          lastActivityAt: params.attemptedAt,
        },
        $inc: {
          'submission.attemptCount': 1,
        },
      },
      { new: true },
    )
      .lean()
      .exec();
    return doc ? toTaskRecord(doc) : null;
  }

  async updateSubmissionOutcome(params: {
    taskId: string;
    status: TaskStatus;
    submissionStatus: SubmissionStatus;
    verifiedAt: Date | null;
    confirmationReference?: string;
  }): Promise<AutomationTaskRecord | null> {
    if (!Types.ObjectId.isValid(params.taskId)) {
      return null;
    }
    const update: Record<string, unknown> = {
      status: params.status,
      'submission.status': params.submissionStatus,
      'submission.verifiedAt': params.verifiedAt,
      lastActivityAt: new Date(),
    };
    if (params.confirmationReference) {
      update['submission.confirmationReference'] = params.confirmationReference;
    }
    if (params.status === 'SUBMITTED' || params.status === 'FAILED') {
      update.completedAt = params.verifiedAt ?? new Date();
    }
    const doc = await AutomationTaskModel.findOneAndUpdate(
      { _id: new Types.ObjectId(params.taskId) },
      { $set: update },
      { new: true },
    )
      .lean()
      .exec();
    return doc ? toTaskRecord(doc) : null;
  }
}

export class MongooseAuditEventRepository implements AuditEventRepository {
  async record(entry: {
    userId: string;
    taskId: string;
    eventType: string;
    actor: AuditActor;
    occurredAt: Date;
    metadata: Record<string, string | number | boolean | null>;
  }): Promise<AuditEventRecord> {
    const created = await AuditEventModel.create(entry);
    return {
      id: created._id.toHexString(),
      userId: created.userId,
      taskId: created.taskId,
      eventType: created.eventType,
      actor: created.actor,
      occurredAt: created.occurredAt.toISOString(),
      metadata: created.metadata,
    };
  }

  async listByTaskForUser(
    taskId: string,
    userId: string,
    limit = 100,
  ): Promise<AuditEventRecord[]> {
    const docs = await AuditEventModel.find({ taskId, userId })
      .sort({ occurredAt: -1 })
      .limit(limit)
      .lean()
      .exec();
    return docs.map((d) => ({
      id: d._id.toHexString(),
      userId: d.userId,
      taskId: d.taskId,
      eventType: d.eventType,
      actor: d.actor,
      occurredAt: d.occurredAt.toISOString(),
      metadata: d.metadata,
    }));
  }
}

export class MongooseTaskCheckpointRepository implements TaskCheckpointRepository {
  async save(checkpoint: TaskCheckpoint): Promise<TaskCheckpoint> {
    await TaskCheckpointModel.create({
      ...checkpoint,
      lastCheckpointAt: new Date(checkpoint.lastCheckpointAt),
      expiresAt: new Date(checkpoint.expiresAt),
    });
    return checkpoint;
  }

  async loadLatest(taskId: string): Promise<TaskCheckpoint | null> {
    const doc = await TaskCheckpointModel.findOne({ taskId }).sort({ version: -1 }).lean().exec();
    if (!doc) return null;
    return {
      taskId: doc.taskId,
      version: doc.version,
      status: doc.status,
      applicationUrl: doc.applicationUrl,
      currentStep: doc.currentStep,
      totalSteps: doc.totalSteps,
      steps: doc.steps,
      completedFieldIds: doc.completedFieldIds,
      browserSessionId: doc.browserSessionId,
      lastCheckpointAt: doc.lastCheckpointAt.toISOString(),
      expiresAt: doc.expiresAt.toISOString(),
      ...(doc.safeFailureMessage ? { safeFailureMessage: doc.safeFailureMessage } : {}),
    };
  }
}
