import type { AutomationEvent } from '@applymate/shared-types';
import { Types } from 'mongoose';
import { TaskEventModel } from './models/task-event.model.js';
import { TelegramAccountModel, TelegramLinkCodeModel } from './models/telegram.model.js';

export interface TelegramLinkCodeRecord {
  id: string;
  userId: string;
  codeHash: string;
  expiresAt: Date;
  usedAt: Date | null;
}

export interface TelegramAccountRecord {
  userId: string;
  telegramUserId: string;
  linkedAt: Date;
}

export interface TelegramRepository {
  createLinkCode(input: {
    userId: string;
    codeHash: string;
    expiresAt: Date;
  }): Promise<TelegramLinkCodeRecord>;
  redeemLinkCodeAtomic(codeHash: string, now: Date): Promise<TelegramLinkCodeRecord | null>;
  upsertAccountLink(
    userId: string,
    telegramUserId: string,
    linkedAt: Date,
  ): Promise<TelegramAccountRecord>;
  findAccountByUserId(userId: string): Promise<TelegramAccountRecord | null>;
  findAccountByTelegramUserId(telegramUserId: string): Promise<TelegramAccountRecord | null>;
  unlinkByUserId(userId: string): Promise<boolean>;
}

export class MongooseTelegramRepository implements TelegramRepository {
  async createLinkCode(input: {
    userId: string;
    codeHash: string;
    expiresAt: Date;
  }): Promise<TelegramLinkCodeRecord> {
    const created = await TelegramLinkCodeModel.create({
      userId: new Types.ObjectId(input.userId),
      codeHash: input.codeHash,
      expiresAt: input.expiresAt,
      usedAt: null,
      createdAt: new Date(),
    });
    return {
      id: created._id.toHexString(),
      userId: created.userId.toHexString(),
      codeHash: created.codeHash,
      expiresAt: created.expiresAt,
      usedAt: created.usedAt,
    };
  }

  async redeemLinkCodeAtomic(codeHash: string, now: Date): Promise<TelegramLinkCodeRecord | null> {
    const doc = await TelegramLinkCodeModel.findOneAndUpdate(
      {
        codeHash,
        usedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { usedAt: now } },
      { new: true },
    )
      .lean()
      .exec();
    if (!doc) return null;
    return {
      id: doc._id.toHexString(),
      userId: doc.userId.toHexString(),
      codeHash: doc.codeHash,
      expiresAt: doc.expiresAt,
      usedAt: doc.usedAt,
    };
  }

  async upsertAccountLink(
    userId: string,
    telegramUserId: string,
    linkedAt: Date,
  ): Promise<TelegramAccountRecord> {
    const userObjId = new Types.ObjectId(userId);
    await TelegramAccountModel.deleteMany({
      $or: [{ userId: userObjId }, { telegramUserId }],
    }).exec();
    const created = await TelegramAccountModel.create({
      userId: userObjId,
      telegramUserId,
      linkedAt,
    });
    return {
      userId: created.userId.toHexString(),
      telegramUserId: created.telegramUserId,
      linkedAt: created.linkedAt,
    };
  }

  async findAccountByUserId(userId: string): Promise<TelegramAccountRecord | null> {
    if (!Types.ObjectId.isValid(userId)) return null;
    const doc = await TelegramAccountModel.findOne({ userId: new Types.ObjectId(userId) })
      .lean()
      .exec();
    if (!doc) return null;
    return {
      userId: doc.userId.toHexString(),
      telegramUserId: doc.telegramUserId,
      linkedAt: doc.linkedAt,
    };
  }

  async findAccountByTelegramUserId(telegramUserId: string): Promise<TelegramAccountRecord | null> {
    const doc = await TelegramAccountModel.findOne({ telegramUserId }).lean().exec();
    if (!doc) return null;
    return {
      userId: doc.userId.toHexString(),
      telegramUserId: doc.telegramUserId,
      linkedAt: doc.linkedAt,
    };
  }

  async unlinkByUserId(userId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(userId)) return false;
    const res = await TelegramAccountModel.deleteOne({ userId: new Types.ObjectId(userId) }).exec();
    return res.deletedCount === 1;
  }
}

export interface TaskEventRepository {
  append(userId: string, event: AutomationEvent): Promise<void>;
  listByTaskForUser(
    taskId: string,
    userId: string,
    sinceIso?: string,
    limit?: number,
  ): Promise<AutomationEvent[]>;
}

export class MongooseTaskEventRepository implements TaskEventRepository {
  async append(userId: string, event: AutomationEvent): Promise<void> {
    await TaskEventModel.create({
      taskId: event.taskId,
      userId,
      type: event.type,
      occurredAt: new Date(event.occurredAt),
      ...(event.stepIndex !== undefined ? { stepIndex: event.stepIndex } : {}),
      ...(event.fieldId ? { fieldId: event.fieldId } : {}),
      ...(event.status ? { status: event.status } : {}),
      summary: event.summary,
    });
  }

  async listByTaskForUser(
    taskId: string,
    userId: string,
    sinceIso?: string,
    limit = 100,
  ): Promise<AutomationEvent[]> {
    const query: Record<string, unknown> = { taskId, userId };
    if (sinceIso) {
      const parsed = new Date(sinceIso);
      if (!Number.isNaN(parsed.getTime())) {
        query.occurredAt = { $gt: parsed };
      }
    }
    const docs = await TaskEventModel.find(query)
      .sort({ occurredAt: 1 })
      .limit(limit)
      .lean()
      .exec();
    return docs.map((d) => ({
      taskId: d.taskId,
      type: d.type,
      occurredAt: d.occurredAt.toISOString(),
      ...(d.stepIndex !== undefined ? { stepIndex: d.stepIndex } : {}),
      ...(d.fieldId ? { fieldId: d.fieldId } : {}),
      ...(d.status ? { status: d.status as NonNullable<AutomationEvent['status']> } : {}),
      summary: d.summary,
    }));
  }
}
