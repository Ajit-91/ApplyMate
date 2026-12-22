import { Schema, model, type Model, type Types } from 'mongoose';
import type { AutomationEventType } from '@applymate/shared-types';

export interface TaskEventDocument {
  _id: Types.ObjectId;
  taskId: string;
  userId: string;
  type: AutomationEventType;
  occurredAt: Date;
  stepIndex?: number;
  fieldId?: string;
  status?: string;
  summary: string;
}

const taskEventSchema = new Schema<TaskEventDocument>(
  {
    taskId: { type: String, required: true, maxlength: 64 },
    userId: { type: String, required: true, maxlength: 64 },
    type: { type: String, required: true, maxlength: 64 },
    occurredAt: { type: Date, required: true, default: () => new Date() },
    stepIndex: { type: Number },
    fieldId: { type: String, maxlength: 64 },
    status: { type: String, maxlength: 64 },
    summary: { type: String, required: true, maxlength: 300 },
  },
  { collection: 'task_events', versionKey: false },
);

taskEventSchema.index({ taskId: 1, occurredAt: 1 });
taskEventSchema.index({ userId: 1, occurredAt: -1 });

export const TaskEventModel: Model<TaskEventDocument> =
  (globalThis as { __applymateTaskEventModel?: Model<TaskEventDocument> })
    .__applymateTaskEventModel || model<TaskEventDocument>('TaskEvent', taskEventSchema);

(globalThis as { __applymateTaskEventModel?: Model<TaskEventDocument> }).__applymateTaskEventModel =
  TaskEventModel;
