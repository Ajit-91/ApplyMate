import type { AllowedResumeMimeType, ResumePublic, ResumeStatus } from '@applymate/shared-types';
import { Types } from 'mongoose';
import { ResumeModel } from './models/resume.model.js';

export interface ResumeRecord extends ResumePublic {
  userId: string;
  objectKey: string;
  bucket: string;
  etag: string | null;
  deleteAttempts: number;
  lastDeleteError: string | null;
  deletedAt: string | null;
}

export interface CreateResumeInput {
  userId: string;
  name: string;
  originalFilename: string;
  objectKey: string;
  bucket: string;
  mimeType: AllowedResumeMimeType;
  size: number;
}

export interface ResumeRepository {
  create(input: CreateResumeInput): Promise<ResumeRecord>;
  findByIdForUser(resumeId: string, userId: string): Promise<ResumeRecord | null>;
  listActiveByUser(userId: string): Promise<ResumeRecord[]>;
  countReadyByUser(userId: string): Promise<number>;
  markReady(
    resumeId: string,
    userId: string,
    data: { size: number; etag: string | null; isDefault: boolean },
  ): Promise<ResumeRecord | null>;
  updateMetadata(
    resumeId: string,
    userId: string,
    data: { name?: string },
  ): Promise<ResumeRecord | null>;
  setDefaultForUser(resumeId: string, userId: string): Promise<ResumeRecord | null>;
  markDeletePending(resumeId: string, userId: string): Promise<ResumeRecord | null>;
  recordDeleteFailure(resumeId: string, attempts: number, safeErrorCode: string): Promise<void>;
  markDeleted(resumeId: string, deletedAt: Date, attempts: number): Promise<ResumeRecord | null>;
  findPendingDeletions(maxAttempts: number, limit: number): Promise<ResumeRecord[]>;
}

function toResumeRecord(doc: {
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
}): ResumeRecord {
  return {
    id: doc._id.toHexString(),
    userId: doc.userId.toHexString(),
    name: doc.name,
    originalFilename: doc.originalFilename,
    objectKey: doc.objectKey,
    bucket: doc.bucket,
    mimeType: doc.mimeType,
    size: doc.size,
    isDefault: doc.isDefault,
    status: doc.status,
    etag: doc.etag,
    deleteAttempts: doc.deleteAttempts,
    lastDeleteError: doc.lastDeleteError,
    deletedAt: doc.deletedAt ? doc.deletedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function toResumePublic(record: ResumeRecord): ResumePublic {
  return {
    id: record.id,
    name: record.name,
    originalFilename: record.originalFilename,
    mimeType: record.mimeType,
    size: record.size,
    isDefault: record.isDefault,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export class MongooseResumeRepository implements ResumeRepository {
  async create(input: CreateResumeInput): Promise<ResumeRecord> {
    const created = await ResumeModel.create({
      userId: new Types.ObjectId(input.userId),
      name: input.name,
      originalFilename: input.originalFilename,
      objectKey: input.objectKey,
      bucket: input.bucket,
      mimeType: input.mimeType,
      size: input.size,
      isDefault: false,
      status: 'PENDING_UPLOAD',
      etag: null,
      deleteAttempts: 0,
      lastDeleteError: null,
      deletedAt: null,
    });
    return toResumeRecord(created);
  }

  async findByIdForUser(resumeId: string, userId: string): Promise<ResumeRecord | null> {
    if (!Types.ObjectId.isValid(resumeId) || !Types.ObjectId.isValid(userId)) {
      return null;
    }
    const doc = await ResumeModel.findOne({
      _id: new Types.ObjectId(resumeId),
      userId: new Types.ObjectId(userId),
    })
      .lean()
      .exec();
    return doc ? toResumeRecord(doc) : null;
  }

  async listActiveByUser(userId: string): Promise<ResumeRecord[]> {
    if (!Types.ObjectId.isValid(userId)) {
      return [];
    }
    const docs = await ResumeModel.find({
      userId: new Types.ObjectId(userId),
      status: { $ne: 'DELETED' },
    })
      .sort({ isDefault: -1, createdAt: -1 })
      .lean()
      .exec();
    return docs.map(toResumeRecord);
  }

  async countReadyByUser(userId: string): Promise<number> {
    if (!Types.ObjectId.isValid(userId)) {
      return 0;
    }
    return ResumeModel.countDocuments({
      userId: new Types.ObjectId(userId),
      status: 'READY',
    }).exec();
  }

  async markReady(
    resumeId: string,
    userId: string,
    data: { size: number; etag: string | null; isDefault: boolean },
  ): Promise<ResumeRecord | null> {
    if (!Types.ObjectId.isValid(resumeId) || !Types.ObjectId.isValid(userId)) {
      return null;
    }
    const doc = await ResumeModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(resumeId),
        userId: new Types.ObjectId(userId),
        status: 'PENDING_UPLOAD',
      },
      {
        $set: {
          status: 'READY',
          size: data.size,
          etag: data.etag,
          isDefault: data.isDefault,
        },
      },
      { new: true },
    )
      .lean()
      .exec();
    return doc ? toResumeRecord(doc) : null;
  }

  async updateMetadata(
    resumeId: string,
    userId: string,
    data: { name?: string },
  ): Promise<ResumeRecord | null> {
    if (!Types.ObjectId.isValid(resumeId) || !Types.ObjectId.isValid(userId)) {
      return null;
    }
    const update: Record<string, unknown> = {};
    if (data.name !== undefined) {
      update.name = data.name;
    }
    const doc = await ResumeModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(resumeId),
        userId: new Types.ObjectId(userId),
        status: { $in: ['PENDING_UPLOAD', 'READY'] },
      },
      { $set: update },
      { new: true, runValidators: true },
    )
      .lean()
      .exec();
    return doc ? toResumeRecord(doc) : null;
  }

  async setDefaultForUser(resumeId: string, userId: string): Promise<ResumeRecord | null> {
    if (!Types.ObjectId.isValid(resumeId) || !Types.ObjectId.isValid(userId)) {
      return null;
    }
    const userObjId = new Types.ObjectId(userId);
    const targetObjId = new Types.ObjectId(resumeId);
    const exists = await ResumeModel.exists({
      _id: targetObjId,
      userId: userObjId,
      status: 'READY',
    }).exec();
    if (!exists) {
      return null;
    }

    await ResumeModel.updateMany(
      { userId: userObjId, _id: { $ne: targetObjId }, isDefault: true },
      { $set: { isDefault: false } },
    ).exec();

    const doc = await ResumeModel.findOneAndUpdate(
      { _id: targetObjId, userId: userObjId, status: 'READY' },
      { $set: { isDefault: true } },
      { new: true },
    )
      .lean()
      .exec();
    return doc ? toResumeRecord(doc) : null;
  }

  async markDeletePending(resumeId: string, userId: string): Promise<ResumeRecord | null> {
    if (!Types.ObjectId.isValid(resumeId) || !Types.ObjectId.isValid(userId)) {
      return null;
    }
    const doc = await ResumeModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(resumeId),
        userId: new Types.ObjectId(userId),
        status: { $ne: 'DELETED' },
      },
      {
        $set: {
          status: 'DELETE_PENDING',
          isDefault: false,
        },
      },
      { new: true },
    )
      .lean()
      .exec();
    return doc ? toResumeRecord(doc) : null;
  }

  async recordDeleteFailure(
    resumeId: string,
    attempts: number,
    safeErrorCode: string,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(resumeId)) {
      return;
    }
    await ResumeModel.updateOne(
      { _id: new Types.ObjectId(resumeId) },
      {
        $set: {
          deleteAttempts: attempts,
          lastDeleteError: safeErrorCode.slice(0, 64),
        },
      },
    ).exec();
  }

  async markDeleted(
    resumeId: string,
    deletedAt: Date,
    attempts: number,
  ): Promise<ResumeRecord | null> {
    if (!Types.ObjectId.isValid(resumeId)) {
      return null;
    }
    const doc = await ResumeModel.findOneAndUpdate(
      { _id: new Types.ObjectId(resumeId) },
      {
        $set: {
          status: 'DELETED',
          isDefault: false,
          deletedAt,
          deleteAttempts: attempts,
          lastDeleteError: null,
        },
      },
      { new: true },
    )
      .lean()
      .exec();
    return doc ? toResumeRecord(doc) : null;
  }

  async findPendingDeletions(maxAttempts: number, limit: number): Promise<ResumeRecord[]> {
    const docs = await ResumeModel.find({
      status: 'DELETE_PENDING',
      deleteAttempts: { $lt: maxAttempts },
    })
      .sort({ updatedAt: 1 })
      .limit(limit)
      .lean()
      .exec();
    return docs.map(toResumeRecord);
  }
}
