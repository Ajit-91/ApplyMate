import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { SERVICE_NAMES } from '@applymate/shared-types';
import {
  EnvValidationError,
  apiErrorEnvelopeSchema,
  assertProductionApiEnv,
  healthResponseSchema,
  parseApiEnv,
  parseWorkerEnv,
  readinessResponseSchema,
} from '@applymate/validation';
import { createLogger } from '@applymate/logger';
import { createApp } from '../../apps/api/dist/app.js';
import { bootWorker, describeWorkerStartup } from '../../apps/browser-worker/dist/worker.js';

function createMemorySink() {
  const chunks = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(chunk.toString());
      cb();
    },
  });
  return {
    stream,
    readAll: () => chunks.join(''),
    getRecords: () =>
      chunks
        .join('')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
  };
}

describe('phase 0 foundation (node test)', () => {
  it('resolves packages, validates env without leaking secrets, and enforces prod requirements', () => {
    assert.deepEqual([...SERVICE_NAMES], ['api', 'web', 'browser-worker']);
    const apiEnv = parseApiEnv({ NODE_ENV: 'test', PORT: '', B2_ENDPOINT: '' });
    assert.equal(apiEnv.PORT, 3000);
    assert.equal(apiEnv.B2_ENDPOINT, undefined);
    assert.equal(apiEnv.JWT_ACCESS_TTL_SECONDS, 900);

    const sentinel = 'synthetic-secret-value-not-for-errors';
    assert.throws(
      () => parseApiEnv({ B2_ENDPOINT: sentinel }),
      (error) => error instanceof EnvValidationError && !error.message.includes(sentinel),
    );

    const prodWeak = parseApiEnv({ NODE_ENV: 'production', JWT_ACCESS_SECRET: 'short' });
    assert.throws(() => assertProductionApiEnv(prodWeak), EnvValidationError);

    const wEnv = parseWorkerEnv({ NODE_ENV: 'test', WORKER_SERVICE_TOKEN: 'tok-xyz' });
    const summary = describeWorkerStartup(wEnv);
    assert.equal(summary.serviceTokenConfigured, true);
    assert.ok(!JSON.stringify(summary).includes('tok-xyz'));
  });

  it('redacts secrets, emails, tokens, and profile data in Pino logs', () => {
    const sink = createMemorySink();
    const logger = createLogger({ service: 'redaction-test', destination: sink.stream });
    logger.info(
      {
        authorization: 'Bearer synthetic-jwt',
        cookie: 'am_access=synthetic',
        password: 'synthetic-password',
        email: 'synthetic@example.test',
        personal: { fullName: 'Synthetic Person' },
        education: [{ institution: 'Synthetic U' }],
        resumeUrl: 'https://private.example/synthetic.pdf',
        safe: 'visible',
      },
      'test',
    );
    const [rec] = sink.getRecords();
    assert.equal(rec.authorization, '[REDACTED]');
    assert.equal(rec.cookie, '[REDACTED]');
    assert.equal(rec.password, '[REDACTED]');
    assert.equal(rec.email, '[REDACTED]');
    assert.equal(rec.personal, '[REDACTED]');
    assert.equal(rec.education, '[REDACTED]');
    assert.equal(rec.resumeUrl, '[REDACTED]');
    assert.equal(rec.safe, 'visible');
    bootWorker(parseWorkerEnv({ NODE_ENV: 'test' }), logger);
    assert.ok(randomUUID().length > 0);
  });

  it('serves /health, /ready, and standard 404 error envelope', async () => {
    const sink = createMemorySink();
    const logger = createLogger({ service: 'api', level: 'silent', destination: sink.stream });
    const app = createApp({ logger, version: '0.1.0-test' });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));

    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}`;
      const health = await fetch(`${baseUrl}/health`);
      assert.equal(health.status, 200);
      assert.equal(health.headers.get('x-powered-by'), null);
      assert.ok(health.headers.get('x-request-id'));
      healthResponseSchema.parse(await health.json());

      const ready = await fetch(`${baseUrl}/ready`);
      assert.equal(ready.status, 200);
      const readyBody = readinessResponseSchema.parse(await ready.json());
      assert.equal(readyBody.checks.env, 'ok');
      assert.equal(readyBody.checks.database, 'not_configured');

      const notFound = await fetch(`${baseUrl}/missing`);
      assert.equal(notFound.status, 404);
      const errBody = apiErrorEnvelopeSchema.parse(await notFound.json());
      assert.equal(errBody.error.code, 'NOT_FOUND');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
