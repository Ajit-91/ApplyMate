import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import type { ApiErrorCode, ApiErrorDetail, ApiErrorEnvelope } from '@applymate/shared-types';
import type { ZodError } from 'zod';

export interface RequestWithId extends Request {
  requestId?: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode;
  public readonly details: ApiErrorDetail[];

  constructor(
    statusCode: number,
    code: ApiErrorCode,
    message: string,
    details: ApiErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function getRequestId(req: Request): string {
  const withId = req as RequestWithId;
  if (!withId.requestId) {
    withId.requestId = randomUUID();
  }
  return withId.requestId;
}

export function sendError(
  res: Response,
  statusCode: number,
  code: ApiErrorCode,
  message: string,
  requestId: string,
  details: ApiErrorDetail[] = [],
): void {
  const body: ApiErrorEnvelope = {
    error: {
      code,
      message,
      requestId,
      details,
    },
  };
  res.status(statusCode).json(body);
}

export function formatZodError(error: ZodError): ApiErrorDetail[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.') || 'body',
    message: issue.message,
  }));
}
