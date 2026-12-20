import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger } from '@applymate/logger';
import {
  apiErrorEnvelopeSchema,
  healthResponseSchema,
  readinessResponseSchema,
} from '@applymate/validation';
import { createApp } from './app.js';

function createSilentLogger() {
  const destination = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  return createLogger({
    service: 'api',
    level: 'silent',
    destination,
  });
}

describe('api foundation endpoints', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createApp({
      logger: createSilentLogger(),
      version: '0.1.0-test',
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  });

  it('returns valid health payload and request id header', async () => {
    const response = await fetch(`${baseUrl}/health`);
    expect(response.status).toBe(200);
    expect(response.headers.get('x-request-id')).toBeTruthy();
    expect(response.headers.get('x-powered-by')).toBeNull();

    const body = healthResponseSchema.parse(await response.json());
    expect(body.status).toBe('ok');
    expect(body.service).toBe('api');
    expect(body.version).toBe('0.1.0-test');
  });

  it('returns valid readiness payload', async () => {
    const response = await fetch(`${baseUrl}/ready`);
    expect(response.status).toBe(200);

    const body = readinessResponseSchema.parse(await response.json());
    expect(body.status).toBe('ready');
    expect(body.service).toBe('api');
    expect(body.checks.env).toBe('ok');
  });

  it('returns standard error envelope for unknown routes', async () => {
    const response = await fetch(`${baseUrl}/does-not-exist`);
    expect(response.status).toBe(404);

    const requestId = response.headers.get('x-request-id');
    const body = apiErrorEnvelopeSchema.parse(await response.json());
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.requestId).toBe(requestId);
    expect(body.error.details).toEqual([]);
  });
});
