import { canTransitionTaskStatus, resolveAllowedProfileValue } from '@applymate/automation-engine';
import type {
  AutomationTaskRecord,
  AutomationTaskRepository,
  ResumeRepository,
  TaskCheckpointRepository,
  TaskEventRepository,
  UserProfileRepository,
} from '@applymate/database';
import type { Logger } from '@applymate/logger';
import type { TaskQueueProducer } from '@applymate/queue';
import type {
  AutomationEvent,
  TaskCheckpoint,
  TaskStatus,
  TaskSummary,
} from '@applymate/shared-types';
import type { CreateTaskRequest } from '@applymate/validation';
import { AppError } from '../http/errors.js';
import { validateApplicationUrl, type ApiDnsResolver } from './url-validator.js';

export interface TaskServiceDeps {
  taskRepository: AutomationTaskRepository;
  resumeRepository?: ResumeRepository;
  profileRepository: UserProfileRepository;
  checkpointRepository: TaskCheckpointRepository;
  eventRepository: TaskEventRepository;
  queueProducer?: TaskQueueProducer;
  logger: Logger;
  allowHttpUrls?: boolean;
  resolveDns?: ApiDnsResolver;
}

function toTaskSummary(rec: AutomationTaskRecord): TaskSummary {
  return {
    taskId: rec.taskId,
    applicationUrl: rec.applicationUrl,
    status: rec.status,
    selectedResumeId: rec.selectedResumeId,
    currentStep: rec.currentStep,
    totalSteps: rec.totalSteps,
    reviewVersion: rec.reviewVersion,
    approval: rec.approval,
    submission: rec.submission,
    ...(rec.safeFailureMessage ? { safeFailureMessage: rec.safeFailureMessage } : {}),
    lastActivityAt: rec.lastActivityAt,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}

export class TaskService {
  private readonly taskRepository: AutomationTaskRepository;
  private readonly resumeRepository: ResumeRepository | undefined;
  private readonly profileRepository: UserProfileRepository;
  private readonly checkpointRepository: TaskCheckpointRepository;
  private readonly eventRepository: TaskEventRepository;
  private readonly queueProducer: TaskQueueProducer | undefined;
  private readonly logger: Logger;
  private readonly allowHttpUrls: boolean;
  private readonly resolveDns: ApiDnsResolver | undefined;

  constructor(deps: TaskServiceDeps) {
    this.taskRepository = deps.taskRepository;
    this.resumeRepository = deps.resumeRepository;
    this.profileRepository = deps.profileRepository;
    this.checkpointRepository = deps.checkpointRepository;
    this.eventRepository = deps.eventRepository;
    this.queueProducer = deps.queueProducer;
    this.logger = deps.logger;
    this.allowHttpUrls = deps.allowHttpUrls ?? false;
    this.resolveDns = deps.resolveDns;
  }

  async createTask(
    userId: string,
    input: CreateTaskRequest,
    headerIdempotencyKey?: string,
  ): Promise<{ task: TaskSummary; deduplicated: boolean }> {
    const idempotencyKey = input.idempotencyKey ?? headerIdempotencyKey;
    if (idempotencyKey) {
      const existing = await this.taskRepository.findByIdempotencyKey(userId, idempotencyKey);
      if (existing) {
        return { task: toTaskSummary(existing), deduplicated: true };
      }
    }

    const validatedUrl = await validateApplicationUrl(input.applicationUrl, {
      allowHttp: this.allowHttpUrls,
      ...(this.resolveDns ? { resolveDns: this.resolveDns } : {}),
    });

    if (input.resumeId && this.resumeRepository) {
      const resume = await this.resumeRepository.findByIdForUser(input.resumeId, userId);
      if (!resume || resume.status !== 'READY') {
        throw new AppError(404, 'NOT_FOUND', 'Selected resume not found or not ready.');
      }
    }

    const created = await this.taskRepository.create({
      userId,
      applicationUrl: validatedUrl,
      ...(input.resumeId ? { selectedResumeId: input.resumeId } : {}),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });

    await this.eventRepository.append(userId, {
      taskId: created.taskId,
      type: 'task.status_changed',
      occurredAt: new Date().toISOString(),
      status: 'QUEUED',
      summary: 'Task created and queued',
    });

    if (this.queueProducer) {
      await this.queueProducer.enqueueTask({
        taskId: created.taskId,
        action: 'START',
        requestedAt: new Date().toISOString(),
      });
    }

    this.logger.info(
      { userId, taskId: created.taskId, event: 'task.created' },
      'Created automation task',
    );
    return { task: toTaskSummary(created), deduplicated: false };
  }

  async listTasks(userId: string): Promise<TaskSummary[]> {
    const list = await this.taskRepository.listByUser(userId);
    return list.map(toTaskSummary);
  }

  async getTask(userId: string, taskId: string): Promise<TaskSummary> {
    const rec = await this.taskRepository.findByIdForUser(taskId, userId);
    if (!rec) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found.');
    }
    return toTaskSummary(rec);
  }

  async pauseTask(userId: string, taskId: string): Promise<TaskSummary> {
    return this.transitionUserTask(userId, taskId, 'PAUSED_FOR_USER', 'Task paused by user');
  }

  async resumeTask(userId: string, taskId: string): Promise<TaskSummary> {
    const updated = await this.transitionUserTask(
      userId,
      taskId,
      'RECOVERING',
      'Task resume requested by user',
    );
    if (this.queueProducer) {
      await this.queueProducer.enqueueTask({
        taskId: updated.taskId,
        action: 'RESUME',
        requestedAt: new Date().toISOString(),
      });
    }
    return updated;
  }

  async cancelTask(userId: string, taskId: string): Promise<TaskSummary> {
    return this.transitionUserTask(userId, taskId, 'CANCELLED', 'Task cancelled by user');
  }

  async listEvents(userId: string, taskId: string, sinceIso?: string): Promise<AutomationEvent[]> {
    const rec = await this.taskRepository.findByIdForUser(taskId, userId);
    if (!rec) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found.');
    }
    return this.eventRepository.listByTaskForUser(taskId, userId, sinceIso);
  }

  // ---- Authenticated worker operations ----

  async claimTaskForWorker(
    taskId: string,
    workerId: string,
    browserSessionId?: string,
  ): Promise<TaskSummary> {
    const claimed = await this.taskRepository.claimByWorker({
      taskId,
      workerId,
      ...(browserSessionId ? { browserSessionId } : {}),
    });
    if (!claimed) {
      throw new AppError(409, 'CONFLICT', 'Task is not available to claim.');
    }
    await this.eventRepository.append(claimed.userId, {
      taskId: claimed.taskId,
      type: 'task.status_changed',
      occurredAt: new Date().toISOString(),
      status: claimed.status,
      summary: 'Task claimed by browser worker',
    });
    return toTaskSummary(claimed);
  }

  async updateTaskStatusFromWorker(
    taskId: string,
    input: {
      status: TaskStatus;
      currentStep?: number;
      totalSteps?: number | null;
      safeFailureMessage?: string;
      summary?: string;
    },
  ): Promise<TaskSummary> {
    const existing = await this.taskRepository.findById(taskId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found.');
    }
    if (!canTransitionTaskStatus(existing.status, input.status)) {
      throw new AppError(
        409,
        'CONFLICT',
        `Invalid task transition from ${existing.status} to ${input.status}.`,
      );
    }
    const updated = await this.taskRepository.updateFromWorker({
      taskId,
      status: input.status,
      ...(input.currentStep !== undefined ? { currentStep: input.currentStep } : {}),
      ...(input.totalSteps !== undefined ? { totalSteps: input.totalSteps } : {}),
      ...(input.safeFailureMessage !== undefined
        ? { safeFailureMessage: input.safeFailureMessage }
        : {}),
    });
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found.');
    }
    await this.eventRepository.append(updated.userId, {
      taskId: updated.taskId,
      type:
        input.status === 'READY_FOR_REVIEW'
          ? 'task.ready_for_review'
          : input.status === 'PAUSED_FOR_USER'
            ? 'task.needs_user_action'
            : input.status === 'FAILED'
              ? 'task.failed'
              : 'task.status_changed',
      occurredAt: new Date().toISOString(),
      stepIndex: updated.currentStep,
      status: updated.status,
      summary: input.summary ?? `Task status updated to ${updated.status}`,
    });
    return toTaskSummary(updated);
  }

  async saveWorkerCheckpoint(
    taskId: string,
    input: Omit<TaskCheckpoint, 'taskId' | 'applicationUrl' | 'lastCheckpointAt' | 'expiresAt'>,
  ): Promise<TaskCheckpoint> {
    const existing = await this.taskRepository.findById(taskId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found.');
    }
    const now = new Date();
    return this.checkpointRepository.save({
      taskId,
      version: input.version,
      status: input.status,
      applicationUrl: existing.applicationUrl,
      currentStep: input.currentStep,
      totalSteps: input.totalSteps,
      steps: input.steps,
      completedFieldIds: input.completedFieldIds,
      browserSessionId: input.browserSessionId,
      lastCheckpointAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
      ...(input.safeFailureMessage ? { safeFailureMessage: input.safeFailureMessage } : {}),
    });
  }

  async resolveProfileValuesForWorker(
    taskId: string,
    keys: readonly string[],
  ): Promise<Record<string, string | boolean>> {
    const task = await this.taskRepository.findById(taskId);
    if (!task) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found.');
    }
    const profile = await this.profileRepository.findByUserId(task.userId);
    if (!profile) {
      return {};
    }
    const resolved: Record<string, string | boolean> = {};
    for (const key of keys.slice(0, 50)) {
      const result = resolveAllowedProfileValue(profile, key);
      if (result.resolved && result.value !== undefined) {
        resolved[key] = result.value;
      }
    }
    return resolved;
  }

  async getApprovalForWorker(taskId: string) {
    const task = await this.taskRepository.findById(taskId);
    if (!task) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found.');
    }
    return {
      taskId: task.taskId,
      status: task.status,
      reviewVersion: task.reviewVersion,
      approval: task.approval,
      submission: task.submission,
    };
  }

  private async transitionUserTask(
    userId: string,
    taskId: string,
    nextStatus: TaskStatus,
    summary: string,
  ): Promise<TaskSummary> {
    const existing = await this.taskRepository.findByIdForUser(taskId, userId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found.');
    }
    if (!canTransitionTaskStatus(existing.status, nextStatus)) {
      throw new AppError(
        409,
        'CONFLICT',
        `Cannot transition task from ${existing.status} to ${nextStatus}.`,
      );
    }
    const updated = await this.taskRepository.updateStatusForUser({
      taskId,
      userId,
      status: nextStatus,
    });
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found.');
    }
    await this.eventRepository.append(userId, {
      taskId: updated.taskId,
      type: 'task.status_changed',
      occurredAt: new Date().toISOString(),
      status: nextStatus,
      summary,
    });
    return toTaskSummary(updated);
  }
}
