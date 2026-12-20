import { describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { RefreshTokenModel, ResumeModel, UserModel, UserProfileModel } from './index.js';

describe('database Mongoose models', () => {
  it('excludes passwordHash from default User queries and has no OAuth fields', () => {
    const passwordPath = UserModel.schema.path('passwordHash') as {
      options?: { select?: boolean; required?: boolean };
    };
    expect(passwordPath.options?.select).toBe(false);
    expect(passwordPath.options?.required).toBe(true);

    const schemaPaths = Object.keys(UserModel.schema.paths);
    expect(schemaPaths).not.toContain('googleId');
    expect(schemaPaths).not.toContain('oauthProvider');
    expect(schemaPaths).not.toContain('providerId');
  });

  it('defines TTL index on RefreshToken expiresAt and unique tokenHash', () => {
    const indexes = RefreshTokenModel.schema.indexes();
    const hasTtl = indexes.some(
      ([fields, options]) =>
        fields.expiresAt === 1 &&
        typeof options === 'object' &&
        options !== null &&
        'expireAfterSeconds' in options &&
        options.expireAfterSeconds === 0,
    );
    expect(hasTtl).toBe(true);

    const tokenHashPath = RefreshTokenModel.schema.path('tokenHash') as {
      options?: { unique?: boolean };
    };
    expect(tokenHashPath.options?.unique).toBe(true);
  });

  it('validates UserProfile required sections and unique userId', async () => {
    const userIdPath = UserProfileModel.schema.path('userId') as {
      options?: { unique?: boolean; required?: boolean };
    };
    expect(userIdPath.options?.unique).toBe(true);
    expect(userIdPath.options?.required).toBe(true);

    const doc = new UserProfileModel({
      userId: new Types.ObjectId(),
      personal: { fullName: 'Synthetic Candidate' },
      education: [{ id: 'edu-1', institution: 'Test University', degree: 'B.S.' }],
      experience: [],
      skills: [{ id: 'sk-1', name: 'TypeScript' }],
      projects: [],
      customAnswers: [],
    });
    await expect(doc.validate()).resolves.toBeUndefined();
  });

  it('validates Resume schema constraints (PDF only, max 5 MB, unique objectKey)', async () => {
    const objectKeyPath = ResumeModel.schema.path('objectKey') as {
      options?: { unique?: boolean; required?: boolean };
    };
    expect(objectKeyPath.options?.unique).toBe(true);
    expect(objectKeyPath.options?.required).toBe(true);

    const valid = new ResumeModel({
      userId: new Types.ObjectId(),
      name: 'SWE Resume',
      originalFilename: 'resume.pdf',
      objectKey: 'resumes/u1/abc.pdf',
      bucket: 'private-bucket',
      mimeType: 'application/pdf',
      size: 2048,
    });
    await expect(valid.validate()).resolves.toBeUndefined();

    const oversized = new ResumeModel({
      userId: new Types.ObjectId(),
      name: 'Big Resume',
      originalFilename: 'big.pdf',
      objectKey: 'resumes/u1/big.pdf',
      bucket: 'private-bucket',
      mimeType: 'application/pdf',
      size: 6 * 1024 * 1024,
    });
    await expect(oversized.validate()).rejects.toThrow();

    const wrongMime = new ResumeModel({
      userId: new Types.ObjectId(),
      name: 'Docx Resume',
      originalFilename: 'resume.docx',
      objectKey: 'resumes/u1/doc.docx',
      bucket: 'private-bucket',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      size: 1024,
    });
    await expect(wrongMime.validate()).rejects.toThrow();
  });
});
