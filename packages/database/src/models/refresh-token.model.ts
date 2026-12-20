import { Schema, model, type Model, type Types } from 'mongoose';

export interface RefreshTokenDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenHash: string | null;
  createdAt: Date;
}

const refreshTokenSchema = new Schema<RefreshTokenDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    familyId: {
      type: String,
      required: true,
      index: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    replacedByTokenHash: {
      type: String,
      default: null,
    },
    createdAt: {
      type: Date,
      default: () => new Date(),
      required: true,
    },
  },
  {
    collection: 'refresh_tokens',
    versionKey: false,
  },
);

// Automatically expire refresh token documents once past expiresAt.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshTokenModel: Model<RefreshTokenDocument> =
  (globalThis as { __applymateRefreshTokenModel?: Model<RefreshTokenDocument> })
    .__applymateRefreshTokenModel ||
  model<RefreshTokenDocument>('RefreshToken', refreshTokenSchema);

(
  globalThis as { __applymateRefreshTokenModel?: Model<RefreshTokenDocument> }
).__applymateRefreshTokenModel = RefreshTokenModel;
