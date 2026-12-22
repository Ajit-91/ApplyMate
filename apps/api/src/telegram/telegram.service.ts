import { createHash, randomBytes } from 'node:crypto';
import type { TelegramRepository } from '@applymate/database';
import type { Logger } from '@applymate/logger';
import type {
  TelegramAccountStatusResponse,
  TelegramLinkCodeResponse,
} from '@applymate/shared-types';
import { AppError } from '../http/errors.js';

export function hashLinkCode(code: string): string {
  return createHash('sha256').update(code.trim(), 'utf8').digest('hex');
}

export class TelegramLinkService {
  private readonly repository: TelegramRepository;
  private readonly logger: Logger;
  private readonly linkTtlSeconds: number;
  private readonly now: () => Date;

  constructor(deps: {
    repository: TelegramRepository;
    logger: Logger;
    linkTtlSeconds: number;
    now?: () => Date;
  }) {
    this.repository = deps.repository;
    this.logger = deps.logger;
    this.linkTtlSeconds = deps.linkTtlSeconds;
    this.now = deps.now ?? (() => new Date());
  }

  async createLinkCode(userId: string): Promise<TelegramLinkCodeResponse> {
    const rawCode = randomBytes(12).toString('base64url');
    const expiresAt = new Date(this.now().getTime() + this.linkTtlSeconds * 1000);
    await this.repository.createLinkCode({
      userId,
      codeHash: hashLinkCode(rawCode),
      expiresAt,
    });
    this.logger.info({ userId, event: 'telegram.link_code_created' }, 'Issued Telegram link code');
    return { code: rawCode, expiresAt: expiresAt.toISOString() };
  }

  async completeLink(
    code: string,
    telegramUserId: string,
  ): Promise<{ linked: true; userId: string }> {
    const currentTime = this.now();
    // Atomic redemption guarantees single-use (replay blocked) and rejects expired codes.
    const redeemed = await this.repository.redeemLinkCodeAtomic(hashLinkCode(code), currentTime);
    if (!redeemed) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid, expired, or already-used linking code.');
    }
    await this.repository.upsertAccountLink(redeemed.userId, telegramUserId, currentTime);
    this.logger.info(
      { userId: redeemed.userId, event: 'telegram.account_linked' },
      'Telegram account linked',
    );
    return { linked: true, userId: redeemed.userId };
  }

  async getStatus(userId: string): Promise<TelegramAccountStatusResponse> {
    const account = await this.repository.findAccountByUserId(userId);
    if (!account) {
      return { linked: false, linkedAt: null };
    }
    return { linked: true, linkedAt: account.linkedAt.toISOString() };
  }

  async unlink(userId: string): Promise<{ unlinked: boolean }> {
    const unlinked = await this.repository.unlinkByUserId(userId);
    if (unlinked) {
      this.logger.info({ userId, event: 'telegram.account_unlinked' }, 'Telegram account unlinked');
    }
    return { unlinked };
  }

  async resolveUserIdByTelegramId(telegramUserId: string): Promise<string> {
    const account = await this.repository.findAccountByTelegramUserId(telegramUserId);
    if (!account) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Telegram account is not linked to an ApplyMate user.',
      );
    }
    return account.userId;
  }
}
