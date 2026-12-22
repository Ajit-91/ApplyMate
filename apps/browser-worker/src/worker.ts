import type { Logger } from '@applymate/logger';
import type { HealthResponse } from '@applymate/shared-types';
import type { WorkerEnv } from '@applymate/validation';
import { PlaywrightBrowserLauncher } from './browser/playwright-launcher.js';
import { BrowserSessionManager, type BrowserLauncher } from './browser/session-manager.js';

export const WORKER_VERSION = '0.1.0';

export function getWorkerHealth(version: string = WORKER_VERSION): HealthResponse {
  return {
    status: 'ok',
    service: 'browser-worker',
    version,
    timestamp: new Date().toISOString(),
  };
}

export function describeWorkerStartup(env: WorkerEnv): {
  nodeEnv: WorkerEnv['NODE_ENV'];
  apiBaseUrl: string;
  remoteViewEnabled: boolean;
  browserHeadless: boolean;
  maxConcurrentSessions: 1;
  sessionTimeoutMs: number;
  idleTimeoutMs: number;
  serviceTokenConfigured: boolean;
} {
  return {
    nodeEnv: env.NODE_ENV,
    apiBaseUrl: env.API_BASE_URL,
    remoteViewEnabled: env.REMOTE_VIEW_ENABLED,
    browserHeadless: env.BROWSER_HEADLESS,
    maxConcurrentSessions: 1,
    sessionTimeoutMs: env.BROWSER_SESSION_TIMEOUT_MS,
    idleTimeoutMs: env.BROWSER_IDLE_TIMEOUT_MS,
    serviceTokenConfigured: Boolean(env.WORKER_SERVICE_TOKEN),
  };
}

export function createWorkerSessionManager(
  env: WorkerEnv,
  logger: Logger,
  launcher: BrowserLauncher = new PlaywrightBrowserLauncher(),
): BrowserSessionManager {
  return new BrowserSessionManager({
    launcher,
    logger,
    defaultHeadless: env.BROWSER_HEADLESS,
    sessionTimeoutMs: env.BROWSER_SESSION_TIMEOUT_MS,
    idleTimeoutMs: env.BROWSER_IDLE_TIMEOUT_MS,
    remoteViewEnabled: env.REMOTE_VIEW_ENABLED,
    remoteViewDisplay: env.REMOTE_VIEW_DISPLAY,
    ...(env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: env.CHROMIUM_EXECUTABLE_PATH } : {}),
  });
}

export function bootWorker(env: WorkerEnv, logger: Logger): HealthResponse {
  const health = getWorkerHealth();
  logger.info(
    {
      ...describeWorkerStartup(env),
      version: health.version,
    },
    'ApplyMate browser worker initialized (single-session mode, no public DevTools/VNC port)',
  );
  return health;
}
