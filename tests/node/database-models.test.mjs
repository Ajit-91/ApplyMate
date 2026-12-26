import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Types } from 'mongoose';
import {
  RefreshTokenModel,
  UserModel,
  UserProfileModel,
} from '../../packages/database/dist/index.js';

describe('database Mongoose models (node test)', () => {
  it('excludes passwordHash from default User queries and excludes OAuth fields', () => {
    const passwordPath = UserModel.schema.path('passwordHash');
    assert.equal(passwordPath.options.select, false);
    assert.equal(passwordPath.options.required, true);

    const emailPath = UserModel.schema.path('email');
    assert.equal(emailPath.options.unique, true);

    const paths = Object.keys(UserModel.schema.paths);
    assert.ok(!paths.includes('googleId'));
    assert.ok(!paths.includes('oauthProvider'));
    assert.ok(!paths.includes('providerId'));
  });

  it('defines TTL expiry index and unique tokenHash on RefreshToken', () => {
    const indexes = RefreshTokenModel.schema.indexes();
    const hasTtl = indexes.some(
      ([fields, options]) => fields.expiresAt === 1 && options?.expireAfterSeconds === 0,
    );
    assert.equal(hasTtl, true);
    assert.equal(RefreshTokenModel.schema.path('tokenHash').options.unique, true);
  });

  it('validates UserProfile schema and unique userId', async () => {
    assert.equal(UserProfileModel.schema.path('userId').options.unique, true);
    const doc = new UserProfileModel({
      userId: new Types.ObjectId(),
      personal: { fullName: 'Synthetic Candidate' },
      education: [{ id: 'edu-1', institution: 'Test University', degree: 'B.S.' }],
      experience: [],
      skills: [{ id: 'sk-1', name: 'TypeScript' }],
      projects: [],
      customAnswers: [
        {
          id: 'ans-1',
          key: 'why_role',
          question: 'Why this role?',
          answer: 'Synthetic answer',
        },
      ],
      fieldPolicyOverrides: [
        {
          key: 'personal.fullName',
          canShareWithAI: true,
          canUseForAnswerGeneration: false,
          requiresUserApproval: true,
        },
        {
          key: 'personal.gender',
          canShareWithAI: false,
          canUseForAnswerGeneration: false,
          requiresUserApproval: false,
        },
      ],
    });
    await assert.doesNotReject(() => doc.validate());
    assert.equal(doc.fieldPolicyOverrides.length, 2);
    assert.equal(doc.fieldPolicyOverrides[0].key, 'personal.fullName');
  });
});
