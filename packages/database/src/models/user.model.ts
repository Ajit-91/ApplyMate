import { Schema, model, type HydratedDocument, type Model, type Types } from 'mongoose';
import { USER_STATUSES, type UserStatus } from '@applymate/shared-types';

export interface UserDocument {
  _id: Types.ObjectId;
  email: string;
  passwordHash: string;
  displayName: string;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    status: {
      type: String,
      enum: USER_STATUSES,
      default: 'active',
      required: true,
    },
  },
  {
    collection: 'users',
    timestamps: true,
    versionKey: false,
  },
);

export type HydratedUserDocument = HydratedDocument<UserDocument>;

export const UserModel: Model<UserDocument> =
  (globalThis as { __applymateUserModel?: Model<UserDocument> }).__applymateUserModel ||
  model<UserDocument>('User', userSchema);

(globalThis as { __applymateUserModel?: Model<UserDocument> }).__applymateUserModel = UserModel;
