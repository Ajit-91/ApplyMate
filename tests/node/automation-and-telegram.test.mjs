import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import {
  DuplicateKeyError,
  TaskEventModel,
  TelegramAccountModel,
  TelegramLinkCodeModel,
} from '@applymate/database';
import { createLogger } from '@applymate/logger';
import { createApp } from '../../apps/api/dist/app.js';
import { AuthService } from '../../apps/api/dist/auth/auth.service.js';
import { BcryptPasswordHasher } from '../../apps/api/dist/auth/password.js';
import { TaskService } from '../../apps/api/dist/automation/task.service.js';
import { ProfileService } from '../../apps/api/dist/profile/profile.service.js';
import {
  hashLinkCode,
  TelegramLinkService,
} from '../../apps/api/dist/telegram/telegram.service.js';

function parseCookies(headers) {
  const cookies = {};
  for (const raw of headers.getSetCookie()) {
    const [pair] = raw.split(';');
    const idx = pair.indexOf('=');
    cookies[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function createInMemoryHarness(options = {}) {
  const usersById = new Map();
  const usersByEmail = new Map();
  const tokensByHash = new Map();
  const profilesByUserId = new Map();
  const resumesById = new Map();
  const tasks = new Map();
  const checkpoints = new Map();
  const events = [];
  const queuedJobs = [];
  const linkCodes = new Map(); // codeHash -> record
  const telegramAccountsByUser = new Map();
  const telegramAccountsByTgId = new Map();

  let currentTime = new Date('2026-12-22T12:00:00.000Z');
  const logger = createLogger({
    service: 'api-phase8-test',
    level: 'silent',
    destination: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
  });

  const userRepository = {
    async create(input) {
      if (usersByEmail.has(input.email)) throw new DuplicateKeyError();
      const now = new Date().toISOString();
      const r = { id: randomUUID(), ...input, status: 'active', createdAt: now, updatedAt: now };
      usersById.set(r.id, r);
      usersByEmail.set(r.email, r);
      const { passwordHash: _h, ...pub } = r;
      return pub;
    },
    async findById(id) {
      const r = usersById.get(id);
      if (!r) return null;
      const { passwordHash: _h, ...pub } = r;
      return pub;
    },
    async findByEmail(email) {
      const r = usersByEmail.get(email);
      if (!r) return null;
      const { passwordHash: _h, ...pub } = r;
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
      return r;
    },
    async findByTokenHash(hash) {
      return tokensByHash.get(hash) ?? null;
    },
    async markRotated(hash, nextHash, revokedAt) {
      const r = tokensByHash.get(hash);
      if (!r || r.revokedAt !== null) return false;
      r.revokedAt = revokedAt;
      r.replacedByTokenHash = nextHash;
      return true;
    },
    async revokeFamily(fid, revokedAt) {
      let c = 0;
      for (const r of tokensByHash.values()) {
        if (r.familyId === fid && r.revokedAt === null) {
          r.revokedAt = revokedAt;
          c += 1;
        }
      }
      return c;
    },
  };

  const profileRepository = {
    async findByUserId(uid) {
      return profilesByUserId.get(uid) ?? null;
    },
    async upsertByUserId(uid, input) {
      const p = {
        userId: uid,
        ...input,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      profilesByUserId.set(uid, p);
      return p;
    },
  };

  const resumeRepository = {
    async findByIdForUser(resumeId, userId) {
      const r = resumesById.get(resumeId);
      return r && r.userId === userId ? structuredClone(r) : null;
    },
  };

  const taskRepository = {
    async create(input) {
      const now = new Date().toISOString();
      const rec = {
        taskId: randomUUID(),
        userId: input.userId,
        applicationUrl: input.applicationUrl,
        status: 'QUEUED',
        selectedResumeId: input.selectedResumeId ?? null,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
        currentStep: 0,
        totalSteps: null,
        reviewVersion: 1,
        approval: { status: 'PENDING', approvedBy: null, approvedAt: null, approvalVersion: 0 },
        submission: { status: 'NOT_STARTED', attemptedAt: null, verifiedAt: null, attemptCount: 0 },
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
      };
      tasks.set(rec.taskId, rec);
      return structuredClone(rec);
    },
    async findByIdempotencyKey(userId, key) {
      for (const t of tasks.values()) {
        if (t.userId === userId && t.idempotencyKey === key) return structuredClone(t);
      }
      return null;
    },
    async findById(taskId) {
      const t = tasks.get(taskId);
      return t ? structuredClone(t) : null;
    },
    async findByIdForUser(taskId, userId) {
      const t = tasks.get(taskId);
      return t && t.userId === userId ? structuredClone(t) : null;
    },
    async listByUser(userId) {
      return [...tasks.values()].filter((t) => t.userId === userId).map((t) => structuredClone(t));
    },
    async updateStatusForUser({ taskId, userId, status }) {
      const t = tasks.get(taskId);
      if (!t || t.userId !== userId) return null;
      const now = new Date().toISOString();
      t.status = status;
      t.lastActivityAt = now;
      t.updatedAt = now;
      return structuredClone(t);
    },
    async claimByWorker({ taskId, workerId, browserSessionId }) {
      const t = tasks.get(taskId);
      if (!t || (t.status !== 'QUEUED' && t.status !== 'RECOVERING')) return null;
      const now = new Date().toISOString();
      t.status = 'STARTING';
      t.workerId = workerId;
      t.browserSessionId = browserSessionId ?? null;
      t.lastActivityAt = now;
      t.updatedAt = now;
      return structuredClone(t);
    },
    async updateFromWorker({ taskId, status, currentStep, totalSteps, safeFailureMessage }) {
      const t = tasks.get(taskId);
      if (!t) return null;
      const now = new Date().toISOString();
      t.status = status;
      if (currentStep !== undefined) t.currentStep = currentStep;
      if (totalSteps !== undefined) t.totalSteps = totalSteps;
      if (safeFailureMessage !== undefined) t.safeFailureMessage = safeFailureMessage;
      t.lastActivityAt = now;
      t.updatedAt = now;
      return structuredClone(t);
    },
    async approveAtomic() {
      return null;
    },
    async claimSubmittingAtomic() {
      return null;
    },
    async updateSubmissionOutcome() {
      return null;
    },
  };

  const checkpointRepository = {
    async save(cp) {
      checkpoints.set(cp.taskId, structuredClone(cp));
      return structuredClone(cp);
    },
    async loadLatest(taskId) {
      const cp = checkpoints.get(taskId);
      return cp ? structuredClone(cp) : null;
    },
  };

  const eventRepository = {
    async append(userId, event) {
      events.push({ userId, ...structuredClone(event) });
    },
    async listByTaskForUser(taskId, userId, sinceIso) {
      return events
        .filter((e) => e.taskId === taskId && e.userId === userId)
        .filter((e) => !sinceIso || e.occurredAt > sinceIso)
        .map(({ userId: _u, ...rest }) => structuredClone(rest));
    },
  };

  const telegramRepository = {
    async createLinkCode(input) {
      const rec = { id: randomUUID(), ...input, usedAt: null };
      linkCodes.set(rec.codeHash, rec);
      return { ...rec };
    },
    async redeemLinkCodeAtomic(codeHash, now) {
      const rec = linkCodes.get(codeHash);
      if (!rec || rec.usedAt !== null || rec.expiresAt.getTime() <= now.getTime()) return null;
      rec.usedAt = now;
      return { ...rec };
    },
    async upsertAccountLink(userId, telegramUserId, linkedAt) {
      const prevUser = telegramAccountsByUser.get(userId);
      if (prevUser) telegramAccountsByTgId.delete(prevUser.telegramUserId);
      const prevTg = telegramAccountsByTgId.get(telegramUserId);
      if (prevTg) telegramAccountsByUser.delete(prevTg.userId);
      const rec = { userId, telegramUserId, linkedAt };
      telegramAccountsByUser.set(userId, rec);
      telegramAccountsByTgId.set(telegramUserId, rec);
      return { ...rec };
    },
    async findAccountByUserId(userId) {
      return telegramAccountsByUser.get(userId) ?? null;
    },
    async findAccountByTelegramUserId(tgId) {
      return telegramAccountsByTgId.get(tgId) ?? null;
    },
    async unlinkByUserId(userId) {
      const rec = telegramAccountsByUser.get(userId);
      if (!rec) return false;
      telegramAccountsByUser.delete(userId);
      telegramAccountsByTgId.delete(rec.telegramUserId);
      return true;
    },
  };

  const queueProducer = {
    async enqueueTask(payload) {
      queuedJobs.push(structuredClone(payload));
      return { jobId: `${payload.taskId}-${payload.action}` };
    },
    async close() {},
  };

  const workerServiceToken = 'synthetic-worker-token-32-chars-min';
  const telegramServiceToken = 'synthetic-telegram-token-32-chars-x';

  const taskService = new TaskService({
    taskRepository,
    resumeRepository,
    profileRepository,
    checkpointRepository,
    eventRepository,
    queueProducer,
    logger,
    resolveDns:
      options.resolveDns ??
      (async (host) => {
        if (host === 'private.example.test') {
          return [{ address: '10.0.0.5', family: 4 }];
        }
        return [{ address: '93.184.216.34', family: 4 }];
      }),
  });

  const telegramService = new TelegramLinkService({
    repository: telegramRepository,
    logger,
    linkTtlSeconds: 600,
    now: () => currentTime,
  });

  const tokenConfig = {
    accessSecret: 'synthetic-phase8-jwt-secret-at-least-32-chars-long',
    accessTtlSeconds: 900,
    refreshTtlSeconds: 604800,
    secureCookies: false,
  };

  const app = createApp({
    logger,
    version: '0.1.0-test',
    allowedOrigins: ['http://localhost:5173'],
    phase1: {
      authService: new AuthService({
        userRepository,
        refreshTokenRepository,
        passwordHasher: new BcryptPasswordHasher(4),
        tokenConfig,
        logger,
      }),
      profileService: new ProfileService(profileRepository, logger),
      tokenConfig,
      rateLimitWindowMs: 60000,
      rateLimitMax: 100,
    },
    phase8: {
      taskService,
      telegramService,
      workerServiceToken,
      telegramServiceToken,
    },
  });

  return {
    app,
    resumesById,
    profilesByUserId,
    queuedJobs,
    linkCodes,
    workerServiceToken,
    telegramServiceToken,
    advanceTimeMs(ms) {
      currentTime = new Date(currentTime.getTime() + ms);
    },
  };
}

describe('Phase 8 Automation API, Worker Protocol & Telegram Linking (node test)', () => {
  it('defines Mongoose schemas and unique/TTL indexes for Telegram and TaskEvent models', () => {
    const codeIndexes = TelegramLinkCodeModel.schema.indexes();
    assert.equal(
      codeIndexes.some(
        ([fields, opts]) => fields.expiresAt === 1 && opts?.expireAfterSeconds === 0,
      ),
      true,
    );
    assert.equal(TelegramLinkCodeModel.schema.path('codeHash').options.unique, true);
    assert.equal(TelegramAccountModel.schema.path('userId').options.unique, true);
    assert.equal(TelegramAccountModel.schema.path('telegramUserId').options.unique, true);
    const eventIndexes = TaskEventModel.schema.indexes();
    assert.equal(
      eventIndexes.some(([fields]) => fields.taskId === 1 && fields.occurredAt === 1),
      true,
    );
  });

  it('enforces SSRF validation, idempotency, ownership, ID-only queue payloads, worker protocol, and Telegram link replay protection', async () => {
    const h = createInMemoryHarness();
    const server = h.app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const origin = 'http://localhost:5173';

    try {
      // Register User A and User B
      const regA = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'alice@example.test',
          password: 'SyntheticStrongPassword!81',
          displayName: 'Alice',
        }),
      });
      const userA = (await regA.json()).user;
      const cookieA = parseCookies(regA.headers);

      const regB = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'bob@example.test',
          password: 'SyntheticStrongPassword!82',
          displayName: 'Bob',
        }),
      });
      const userB = (await regB.json()).user;
      const cookieB = parseCookies(regB.headers);

      // Seed resumes and profile for User A
      h.resumesById.set('res-a', { id: 'res-a', userId: userA.id, status: 'READY' });
      h.resumesById.set('res-b', { id: 'res-b', userId: userB.id, status: 'READY' });
      h.profilesByUserId.set(userA.id, {
        userId: userA.id,
        personal: {
          fullName: 'Alice Synthetic',
          email: 'alice@example.test',
          salaryExpectation: '999999',
        },
        education: [],
        experience: [],
        skills: [],
        projects: [],
        customAnswers: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      // SSRF rejections
      for (const badUrl of [
        'http://jobs.example.com/apply',
        'https://127.0.0.1/apply',
        'https://169.254.169.254/latest/meta-data/',
        'https://private.example.test/apply',
      ]) {
        const res = await fetch(`${baseUrl}/api/v1/automation/tasks`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookieA, Origin: origin },
          body: JSON.stringify({ applicationUrl: badUrl }),
        });
        assert.equal(res.status, 400, `Expected 400 for SSRF URL ${badUrl}`);
      }
      assert.equal(h.queuedJobs.length, 0);

      // Resume ownership enforced
      const wrongResume = await fetch(`${baseUrl}/api/v1/automation/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA, Origin: origin },
        body: JSON.stringify({
          applicationUrl: 'https://jobs.example.com/apply',
          resumeId: 'res-b',
        }),
      });
      assert.equal(wrongResume.status, 404);

      // Create task with idempotency key -> 201, retry -> 200 same taskId, ID-only queue payload
      const create1 = await fetch(`${baseUrl}/api/v1/automation/tasks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieA,
          Origin: origin,
          'Idempotency-Key': 'idem-key-1',
        },
        body: JSON.stringify({
          applicationUrl: 'https://jobs.example.com/apply',
          resumeId: 'res-a',
        }),
      });
      assert.equal(create1.status, 201);
      const taskA = (await create1.json()).task;
      assert.equal(taskA.status, 'QUEUED');

      const create2 = await fetch(`${baseUrl}/api/v1/automation/tasks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieA,
          Origin: origin,
          'Idempotency-Key': 'idem-key-1',
        },
        body: JSON.stringify({
          applicationUrl: 'https://jobs.example.com/apply',
          resumeId: 'res-a',
        }),
      });
      assert.equal(create2.status, 200);
      assert.equal((await create2.json()).task.taskId, taskA.taskId);
      assert.equal(h.queuedJobs.length, 1);
      assert.deepEqual(Object.keys(h.queuedJobs[0]).sort(), ['action', 'requestedAt', 'taskId']);
      assert.equal(h.queuedJobs[0].action, 'START');

      // User B isolation (list + get/pause/resume/cancel/events)
      const listB = await (
        await fetch(`${baseUrl}/api/v1/automation/tasks`, { headers: { Cookie: cookieB } })
      ).json();
      assert.equal(listB.tasks.length, 0);
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/automation/tasks/${taskA.taskId}`, {
            headers: { Cookie: cookieB },
          })
        ).status,
        404,
      );
      for (const action of ['pause', 'resume', 'cancel']) {
        assert.equal(
          (
            await fetch(`${baseUrl}/api/v1/automation/tasks/${taskA.taskId}/${action}`, {
              method: 'POST',
              headers: { Cookie: cookieB, Origin: origin },
            })
          ).status,
          404,
        );
      }
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/automation/tasks/${taskA.taskId}/events`, {
            headers: { Cookie: cookieB },
          })
        ).status,
        404,
      );

      // Worker protocol auth checks
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/internal/worker/tasks/${taskA.taskId}/claim`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workerId: 'worker-1' }),
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/internal/worker/tasks/${taskA.taskId}/claim`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-worker-token': 'wrong-token' },
            body: JSON.stringify({ workerId: 'worker-1' }),
          })
        ).status,
        401,
      );

      // Valid worker claim -> status -> checkpoint -> allowlisted profile values -> approval
      const claimRes = await fetch(
        `${baseUrl}/api/v1/internal/worker/tasks/${taskA.taskId}/claim`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-worker-token': h.workerServiceToken },
          body: JSON.stringify({ workerId: 'worker-1', browserSessionId: 'sess-1' }),
        },
      );
      assert.equal(claimRes.status, 200);
      assert.equal((await claimRes.json()).task.status, 'STARTING');

      const statusRes = await fetch(
        `${baseUrl}/api/v1/internal/worker/tasks/${taskA.taskId}/status`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-worker-token': h.workerServiceToken },
          body: JSON.stringify({ status: 'INSPECTING', currentStep: 1, totalSteps: 2 }),
        },
      );
      assert.equal(statusRes.status, 200);

      const cpRes = await fetch(
        `${baseUrl}/api/v1/internal/worker/tasks/${taskA.taskId}/checkpoint`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-worker-token': h.workerServiceToken },
          body: JSON.stringify({
            version: 1,
            status: 'INSPECTING',
            currentStep: 1,
            totalSteps: 2,
            steps: [],
            completedFieldIds: [],
            browserSessionId: 'sess-1',
          }),
        },
      );
      assert.equal(cpRes.status, 201);

      const valuesRes = await fetch(
        `${baseUrl}/api/v1/internal/worker/tasks/${taskA.taskId}/profile-values?keys=personal.fullName,personal.salaryExpectation,user.passwordHash`,
        { headers: { 'x-worker-token': h.workerServiceToken } },
      );
      assert.equal(valuesRes.status, 200);
      const valuesBody = await valuesRes.json();
      assert.equal(valuesBody.values['personal.fullName'], 'Alice Synthetic');
      assert.equal('personal.salaryExpectation' in valuesBody.values, false);
      assert.equal('user.passwordHash' in valuesBody.values, false);

      const approvalRes = await fetch(
        `${baseUrl}/api/v1/internal/worker/tasks/${taskA.taskId}/approval`,
        { headers: { 'x-worker-token': h.workerServiceToken } },
      );
      assert.equal(approvalRes.status, 200);
      assert.equal((await approvalRes.json()).approval.status, 'PENDING');

      // Pause -> Resume (enqueues RESUME ID-only) -> Cancel -> Invalid transition 409
      const paused = await fetch(`${baseUrl}/api/v1/automation/tasks/${taskA.taskId}/pause`, {
        method: 'POST',
        headers: { Cookie: cookieA, Origin: origin },
      });
      assert.equal(paused.status, 200);
      assert.equal((await paused.json()).task.status, 'PAUSED_FOR_USER');

      const resumed = await fetch(`${baseUrl}/api/v1/automation/tasks/${taskA.taskId}/resume`, {
        method: 'POST',
        headers: { Cookie: cookieA, Origin: origin },
      });
      assert.equal(resumed.status, 200);
      assert.equal((await resumed.json()).task.status, 'RECOVERING');
      assert.equal(h.queuedJobs.length, 2);
      assert.equal(h.queuedJobs[1].action, 'RESUME');
      assert.deepEqual(Object.keys(h.queuedJobs[1]).sort(), ['action', 'requestedAt', 'taskId']);

      const cancelled = await fetch(`${baseUrl}/api/v1/automation/tasks/${taskA.taskId}/cancel`, {
        method: 'POST',
        headers: { Cookie: cookieA, Origin: origin },
      });
      assert.equal(cancelled.status, 200);
      assert.equal((await cancelled.json()).task.status, 'CANCELLED');

      const invalidResume = await fetch(
        `${baseUrl}/api/v1/automation/tasks/${taskA.taskId}/resume`,
        {
          method: 'POST',
          headers: { Cookie: cookieA, Origin: origin },
        },
      );
      assert.equal(invalidResume.status, 409);

      const eventsRes = await (
        await fetch(`${baseUrl}/api/v1/automation/tasks/${taskA.taskId}/events`, {
          headers: { Cookie: cookieA },
        })
      ).json();
      assert.ok(eventsRes.events.length >= 5);

      // Telegram internal token auth rejection
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/internal/telegram/complete-link`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: 'abcdef1234', telegramUserId: '111222' }),
          })
        ).status,
        401,
      );

      // Expired Telegram link code rejected
      const expiredRes = await (
        await fetch(`${baseUrl}/api/v1/telegram/link-code`, {
          method: 'POST',
          headers: { Cookie: cookieA, Origin: origin },
        })
      ).json();
      assert.equal(h.linkCodes.has(expiredRes.code), false);
      assert.equal(h.linkCodes.has(hashLinkCode(expiredRes.code)), true);
      h.advanceTimeMs(601_000);
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/internal/telegram/complete-link`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-telegram-service-token': h.telegramServiceToken,
            },
            body: JSON.stringify({ code: expiredRes.code, telegramUserId: '111222' }),
          })
        ).status,
        401,
      );

      // Unlinked Telegram user cannot query tasks
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/v1/internal/telegram/tasks/${taskA.taskId}?telegramUserId=111222`,
            { headers: { 'x-telegram-service-token': h.telegramServiceToken } },
          )
        ).status,
        401,
      );

      // Valid one-time code links once, replay is blocked
      const validCodeRes = await (
        await fetch(`${baseUrl}/api/v1/telegram/link-code`, {
          method: 'POST',
          headers: { Cookie: cookieA, Origin: origin },
        })
      ).json();
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/internal/telegram/complete-link`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-telegram-service-token': h.telegramServiceToken,
            },
            body: JSON.stringify({ code: validCodeRes.code, telegramUserId: '111222' }),
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/internal/telegram/complete-link`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-telegram-service-token': h.telegramServiceToken,
            },
            body: JSON.stringify({ code: validCodeRes.code, telegramUserId: '999888' }),
          })
        ).status,
        401,
      );

      // Linked Telegram user status + task access + cross-user isolation
      const statusA = await (
        await fetch(`${baseUrl}/api/v1/telegram/status`, { headers: { Cookie: cookieA } })
      ).json();
      assert.equal(statusA.linked, true);

      const tgTaskA = await fetch(
        `${baseUrl}/api/v1/internal/telegram/tasks/${taskA.taskId}?telegramUserId=111222`,
        { headers: { 'x-telegram-service-token': h.telegramServiceToken } },
      );
      assert.equal(tgTaskA.status, 200);
      assert.equal((await tgTaskA.json()).task.status, 'CANCELLED');

      // Link User B as 333444 and verify User B cannot inspect User A's task via Telegram
      const codeB = (
        await (
          await fetch(`${baseUrl}/api/v1/telegram/link-code`, {
            method: 'POST',
            headers: { Cookie: cookieB, Origin: origin },
          })
        ).json()
      ).code;
      await fetch(`${baseUrl}/api/v1/internal/telegram/complete-link`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-service-token': h.telegramServiceToken,
        },
        body: JSON.stringify({ code: codeB, telegramUserId: '333444' }),
      });
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/v1/internal/telegram/tasks/${taskA.taskId}?telegramUserId=333444`,
            { headers: { 'x-telegram-service-token': h.telegramServiceToken } },
          )
        ).status,
        404,
      );

      // Unlink User A
      const unlinkA = await (
        await fetch(`${baseUrl}/api/v1/telegram/link`, {
          method: 'DELETE',
          headers: { Cookie: cookieA, Origin: origin },
        })
      ).json();
      assert.equal(unlinkA.unlinked, true);
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/v1/internal/telegram/tasks/${taskA.taskId}?telegramUserId=111222`,
            { headers: { 'x-telegram-service-token': h.telegramServiceToken } },
          )
        ).status,
        401,
      );
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
