import { randomUUID } from 'node:crypto';
import {
  DuplicateKeyError,
  type RefreshTokenRepository,
  type UserRepository,
} from '@applymate/database';
import type { Logger } from '@applymate/logger';
import type { UserPublic } from '@applymate/shared-types';
import { normalizeEmail, type LoginRequest, type RegisterRequest } from '@applymate/validation';
import { AppError } from '../http/errors.js';
import type { PasswordHasher } from './password.js';
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
  type IssuedAccessToken,
  type IssuedRefreshToken,
  type TokenConfig,
} from './tokens.js';

export interface AuthTokenBundle {
  user: UserPublic;
  accessToken: IssuedAccessToken;
  refreshToken: IssuedRefreshToken;
}

export interface AuthServiceOptions {
  userRepository: UserRepository;
  refreshTokenRepository: RefreshTokenRepository;
  passwordHasher: PasswordHasher;
  tokenConfig: TokenConfig;
  logger: Logger;
  now?: () => Date;
}

export class AuthService {
  private readonly userRepository: UserRepository;
  private readonly refreshTokenRepository: RefreshTokenRepository;
  private readonly passwordHasher: PasswordHasher;
  private readonly tokenConfig: TokenConfig;
  private readonly logger: Logger;
  private readonly now: () => Date;

  constructor(options: AuthServiceOptions) {
    this.userRepository = options.userRepository;
    this.refreshTokenRepository = options.refreshTokenRepository;
    this.passwordHasher = options.passwordHasher;
    this.tokenConfig = options.tokenConfig;
    this.logger = options.logger;
    this.now = options.now ?? (() => new Date());
  }

  async register(input: RegisterRequest): Promise<AuthTokenBundle> {
    const email = normalizeEmail(input.email);
    const existing = await this.userRepository.findByEmail(email);
    if (existing) {
      throw new AppError(409, 'CONFLICT', 'An account with that email already exists.');
    }

    const passwordHash = await this.passwordHasher.hash(input.password);
    let user: UserPublic;
    try {
      user = await this.userRepository.create({
        email,
        passwordHash,
        displayName: input.displayName,
        status: 'active',
      });
    } catch (error) {
      if (error instanceof DuplicateKeyError) {
        throw new AppError(409, 'CONFLICT', 'An account with that email already exists.');
      }
      throw error;
    }

    const bundle = await this.issueSession(user, randomUUID());
    this.logger.info({ userId: user.id, event: 'auth.register' }, 'User registered');
    return bundle;
  }

  async login(input: LoginRequest): Promise<AuthTokenBundle> {
    const email = normalizeEmail(input.email);
    const userRecord = await this.userRepository.findWithPasswordByEmail(email);
    if (!userRecord) {
      await this.passwordHasher.verifyAgainstDummy(input.password);
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password.');
    }

    const validPassword = await this.passwordHasher.verify(input.password, userRecord.passwordHash);
    if (!validPassword || userRecord.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password.');
    }

    const user: UserPublic = {
      id: userRecord.id,
      email: userRecord.email,
      displayName: userRecord.displayName,
      status: userRecord.status,
      createdAt: userRecord.createdAt,
      updatedAt: userRecord.updatedAt,
    };

    const bundle = await this.issueSession(user, randomUUID());
    this.logger.info({ userId: user.id, event: 'auth.login' }, 'User logged in');
    return bundle;
  }

  async refresh(rawRefreshToken: string): Promise<AuthTokenBundle> {
    if (!rawRefreshToken) {
      throw new AppError(401, 'UNAUTHORIZED', 'Refresh token is required.');
    }

    const currentTime = this.now();
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const stored = await this.refreshTokenRepository.findByTokenHash(tokenHash);
    if (!stored) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid refresh token.');
    }

    // Reuse / replay detection: a previously revoked token was presented again.
    if (stored.revokedAt !== null) {
      await this.refreshTokenRepository.revokeFamily(stored.familyId, currentTime);
      this.logger.warn(
        { userId: stored.userId, familyId: stored.familyId, event: 'auth.refresh_replay' },
        'Refresh token replay detected; revoked token family',
      );
      throw new AppError(401, 'UNAUTHORIZED', 'Session revoked. Please sign in again.');
    }

    if (stored.expiresAt.getTime() <= currentTime.getTime()) {
      await this.refreshTokenRepository.revokeFamily(stored.familyId, currentTime);
      throw new AppError(401, 'UNAUTHORIZED', 'Refresh token expired. Please sign in again.');
    }

    const user = await this.userRepository.findById(stored.userId);
    if (!user || user.status !== 'active') {
      await this.refreshTokenRepository.revokeFamily(stored.familyId, currentTime);
      throw new AppError(401, 'UNAUTHORIZED', 'Account is not active.');
    }

    const nextRefresh = generateRefreshToken(this.tokenConfig.refreshTtlSeconds, currentTime);
    const rotated = await this.refreshTokenRepository.markRotated(
      tokenHash,
      nextRefresh.tokenHash,
      currentTime,
    );
    if (!rotated) {
      // Concurrent replay race: revoke entire family defensively.
      await this.refreshTokenRepository.revokeFamily(stored.familyId, currentTime);
      throw new AppError(401, 'UNAUTHORIZED', 'Session revoked. Please sign in again.');
    }

    await this.refreshTokenRepository.create({
      userId: user.id,
      familyId: stored.familyId,
      tokenHash: nextRefresh.tokenHash,
      expiresAt: nextRefresh.expiresAt,
    });

    const accessToken = await signAccessToken(
      user.id,
      stored.familyId,
      this.tokenConfig,
      currentTime,
    );
    this.logger.info(
      { userId: user.id, familyId: stored.familyId, event: 'auth.refresh' },
      'Session refreshed',
    );
    return { user, accessToken, refreshToken: nextRefresh };
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const stored = await this.refreshTokenRepository.findByTokenHash(tokenHash);
    if (!stored) {
      return;
    }
    await this.refreshTokenRepository.revokeFamily(stored.familyId, this.now());
    this.logger.info(
      { userId: stored.userId, familyId: stored.familyId, event: 'auth.logout' },
      'Session revoked on logout',
    );
  }

  async getCurrentUser(userId: string): Promise<UserPublic> {
    const user = await this.userRepository.findById(userId);
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
    }
    return user;
  }

  private async issueSession(user: UserPublic, familyId: string): Promise<AuthTokenBundle> {
    const currentTime = this.now();
    const refreshToken = generateRefreshToken(this.tokenConfig.refreshTtlSeconds, currentTime);
    await this.refreshTokenRepository.create({
      userId: user.id,
      familyId,
      tokenHash: refreshToken.tokenHash,
      expiresAt: refreshToken.expiresAt,
    });
    const accessToken = await signAccessToken(user.id, familyId, this.tokenConfig, currentTime);
    return { user, accessToken, refreshToken };
  }
}
