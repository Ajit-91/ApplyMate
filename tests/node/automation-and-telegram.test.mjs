import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import {
  DuplicateKeyError,
  TelegramAccountModel,
  TelegramLinkCodeModel,
} from '@applymate/database';
import { createLogger } from '@applymate/logger';
import { createApp } from '../../apps/api/dist/app.js';
import { AuthService } from '../../apps/api/dist/auth/auth.service.js';
import { BcryptPasswordHasher } from '../../apps/api/dist/auth/password.js';
import { validateApplicationUrl } from '../../apps/api/dist/automation/url-validator.js';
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

describe('Telegram Linking & URL SSRF Protection (node test)', () => {
  it('defines Mongoose schemas and unique/TTL indexes for Telegram models', () => {
    assert.equal(TelegramAccountModel.schema.path('userId').options.unique, true);
    assert.equal(TelegramAccountModel.schema.path('telegramUserId').options.unique, true);
    assert.equal(TelegramLinkCodeModel.schema.path('codeHash').options.unique, true);
    const linkIndexes = TelegramLinkCodeModel.schema.indexes();
    assert.equal(
      linkIndexes.some(
        ([fields, opts]) => fields.expiresAt === 1 && opts?.expireAfterSeconds === 0,
      ),
      true,
    );
  });

  it('blocks private/localhost/non-HTTPS URLs and enforces Telegram link replay protection & service auth', async () => {
    // SSRF checks
    await assert.rejects(() => validateApplicationUrl('http://careers.example.com/job'));
    await assert.rejects(() => validateApplicationUrl('https://localhost/job'));
    await assert.rejects(() => validateApplicationUrl('https://169.254.169.254/latest/meta-data'));
    await assert.rejects(() =>
      validateApplicationUrl('https://rebind.example.com/job', {
        resolveDns: async () => [{ address: '127.0.0.1', family: 4 }],
      }),
    );
    const okUrl = await validateApplicationUrl('https://careers.example.com/job', {
      resolveDns: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    assert.equal(okUrl, 'https://careers.example.com/job');

    // In-memory auth + Telegram repos
    const usersById = new Map();
    const usersByEmail = new Map();
    const tokensByHash = new Map();
    const linkCodes = new Map();
    const tgAccounts = new Map();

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
        return usersByEmail.get(email) ?? null;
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
      async findByTokenHash(h) {
        return tokensByHash.get(h) ?? null;
      },
      async markRotated() {
        return true;
      },
      async revokeFamily() {
        return 0;
      },
    };
    const profileRepository = {
      async findByUserId() {
        return null;
      },
      async upsertByUserId(_u, i) {
        return i;
      },
    };
    const telegramRepository = {
      async createLinkCode(input) {
        const r = {
          codeHash: input.codeHash,
          userId: input.userId,
          expiresAt: input.expiresAt,
          consumedAt: null,
        };
        linkCodes.set(input.codeHash, r);
        return r;
      },
      async redeemLinkCodeAtomic(codeHash, now) {
        const r = linkCodes.get(codeHash);
        if (!r || r.consumedAt || r.expiresAt <= now) return null;
        r.consumedAt = now;
        return { ...r };
      },
      async upsertAccountLink(userId, telegramUserId, linkedAt) {
        const rec = { userId, telegramUserId, linkedAt };
        tgAccounts.set(userId, rec);
        return rec;
      },
      async findAccountByUserId(userId) {
        return tgAccounts.get(userId) ?? null;
      },
      async findAccountByTelegramUserId(tgId) {
        return [...tgAccounts.values()].find((a) => a.telegramUserId === tgId) ?? null;
      },
      async unlinkByUserId(userId) {
        return tgAccounts.delete(userId);
      },
    };

    const logger = createLogger({
      service: 'tg-test',
      level: 'silent',
      destination: new Writable({
        write(_c, _e, cb) {
          cb();
        },
      }),
    });
    const tokenConfig = {
      accessSecret: 'synthetic-telegram-jwt-secret-at-least-32-chars',
      accessTtlSeconds: 900,
      refreshTtlSeconds: 604800,
      secureCookies: false,
    };

    const app = createApp({
      logger,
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
      telegram: {
        telegramService: new TelegramLinkService({
          repository: telegramRepository,
          logger,
          linkTtlSeconds: 600,
        }),
        telegramServiceToken: 'synthetic-tg-token',
      },
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      const reg = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'tg-user@example.test',
          password: 'SyntheticPassword!123',
          displayName: 'TG User',
        }),
      });
      const cookie = parseCookies(reg.headers);

      // Generate link code (stored hashed)
      const codeRes = await fetch(`${baseUrl}/api/v1/telegram/link-code`, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: 'http://localhost:5173' },
      });
      assert.equal(codeRes.status, 201);
      const { code } = await codeRes.json();
      assert.ok(linkCodes.has(hashLinkCode(code)));

      // Service token required for complete-link
      const unauth = await fetch(`${baseUrl}/api/v1/internal/telegram/complete-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, telegramUserId: '999001' }),
      });
      assert.equal(unauth.status, 401);

      // First completion succeeds
      const linkOk = await fetch(`${baseUrl}/api/v1/internal/telegram/complete-link`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-service-token': 'synthetic-tg-token',
        },
        body: JSON.stringify({ code, telegramUserId: '999001' }),
      });
      assert.equal(linkOk.status, 200);

      // Replaying the same link code fails with 401
      const replay = await fetch(`${baseUrl}/api/v1/internal/telegram/complete-link`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-service-token': 'synthetic-tg-token',
        },
        body: JSON.stringify({ code, telegramUserId: '999002' }),
      });
      assert.equal(replay.status, 401);

      // Removed legacy task/worker routes return 404
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/internal/worker/tasks/abc/claim`, {
            method: 'POST',
          })
        ).status,
        404,
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/internal/telegram/tasks/abc`, {
            headers: { 'x-telegram-service-token': 'synthetic-tg-token' },
          })
        ).status,
        404,
      );

      // Unlink works
      const statusBefore = await (
        await fetch(`${baseUrl}/api/v1/telegram/status`, { headers: { Cookie: cookie } })
      ).json();
      assert.equal(statusBefore.linked, true);
      const unlinkRes = await fetch(`${baseUrl}/api/v1/telegram/link`, {
        method: 'DELETE',
        headers: { Cookie: cookie, Origin: 'http://localhost:5173' },
      });
      assert.equal(unlinkRes.status, 200);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
