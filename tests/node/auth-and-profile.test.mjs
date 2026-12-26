import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { DuplicateKeyError } from '@applymate/database';
import { createLogger } from '@applymate/logger';
import { apiErrorEnvelopeSchema } from '@applymate/validation';
import { createApp } from '../../apps/api/dist/app.js';
import { AuthService } from '../../apps/api/dist/auth/auth.service.js';
import { BcryptPasswordHasher } from '../../apps/api/dist/auth/password.js';
import { signAccessToken } from '../../apps/api/dist/auth/tokens.js';
import { ProfileService } from '../../apps/api/dist/profile/profile.service.js';

function createInMemoryRepos() {
  const usersById = new Map();
  const usersByEmail = new Map();
  const tokensByHash = new Map();
  const profilesByUserId = new Map();

  const userRepository = {
    async create(input) {
      if (usersByEmail.has(input.email)) {
        throw new DuplicateKeyError();
      }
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
      const record = usersById.get(id);
      if (!record) return null;
      const { passwordHash: _hash, ...pub } = record;
      return pub;
    },
    async findByEmail(email) {
      const record = usersByEmail.get(email);
      if (!record) return null;
      const { passwordHash: _hash, ...pub } = record;
      return pub;
    },
    async findWithPasswordByEmail(email) {
      const record = usersByEmail.get(email);
      return record ? { ...record } : null;
    },
  };

  const refreshTokenRepository = {
    async create(input) {
      const record = {
        id: randomUUID(),
        userId: input.userId,
        familyId: input.familyId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        revokedAt: null,
        replacedByTokenHash: null,
        createdAt: new Date(),
      };
      tokensByHash.set(record.tokenHash, record);
      return { ...record };
    },
    async findByTokenHash(tokenHash) {
      const record = tokensByHash.get(tokenHash);
      return record ? { ...record } : null;
    },
    async markRotated(tokenHash, replacedByTokenHash, revokedAt) {
      const record = tokensByHash.get(tokenHash);
      if (!record || record.revokedAt !== null) {
        return false;
      }
      record.revokedAt = revokedAt;
      record.replacedByTokenHash = replacedByTokenHash;
      return true;
    },
    async revokeFamily(familyId, revokedAt) {
      let count = 0;
      for (const record of tokensByHash.values()) {
        if (record.familyId === familyId && record.revokedAt === null) {
          record.revokedAt = revokedAt;
          count += 1;
        }
      }
      return count;
    },
  };

  const userProfileRepository = {
    async findByUserId(userId) {
      return profilesByUserId.get(userId) ?? null;
    },
    async upsertByUserId(userId, input) {
      const now = new Date().toISOString();
      const existing = profilesByUserId.get(userId);
      const saved = {
        userId,
        personal: structuredClone(input.personal),
        education: structuredClone(input.education),
        experience: structuredClone(input.experience),
        skills: structuredClone(input.skills),
        projects: structuredClone(input.projects),
        customAnswers: structuredClone(input.customAnswers),
        fieldPolicyOverrides: structuredClone(input.fieldPolicyOverrides ?? {}),
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now,
      };
      profilesByUserId.set(userId, saved);
      return structuredClone(saved);
    },
  };

  return {
    userRepository,
    refreshTokenRepository,
    userProfileRepository,
    usersById,
    tokensByHash,
  };
}

function parseSetCookies(headers) {
  const rawList = headers.getSetCookie();
  const cookies = {};
  for (const raw of rawList) {
    const [pair] = raw.split(';');
    const eqIdx = pair.indexOf('=');
    const name = pair.slice(0, eqIdx).trim();
    const value = pair.slice(eqIdx + 1).trim();
    cookies[name] = { value, raw };
  }
  return cookies;
}

function cookieHeader(cookies) {
  return Object.entries(cookies)
    .filter(([, meta]) => meta.value.length > 0)
    .map(([name, meta]) => `${name}=${meta.value}`)
    .join('; ');
}

async function createTestServer(overrides = {}) {
  const repos = createInMemoryRepos();
  const logChunks = [];
  const logStream = new Writable({
    write(chunk, _enc, cb) {
      logChunks.push(chunk.toString());
      cb();
    },
  });
  const logger = createLogger({ service: 'api-test', level: 'debug', destination: logStream });

  let currentTime = new Date();
  const tokenConfig = {
    accessSecret: 'synthetic-jwt-access-secret-at-least-32-chars-long',
    accessTtlSeconds: 900,
    refreshTtlSeconds: 604800,
    secureCookies: overrides.secureCookies ?? false,
  };

  const authService = new AuthService({
    userRepository: repos.userRepository,
    refreshTokenRepository: repos.refreshTokenRepository,
    passwordHasher: new BcryptPasswordHasher(4),
    tokenConfig,
    logger,
    now: () => currentTime,
  });

  const profileService = new ProfileService(repos.userProfileRepository, logger);
  const allowedOrigins = ['http://localhost:5173'];

  const app = createApp({
    logger,
    version: '0.1.0-test',
    allowedOrigins,
    getDatabaseStatus: () => 'ok',
    phase1: {
      authService,
      profileService,
      tokenConfig,
      rateLimitWindowMs: overrides.rateLimitWindowMs ?? 60000,
      rateLimitMax: overrides.rateLimitMax ?? 100,
    },
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  return {
    baseUrl,
    repos,
    tokenConfig,
    getLogs: () => logChunks.join(''),
    advanceSeconds: (sec) => {
      currentTime = new Date(currentTime.getTime() + sec * 1000);
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

describe('Phase 1 Auth, Tokens, CSRF, Rate Limit, Profile CRUD & Authorization', () => {
  it('supports register, email normalization, duplicate rejection, login, me, and logout without leaking hashes or PII logs', async () => {
    const ctx = await createTestServer();
    try {
      const password = 'SyntheticStrongPassword!234';
      const registerRes = await fetch(`${ctx.baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
        body: JSON.stringify({
          email: '  Alice@Example.TEST ',
          password,
          displayName: 'Alice Synthetic',
        }),
      });
      assert.equal(registerRes.status, 201);
      const registerBody = await registerRes.json();
      assert.equal(registerBody.user.email, 'alice@example.test');
      assert.equal('passwordHash' in registerBody.user, false);

      const cookies = parseSetCookies(registerRes.headers);
      assert.ok(cookies.am_access.value.length > 10);
      assert.ok(cookies.am_access.raw.toLowerCase().includes('httponly'));
      assert.ok(cookies.am_access.raw.toLowerCase().includes('samesite=lax'));
      assert.ok(cookies.am_refresh.raw.toLowerCase().includes('httponly'));
      assert.ok(cookies.am_refresh.raw.includes('Path=/api/v1/auth'));

      // Stored password is bcrypt hashed and refresh token is hashed (never plaintext)
      const storedUser = [...ctx.repos.usersById.values()][0];
      assert.ok(storedUser.passwordHash.startsWith('$2'));
      assert.notEqual(storedUser.passwordHash, password);
      const storedRefresh = [...ctx.repos.tokensByHash.values()][0];
      assert.notEqual(storedRefresh.tokenHash, cookies.am_refresh.value);

      // Duplicate email -> 409
      const dupRes = await fetch(`${ctx.baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'alice@example.test', password, displayName: 'Dup' }),
      });
      assert.equal(dupRes.status, 409);
      assert.equal(apiErrorEnvelopeSchema.parse(await dupRes.json()).error.code, 'CONFLICT');

      // Weak / oversized password (>72 UTF-8 bytes) -> 400
      const shortPw = await fetch(`${ctx.baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'short@example.test', password: 'short', displayName: 'S' }),
      });
      assert.equal(shortPw.status, 400);
      const longPw = await fetch(`${ctx.baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'long@example.test',
          password: 'a'.repeat(73),
          displayName: 'L',
        }),
      });
      assert.equal(longPw.status, 400);

      // /me unauthenticated -> 401
      const unauthMe = await fetch(`${ctx.baseUrl}/api/v1/auth/me`);
      assert.equal(unauthMe.status, 401);

      // /me authenticated via cookie -> 200
      const meRes = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
        headers: { Cookie: cookieHeader(cookies) },
      });
      assert.equal(meRes.status, 200);
      const meBody = await meRes.json();
      assert.equal(meBody.user.id, registerBody.user.id);
      assert.equal('passwordHash' in meBody.user, false);

      // Wrong password & unknown user return identical 401 message
      const wrongPw = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'alice@example.test', password: 'WrongPassword!123' }),
      });
      assert.equal(wrongPw.status, 401);
      const wrongUser = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'nobody@example.test', password: 'WrongPassword!123' }),
      });
      assert.equal(wrongUser.status, 401);
      assert.equal((await wrongPw.json()).error.message, (await wrongUser.json()).error.message);

      // Login success
      const loginRes = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'alice@example.test', password }),
      });
      assert.equal(loginRes.status, 200);
      const loginCookies = parseSetCookies(loginRes.headers);

      // Logout revokes token family and clears cookies
      const logoutRes = await fetch(`${ctx.baseUrl}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { Cookie: cookieHeader(loginCookies), Origin: 'http://localhost:5173' },
      });
      assert.equal(logoutRes.status, 200);

      // Reusing refresh token after logout fails
      const postLogoutRefresh = await fetch(`${ctx.baseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: cookieHeader(loginCookies), Origin: 'http://localhost:5173' },
      });
      assert.equal(postLogoutRefresh.status, 401);

      // Logs must never contain password, email, or raw tokens
      const logs = ctx.getLogs();
      assert.ok(!logs.includes(password));
      assert.ok(!logs.includes('alice@example.test'));
      assert.ok(!logs.includes(cookies.am_access.value));
      assert.ok(!logs.includes(cookies.am_refresh.value));
    } finally {
      await ctx.close();
    }
  });

  it('rotates refresh tokens, detects replay and revokes family, and rejects invalid/wrong-secret JWTs', async () => {
    const ctx = await createTestServer();
    try {
      const reg = await fetch(`${ctx.baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'bob@example.test',
          password: 'SyntheticStrongPassword!567',
          displayName: 'Bob Synthetic',
        }),
      });
      assert.equal(reg.status, 201);
      const initialCookies = parseSetCookies(reg.headers);

      // Rotate refresh token once
      ctx.advanceSeconds(60);
      const ref1 = await fetch(`${ctx.baseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: cookieHeader(initialCookies), Origin: 'http://localhost:5173' },
      });
      assert.equal(ref1.status, 200);
      const rotatedCookies = parseSetCookies(ref1.headers);
      assert.notEqual(rotatedCookies.am_refresh.value, initialCookies.am_refresh.value);

      // Replay old refresh token -> 401 and entire token family revoked
      const replay = await fetch(`${ctx.baseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: cookieHeader(initialCookies), Origin: 'http://localhost:5173' },
      });
      assert.equal(replay.status, 401);

      // Even the newly rotated token must now fail because the family was revoked
      const afterReplay = await fetch(`${ctx.baseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: cookieHeader(rotatedCookies), Origin: 'http://localhost:5173' },
      });
      assert.equal(afterReplay.status, 401);

      // Tampered / wrong-secret JWT rejected
      const forged = await signAccessToken('fake-user', 'fake-family', {
        ...ctx.tokenConfig,
        accessSecret: 'different-wrong-secret-at-least-32-chars-long',
      });
      const forgedRes = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${forged.token}` },
      });
      assert.equal(forgedRes.status, 401);
    } finally {
      await ctx.close();
    }
  });

  it('enforces authorization matrix (User A vs User B), strict Zod validation, profile CRUD, and CSRF', async () => {
    const ctx = await createTestServer();
    try {
      const regA = await fetch(`${ctx.baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'usera@example.test',
          password: 'SyntheticStrongPassword!AAA',
          displayName: 'User A',
        }),
      });
      const userABody = await regA.json();
      const cookiesA = parseSetCookies(regA.headers);

      const regB = await fetch(`${ctx.baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'userb@example.test',
          password: 'SyntheticStrongPassword!BBB',
          displayName: 'User B',
        }),
      });
      const userBBody = await regB.json();
      const cookiesB = parseSetCookies(regB.headers);

      // Unauthenticated profile access -> 401
      assert.equal((await fetch(`${ctx.baseUrl}/api/v1/profile`)).status, 401);
      assert.equal((await fetch(`${ctx.baseUrl}/api/v1/profile/field-registry`)).status, 401);

      // Cross-site cookie mutation rejected (CSRF) -> 403
      const csrfRes = await fetch(`${ctx.baseUrl}/api/v1/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          Origin: 'https://evil.example',
        },
        body: JSON.stringify({ personal: { fullName: 'Hijacked' } }),
      });
      assert.equal(csrfRes.status, 403);
      assert.equal(apiErrorEnvelopeSchema.parse(await csrfRes.json()).error.code, 'FORBIDDEN');

      // Client-supplied userId in body rejected by strict Zod schema -> 400
      const injectOwnerRes = await fetch(`${ctx.baseUrl}/api/v1/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({
          userId: userBBody.user.id,
          personal: { fullName: 'Attempt' },
        }),
      });
      assert.equal(injectOwnerRes.status, 400);

      // User A PUT full profile
      const putRes = await fetch(`${ctx.baseUrl}/api/v1/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({
          personal: {
            fullName: 'Alice Candidate',
            email: 'alice.contact@example.test',
            phone: '+1-555-0100',
            linkedinUrl: 'https://linkedin.example/in/alice',
            salaryExpectation: '120000 USD',
          },
          education: [
            {
              id: 'edu-1',
              institution: 'Synthetic Institute',
              degree: 'B.S.',
              fieldOfStudy: 'Computer Science',
              startDate: '2020-09',
              endDate: '2024-05',
            },
          ],
          experience: [
            {
              id: 'exp-1',
              company: 'Synthetic Corp',
              title: 'Software Engineer',
              startDate: '2024-06',
              currentlyWorking: true,
              highlights: ['Built synthetic workflows'],
            },
          ],
          skills: [{ id: 'sk-1', name: 'TypeScript', proficiency: 'advanced' }],
          projects: [
            {
              id: 'prj-1',
              name: 'ApplyMate Fixture',
              url: 'https://github.example/alice/fixture',
              technologies: ['TypeScript', 'React'],
            },
          ],
          customAnswers: [
            {
              id: 'ans-1',
              key: 'work_preference',
              question: 'Preferred work mode?',
              answer: 'Remote',
              sensitivity: 'normal',
              requiresApproval: false,
            },
          ],
        }),
      });
      assert.equal(putRes.status, 200);
      const putBody = await putRes.json();
      assert.equal(putBody.profile.userId, userABody.user.id);
      assert.equal(putBody.profile.education.length, 1);

      // User A PATCH merges personal without dropping other sections
      const patchRes = await fetch(`${ctx.baseUrl}/api/v1/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cookiesA.am_access.value}`,
        },
        body: JSON.stringify({ personal: { city: 'Bengaluru' } }),
      });
      assert.equal(patchRes.status, 200);
      const patchBody = await patchRes.json();
      assert.equal(patchBody.profile.personal.fullName, 'Alice Candidate');
      assert.equal(patchBody.profile.personal.city, 'Bengaluru');
      assert.equal(patchBody.profile.experience.length, 1);

      // User B CANNOT see User A's profile
      const bGetRes = await fetch(`${ctx.baseUrl}/api/v1/profile`, {
        headers: { Cookie: cookieHeader(cookiesB) },
      });
      assert.equal(bGetRes.status, 200);
      const bProfile = (await bGetRes.json()).profile;
      assert.equal(bProfile.userId, userBBody.user.id);
      assert.deepEqual(bProfile.personal, {});
      assert.deepEqual(bProfile.education, []);
      assert.deepEqual(bProfile.experience, []);

      // Field registry endpoint returns metadata policies only, no profile values
      const regResp = await fetch(`${ctx.baseUrl}/api/v1/profile/field-registry`, {
        headers: { Cookie: cookieHeader(cookiesA) },
      });
      assert.equal(regResp.status, 200);
      const regText = await regResp.text();
      assert.ok(regText.includes('personal.salaryExpectation'));
      assert.ok(!regText.includes('120000 USD'));
      assert.ok(!regText.includes('Alice Candidate'));

      // User A saves per-user field policy overrides (isolated from User B)
      const overridePatchRes = await fetch(`${ctx.baseUrl}/api/v1/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({
          fieldPolicyOverrides: {
            'personal.gender': {
              canShareWithAI: false,
              canUseForAnswerGeneration: false,
              requiresUserApproval: false,
            },
            'personal.fullName': {
              canShareWithAI: true,
              canUseForAnswerGeneration: true,
              requiresUserApproval: true,
            },
          },
        }),
      });
      assert.equal(overridePatchRes.status, 200);
      const overridePatchBody = await overridePatchRes.json();
      assert.equal(
        overridePatchBody.profile.fieldPolicyOverrides['personal.gender'].requiresUserApproval,
        false,
      );
      assert.equal(
        overridePatchBody.profile.fieldPolicyOverrides['personal.fullName'].requiresUserApproval,
        true,
      );

      // User A sees overridden policies in GET /api/v1/profile/field-registry
      const regAResp = await fetch(`${ctx.baseUrl}/api/v1/profile/field-registry`, {
        headers: { Cookie: cookieHeader(cookiesA) },
      });
      assert.equal(regAResp.status, 200);
      const regABody = await regAResp.json();
      const genderA = regABody.fields.find((f) => f.key === 'personal.gender');
      const fullNameA = regABody.fields.find((f) => f.key === 'personal.fullName');
      assert.deepEqual(genderA.aiPolicy, {
        canShareWithAI: false,
        canUseForAnswerGeneration: false,
        requiresUserApproval: false,
      });
      assert.deepEqual(fullNameA.aiPolicy, {
        canShareWithAI: true,
        canUseForAnswerGeneration: true,
        requiresUserApproval: true,
      });

      // User B still receives untouched global defaults
      const regBResp = await fetch(`${ctx.baseUrl}/api/v1/profile/field-registry`, {
        headers: { Cookie: cookieHeader(cookiesB) },
      });
      assert.equal(regBResp.status, 200);
      const regBBody = await regBResp.json();
      const genderB = regBBody.fields.find((f) => f.key === 'personal.gender');
      const fullNameB = regBBody.fields.find((f) => f.key === 'personal.fullName');
      assert.equal(genderB.aiPolicy.requiresUserApproval, true);
      assert.equal(fullNameB.aiPolicy.requiresUserApproval, false);

      // Unknown field key in fieldPolicyOverrides rejected with 400 VALIDATION_ERROR
      const badOverrideRes = await fetch(`${ctx.baseUrl}/api/v1/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({
          fieldPolicyOverrides: {
            'personal.ssn': {
              canShareWithAI: false,
              canUseForAnswerGeneration: false,
              requiresUserApproval: true,
            },
          },
        }),
      });
      assert.equal(badOverrideRes.status, 400);
      assert.equal(
        apiErrorEnvelopeSchema.parse(await badOverrideRes.json()).error.code,
        'VALIDATION_ERROR',
      );

      // Invalid URL scheme rejected -> 400
      const badUrlRes = await fetch(`${ctx.baseUrl}/api/v1/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({ personal: { linkedinUrl: 'javascript:alert(1)' } }),
      });
      assert.equal(badUrlRes.status, 400);

      // Sensitive profile values never appear in logs
      const logs = ctx.getLogs();
      assert.ok(!logs.includes('120000 USD'));
      assert.ok(!logs.includes('+1-555-0100'));
      assert.ok(!logs.includes('Alice Candidate'));
      assert.ok(!logs.includes('alice.contact@example.test'));
    } finally {
      await ctx.close();
    }
  });

  it('rate limits repeated authentication attempts with 429 RATE_LIMITED envelope', async () => {
    const ctx = await createTestServer({ rateLimitMax: 2, rateLimitWindowMs: 60000 });
    try {
      const payload = JSON.stringify({ email: 'rate@example.test', password: 'WrongPassword!123' });
      const opts = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      };
      assert.equal((await fetch(`${ctx.baseUrl}/api/v1/auth/login`, opts)).status, 401);
      assert.equal((await fetch(`${ctx.baseUrl}/api/v1/auth/login`, opts)).status, 401);
      const limited = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, opts);
      assert.equal(limited.status, 429);
      assert.equal(apiErrorEnvelopeSchema.parse(await limited.json()).error.code, 'RATE_LIMITED');
    } finally {
      await ctx.close();
    }
  });
});
