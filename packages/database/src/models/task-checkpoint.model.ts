import { Schema, model, type Model } from 'mongoose';
import { TASK_STATUSES, type StepCheckpoint, type TaskStatus } from '@applymate/shared-types';

export interface TaskCheckpointDocument {
  taskId: string;
  version: number;
  status: TaskStatus;
  applicationUrl: string;
  currentStep: number;
  totalSteps: number | null;
  steps: StepCheckpoint[];
  completedFieldIds: string[];
  browserSessionId: string | null;
  lastCheckpointAt: Date;
  expiresAt: Date;
  safeFailureMessage?: string;
}

const taskCheckpointSchema = new Schema<TaskCheckpointDocument>(
  {
    taskId: {
      type: String,
      required: true,
      maxlength: 64,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
    },
    status: {
      type: String,
      enum: TASK_STATUSES,
      required: true,
    },
    applicationUrl: {
      type: String,
      required: true,
      maxlength: 2000,
    },
    currentStep: {
      type: Number,
      required: true,
      min: 0,
    },
    totalSteps: {
      type: Number,
      default: null,
    },
    steps: {
      type: Schema.Types.Mixed,
      default: () => [],
      required: true,
    },
    completedFieldIds: {
      type: [String],
      default: () => [],
      required: true,
    },
    browserSessionId: {
      type: String,
      default: null,
    },
    lastCheckpointAt: {
      type: Date,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    safeFailureMessage: {
      type: String,
      maxlength: 500,
    },
  },
  {
    collection: 'task_checkpoints',
    versionKey: false,
  },
);

taskCheckpointSchema.index({ taskId: 1, version: 1 }, { unique: true });
taskCheckpointSchema.index({ expiresAt: 1 });

export const TaskCheckpointModel: Model<TaskCheckpointDocument> =
  (globalThis as { __applymateTaskCheckpointModel?: Model<TaskCheckpointDocument> })
    .__applymateTaskCheckpointModel ||
  model<TaskCheckpointDocument>('TaskCheckpoint', taskCheckpointSchema);

(
  globalThis as { __applymateTaskCheckpointModel?: Model<TaskCheckpointDocument> }
).__applymateTaskCheckpointModel = TaskCheckpointModel;
