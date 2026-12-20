import { Schema, model, type Model, type Types } from 'mongoose';
import {
  ALLOWED_RESUME_MIME_TYPES,
  MAX_RESUME_SIZE_BYTES,
  RESUME_STATUSES,
  type AllowedResumeMimeType,
  type ResumeStatus,
} from '@applymate/shared-types';

export interface ResumeDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  originalFilename: string;
  objectKey: string;
  bucket: string;
  mimeType: AllowedResumeMimeType;
  size: number;
  isDefault: boolean;
  status: ResumeStatus;
  etag: string | null;
  deleteAttempts: number;
  lastDeleteError: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const resumeSchema = new Schema<ResumeDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    objectKey: {
      type: String,
      required: true,
      unique: true,
      maxlength: 256,
    },
    bucket: {
      type: String,
      required: true,
      maxlength: 128,
    },
    mimeType: {
      type: String,
      enum: ALLOWED_RESUME_MIME_TYPES,
      required: true,
    },
    size: {
      type: Number,
      required: true,
      min: 1,
      max: MAX_RESUME_SIZE_BYTES,
    },
    isDefault: {
      type: Boolean,
      default: false,
      required: true,
    },
    status: {
      type: String,
      enum: RESUME_STATUSES,
      default: 'PENDING_UPLOAD',
      required: true,
    },
    etag: {
      type: String,
      default: null,
    },
    deleteAttempts: {
      type: Number,
      default: 0,
      required: true,
    },
    lastDeleteError: {
      type: String,
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'resumes',
    timestamps: true,
    versionKey: false,
  },
);

resumeSchema.index({ userId: 1, createdAt: -1 });
resumeSchema.index({ userId: 1, status: 1 });
resumeSchema.index({ status: 1, deleteAttempts: 1 });

export const ResumeModel: Model<ResumeDocument> =
  (globalThis as { __applymateResumeModel?: Model<ResumeDocument> }).__applymateResumeModel ||
  model<ResumeDocument>('Resume', resumeSchema);

(globalThis as { __applymateResumeModel?: Model<ResumeDocument> }).__applymateResumeModel =
  ResumeModel;
