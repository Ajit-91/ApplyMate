import { Schema, model, type Model, type Types } from 'mongoose';

export interface TelegramLinkCodeDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  codeHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

const telegramLinkCodeSchema = new Schema<TelegramLinkCodeDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    codeHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  { collection: 'telegram_link_codes', versionKey: false },
);

telegramLinkCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const TelegramLinkCodeModel: Model<TelegramLinkCodeDocument> =
  (globalThis as { __applymateTelegramLinkCodeModel?: Model<TelegramLinkCodeDocument> })
    .__applymateTelegramLinkCodeModel ||
  model<TelegramLinkCodeDocument>('TelegramLinkCode', telegramLinkCodeSchema);

(
  globalThis as { __applymateTelegramLinkCodeModel?: Model<TelegramLinkCodeDocument> }
).__applymateTelegramLinkCodeModel = TelegramLinkCodeModel;

export interface TelegramAccountDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  telegramUserId: string;
  linkedAt: Date;
}

const telegramAccountSchema = new Schema<TelegramAccountDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    telegramUserId: { type: String, required: true, unique: true, maxlength: 64 },
    linkedAt: { type: Date, default: () => new Date(), required: true },
  },
  { collection: 'telegram_accounts', versionKey: false },
);

export const TelegramAccountModel: Model<TelegramAccountDocument> =
  (globalThis as { __applymateTelegramAccountModel?: Model<TelegramAccountDocument> })
    .__applymateTelegramAccountModel ||
  model<TelegramAccountDocument>('TelegramAccount', telegramAccountSchema);

(
  globalThis as { __applymateTelegramAccountModel?: Model<TelegramAccountDocument> }
).__applymateTelegramAccountModel = TelegramAccountModel;
