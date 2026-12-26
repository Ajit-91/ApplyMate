import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getRequestId, sendError } from '../http/errors.js';

export function createServiceTokenMiddleware(headerName: string, expectedToken: string) {
  const expectedBuf = Buffer.from(expectedToken, 'utf8');
  return (req: Request, res: Response, next: NextFunction): void => {
    const raw = req.headers[headerName.toLowerCase()];
    if (typeof raw !== 'string' || raw.length === 0) {
      sendError(res, 401, 'UNAUTHORIZED', 'Service token required.', getRequestId(req));
      return;
    }
    const actualBuf = Buffer.from(raw, 'utf8');
    if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
      sendError(res, 401, 'UNAUTHORIZED', 'Invalid service token.', getRequestId(req));
      return;
    }
    next();
  };
}
