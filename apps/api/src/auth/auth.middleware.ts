import type { NextFunction, Request, Response } from 'express';
import { getRequestId, sendError } from '../http/errors.js';
import {
  ACCESS_TOKEN_COOKIE,
  verifyAccessToken,
  type AccessTokenClaims,
  type TokenConfig,
} from './tokens.js';

export interface AuthenticatedRequest extends Request {
  auth?: AccessTokenClaims;
}

function extractAccessToken(req: Request): string | undefined {
  const cookieToken = (req.cookies as Record<string, unknown> | undefined)?.[ACCESS_TOKEN_COOKIE];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer.length > 0) {
      return bearer;
    }
  }

  return undefined;
}

export function createRequireAuthMiddleware(tokenConfig: TokenConfig) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const token = extractAccessToken(req);
    if (!token) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }

    const claims = await verifyAccessToken(token, tokenConfig);
    if (!claims) {
      sendError(res, 401, 'UNAUTHORIZED', 'Invalid or expired access token.', getRequestId(req));
      return;
    }

    (req as AuthenticatedRequest).auth = claims;
    next();
  };
}
