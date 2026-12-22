import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import {
  DuplicateKeyError,
  AuditEventModel,
  AutomationTaskModel,
  TaskCheckpointModel,
} from '@applymate/database';
import { createLogger } from '@applymate/logger';
import { createApp } from '../../apps/api/dist/app.js';
import { AuthService } from '../../apps/api/dist/auth/auth.service.js';
import { BcryptPasswordHasher } from '../../apps/api/dist/auth/password.js';
import { ProfileService } from '../../apps/api/dist/profile/profile.service.js';
import { ReviewService } from '../../apps/api/dist/review/review.service.js';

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

describe('Phase 7 Review API, Approval Persistence, Ownership & Schemas (node test)', () => {
  it('validates Mongoose schemas and indexes for tasks, checkpoints, and audit events', () => {
    assert.equal(AutomationTaskModel.schema.path('status').options.required, true);
    assert.equal(AuditEventModel.schema.path('actor').options.required, true);
    const cpIndexes = TaskCheckpointModel.schema.indexes();
    assert.equal(
      cpIndexes.some(
        ([fields, opts]) => fields.taskId === 1 && fields.version === 1 && opts?.unique === true,
      ),
      true,
    );
  });

  it('enforces ownership, rejects missing confirmation/stale version, and persists auditable approval', async () => {
    const usersById = new Map();
    const usersByEmail = new Map();
    const tokensByHash = new Map();
    const profilesByUserId = new Map();
    const tasks = new Map();
    const audits = [];

    const logger = createLogger({
      service: 'api-phase7-test',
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

    const taskRepository = {
      async findByIdForUser(taskId, userId) {
        const t = tasks.get(taskId);
        return t && t.userId === userId ? structuredClone(t) : null;
      },
      async approveAtomic({ taskId, userId, expectedReviewVersion, approvedAt }) {
        const t = tasks.get(taskId);
        if (
          !t ||
          t.userId !== userId ||
          t.status !== 'READY_FOR_REVIEW' ||
          t.reviewVersion !== expectedReviewVersion ||
          t.submission.status !== 'NOT_STARTED'
        ) {
          return null;
        }
        t.approval = {
          status: 'APPROVED',
          approvedBy: userId,
          approvedAt: approvedAt.toISOString(),
          approvalVersion: expectedReviewVersion,
        };
        return structuredClone(t);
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
        return cp;
      },
      async loadLatest(taskId) {
        return {
          taskId,
          version: 2,
          status: 'READY_FOR_REVIEW',
          applicationUrl: 'https://forms.example.com/apply',
          currentStep: 1,
          totalSteps: 2,
          steps: [],
          completedFieldIds: [],
          browserSessionId: null,
          lastCheckpointAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        };
      },
    };

    const auditRepository = {
      async record(entry) {
        const rec = {
          id: randomUUID(),
          ...entry,
          occurredAt: entry.occurredAt.toISOString(),
        };
        audits.push(rec);
        return rec;
      },
      async listByTaskForUser(taskId, userId) {
        return audits.filter((a) => a.taskId === taskId && a.userId === userId);
      },
    };

    const tokenConfig = {
      accessSecret: 'synthetic-phase7-jwt-secret-at-least-32-chars-long',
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
        profileService: new ProfileService(
          {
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
          },
          logger,
        ),
        tokenConfig,
        rateLimitWindowMs: 60000,
        rateLimitMax: 100,
      },
      phase7: {
        reviewService: new ReviewService({
          taskRepository,
          checkpointRepository,
          auditRepository,
          logger,
        }),
      },
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      const regA = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'a@example.test',
          password: 'SyntheticStrongPassword!77',
          displayName: 'A',
        }),
      });
      const userA = (await regA.json()).user;
      const cookieA = parseCookies(regA.headers);

      const regB = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'b@example.test',
          password: 'SyntheticStrongPassword!88',
          displayName: 'B',
        }),
      });
      const cookieB = parseCookies(regB.headers);

      const now = new Date().toISOString();
      tasks.set('task-a', {
        taskId: 'task-a',
        userId: userA.id,
        applicationUrl: 'https://forms.example.com/apply',
        status: 'READY_FOR_REVIEW',
        selectedResumeId: null,
        currentStep: 1,
        totalSteps: 2,
        reviewVersion: 2,
        approval: { status: 'PENDING', approvedBy: null, approvedAt: null, approvalVersion: 0 },
        submission: { status: 'NOT_STARTED', attemptedAt: null, verifiedAt: null, attemptCount: 0 },
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
      });

      // User B cannot access User A's review/approve/audit
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/automation/tasks/task-a/review`, {
            headers: { Cookie: cookieB },
          })
        ).status,
        404,
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/automation/tasks/task-a/approve-submission`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: cookieB,
              Origin: 'http://localhost:5173',
            },
            body: JSON.stringify({ reviewVersion: 2, confirmExplicitApproval: true }),
          })
        ).status,
        404,
      );

      // Missing explicit confirmation -> 400
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/automation/tasks/task-a/approve-submission`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: cookieA,
              Origin: 'http://localhost:5173',
            },
            body: JSON.stringify({ reviewVersion: 2, confirmExplicitApproval: false }),
          })
        ).status,
        400,
      );

      // Stale reviewVersion -> 409
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/automation/tasks/task-a/approve-submission`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: cookieA,
              Origin: 'http://localhost:5173',
            },
            body: JSON.stringify({ reviewVersion: 1, confirmExplicitApproval: true }),
          })
        ).status,
        409,
      );

      // Valid approval -> 200 and audit event persisted
      const ok = await fetch(`${baseUrl}/api/v1/automation/tasks/task-a/approve-submission`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieA,
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({ reviewVersion: 2, confirmExplicitApproval: true }),
      });
      assert.equal(ok.status, 200);
      const okBody = await ok.json();
      assert.equal(okBody.approval.status, 'APPROVED');
      assert.equal(okBody.approval.approvedBy, userA.id);
      assert.equal(okBody.approval.approvalVersion, 2);

      const auditRes = await fetch(`${baseUrl}/api/v1/automation/tasks/task-a/audit`, {
        headers: { Cookie: cookieA },
      });
      assert.equal(auditRes.status, 200);
      const auditBody = await auditRes.json();
      assert.equal(auditBody.events.length, 1);
      assert.equal(auditBody.events[0].eventType, 'task.submission_approved');
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
