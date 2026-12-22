import { Schema, model, type Model, type Types } from 'mongoose';
import { AUDIT_ACTORS, type AuditActor } from '@applymate/shared-types';

export interface AuditEventDocument {
  _id: Types.ObjectId;
  userId: string;
  taskId: string;
  eventType: string;
  actor: AuditActor;
  occurredAt: Date;
  metadata: Record<string, string | number | boolean | null>;
}

const auditEventSchema = new Schema<AuditEventDocument>(
  {
    userId: {
      type: String,
      required: true,
      maxlength: 64,
    },
    taskId: {
      type: String,
      required: true,
      maxlength: 64,
    },
    eventType: {
      type: String,
      required: true,
      maxlength: 100,
    },
    actor: {
      type: String,
      enum: AUDIT_ACTORS,
      required: true,
    },
    occurredAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: () => ({}),
      required: true,
    },
  },
  {
    collection: 'audit_events',
    versionKey: false,
  },
);

auditEventSchema.index({ taskId: 1, occurredAt: -1 });
auditEventSchema.index({ userId: 1, occurredAt: -1 });

export const AuditEventModel: Model<AuditEventDocument> =
  (globalThis as { __applymateAuditEventModel?: Model<AuditEventDocument> })
    .__applymateAuditEventModel || model<AuditEventDocument>('AuditEvent', auditEventSchema);

(
  globalThis as { __applymateAuditEventModel?: Model<AuditEventDocument> }
).__applymateAuditEventModel = AuditEventModel;
