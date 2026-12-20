import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { CookieOptions, Response } from 'express';
import { SignJWT, jwtVerify } from 'jose';

export const ACCESS_TOKEN_COOKIE = 'am_access';
export const REFRESH_TOKEN_COOKIE = 'am_refresh';

const JWT_ISSUER = 'applymate-api';
const JWT_AUDIENCE = 'applymate-client';

export interface AccessTokenClaims {
  userId: string;
  familyId: string;
  jti: string;
}

export interface TokenConfig {
  accessSecret: string;
  accessTtlSeconds: number;
  refreshTtlSeconds: number;
  secureCookies: boolean;
}

export interface IssuedAccessToken {
  token: string;
  expiresAt: Date;
  jti: string;
}

export interface IssuedRefreshToken {
  rawToken: string;
  tokenHash: string;
  expiresAt: Date;
}

export function hashRefreshToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function generateRefreshToken(
  ttlSeconds: number,
  now: Date = new Date(),
): IssuedRefreshToken {
  const rawToken = randomBytes(32).toString('base64url');
  return {
    rawToken,
    tokenHash: hashRefreshToken(rawToken),
    expiresAt: new Date(now.getTime() + ttlSeconds * 1000),
  };
}

export async function signAccessToken(
  userId: string,
  familyId: string,
  config: TokenConfig,
  now: Date = new Date(),
): Promise<IssuedAccessToken> {
  const key = new TextEncoder().encode(config.accessSecret);
  const jti = randomUUID();
  const issuedAtSeconds = Math.floor(now.getTime() / 1000);
  const expSeconds = issuedAtSeconds + config.accessTtlSeconds;

  const token = await new SignJWT({ typ: 'access', sid: familyId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setJti(jti)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt(issuedAtSeconds)
    .setExpirationTime(expSeconds)
    .sign(key);

  return {
    token,
    expiresAt: new Date(expSeconds * 1000),
    jti,
  };
}

export async function verifyAccessToken(
  token: string,
  config: TokenConfig,
): Promise<AccessTokenClaims | null> {
  try {
    const key = new TextEncoder().encode(config.accessSecret);
    const { payload } = await jwtVerify(token, key, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (
      payload.typ !== 'access' ||
      typeof payload.sub !== 'string' ||
      payload.sub.length === 0 ||
      typeof payload.sid !== 'string' ||
      payload.sid.length === 0 ||
      typeof payload.jti !== 'string' ||
      payload.jti.length === 0
    ) {
      return null;
    }

    return {
      userId: payload.sub,
      familyId: payload.sid,
      jti: payload.jti,
    };
  } catch {
    return null;
  }
}

export function setAuthCookies(
  res: Response,
  accessToken: IssuedAccessToken,
  refreshToken: IssuedRefreshToken,
  config: TokenConfig,
): void {
  const accessOptions: CookieOptions = {
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: 'lax',
    path: '/',
    expires: accessToken.expiresAt,
  };

  const refreshOptions: CookieOptions = {
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: 'lax',
    path: '/api/v1/auth',
    expires: refreshToken.expiresAt,
  };

  res.cookie(ACCESS_TOKEN_COOKIE, accessToken.token, accessOptions);
  res.cookie(REFRESH_TOKEN_COOKIE, refreshToken.rawToken, refreshOptions);
}

export function clearAuthCookies(res: Response, config: TokenConfig): void {
  res.clearCookie(ACCESS_TOKEN_COOKIE, {
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: 'lax',
    path: '/',
  });
  res.clearCookie(REFRESH_TOKEN_COOKIE, {
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: 'lax',
    path: '/api/v1/auth',
  });
}
