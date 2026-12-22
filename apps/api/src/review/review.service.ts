import {
  DuplicateSubmissionError,
  InvalidSubmissionStateError,
  StaleApprovalError,
  SubmissionCoordinator,
  TaskNotFoundError,
} from '@applymate/automation-engine';
import type {
  AuditEventRepository,
  AutomationTaskRepository,
  TaskCheckpointRepository,
} from '@applymate/database';
import type { Logger } from '@applymate/logger';
import type {
  AuditEventRecord,
  ReviewFieldSummary,
  TaskReviewResponse,
} from '@applymate/shared-types';
import { AppError } from '../http/errors.js';

export interface ReviewServiceDeps {
  taskRepository: AutomationTaskRepository;
  checkpointRepository: TaskCheckpointRepository;
  auditRepository: AuditEventRepository;
  logger: Logger;
}

export class ReviewService {
  private readonly taskRepository: AutomationTaskRepository;
  private readonly checkpointRepository: TaskCheckpointRepository;
  private readonly auditRepository: AuditEventRepository;
  private readonly submissionCoordinator: SubmissionCoordinator;

  constructor(deps: ReviewServiceDeps) {
    this.taskRepository = deps.taskRepository;
    this.checkpointRepository = deps.checkpointRepository;
    this.auditRepository = deps.auditRepository;
    this.submissionCoordinator = new SubmissionCoordinator({
      stateStore: deps.taskRepository,
      auditStore: {
        async record(entry) {
          await deps.auditRepository.record(entry);
        },
      },
      logger: deps.logger,
    });
  }

  async getTaskReview(taskId: string, userId: string): Promise<TaskReviewResponse> {
    const task = await this.taskRepository.findByIdForUser(taskId, userId);
    if (!task) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found.');
    }

    const checkpoint = await this.checkpointRepository.loadLatest(taskId);
    const fields: ReviewFieldSummary[] = [];
    const unresolvedFieldIds: string[] = [];

    if (checkpoint) {
      for (const step of checkpoint.steps) {
        for (const f of step.fields) {
          fields.push({
            fieldId: f.fieldId,
            stepKey: f.stepKey,
            profileKey: f.profileKey,
            mappingKind: f.mappingKind,
            status: f.status,
            requiresReview: f.requiresReview,
            ...(f.reason ? { reason: f.reason } : {}),
          });
          if (f.status === 'NEEDS_USER_ACTION' || f.status === 'FAILED') {
            unresolvedFieldIds.push(f.fieldId);
          }
        }
      }
    }

    return {
      taskId: task.taskId,
      status: task.status,
      reviewVersion: task.reviewVersion,
      applicationUrl: task.applicationUrl,
      currentStep: task.currentStep,
      totalSteps: task.totalSteps,
      fields,
      unresolvedFieldIds,
      approval: task.approval,
      submission: task.submission,
      expiresAt: checkpoint?.expiresAt ?? task.updatedAt,
    };
  }

  async approveSubmission(
    taskId: string,
    userId: string,
    reviewVersion: number,
  ): Promise<TaskReviewResponse> {
    try {
      await this.submissionCoordinator.approveSubmission({
        taskId,
        userId,
        reviewVersion,
      });
      return this.getTaskReview(taskId, userId);
    } catch (error) {
      if (error instanceof TaskNotFoundError) {
        throw new AppError(404, 'NOT_FOUND', error.message);
      }
      if (
        error instanceof StaleApprovalError ||
        error instanceof DuplicateSubmissionError ||
        error instanceof InvalidSubmissionStateError
      ) {
        throw new AppError(409, 'CONFLICT', error.message);
      }
      throw error;
    }
  }

  async listAuditEvents(taskId: string, userId: string): Promise<AuditEventRecord[]> {
    const task = await this.taskRepository.findByIdForUser(taskId, userId);
    if (!task) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found.');
    }
    return this.auditRepository.listByTaskForUser(taskId, userId);
  }
}
