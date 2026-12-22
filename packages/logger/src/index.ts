import pino, { type DestinationStream, type LevelWithSilent, type Logger } from 'pino';

export const DEFAULT_REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-worker-token"]',
  'req.headers["x-telegram-service-token"]',
  'res.headers["set-cookie"]',
  'authorization',
  'cookie',
  'cookies',
  'token',
  'accessToken',
  'refreshToken',
  'tokenHash',
  'replacedByTokenHash',
  'workerServiceToken',
  'telegramBotToken',
  'telegramServiceToken',
  'linkCode',
  'codeHash',
  'password',
  'newPassword',
  'passwordHash',
  'secret',
  'apiKey',
  'email',
  'phone',
  'address',
  'salaryExpectation',
  'workAuthorization',
  'profileValues',
  'personal',
  'education',
  'experience',
  'skills',
  'projects',
  'customAnswers',
  'resumeUrl',
  'uploadUrl',
  'downloadUrl',
  'presignedUrl',
  'objectKey',
  'signedUrl',
  'b2Endpoint',
  'b2KeyId',
  'b2ApplicationKey',
  'storageCredentials',
  'mongodbUri',
  'redisUrl',
  '*.authorization',
  '*.cookie',
  '*.cookies',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.tokenHash',
  '*.replacedByTokenHash',
  '*.workerServiceToken',
  '*.telegramBotToken',
  '*.telegramServiceToken',
  '*.linkCode',
  '*.codeHash',
  '*.password',
  '*.newPassword',
  '*.passwordHash',
  '*.secret',
  '*.apiKey',
  '*.email',
  '*.phone',
  '*.address',
  '*.salaryExpectation',
  '*.workAuthorization',
  '*.profileValues',
  '*.personal',
  '*.education',
  '*.experience',
  '*.skills',
  '*.projects',
  '*.customAnswers',
  '*.resumeUrl',
  '*.uploadUrl',
  '*.downloadUrl',
  '*.presignedUrl',
  '*.objectKey',
  '*.signedUrl',
  '*.b2Endpoint',
  '*.b2KeyId',
  '*.b2ApplicationKey',
  '*.storageCredentials',
  '*.mongodbUri',
  '*.redisUrl',
];

export interface CreateLoggerOptions {
  service: string;
  level?: LevelWithSilent;
  redactPaths?: readonly string[];
  destination?: DestinationStream;
}

export function createLogger(options: CreateLoggerOptions): Logger {
  const paths = options.redactPaths
    ? [...new Set([...DEFAULT_REDACT_PATHS, ...options.redactPaths])]
    : [...DEFAULT_REDACT_PATHS];

  const pinoOptions: pino.LoggerOptions = {
    level: options.level ?? 'info',
    base: { service: options.service },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths,
      censor: '[REDACTED]',
    },
  };

  if (options.destination) {
    return pino(pinoOptions, options.destination);
  }

  return pino(pinoOptions);
}

export type { Logger, LevelWithSilent } from 'pino';
