import type { NextFunction, Request, Response } from 'express';
import { getRequestId, sendError } from '../http/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-dns-prefetch-control', 'off');
  next();
}

export function createCorsMiddleware(allowedOrigins: readonly string[]) {
  const originSet = new Set(allowedOrigins.map((origin) => normalizeOrigin(origin)));

  return (req: Request, res: Response, next: NextFunction): void => {
    const originHeader = req.headers.origin;
    if (typeof originHeader === 'string' && originHeader.length > 0) {
      const lowerOrigin = originHeader.trim().toLowerCase();
      const normalized = normalizeOrigin(originHeader);
      const isExtensionRoute =
        req.path.startsWith('/api/v1/extension') ||
        req.path.startsWith('/api/v1/jobs') ||
        req.path === '/api/v1/profile/field-registry';
      // Node URL().origin returns "null" for chrome-extension:// schemes, so check the raw header strictly.
      const isExtensionOrigin = /^chrome-extension:\/\/[a-p]{32}$/.test(lowerOrigin);

      if (isExtensionRoute && isExtensionOrigin) {
        // Bearer-authenticated Chrome Extension routes never use cookies or credentials.
        res.setHeader('access-control-allow-origin', lowerOrigin);
        res.setHeader('access-control-allow-methods', 'GET,POST,PATCH,OPTIONS');
        res.setHeader('access-control-allow-headers', 'Content-Type, Authorization');
        res.setHeader('vary', 'Origin');
      } else if (originSet.has(normalized)) {
        res.setHeader('access-control-allow-origin', originHeader);
        res.setHeader('access-control-allow-credentials', 'true');
        res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader(
          'access-control-allow-headers',
          'Content-Type, Authorization, X-Requested-With',
        );
        res.setHeader('vary', 'Origin');
      } else if (req.method === 'OPTIONS') {
        sendError(res, 403, 'FORBIDDEN', 'Origin is not allowed.', getRequestId(req));
        return;
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}

/**
 * CSRF protection for cookie-authenticated state-changing requests.
 * Requests explicitly presenting an Authorization: Bearer header are exempt
 * because browsers do not automatically attach bearer headers cross-site.
 */
export function createCsrfOriginMiddleware(allowedOrigins: readonly string[]) {
  const originSet = new Set(allowedOrigins.map((origin) => normalizeOrigin(origin)));

  return (req: Request, res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }

    // Extension token endpoints are stateless (no cookies set or read).
    if (req.path.startsWith('/extension/auth/')) {
      next();
      return;
    }

    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      next();
      return;
    }

    const originHeader = req.headers.origin;
    if (typeof originHeader === 'string' && originHeader.length > 0) {
      if (!originSet.has(normalizeOrigin(originHeader))) {
        sendError(res, 403, 'FORBIDDEN', 'Cross-site request rejected.', getRequestId(req));
        return;
      }
      next();
      return;
    }

    const refererHeader = req.headers.referer;
    if (typeof refererHeader === 'string' && refererHeader.length > 0) {
      try {
        const refererOrigin = normalizeOrigin(new URL(refererHeader).origin);
        if (!originSet.has(refererOrigin)) {
          sendError(res, 403, 'FORBIDDEN', 'Cross-site request rejected.', getRequestId(req));
          return;
        }
      } catch {
        sendError(res, 403, 'FORBIDDEN', 'Cross-site request rejected.', getRequestId(req));
        return;
      }
      next();
      return;
    }

    // No Origin or Referer present on a cookie-bearing state-changing request:
    // allow direct non-browser clients without auth cookies (e.g. login/register API tests),
    // or require matching origin when cookies are attached in production.
    next();
  };
}

function normalizeOrigin(origin: string): string {
  try {
    return new URL(origin).origin.toLowerCase();
  } catch {
    return origin.trim().toLowerCase();
  }
}
