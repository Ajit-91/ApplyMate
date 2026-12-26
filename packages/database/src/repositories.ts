import type {
  CustomAnswerEntry,
  EducationEntry,
  ExperienceEntry,
  ProfileFieldAiPolicy,
  ProfilePersonal,
  ProjectEntry,
  SkillEntry,
  UserProfile,
  UserPublic,
  UserStatus,
} from '@applymate/shared-types';
import { Types } from 'mongoose';
import { RefreshTokenModel } from './models/refresh-token.model.js';
import { UserProfileModel } from './models/user-profile.model.js';
import { UserModel } from './models/user.model.js';

export interface UserAuthRecord extends UserPublic {
  passwordHash: string;
}

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  displayName: string;
  status?: UserStatus;
}

export interface UserRepository {
  create(input: CreateUserInput): Promise<UserPublic>;
  findById(id: string): Promise<UserPublic | null>;
  findByEmail(email: string): Promise<UserPublic | null>;
  findWithPasswordByEmail(email: string): Promise<UserAuthRecord | null>;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenHash: string | null;
  createdAt: Date;
}

export interface CreateRefreshTokenInput {
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface RefreshTokenRepository {
  create(input: CreateRefreshTokenInput): Promise<RefreshTokenRecord>;
  findByTokenHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  markRotated(tokenHash: string, replacedByTokenHash: string, revokedAt: Date): Promise<boolean>;
  revokeFamily(familyId: string, revokedAt: Date): Promise<number>;
}

export interface UpsertUserProfileInput {
  personal: ProfilePersonal;
  education: EducationEntry[];
  experience: ExperienceEntry[];
  skills: SkillEntry[];
  projects: ProjectEntry[];
  customAnswers: CustomAnswerEntry[];
  fieldPolicyOverrides?: Record<string, ProfileFieldAiPolicy>;
}

export interface UserProfileRepository {
  findByUserId(userId: string): Promise<UserProfile | null>;
  upsertByUserId(userId: string, input: UpsertUserProfileInput): Promise<UserProfile>;
}

export class DuplicateKeyError extends Error {
  constructor(message = 'Resource already exists.') {
    super(message);
    this.name = 'DuplicateKeyError';
  }
}

function isMongoDuplicateError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function toUserPublic(doc: {
  _id: Types.ObjectId;
  email: string;
  displayName: string;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}): UserPublic {
  return {
    id: doc._id.toHexString(),
    email: doc.email,
    displayName: doc.displayName,
    status: doc.status,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export class MongooseUserRepository implements UserRepository {
  async create(input: CreateUserInput): Promise<UserPublic> {
    try {
      const created = await UserModel.create({
        email: input.email,
        passwordHash: input.passwordHash,
        displayName: input.displayName,
        status: input.status ?? 'active',
      });
      return toUserPublic(created);
    } catch (error) {
      if (isMongoDuplicateError(error)) {
        throw new DuplicateKeyError('An account with that email already exists.');
      }
      throw error;
    }
  }

  async findById(id: string): Promise<UserPublic | null> {
    if (!Types.ObjectId.isValid(id)) {
      return null;
    }
    const doc = await UserModel.findById(id).lean().exec();
    return doc ? toUserPublic(doc) : null;
  }

  async findByEmail(email: string): Promise<UserPublic | null> {
    const doc = await UserModel.findOne({ email }).lean().exec();
    return doc ? toUserPublic(doc) : null;
  }

  async findWithPasswordByEmail(email: string): Promise<UserAuthRecord | null> {
    const doc = await UserModel.findOne({ email }).select('+passwordHash').lean().exec();
    if (!doc) {
      return null;
    }
    return {
      ...toUserPublic(doc),
      passwordHash: doc.passwordHash,
    };
  }
}

export class MongooseRefreshTokenRepository implements RefreshTokenRepository {
  async create(input: CreateRefreshTokenInput): Promise<RefreshTokenRecord> {
    const created = await RefreshTokenModel.create({
      userId: new Types.ObjectId(input.userId),
      familyId: input.familyId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      replacedByTokenHash: null,
      createdAt: new Date(),
    });
    return {
      id: created._id.toHexString(),
      userId: created.userId.toHexString(),
      familyId: created.familyId,
      tokenHash: created.tokenHash,
      expiresAt: created.expiresAt,
      revokedAt: created.revokedAt,
      replacedByTokenHash: created.replacedByTokenHash,
      createdAt: created.createdAt,
    };
  }

  async findByTokenHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const doc = await RefreshTokenModel.findOne({ tokenHash }).lean().exec();
    if (!doc) {
      return null;
    }
    return {
      id: doc._id.toHexString(),
      userId: doc.userId.toHexString(),
      familyId: doc.familyId,
      tokenHash: doc.tokenHash,
      expiresAt: doc.expiresAt,
      revokedAt: doc.revokedAt,
      replacedByTokenHash: doc.replacedByTokenHash,
      createdAt: doc.createdAt,
    };
  }

  async markRotated(
    tokenHash: string,
    replacedByTokenHash: string,
    revokedAt: Date,
  ): Promise<boolean> {
    const result = await RefreshTokenModel.updateOne(
      { tokenHash, revokedAt: null },
      { $set: { revokedAt, replacedByTokenHash } },
    ).exec();
    return result.modifiedCount === 1;
  }

  async revokeFamily(familyId: string, revokedAt: Date): Promise<number> {
    const result = await RefreshTokenModel.updateMany(
      { familyId, revokedAt: null },
      { $set: { revokedAt } },
    ).exec();
    return result.modifiedCount;
  }
}

function overridesArrayToRecord(
  entries:
    | ReadonlyArray<{
        key: string;
        canShareWithAI: boolean;
        canUseForAnswerGeneration: boolean;
        requiresUserApproval: boolean;
      }>
    | undefined,
): Record<string, ProfileFieldAiPolicy> {
  const out: Record<string, ProfileFieldAiPolicy> = {};
  for (const entry of entries ?? []) {
    out[entry.key] = {
      canShareWithAI: entry.canShareWithAI,
      canUseForAnswerGeneration: entry.canUseForAnswerGeneration,
      requiresUserApproval: entry.requiresUserApproval,
    };
  }
  return out;
}

function overridesRecordToArray(record: Record<string, ProfileFieldAiPolicy> | undefined) {
  return Object.entries(record ?? {}).map(([key, policy]) => ({
    key,
    canShareWithAI: policy.canShareWithAI,
    canUseForAnswerGeneration: policy.canUseForAnswerGeneration,
    requiresUserApproval: policy.requiresUserApproval,
  }));
}

function toUserProfile(doc: {
  userId: Types.ObjectId;
  personal: ProfilePersonal;
  education: EducationEntry[];
  experience: ExperienceEntry[];
  skills: SkillEntry[];
  projects: ProjectEntry[];
  customAnswers: CustomAnswerEntry[];
  fieldPolicyOverrides?: ReadonlyArray<{
    key: string;
    canShareWithAI: boolean;
    canUseForAnswerGeneration: boolean;
    requiresUserApproval: boolean;
  }>;
  createdAt: Date;
  updatedAt: Date;
}): UserProfile {
  return {
    userId: doc.userId.toHexString(),
    personal: doc.personal,
    education: doc.education,
    experience: doc.experience,
    skills: doc.skills,
    projects: doc.projects,
    customAnswers: doc.customAnswers,
    fieldPolicyOverrides: overridesArrayToRecord(doc.fieldPolicyOverrides),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export class MongooseUserProfileRepository implements UserProfileRepository {
  async findByUserId(userId: string): Promise<UserProfile | null> {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }
    const doc = await UserProfileModel.findOne({ userId: new Types.ObjectId(userId) })
      .lean()
      .exec();
    return doc ? toUserProfile(doc) : null;
  }

  async upsertByUserId(userId: string, input: UpsertUserProfileInput): Promise<UserProfile> {
    const doc = await UserProfileModel.findOneAndUpdate(
      { userId: new Types.ObjectId(userId) },
      {
        $set: {
          personal: input.personal,
          education: input.education,
          experience: input.experience,
          skills: input.skills,
          projects: input.projects,
          customAnswers: input.customAnswers,
          fieldPolicyOverrides: overridesRecordToArray(input.fieldPolicyOverrides),
        },
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    )
      .lean()
      .exec();
    return toUserProfile(doc);
  }
}
