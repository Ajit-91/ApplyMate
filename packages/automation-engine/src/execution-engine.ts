import type { Logger } from '@applymate/logger';
import type {
  AutomationEvent,
  DetectedField,
  FieldExecutionStatus,
  FormSnapshot,
  MappingSuggestion,
  StepCheckpoint,
  TaskCheckpoint,
  TaskFieldState,
  TaskStatus,
  UserProfile,
} from '@applymate/shared-types';
import type {
  CheckpointStore,
  EventPublisher,
  FieldReadbackResult,
  FormMappingProvider,
  FormPageDriver,
  ProfileDataProvider,
  ResumeFileProvider,
} from './ports.js';
import { SubmissionNotApprovedError, assertValidTaskTransition } from './state-machine.js';
import { normalizeValueForControl, resolveAllowedProfileValue } from './value-resolver.js';

const DEFAULT_MAX_STEPS = 10;
const DEFAULT_MAX_DYNAMIC_PASSES = 3;
const DEFAULT_CHECKPOINT_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_TRANSITION_TIMEOUT_MS = 5000;

export interface FormExecutionEngineDeps {
  profileProvider: ProfileDataProvider;
  resumeProvider?: ResumeFileProvider;
  mappingProvider: FormMappingProvider;
  checkpointStore: CheckpointStore;
  eventPublisher: EventPublisher;
  logger: Logger;
  maxSteps?: number;
  maxDynamicPasses?: number;
  checkpointTtlMs?: number;
  transitionTimeoutMs?: number;
  now?: () => Date;
}

export interface ExecutionInput {
  taskId: string;
  userId: string;
  applicationUrl: string;
  driver: FormPageDriver;
  browserSessionId?: string;
  selectedResumeId?: string;
}

export interface ExecutionResult {
  taskId: string;
  status: TaskStatus;
  checkpoint: TaskCheckpoint;
  unresolvedFieldIds: string[];
}

function valuesMatch(
  field: DetectedField,
  expected: string | boolean,
  actual: FieldReadbackResult,
): boolean {
  if (field.type === 'checkbox') {
    return actual.checked === Boolean(expected);
  }
  if (field.type === 'radio') {
    return actual.filled && (actual.value === undefined || actual.value === String(expected));
  }
  if (field.type === 'select') {
    return actual.filled && (actual.value ?? '').toLowerCase() === String(expected).toLowerCase();
  }
  if (actual.value === undefined) {
    return actual.filled;
  }
  return actual.value.trim() === String(expected).trim();
}

/**
 * Reusable, UI/HTTP/Telegram-independent form execution engine.
 *
 * Security invariants:
 * - Never clicks a final submit button (stops at READY_FOR_REVIEW).
 * - Never stores raw profile values, passwords, OTPs, or cookies in checkpoints or events.
 * - Re-inspects the actual DOM and re-resolves current profile values on resume after browser loss.
 * - Bounds step transitions and dynamic reinspection loops.
 */
export class FormExecutionEngine {
  private readonly profileProvider: ProfileDataProvider;
  private readonly resumeProvider: ResumeFileProvider | undefined;
  private readonly mappingProvider: FormMappingProvider;
  private readonly checkpointStore: CheckpointStore;
  private readonly eventPublisher: EventPublisher;
  private readonly logger: Logger;
  private readonly maxSteps: number;
  private readonly maxDynamicPasses: number;
  private readonly checkpointTtlMs: number;
  private readonly transitionTimeoutMs: number;
  private readonly now: () => Date;

  constructor(deps: FormExecutionEngineDeps) {
    this.profileProvider = deps.profileProvider;
    this.resumeProvider = deps.resumeProvider;
    this.mappingProvider = deps.mappingProvider;
    this.checkpointStore = deps.checkpointStore;
    this.eventPublisher = deps.eventPublisher;
    this.logger = deps.logger;
    this.maxSteps = deps.maxSteps ?? DEFAULT_MAX_STEPS;
    this.maxDynamicPasses = deps.maxDynamicPasses ?? DEFAULT_MAX_DYNAMIC_PASSES;
    this.checkpointTtlMs = deps.checkpointTtlMs ?? DEFAULT_CHECKPOINT_TTL_MS;
    this.transitionTimeoutMs = deps.transitionTimeoutMs ?? DEFAULT_TRANSITION_TIMEOUT_MS;
    this.now = deps.now ?? (() => new Date());
  }

  async run(input: ExecutionInput): Promise<ExecutionResult> {
    const startCheckpoint = this.createInitialCheckpoint(input);
    return this.executeLoop(input, startCheckpoint, new Set<string>(), new Map());
  }

  async resume(input: ExecutionInput): Promise<ExecutionResult> {
    const existing = await this.checkpointStore.loadLatest(input.taskId);
    if (!existing) {
      return this.run(input);
    }

    if (new Date(existing.expiresAt).getTime() <= this.now().getTime()) {
      const expired = await this.transitionAndCheckpoint(existing, 'EXPIRED', {
        safeFailureMessage: 'Checkpoint expired before task could resume.',
      });
      return {
        taskId: input.taskId,
        status: 'EXPIRED',
        checkpoint: expired,
        unresolvedFieldIds: [],
      };
    }

    let current = existing;
    if (current.status !== 'RECOVERING') {
      current = await this.transitionAndCheckpoint(current, 'RECOVERING', {
        browserSessionId: input.browserSessionId ?? null,
      });
    }

    // Index previously mapped profileKeys (never raw values!) so resume can skip unnecessary
    // remapping while still re-resolving fresh profile values and re-inspecting actual DOM.
    const priorMappings = new Map<string, MappingSuggestion>();
    for (const step of existing.steps) {
      for (const f of step.fields) {
        if (f.profileKey && f.mappingKind !== 'UNRESOLVED') {
          priorMappings.set(f.fieldId, {
            fieldId: f.fieldId,
            profileKey: f.profileKey,
            mappingKind: f.mappingKind,
            confidence: 1,
            requiresReview: f.requiresReview,
          });
        }
      }
    }

    return this.executeLoop(input, current, new Set<string>(), priorMappings);
  }

  private createInitialCheckpoint(input: ExecutionInput): TaskCheckpoint {
    const now = this.now();
    return {
      taskId: input.taskId,
      version: 0,
      status: 'STARTING',
      applicationUrl: input.applicationUrl,
      currentStep: 0,
      totalSteps: null,
      steps: [],
      completedFieldIds: [],
      browserSessionId: input.browserSessionId ?? null,
      lastCheckpointAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + this.checkpointTtlMs).toISOString(),
    };
  }

  private async emit(event: Omit<AutomationEvent, 'occurredAt'>): Promise<void> {
    await this.eventPublisher.publish({
      ...event,
      occurredAt: this.now().toISOString(),
    });
  }

  private async saveCheckpoint(checkpoint: TaskCheckpoint): Promise<TaskCheckpoint> {
    const now = this.now();
    const next: TaskCheckpoint = {
      ...checkpoint,
      version: checkpoint.version + 1,
      lastCheckpointAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + this.checkpointTtlMs).toISOString(),
    };
    return this.checkpointStore.save(next);
  }

  private async transitionAndCheckpoint(
    checkpoint: TaskCheckpoint,
    nextStatus: TaskStatus,
    patch?: Partial<TaskCheckpoint>,
  ): Promise<TaskCheckpoint> {
    assertValidTaskTransition(checkpoint.status, nextStatus);
    const updated = await this.saveCheckpoint({
      ...checkpoint,
      ...patch,
      status: nextStatus,
    });
    await this.emit({
      taskId: updated.taskId,
      type: 'task.status_changed',
      stepIndex: updated.currentStep,
      status: nextStatus,
      summary: `Task transitioned to ${nextStatus}`,
    });
    return updated;
  }

  private async executeLoop(
    input: ExecutionInput,
    initialCheckpoint: TaskCheckpoint,
    visitedStepKeys: Set<string>,
    priorMappings: Map<string, MappingSuggestion>,
  ): Promise<ExecutionResult> {
    let checkpoint = initialCheckpoint;
    const profile = await this.profileProvider.getProfile(input.userId);
    const unresolvedSet = new Set<string>();

    try {
      for (let stepCounter = 0; stepCounter < this.maxSteps; stepCounter += 1) {
        checkpoint = await this.transitionAndCheckpoint(checkpoint, 'INSPECTING');
        let snapshot = await input.driver.inspectForm();

        if (visitedStepKeys.has(snapshot.stepKey)) {
          checkpoint = await this.transitionAndCheckpoint(checkpoint, 'PAUSED_FOR_USER', {
            safeFailureMessage: 'Detected repeated form step; paused to prevent navigation loop.',
          });
          await this.emit({
            taskId: input.taskId,
            type: 'task.needs_user_action',
            stepIndex: checkpoint.currentStep,
            summary: 'Repeated form step detected; user review needed.',
          });
          return {
            taskId: input.taskId,
            status: checkpoint.status,
            checkpoint,
            unresolvedFieldIds: [...unresolvedSet],
          };
        }

        visitedStepKeys.add(snapshot.stepKey);
        const stepIndex = checkpoint.steps.findIndex((s) => s.stepKey === snapshot.stepKey);
        const activeStepIndex = stepIndex >= 0 ? stepIndex : checkpoint.steps.length;

        await this.emit({
          taskId: input.taskId,
          type: 'step.detected',
          stepIndex: activeStepIndex,
          summary: `Detected step with ${snapshot.fields.length} visible field(s)`,
        });

        // Password field indicates login/account step -> pause for user intervention.
        if (snapshot.hasPasswordField) {
          const stepRecord: StepCheckpoint = {
            stepIndex: activeStepIndex,
            stepKey: snapshot.stepKey,
            status: 'NEEDS_USER_ACTION',
            fieldIds: snapshot.fields.map((f) => f.fieldId),
            completedFieldIds: [],
            fields: snapshot.fields.map((f) => ({
              fieldId: f.fieldId,
              stepKey: snapshot.stepKey,
              label: f.label,
              fieldType: f.type,
              required: f.required,
              profileKey: null,
              mappingKind: 'UNRESOLVED',
              status: 'NEEDS_USER_ACTION',
              requiresReview: true,
              reason: f.type === 'password' ? 'PASSWORD_FIELD_LOGIN_REQUIRED' : 'PAUSED_ON_LOGIN',
            })),
          };
          checkpoint = await this.transitionAndCheckpoint(checkpoint, 'PAUSED_FOR_USER', {
            currentStep: activeStepIndex,
            steps: upsertStep(checkpoint.steps, stepRecord),
            safeFailureMessage: 'Password or login field detected; user intervention required.',
          });
          await this.emit({
            taskId: input.taskId,
            type: 'task.needs_user_action',
            stepIndex: activeStepIndex,
            summary: 'Login/password step detected; paused for user.',
          });
          return {
            taskId: input.taskId,
            status: checkpoint.status,
            checkpoint,
            unresolvedFieldIds: [...unresolvedSet],
          };
        }

        // Dynamic field execution passes within the same step.
        const stepFieldStates = new Map<string, TaskFieldState>();
        const completedInStep = new Set<string>();
        const attemptedFields = new Set<string>();

        for (let pass = 0; pass < this.maxDynamicPasses; pass += 1) {
          const unattempted = snapshot.fields.filter((f) => !attemptedFields.has(f.fieldId));
          if (unattempted.length === 0) {
            break;
          }

          checkpoint = await this.transitionAndCheckpoint(checkpoint, 'MAPPING', {
            currentStep: activeStepIndex,
          });

          const mappingResult = await this.mapFieldsForSnapshot(snapshot, priorMappings);
          const mappingById = new Map(mappingResult.suggestions.map((m) => [m.fieldId, m]));

          checkpoint = await this.transitionAndCheckpoint(checkpoint, 'FILLING', {
            currentStep: activeStepIndex,
          });

          let triggeredDynamicChange = false;
          for (const field of unattempted) {
            attemptedFields.add(field.fieldId);
            const state = await this.processSingleField({
              taskId: input.taskId,
              stepKey: snapshot.stepKey,
              stepIndex: activeStepIndex,
              field,
              suggestion: mappingById.get(field.fieldId),
              profile,
              driver: input.driver,
              userId: input.userId,
              selectedResumeId: input.selectedResumeId,
            });
            stepFieldStates.set(field.fieldId, state);

            if (state.status === 'VERIFIED') {
              completedInStep.add(field.fieldId);
              if (field.type === 'select' || field.type === 'radio' || field.type === 'checkbox') {
                triggeredDynamicChange = true;
              }
            } else if (state.status === 'NEEDS_USER_ACTION' || state.status === 'FAILED') {
              unresolvedSet.add(field.fieldId);
            }
          }

          if (!triggeredDynamicChange) {
            break;
          }

          const reinspected = await input.driver.reinspectForm(snapshot);
          snapshot = reinspected.snapshot;
          if (reinspected.diff.addedFieldIds.length === 0) {
            break;
          }
          // Stay in loop to map & fill newly revealed conditional fields.
          checkpoint = await this.transitionAndCheckpoint(checkpoint, 'INSPECTING', {
            currentStep: activeStepIndex,
          });
        }

        // Verification transition & step checkpoint
        checkpoint = await this.transitionAndCheckpoint(checkpoint, 'VERIFYING', {
          currentStep: activeStepIndex,
        });

        const stepFieldsList = [...stepFieldStates.values()];
        const hasBlockingRequired = snapshot.fields.some((f) => {
          if (!f.required) return false;
          const st = stepFieldStates.get(f.fieldId);
          return !st || st.status !== 'VERIFIED';
        });

        const stepCheckpoint: StepCheckpoint = {
          stepIndex: activeStepIndex,
          stepKey: snapshot.stepKey,
          status: hasBlockingRequired ? 'NEEDS_USER_ACTION' : 'COMPLETED',
          fieldIds: snapshot.fields.map((f) => f.fieldId),
          completedFieldIds: [...completedInStep],
          fields: stepFieldsList,
        };

        const mergedCompleted = new Set(checkpoint.completedFieldIds);
        for (const id of completedInStep) {
          mergedCompleted.add(id);
        }

        checkpoint = await this.saveCheckpoint({
          ...checkpoint,
          currentStep: activeStepIndex,
          steps: upsertStep(checkpoint.steps, stepCheckpoint),
          completedFieldIds: [...mergedCompleted],
        });

        const nextButton = snapshot.buttons.find(
          (b) => b.kind === 'next' && b.visible && !b.disabled,
        );
        const submitButton = snapshot.buttons.find(
          (b) => b.kind === 'submit' && b.visible && !b.disabled,
        );

        // If no Next button remains (or we reached a Submit step), STOP safely at READY_FOR_REVIEW.
        // Never click a final submit button in Phase 6!
        if (!nextButton || submitButton) {
          if (nextButton && submitButton) {
            // Ambiguous step with both Next and Submit -> stop for review rather than guess.
            this.logger.warn(
              { taskId: input.taskId, stepIndex: activeStepIndex },
              'Step contains both Next and Submit buttons; stopping for review',
            );
          }
          checkpoint = await this.transitionAndCheckpoint(checkpoint, 'READY_FOR_REVIEW', {
            currentStep: activeStepIndex,
            totalSteps: checkpoint.steps.length,
          });
          await this.emit({
            taskId: input.taskId,
            type: 'task.ready_for_review',
            stepIndex: activeStepIndex,
            summary: `Form ready for review (${checkpoint.completedFieldIds.length} verified, ${unresolvedSet.size} unresolved)`,
          });
          return {
            taskId: input.taskId,
            status: 'READY_FOR_REVIEW',
            checkpoint,
            unresolvedFieldIds: [...unresolvedSet],
          };
        }

        if (hasBlockingRequired) {
          checkpoint = await this.transitionAndCheckpoint(checkpoint, 'PAUSED_FOR_USER', {
            currentStep: activeStepIndex,
            safeFailureMessage:
              'Required field(s) remain unresolved on current step before advancing.',
          });
          await this.emit({
            taskId: input.taskId,
            type: 'task.needs_user_action',
            stepIndex: activeStepIndex,
            summary: 'Required field(s) need user input before advancing.',
          });
          return {
            taskId: input.taskId,
            status: 'PAUSED_FOR_USER',
            checkpoint,
            unresolvedFieldIds: [...unresolvedSet],
          };
        }

        // Advance safely via Next button only (never Submit!).
        if (nextButton.kind !== 'next') {
          throw new SubmissionNotApprovedError();
        }
        await input.driver.clickButton(nextButton);
        await input.driver.waitForTransition(snapshot.stepKey, this.transitionTimeoutMs);
      }

      checkpoint = await this.transitionAndCheckpoint(checkpoint, 'PAUSED_FOR_USER', {
        safeFailureMessage: 'Maximum step limit reached; paused for user review.',
      });
      return {
        taskId: input.taskId,
        status: 'PAUSED_FOR_USER',
        checkpoint,
        unresolvedFieldIds: [...unresolvedSet],
      };
    } catch (error) {
      const safeMessage =
        error instanceof SubmissionNotApprovedError
          ? 'Refused unapproved submission action.'
          : 'Execution interrupted; latest checkpoint preserved for recovery.';
      this.logger.warn(
        {
          taskId: input.taskId,
          errorName: error instanceof Error ? error.name : 'UnknownError',
          event: 'engine.execution_failed',
        },
        'Form execution engine stopped safely',
      );
      checkpoint = await this.transitionAndCheckpoint(checkpoint, 'FAILED', {
        safeFailureMessage: safeMessage,
      });
      await this.emit({
        taskId: input.taskId,
        type: 'task.failed',
        stepIndex: checkpoint.currentStep,
        summary: safeMessage,
      });
      return {
        taskId: input.taskId,
        status: 'FAILED',
        checkpoint,
        unresolvedFieldIds: [...unresolvedSet],
      };
    }
  }

  private async mapFieldsForSnapshot(
    snapshot: FormSnapshot,
    priorMappings: Map<string, MappingSuggestion>,
  ) {
    const missingFromCache = snapshot.fields.some(
      (f) => f.supported && !f.disabled && !f.readOnly && !priorMappings.has(f.fieldId),
    );
    if (!missingFromCache && priorMappings.size > 0) {
      return {
        suggestions: snapshot.fields
          .map((f) => priorMappings.get(f.fieldId))
          .filter((s): s is MappingSuggestion => Boolean(s)),
        rejectedCount: 0,
        telemetry: { provider: 'checkpoint-cache', model: 'none', latencyMs: 0 },
      };
    }

    const result = await this.mappingProvider.mapFormSnapshot(snapshot);
    for (const s of result.suggestions) {
      if (s.profileKey && s.mappingKind !== 'UNRESOLVED') {
        priorMappings.set(s.fieldId, s);
      }
    }
    return result;
  }

  private async processSingleField(params: {
    taskId: string;
    stepKey: string;
    stepIndex: number;
    field: DetectedField;
    suggestion: MappingSuggestion | undefined;
    profile: UserProfile;
    driver: FormPageDriver;
    userId: string;
    selectedResumeId: string | undefined;
  }): Promise<TaskFieldState> {
    const { field, suggestion, profile, driver } = params;

    const finish = async (
      status: FieldExecutionStatus,
      meta: {
        profileKey: string | null;
        mappingKind: TaskFieldState['mappingKind'];
        requiresReview: boolean;
        reason?: string;
      },
    ): Promise<TaskFieldState> => {
      await this.emit({
        taskId: params.taskId,
        type: 'field.updated',
        stepIndex: params.stepIndex,
        fieldId: field.fieldId,
        status,
        summary: meta.reason ? `Field ${status}: ${meta.reason}` : `Field ${status}`,
      });
      return {
        fieldId: field.fieldId,
        stepKey: params.stepKey,
        label: field.label,
        fieldType: field.type,
        required: field.required,
        profileKey: meta.profileKey,
        mappingKind: meta.mappingKind,
        status,
        requiresReview: meta.requiresReview,
        ...(meta.reason ? { reason: meta.reason } : {}),
      };
    };

    if (!field.supported || field.disabled || field.readOnly) {
      return finish('NEEDS_USER_ACTION', {
        profileKey: null,
        mappingKind: 'UNRESOLVED',
        requiresReview: true,
        reason: field.unsupportedReason ?? 'CONTROL_NOT_EDITABLE',
      });
    }

    // Resume file input handling (never sends resume bytes to AI).
    if (field.type === 'file') {
      if (!params.selectedResumeId || !this.resumeProvider) {
        return finish('NEEDS_USER_ACTION', {
          profileKey: null,
          mappingKind: 'UNRESOLVED',
          requiresReview: true,
          reason: 'RESUME_NOT_SELECTED',
        });
      }

      const currentRead = await driver.readFieldValue(field);
      if (currentRead.fileCount && currentRead.fileCount > 0) {
        return finish('VERIFIED', {
          profileKey: 'resume.selected',
          mappingKind: 'DIRECT',
          requiresReview: false,
        });
      }

      const handle = await this.resumeProvider.getResumeFileHandle(
        params.userId,
        params.selectedResumeId,
      );
      try {
        await driver.uploadFile(field, handle.filePath);
        const verify = await driver.readFieldValue(field);
        if (verify.fileCount && verify.fileCount > 0) {
          return finish('VERIFIED', {
            profileKey: 'resume.selected',
            mappingKind: 'DIRECT',
            requiresReview: false,
          });
        }
        return finish('FAILED', {
          profileKey: 'resume.selected',
          mappingKind: 'DIRECT',
          requiresReview: true,
          reason: 'UPLOAD_VERIFICATION_FAILED',
        });
      } finally {
        await handle.cleanup();
      }
    }

    if (!suggestion || suggestion.mappingKind === 'UNRESOLVED' || !suggestion.profileKey) {
      return finish('NEEDS_USER_ACTION', {
        profileKey: null,
        mappingKind: 'UNRESOLVED',
        requiresReview: true,
        reason: suggestion?.reviewReason ?? 'UNRESOLVED_MAPPING',
      });
    }

    const resolved = resolveAllowedProfileValue(profile, suggestion.profileKey);
    if (!resolved.resolved || resolved.value === undefined) {
      return finish('NEEDS_USER_ACTION', {
        profileKey: suggestion.profileKey,
        mappingKind: suggestion.mappingKind,
        requiresReview: true,
        reason: resolved.reason ?? 'VALUE_UNRESOLVED',
      });
    }

    const formatted = normalizeValueForControl(resolved.value, field.type, field.options);

    // Inspect actual DOM before filling so resume skips fields already matching current profile.
    const existingRead = await driver.readFieldValue(field);
    if (valuesMatch(field, formatted, existingRead)) {
      return finish('VERIFIED', {
        profileKey: suggestion.profileKey,
        mappingKind: suggestion.mappingKind,
        requiresReview: suggestion.requiresReview,
      });
    }

    await driver.fillField(field, formatted);
    const verifiedRead = await driver.readFieldValue(field);
    if (valuesMatch(field, formatted, verifiedRead)) {
      return finish('VERIFIED', {
        profileKey: suggestion.profileKey,
        mappingKind: suggestion.mappingKind,
        requiresReview: suggestion.requiresReview,
      });
    }

    return finish('FAILED', {
      profileKey: suggestion.profileKey,
      mappingKind: suggestion.mappingKind,
      requiresReview: true,
      reason: 'VALUE_VERIFICATION_MISMATCH',
    });
  }
}

function upsertStep(steps: readonly StepCheckpoint[], nextStep: StepCheckpoint): StepCheckpoint[] {
  const existingIdx = steps.findIndex((s) => s.stepKey === nextStep.stepKey);
  if (existingIdx < 0) {
    return [...steps, nextStep];
  }
  return steps.map((s, idx) => (idx === existingIdx ? nextStep : s));
}
