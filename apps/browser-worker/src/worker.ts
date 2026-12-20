import type { Logger } from '@applymate/logger';
import type { HealthResponse } from '@applymate/shared-types';
import type { WorkerEnv } from '@applymate/validation';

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
  serviceTokenConfigured: boolean;
} {
  return {
    nodeEnv: env.NODE_ENV,
    apiBaseUrl: env.API_BASE_URL,
    remoteViewEnabled: env.REMOTE_VIEW_ENABLED,
    serviceTokenConfigured: Boolean(env.WORKER_SERVICE_TOKEN),
  };
}

export function bootWorker(env: WorkerEnv, logger: Logger): HealthResponse {
  const health = getWorkerHealth();
  logger.info(
    {
      ...describeWorkerStartup(env),
      version: health.version,
    },
    'ApplyMate browser worker scaffold initialized (no browser engine loaded in Phase 0)',
  );
  return health;
}
