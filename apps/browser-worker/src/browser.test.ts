import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from '@applymate/logger';
import { ORACLE_1GB_CHROMIUM_ARGS, getChromiumArgs } from './browser/playwright-launcher.js';
import {
  BrowserSessionManager,
  SessionLimitError,
  type BrowserLauncher,
} from './browser/session-manager.js';
import { UnsafeUrlError, isBlockedIpAddress, validateNavigationUrl } from './security/url-guard.js';

function createSilentLogger() {
  return createLogger({
    service: 'browser-worker-test',
    level: 'silent',
    destination: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
  });
}

function createFakeLauncher(options?: { failNewContext?: boolean }) {
  let launches = 0;
  let closes = 0;
  let contextCloses = 0;
  let disconnectHandler: (() => void) | null = null;
  let connected = true;

  const launcher: BrowserLauncher = {
    async launch() {
      launches += 1;
      connected = true;
      return {
        async newContext() {
          if (options?.failNewContext) {
            throw new Error('Simulated context creation failure');
          }
          return {
            async newPage() {
              return {
                async goto() {},
                async title() {
                  return 'Synthetic';
                },
                async close() {},
              };
            },
            async close() {
              contextCloses += 1;
            },
          };
        },
        async close() {
          connected = false;
          closes += 1;
        },
        onDisconnected(handler) {
          disconnectHandler = handler;
        },
        isConnected() {
          return connected;
        },
      };
    },
  };

  return {
    launcher,
    getLaunches: () => launches,
    getCloses: () => closes,
    getContextCloses: () => contextCloses,
    triggerDisconnect: () => {
      connected = false;
      disconnectHandler?.();
    },
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('SSRF URL guard', () => {
  it('blocks private, loopback, link-local, metadata, reserved, and IPv4-mapped IPv6 addresses', () => {
    const blocked = [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '127.0.0.1',
      '169.254.169.254',
      '172.16.5.4',
      '192.168.1.10',
      '224.0.0.1',
      '240.0.0.1',
      '::',
      '::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      'fe80::1',
      'fc00::1',
      'fd00:ec2::254',
      'ff02::1',
    ];
    for (const ip of blocked) {
      expect(isBlockedIpAddress(ip), `expected ${ip} to be blocked`).toBe(true);
    }

    expect(isBlockedIpAddress('93.184.216.34')).toBe(false);
    expect(isBlockedIpAddress('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
  });

  it('blocks unsafe schemes, credentials, internal hosts, and private DNS answers', async () => {
    const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];
    const rebindDns = async () => [{ address: '169.254.169.254', family: 4 }];

    await expect(validateNavigationUrl('file:///etc/passwd')).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
    await expect(validateNavigationUrl('javascript:alert(1)')).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
    await expect(validateNavigationUrl('http://example.com')).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
    await expect(validateNavigationUrl('https://user:pass@example.com')).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
    await expect(validateNavigationUrl('https://localhost/form')).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
    await expect(
      validateNavigationUrl('https://metadata.google.internal/computeMetadata/v1/'),
    ).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(
      validateNavigationUrl('https://evil-rebind.example/form', { resolveDns: rebindDns }),
    ).rejects.toBeInstanceOf(UnsafeUrlError);

    const safe = await validateNavigationUrl('https://forms.example.com/apply', {
      resolveDns: publicDns,
    });
    expect(safe.url.hostname).toBe('forms.example.com');
    expect(safe.resolvedAddresses).toEqual(['93.184.216.34']);

    const local = await validateNavigationUrl('http://127.0.0.1:4321/', {
      allowHttp: true,
      allowLocalhost: true,
    });
    expect(local.url.port).toBe('4321');
  });
});

describe('BrowserSessionManager', () => {
  it('enforces single active session and never includes public DevTools port flag', async () => {
    expect(ORACLE_1GB_CHROMIUM_ARGS.some((arg) => arg.includes('remote-debugging-port'))).toBe(
      false,
    );
    expect(getChromiumArgs('linux')).toContain('--disable-dev-shm-usage');
    expect(getChromiumArgs('win32')).not.toContain('--disable-dev-shm-usage');
    expect(getChromiumArgs('win32').some((arg) => arg.includes('remote-debugging-port'))).toBe(
      false,
    );

    const fake = createFakeLauncher();
    const manager = new BrowserSessionManager({
      launcher: fake.launcher,
      logger: createSilentLogger(),
      remoteViewEnabled: false,
    });

    const session = await manager.acquire({ taskId: 'task-1', requireVisibleDisplay: true });
    expect(session.headless).toBe(true);
    expect(manager.getMetrics().activeSessions).toBe(1);

    await expect(manager.acquire({ taskId: 'task-2' })).rejects.toBeInstanceOf(SessionLimitError);

    await session.release('done');
    expect(manager.getMetrics().activeSessions).toBe(0);
    expect(fake.getContextCloses()).toBe(1);
    expect(fake.getCloses()).toBe(1);

    const next = await manager.acquire({ taskId: 'task-3' });
    await next.release('done');
    expect(manager.getMetrics().totalSessionsStarted).toBe(2);
    expect(manager.getMetrics().totalSessionsClosed).toBe(2);
  });

  it('auto-cleans on idle timeout, lease timeout, crash disconnect, and acquire errors', async () => {
    const fake1 = createFakeLauncher();
    const idleMgr = new BrowserSessionManager({
      launcher: fake1.launcher,
      logger: createSilentLogger(),
      idleTimeoutMs: 40,
      sessionTimeoutMs: 5000,
    });
    const s1 = await idleMgr.acquire({ taskId: 'idle-task' });
    await sleep(25);
    s1.touch();
    await sleep(25);
    expect(idleMgr.getMetrics().activeSessions).toBe(1);
    await sleep(40);
    expect(idleMgr.getMetrics().activeSessions).toBe(0);

    const fake2 = createFakeLauncher();
    const leaseMgr = new BrowserSessionManager({
      launcher: fake2.launcher,
      logger: createSilentLogger(),
      idleTimeoutMs: 5000,
      sessionTimeoutMs: 40,
    });
    await leaseMgr.acquire({ taskId: 'lease-task' });
    await sleep(70);
    expect(leaseMgr.getMetrics().activeSessions).toBe(0);

    const fake3 = createFakeLauncher();
    const crashMgr = new BrowserSessionManager({
      launcher: fake3.launcher,
      logger: createSilentLogger(),
    });
    await crashMgr.acquire({ taskId: 'crash-task' });
    fake3.triggerDisconnect();
    await sleep(20);
    expect(crashMgr.getMetrics().activeSessions).toBe(0);

    const fake4 = createFakeLauncher({ failNewContext: true });
    const failMgr = new BrowserSessionManager({
      launcher: fake4.launcher,
      logger: createSilentLogger(),
    });
    await expect(failMgr.acquire({ taskId: 'fail-task' })).rejects.toThrow();
    expect(fake4.getCloses()).toBe(1);
    expect(failMgr.getMetrics().totalSessionsFailed).toBe(1);
    expect(failMgr.getMetrics().activeSessions).toBe(0);
  });
});
