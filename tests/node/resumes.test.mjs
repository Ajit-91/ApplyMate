import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { DuplicateKeyError } from '@applymate/database';
import { createLogger } from '@applymate/logger';
import { MAX_RESUME_SIZE_BYTES } from '@applymate/shared-types';
import { apiErrorEnvelopeSchema, hasPdfMagicBytes } from '@applymate/validation';
import { createApp } from '../../apps/api/dist/app.js';
import { AuthService } from '../../apps/api/dist/auth/auth.service.js';
import { BcryptPasswordHasher } from '../../apps/api/dist/auth/password.js';
import { ProfileService } from '../../apps/api/dist/profile/profile.service.js';
import { ResumeService } from '../../apps/api/dist/resumes/resume.service.js';

function createMockStorage() {
  const objects = new Map();
  let deleteFailuresRemaining = 0;
  let deleteCalls = 0;

  const client = {
    bucket: 'synthetic-private-bucket',
    putSyntheticObject(objectKey, bytes, contentType = 'application/pdf') {
      objects.set(objectKey, { bytes, contentType, etag: '"synthetic-etag"' });
    },
    setDeleteFailures(count) {
      deleteFailuresRemaining = count;
    },
    getDeleteCalls: () => deleteCalls,
    hasObject: (objectKey) => objects.has(objectKey),
    async createUploadUrl(input) {
      return {
        url: `https://storage.synthetic.test/upload/${encodeURIComponent(input.objectKey)}?sig=synthetic-upload-sig&exp=${input.expiresInSeconds}`,
        expiresAt: new Date(Date.now() + input.expiresInSeconds * 1000),
        requiredHeaders: { 'Content-Type': input.contentType },
      };
    },
    async createDownloadUrl(input) {
      return {
        url: `https://storage.synthetic.test/download/${encodeURIComponent(input.objectKey)}?sig=synthetic-download-sig&exp=${input.expiresInSeconds}`,
        expiresAt: new Date(Date.now() + input.expiresInSeconds * 1000),
      };
    },
    async headObject(objectKey) {
      const obj = objects.get(objectKey);
      if (!obj) return { exists: false };
      return {
        exists: true,
        contentLength: obj.bytes.byteLength,
        contentType: obj.contentType,
        etag: obj.etag,
      };
    },
    async readObjectRange(objectKey, start, endInclusive) {
      const obj = objects.get(objectKey);
      if (!obj) return new Uint8Array();
      return obj.bytes.subarray(start, endInclusive + 1);
    },
    async deleteObject(objectKey) {
      deleteCalls += 1;
      if (deleteFailuresRemaining > 0) {
        deleteFailuresRemaining -= 1;
        const err = new Error('Simulated transient B2 failure');
        err.name = 'ServiceUnavailable';
        throw err;
      }
      objects.delete(objectKey);
    },
  };

  return client;
}

function createInMemoryStores() {
  const usersById = new Map();
  const usersByEmail = new Map();
  const tokensByHash = new Map();
  const profilesByUserId = new Map();
  const resumesById = new Map();

  const userRepository = {
    async create(input) {
      if (usersByEmail.has(input.email)) throw new DuplicateKeyError();
      const now = new Date().toISOString();
      const record = {
        id: randomUUID(),
        email: input.email,
        passwordHash: input.passwordHash,
        displayName: input.displayName,
        status: input.status ?? 'active',
        createdAt: now,
        updatedAt: now,
      };
      usersById.set(record.id, record);
      usersByEmail.set(record.email, record);
      const { passwordHash: _hash, ...pub } = record;
      return pub;
    },
    async findById(id) {
      const r = usersById.get(id);
      if (!r) return null;
      const { passwordHash: _hash, ...pub } = r;
      return pub;
    },
    async findByEmail(email) {
      const r = usersByEmail.get(email);
      if (!r) return null;
      const { passwordHash: _hash, ...pub } = r;
      return pub;
    },
    async findWithPasswordByEmail(email) {
      const r = usersByEmail.get(email);
      return r ? { ...r } : null;
    },
  };

  const refreshTokenRepository = {
    async create(input) {
      const r = {
        id: randomUUID(),
        ...input,
        revokedAt: null,
        replacedByTokenHash: null,
        createdAt: new Date(),
      };
      tokensByHash.set(r.tokenHash, r);
      return { ...r };
    },
    async findByTokenHash(tokenHash) {
      const r = tokensByHash.get(tokenHash);
      return r ? { ...r } : null;
    },
    async markRotated(tokenHash, replacedByTokenHash, revokedAt) {
      const r = tokensByHash.get(tokenHash);
      if (!r || r.revokedAt !== null) return false;
      r.revokedAt = revokedAt;
      r.replacedByTokenHash = replacedByTokenHash;
      return true;
    },
    async revokeFamily(familyId, revokedAt) {
      let c = 0;
      for (const r of tokensByHash.values()) {
        if (r.familyId === familyId && r.revokedAt === null) {
          r.revokedAt = revokedAt;
          c += 1;
        }
      }
      return c;
    },
  };

  const userProfileRepository = {
    async findByUserId(userId) {
      return profilesByUserId.get(userId) ?? null;
    },
    async upsertByUserId(userId, input) {
      const saved = {
        userId,
        ...input,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      profilesByUserId.set(userId, saved);
      return saved;
    },
  };

  const resumeRepository = {
    async create(input) {
      const now = new Date().toISOString();
      const rec = {
        id: randomUUID(),
        ...input,
        isDefault: false,
        status: 'PENDING_UPLOAD',
        etag: null,
        deleteAttempts: 0,
        lastDeleteError: null,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      resumesById.set(rec.id, rec);
      return { ...rec };
    },
    async findByIdForUser(resumeId, userId) {
      const rec = resumesById.get(resumeId);
      return rec && rec.userId === userId ? { ...rec } : null;
    },
    async listActiveByUser(userId) {
      return [...resumesById.values()]
        .filter((r) => r.userId === userId && r.status !== 'DELETED')
        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
        .map((r) => ({ ...r }));
    },
    async countReadyByUser(userId) {
      return [...resumesById.values()].filter((r) => r.userId === userId && r.status === 'READY')
        .length;
    },
    async markReady(resumeId, userId, data) {
      const rec = resumesById.get(resumeId);
      if (!rec || rec.userId !== userId || rec.status !== 'PENDING_UPLOAD') return null;
      rec.status = 'READY';
      rec.size = data.size;
      rec.etag = data.etag;
      rec.isDefault = data.isDefault;
      rec.updatedAt = new Date().toISOString();
      return { ...rec };
    },
    async updateMetadata(resumeId, userId, data) {
      const rec = resumesById.get(resumeId);
      if (!rec || rec.userId !== userId || !['PENDING_UPLOAD', 'READY'].includes(rec.status)) {
        return null;
      }
      if (data.name !== undefined) rec.name = data.name;
      rec.updatedAt = new Date().toISOString();
      return { ...rec };
    },
    async setDefaultForUser(resumeId, userId) {
      const target = resumesById.get(resumeId);
      if (!target || target.userId !== userId || target.status !== 'READY') return null;
      for (const rec of resumesById.values()) {
        if (rec.userId === userId) rec.isDefault = false;
      }
      target.isDefault = true;
      target.updatedAt = new Date().toISOString();
      return { ...target };
    },
    async markDeletePending(resumeId, userId) {
      const rec = resumesById.get(resumeId);
      if (!rec || rec.userId !== userId || rec.status === 'DELETED') return null;
      rec.status = 'DELETE_PENDING';
      rec.isDefault = false;
      rec.updatedAt = new Date().toISOString();
      return { ...rec };
    },
    async recordDeleteFailure(resumeId, attempts, safeErrorCode) {
      const rec = resumesById.get(resumeId);
      if (!rec) return;
      rec.deleteAttempts = attempts;
      rec.lastDeleteError = safeErrorCode;
      rec.updatedAt = new Date().toISOString();
    },
    async markDeleted(resumeId, deletedAt, attempts) {
      const rec = resumesById.get(resumeId);
      if (!rec) return null;
      rec.status = 'DELETED';
      rec.isDefault = false;
      rec.deletedAt = deletedAt.toISOString();
      rec.deleteAttempts = attempts;
      rec.lastDeleteError = null;
      rec.updatedAt = new Date().toISOString();
      return { ...rec };
    },
    async findPendingDeletions(maxAttempts, limit) {
      return [...resumesById.values()]
        .filter((r) => r.status === 'DELETE_PENDING' && r.deleteAttempts < maxAttempts)
        .slice(0, limit)
        .map((r) => ({ ...r }));
    },
  };

  return {
    userRepository,
    refreshTokenRepository,
    userProfileRepository,
    resumeRepository,
    resumesById,
  };
}

function parseSetCookies(headers) {
  const cookies = {};
  for (const raw of headers.getSetCookie()) {
    const [pair] = raw.split(';');
    const idx = pair.indexOf('=');
    cookies[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
  return cookies;
}

function toCookieHeader(cookies) {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function createPhase2Server() {
  const stores = createInMemoryStores();
  const storage = createMockStorage();
  const logs = [];
  const logger = createLogger({
    service: 'api-phase2-test',
    level: 'debug',
    destination: new Writable({
      write(chunk, _enc, cb) {
        logs.push(chunk.toString());
        cb();
      },
    }),
  });

  const tokenConfig = {
    accessSecret: 'synthetic-phase2-jwt-secret-at-least-32-chars-long',
    accessTtlSeconds: 900,
    refreshTtlSeconds: 604800,
    secureCookies: false,
  };

  const authService = new AuthService({
    userRepository: stores.userRepository,
    refreshTokenRepository: stores.refreshTokenRepository,
    passwordHasher: new BcryptPasswordHasher(4),
    tokenConfig,
    logger,
  });

  const resumeService = new ResumeService({
    resumeRepository: stores.resumeRepository,
    storageClient: storage,
    logger,
    uploadUrlTtlSeconds: 300,
    downloadUrlTtlSeconds: 120,
    maxDeleteAttempts: 3,
    deleteRetryBaseMs: 0,
  });

  const app = createApp({
    logger,
    version: '0.1.0-test',
    allowedOrigins: ['http://localhost:5173'],
    getDatabaseStatus: () => 'ok',
    getStorageStatus: () => 'ok',
    phase1: {
      authService,
      profileService: new ProfileService(stores.userProfileRepository, logger),
      tokenConfig,
      rateLimitWindowMs: 60000,
      rateLimitMax: 100,
    },
    phase2: { resumeService },
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function registerUser(email) {
    const res = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'SyntheticStrongPassword!999',
        displayName: 'Synthetic User',
      }),
    });
    assert.equal(res.status, 201);
    return {
      user: (await res.json()).user,
      cookies: parseSetCookies(res.headers),
    };
  }

  return {
    baseUrl,
    stores,
    storage,
    resumeService,
    getLogs: () => logs.join(''),
    registerUser,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const VALID_PDF_BYTES = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
const FAKE_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('Phase 2 Resume Management (mocked Backblaze B2)', () => {
  it('validates PDF magic bytes helper strictly', () => {
    assert.equal(hasPdfMagicBytes(VALID_PDF_BYTES), true);
    assert.equal(hasPdfMagicBytes(FAKE_PNG_BYTES), false);
    assert.equal(hasPdfMagicBytes(new Uint8Array([0x25, 0x50])), false);
  });

  it('completes valid PDF upload, auto-defaults first resume, enforces ownership, switches default, and never leaks objectKey/URLs', async () => {
    const ctx = await createPhase2Server();
    try {
      const userA = await ctx.registerUser('alice@example.test');
      const userB = await ctx.registerUser('bob@example.test');

      // Upload intent rejects non-PDF, path traversal, wrong MIME, and >5 MB files
      for (const bad of [
        { name: 'Docx', originalFilename: 'cv.docx', mimeType: 'application/pdf', size: 100 },
        {
          name: 'Traversal',
          originalFilename: '../../cv.pdf',
          mimeType: 'application/pdf',
          size: 100,
        },
        { name: 'WrongMime', originalFilename: 'cv.pdf', mimeType: 'image/png', size: 100 },
        {
          name: 'TooBig',
          originalFilename: 'cv.pdf',
          mimeType: 'application/pdf',
          size: MAX_RESUME_SIZE_BYTES + 1,
        },
        { name: 'Empty', originalFilename: 'cv.pdf', mimeType: 'application/pdf', size: 0 },
      ]) {
        const res = await fetch(`${ctx.baseUrl}/api/v1/resumes/upload-intent`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: toCookieHeader(userA.cookies),
            Origin: 'http://localhost:5173',
          },
          body: JSON.stringify(bad),
        });
        assert.equal(res.status, 400);
      }

      // Valid upload intent for User A resume 1
      const intent1Res = await fetch(`${ctx.baseUrl}/api/v1/resumes/upload-intent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: toCookieHeader(userA.cookies),
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({
          name: 'SWE Resume v1',
          originalFilename: 'Alice_CV_2026.pdf',
          mimeType: 'application/pdf',
          size: VALID_PDF_BYTES.byteLength,
        }),
      });
      assert.equal(intent1Res.status, 201);
      const intent1 = await intent1Res.json();
      assert.equal('objectKey' in intent1.resume, false);
      assert.equal('bucket' in intent1.resume, false);

      const storedRec1 = ctx.stores.resumesById.get(intent1.resume.id);
      assert.ok(storedRec1.objectKey.startsWith(`resumes/${userA.user.id}/`));
      assert.ok(!storedRec1.objectKey.includes('Alice_CV_2026'));

      // Simulate direct client PUT to private B2
      ctx.storage.putSyntheticObject(storedRec1.objectKey, VALID_PDF_BYTES, 'application/pdf');

      // Complete upload
      const complete1Res = await fetch(`${ctx.baseUrl}/api/v1/resumes/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: toCookieHeader(userA.cookies),
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({ resumeId: intent1.resume.id }),
      });
      assert.equal(complete1Res.status, 200);
      const completed1 = (await complete1Res.json()).resume;
      assert.equal(completed1.status, 'READY');
      assert.equal(completed1.isDefault, true);

      // Upload a second READY resume and switch default
      const intent2Res = await fetch(`${ctx.baseUrl}/api/v1/resumes/upload-intent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: toCookieHeader(userA.cookies),
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({
          name: 'Backend Resume v2',
          originalFilename: 'backend.pdf',
          mimeType: 'application/pdf',
          size: VALID_PDF_BYTES.byteLength,
        }),
      });
      const intent2 = await intent2Res.json();
      const storedRec2 = ctx.stores.resumesById.get(intent2.resume.id);
      ctx.storage.putSyntheticObject(storedRec2.objectKey, VALID_PDF_BYTES, 'application/pdf');
      const complete2 = await fetch(`${ctx.baseUrl}/api/v1/resumes/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: toCookieHeader(userA.cookies),
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({ resumeId: intent2.resume.id }),
      });
      assert.equal((await complete2.json()).resume.isDefault, false);

      const patchDefault = await fetch(`${ctx.baseUrl}/api/v1/resumes/${intent2.resume.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: toCookieHeader(userA.cookies),
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({ name: 'Backend Principal', isDefault: true }),
      });
      assert.equal(patchDefault.status, 200);
      const patched = (await patchDefault.json()).resume;
      assert.equal(patched.name, 'Backend Principal');
      assert.equal(patched.isDefault, true);

      const listA = await (
        await fetch(`${ctx.baseUrl}/api/v1/resumes`, {
          headers: { Cookie: toCookieHeader(userA.cookies) },
        })
      ).json();
      assert.equal(listA.resumes.length, 2);
      assert.equal(listA.resumes.filter((r) => r.isDefault).length, 1);
      assert.equal(listA.resumes.find((r) => r.isDefault).id, intent2.resume.id);

      // Download returns short-lived presigned URL
      const dlRes = await fetch(`${ctx.baseUrl}/api/v1/resumes/${intent2.resume.id}/download`, {
        headers: { Cookie: toCookieHeader(userA.cookies) },
      });
      assert.equal(dlRes.status, 200);
      const dlBody = await dlRes.json();
      assert.ok(dlBody.downloadUrl.includes('exp=120'));

      // Ownership isolation: User B CANNOT read, complete, download, patch, or delete User A's resume
      assert.equal(
        (
          await fetch(`${ctx.baseUrl}/api/v1/resumes/${intent1.resume.id}`, {
            headers: { Cookie: toCookieHeader(userB.cookies) },
          })
        ).status,
        404,
      );
      assert.equal(
        (
          await fetch(`${ctx.baseUrl}/api/v1/resumes/${intent1.resume.id}/download`, {
            headers: { Cookie: toCookieHeader(userB.cookies) },
          })
        ).status,
        404,
      );
      assert.equal(
        (
          await fetch(`${ctx.baseUrl}/api/v1/resumes/${intent1.resume.id}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Cookie: toCookieHeader(userB.cookies),
              Origin: 'http://localhost:5173',
            },
            body: JSON.stringify({ name: 'Hijack' }),
          })
        ).status,
        404,
      );
      assert.equal(
        (
          await fetch(`${ctx.baseUrl}/api/v1/resumes/${intent1.resume.id}`, {
            method: 'DELETE',
            headers: {
              Cookie: toCookieHeader(userB.cookies),
              Origin: 'http://localhost:5173',
            },
          })
        ).status,
        404,
      );

      // Logs never leak signed URLs or object keys
      const logs = ctx.getLogs();
      assert.ok(!logs.includes('synthetic-upload-sig'));
      assert.ok(!logs.includes('synthetic-download-sig'));
      assert.ok(!logs.includes(storedRec1.objectKey));
    } finally {
      await ctx.close();
    }
  });

  it('rejects fake PDF signature and size mismatch on complete and deletes invalid object from B2', async () => {
    const ctx = await createPhase2Server();
    try {
      const user = await ctx.registerUser('sig@example.test');

      // Fake PNG uploaded with .pdf name
      const fakeIntent = await (
        await fetch(`${ctx.baseUrl}/api/v1/resumes/upload-intent`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: toCookieHeader(user.cookies),
            Origin: 'http://localhost:5173',
          },
          body: JSON.stringify({
            name: 'Fake PDF',
            originalFilename: 'fake.pdf',
            mimeType: 'application/pdf',
            size: FAKE_PNG_BYTES.byteLength,
          }),
        })
      ).json();
      const fakeRec = ctx.stores.resumesById.get(fakeIntent.resume.id);
      ctx.storage.putSyntheticObject(fakeRec.objectKey, FAKE_PNG_BYTES, 'application/pdf');

      const fakeComplete = await fetch(`${ctx.baseUrl}/api/v1/resumes/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: toCookieHeader(user.cookies),
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({ resumeId: fakeIntent.resume.id }),
      });
      assert.equal(fakeComplete.status, 400);
      assert.equal(
        apiErrorEnvelopeSchema.parse(await fakeComplete.json()).error.code,
        'VALIDATION_ERROR',
      );
      assert.equal(ctx.storage.hasObject(fakeRec.objectKey), false);
      assert.equal(ctx.stores.resumesById.get(fakeIntent.resume.id).status, 'DELETED');

      // Size mismatch
      const mismatchIntent = await (
        await fetch(`${ctx.baseUrl}/api/v1/resumes/upload-intent`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: toCookieHeader(user.cookies),
            Origin: 'http://localhost:5173',
          },
          body: JSON.stringify({
            name: 'Mismatch PDF',
            originalFilename: 'mismatch.pdf',
            mimeType: 'application/pdf',
            size: VALID_PDF_BYTES.byteLength + 100,
          }),
        })
      ).json();
      const mismatchRec = ctx.stores.resumesById.get(mismatchIntent.resume.id);
      ctx.storage.putSyntheticObject(mismatchRec.objectKey, VALID_PDF_BYTES, 'application/pdf');

      const mismatchComplete = await fetch(`${ctx.baseUrl}/api/v1/resumes/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: toCookieHeader(user.cookies),
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({ resumeId: mismatchIntent.resume.id }),
      });
      assert.equal(mismatchComplete.status, 400);
      assert.equal(ctx.storage.hasObject(mismatchRec.objectKey), false);
      assert.equal(ctx.stores.resumesById.get(mismatchIntent.resume.id).status, 'DELETED');
    } finally {
      await ctx.close();
    }
  });

  it('retries transient B2 deletion failures and safely preserves DELETE_PENDING on persistent failure', async () => {
    const ctx = await createPhase2Server();
    try {
      const user = await ctx.registerUser('del@example.test');

      // Case 1: 2 transient failures, succeeds on 3rd attempt
      const intent1 = await (
        await fetch(`${ctx.baseUrl}/api/v1/resumes/upload-intent`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: toCookieHeader(user.cookies),
            Origin: 'http://localhost:5173',
          },
          body: JSON.stringify({
            name: 'Transient Retry',
            originalFilename: 'r1.pdf',
            mimeType: 'application/pdf',
            size: VALID_PDF_BYTES.byteLength,
          }),
        })
      ).json();
      const rec1 = ctx.stores.resumesById.get(intent1.resume.id);
      ctx.storage.putSyntheticObject(rec1.objectKey, VALID_PDF_BYTES, 'application/pdf');
      ctx.storage.setDeleteFailures(2);

      const del1 = await fetch(`${ctx.baseUrl}/api/v1/resumes/${intent1.resume.id}`, {
        method: 'DELETE',
        headers: { Cookie: toCookieHeader(user.cookies), Origin: 'http://localhost:5173' },
      });
      assert.equal(del1.status, 200);
      assert.equal(ctx.storage.hasObject(rec1.objectKey), false);
      assert.equal(ctx.stores.resumesById.get(intent1.resume.id).status, 'DELETED');
      assert.equal(ctx.stores.resumesById.get(intent1.resume.id).deleteAttempts, 3);

      // Case 2: persistent failure exhausts bounded retry attempts and keeps DELETE_PENDING
      const intent2 = await (
        await fetch(`${ctx.baseUrl}/api/v1/resumes/upload-intent`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: toCookieHeader(user.cookies),
            Origin: 'http://localhost:5173',
          },
          body: JSON.stringify({
            name: 'Persistent Failure',
            originalFilename: 'r2.pdf',
            mimeType: 'application/pdf',
            size: VALID_PDF_BYTES.byteLength,
          }),
        })
      ).json();
      const rec2 = ctx.stores.resumesById.get(intent2.resume.id);
      ctx.storage.putSyntheticObject(rec2.objectKey, VALID_PDF_BYTES, 'application/pdf');
      ctx.storage.setDeleteFailures(10);

      const del2 = await fetch(`${ctx.baseUrl}/api/v1/resumes/${intent2.resume.id}`, {
        method: 'DELETE',
        headers: { Cookie: toCookieHeader(user.cookies), Origin: 'http://localhost:5173' },
      });
      assert.equal(del2.status, 500);
      assert.equal(ctx.storage.hasObject(rec2.objectKey), true);
      assert.equal(ctx.stores.resumesById.get(intent2.resume.id).status, 'DELETE_PENDING');
      assert.equal(
        ctx.stores.resumesById.get(intent2.resume.id).lastDeleteError,
        'ServiceUnavailable',
      );
    } finally {
      await ctx.close();
    }
  });
});
