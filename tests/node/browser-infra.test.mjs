import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { createLogger } from '@applymate/logger';
import { ORACLE_1GB_CHROMIUM_ARGS } from '../../apps/browser-worker/dist/browser/playwright-launcher.js';
import {
  BrowserSessionManager,
  SessionLimitError,
} from '../../apps/browser-worker/dist/browser/session-manager.js';
import {
  UnsafeUrlError,
  isBlockedIpAddress,
  validateNavigationUrl,
} from '../../apps/browser-worker/dist/security/url-guard.js';

function silentLogger() {
  return createLogger({
    service: 'browser-worker-node-test',
    level: 'silent',
    destination: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
  });
}

function fakeLauncher() {
  let closes = 0;
  let disconnectHandler = null;
  return {
    launcher: {
      async launch() {
        return {
          async newContext() {
            return {
              async newPage() {
                return {
                  async goto() {},
                  async title() {
                    return 'Fixture';
                  },
                  async close() {},
                };
              },
              async close() {},
            };
          },
          async close() {
            closes += 1;
          },
          onDisconnected(fn) {
            disconnectHandler = fn;
          },
          isConnected() {
            return true;
          },
        };
      },
    },
    getCloses: () => closes,
    disconnect: () => disconnectHandler?.(),
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

describe('Phase 3 Browser Infrastructure (node test)', () => {
  it('blocks SSRF targets across IPv4, IPv6, metadata, schemes, and DNS rebinding', async () => {
    for (const ip of [
      '127.0.0.1',
      '10.0.0.5',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      'fe80::1',
      'fd00:ec2::254',
    ]) {
      assert.equal(isBlockedIpAddress(ip), true, `Expected ${ip} blocked`);
    }
    assert.equal(isBlockedIpAddress('93.184.216.34'), false);

    await assert.rejects(() => validateNavigationUrl('file:///etc/passwd'), UnsafeUrlError);
    await assert.rejects(() => validateNavigationUrl('http://example.com'), UnsafeUrlError);
    await assert.rejects(
      () => validateNavigationUrl('https://user:pass@example.com'),
      UnsafeUrlError,
    );
    await assert.rejects(
      () =>
        validateNavigationUrl('https://rebind.example/form', {
          resolveDns: async () => [{ address: '169.254.169.254', family: 4 }],
        }),
      UnsafeUrlError,
    );

    const ok = await validateNavigationUrl('https://forms.example.com/apply', {
      resolveDns: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    assert.equal(ok.url.hostname, 'forms.example.com');
  });

  it('enforces single session limit, no DevTools port, idle/lease cleanup, and crash recovery', async () => {
    assert.equal(
      ORACLE_1GB_CHROMIUM_ARGS.some((arg) => arg.includes('remote-debugging-port')),
      false,
    );

    const fake = fakeLauncher();
    const manager = new BrowserSessionManager({
      launcher: fake.launcher,
      logger: silentLogger(),
      idleTimeoutMs: 40,
      sessionTimeoutMs: 200,
    });

    const s1 = await manager.acquire({ taskId: 't1' });
    await assert.rejects(() => manager.acquire({ taskId: 't2' }), SessionLimitError);
    assert.equal(manager.getMetrics().activeSessions, 1);

    await s1.release('done');
    assert.equal(manager.getMetrics().activeSessions, 0);
    assert.equal(fake.getCloses(), 1);

    // Crash recovery
    await manager.acquire({ taskId: 't3' });
    fake.disconnect();
    await wait(20);
    assert.equal(manager.getMetrics().activeSessions, 0);

    // Idle timeout cleanup
    await manager.acquire({ taskId: 't4' });
    await wait(70);
    assert.equal(manager.getMetrics().activeSessions, 0);
  });
});
