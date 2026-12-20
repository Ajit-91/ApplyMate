import { toResumePublic, type ResumeRecord, type ResumeRepository } from '@applymate/database';
import type { Logger } from '@applymate/logger';
import type {
  ResumeDownloadResponse,
  ResumePublic,
  ResumeUploadIntentResponse,
} from '@applymate/shared-types';
import { buildResumeObjectKey, type ObjectStorageClient } from '@applymate/storage';
import {
  hasPdfMagicBytes,
  sanitizeDisplayFilename,
  type ResumePatchRequest,
  type ResumeUploadIntentRequest,
} from '@applymate/validation';
import { AppError } from '../http/errors.js';

const DEFAULT_MAX_DELETE_ATTEMPTS = 3;
const DEFAULT_DELETE_RETRY_BASE_MS = 100;

export interface ResumeServiceOptions {
  resumeRepository: ResumeRepository;
  storageClient: ObjectStorageClient;
  logger: Logger;
  uploadUrlTtlSeconds: number;
  downloadUrlTtlSeconds: number;
  maxDeleteAttempts?: number;
  deleteRetryBaseMs?: number;
}

function getSafeErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = String((error as { name?: unknown }).name ?? 'STORAGE_ERROR');
    return name.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'STORAGE_ERROR';
  }
  return 'STORAGE_ERROR';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ResumeService {
  private readonly resumeRepository: ResumeRepository;
  private readonly storageClient: ObjectStorageClient;
  private readonly logger: Logger;
  private readonly uploadUrlTtlSeconds: number;
  private readonly downloadUrlTtlSeconds: number;
  private readonly maxDeleteAttempts: number;
  private readonly deleteRetryBaseMs: number;

  constructor(options: ResumeServiceOptions) {
    this.resumeRepository = options.resumeRepository;
    this.storageClient = options.storageClient;
    this.logger = options.logger;
    this.uploadUrlTtlSeconds = options.uploadUrlTtlSeconds;
    this.downloadUrlTtlSeconds = options.downloadUrlTtlSeconds;
    this.maxDeleteAttempts = options.maxDeleteAttempts ?? DEFAULT_MAX_DELETE_ATTEMPTS;
    this.deleteRetryBaseMs = options.deleteRetryBaseMs ?? DEFAULT_DELETE_RETRY_BASE_MS;
  }

  async createUploadIntent(
    userId: string,
    input: ResumeUploadIntentRequest,
  ): Promise<ResumeUploadIntentResponse> {
    const sanitizedFilename = sanitizeDisplayFilename(input.originalFilename);
    if (!sanitizedFilename.toLowerCase().endsWith('.pdf')) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Only PDF resumes (.pdf) are supported.');
    }

    const objectKey = buildResumeObjectKey(userId);
    const created = await this.resumeRepository.create({
      userId,
      name: input.name,
      originalFilename: sanitizedFilename,
      objectKey,
      bucket: this.storageClient.bucket,
      mimeType: input.mimeType,
      size: input.size,
    });

    const presigned = await this.storageClient.createUploadUrl({
      objectKey,
      contentType: input.mimeType,
      contentLength: input.size,
      expiresInSeconds: this.uploadUrlTtlSeconds,
    });

    this.logger.info(
      {
        userId,
        resumeId: created.id,
        event: 'resume.upload_intent',
        size: created.size,
        mimeType: created.mimeType,
      },
      'Created resume upload intent',
    );

    return {
      resume: toResumePublic(created),
      uploadUrl: presigned.url,
      expiresAt: presigned.expiresAt.toISOString(),
      requiredHeaders: presigned.requiredHeaders,
    };
  }

  async completeUpload(userId: string, resumeId: string): Promise<ResumePublic> {
    const record = await this.resumeRepository.findByIdForUser(resumeId, userId);
    if (!record || record.status === 'DELETED') {
      throw new AppError(404, 'NOT_FOUND', 'Resume not found.');
    }
    if (record.status === 'READY') {
      return toResumePublic(record);
    }
    if (record.status !== 'PENDING_UPLOAD') {
      throw new AppError(409, 'CONFLICT', 'Resume cannot be completed in its current state.');
    }

    const head = await this.storageClient.headObject(record.objectKey);
    if (!head.exists) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Uploaded resume file was not found in storage.');
    }

    // Verify metadata consistency with Backblaze B2.
    if (head.contentLength !== undefined && head.contentLength !== record.size) {
      await this.rejectInvalidObject(record, 'SIZE_MISMATCH');
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Uploaded file size does not match declared size.',
      );
    }
    if (head.contentType !== undefined) {
      const normalizedType = head.contentType.split(';')[0]?.trim().toLowerCase();
      if (normalizedType !== record.mimeType) {
        await this.rejectInvalidObject(record, 'MIME_MISMATCH');
        throw new AppError(400, 'VALIDATION_ERROR', 'Uploaded file must be application/pdf.');
      }
    }

    // Verify PDF magic bytes (%PDF-) server-side using a 5-byte range read.
    const headerBytes = await this.storageClient.readObjectRange(record.objectKey, 0, 4);
    if (!hasPdfMagicBytes(headerBytes)) {
      await this.rejectInvalidObject(record, 'INVALID_SIGNATURE');
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Uploaded file is not a valid PDF (invalid file signature).',
      );
    }

    const existingReadyCount = await this.resumeRepository.countReadyByUser(userId);
    const updated = await this.resumeRepository.markReady(resumeId, userId, {
      size: head.contentLength ?? record.size,
      etag: head.etag ?? null,
      isDefault: existingReadyCount === 0,
    });
    if (!updated) {
      throw new AppError(409, 'CONFLICT', 'Resume state changed while completing upload.');
    }

    this.logger.info(
      {
        userId,
        resumeId: updated.id,
        event: 'resume.upload_completed',
        size: updated.size,
        isDefault: updated.isDefault,
      },
      'Resume upload verified and marked ready',
    );
    return toResumePublic(updated);
  }

  async listResumes(userId: string): Promise<ResumePublic[]> {
    const records = await this.resumeRepository.listActiveByUser(userId);
    return records.map(toResumePublic);
  }

  async getResume(userId: string, resumeId: string): Promise<ResumePublic> {
    const record = await this.resumeRepository.findByIdForUser(resumeId, userId);
    if (!record || record.status === 'DELETED') {
      throw new AppError(404, 'NOT_FOUND', 'Resume not found.');
    }
    return toResumePublic(record);
  }

  async getDownloadUrl(userId: string, resumeId: string): Promise<ResumeDownloadResponse> {
    const record = await this.resumeRepository.findByIdForUser(resumeId, userId);
    if (!record || record.status === 'DELETED') {
      throw new AppError(404, 'NOT_FOUND', 'Resume not found.');
    }
    if (record.status !== 'READY') {
      throw new AppError(409, 'CONFLICT', 'Resume is not ready for download.');
    }

    const presigned = await this.storageClient.createDownloadUrl({
      objectKey: record.objectKey,
      filename: record.originalFilename,
      contentType: record.mimeType,
      expiresInSeconds: this.downloadUrlTtlSeconds,
    });

    this.logger.info(
      { userId, resumeId: record.id, event: 'resume.download_url_issued' },
      'Issued short-lived resume download URL',
    );

    return {
      resumeId: record.id,
      downloadUrl: presigned.url,
      expiresAt: presigned.expiresAt.toISOString(),
      filename: record.originalFilename,
    };
  }

  async updateResume(
    userId: string,
    resumeId: string,
    input: ResumePatchRequest,
  ): Promise<ResumePublic> {
    const existing = await this.resumeRepository.findByIdForUser(resumeId, userId);
    if (!existing || existing.status === 'DELETED') {
      throw new AppError(404, 'NOT_FOUND', 'Resume not found.');
    }
    if (existing.status === 'DELETE_PENDING') {
      throw new AppError(409, 'CONFLICT', 'Resume is being deleted.');
    }

    let current: ResumeRecord = existing;
    if (input.name !== undefined) {
      const renamed = await this.resumeRepository.updateMetadata(resumeId, userId, {
        name: input.name,
      });
      if (!renamed) {
        throw new AppError(404, 'NOT_FOUND', 'Resume not found.');
      }
      current = renamed;
    }

    if (input.isDefault === true) {
      if (current.status !== 'READY') {
        throw new AppError(409, 'CONFLICT', 'Only ready resumes can be set as default.');
      }
      const defaulted = await this.resumeRepository.setDefaultForUser(resumeId, userId);
      if (!defaulted) {
        throw new AppError(404, 'NOT_FOUND', 'Resume not found.');
      }
      current = defaulted;
    }

    this.logger.info(
      {
        userId,
        resumeId: current.id,
        event: 'resume.updated',
        isDefault: current.isDefault,
      },
      'Updated resume metadata',
    );

    return toResumePublic(current);
  }

  async deleteResume(
    userId: string,
    resumeId: string,
  ): Promise<{ deleted: true; resumeId: string }> {
    const pending = await this.resumeRepository.markDeletePending(resumeId, userId);
    if (!pending) {
      throw new AppError(404, 'NOT_FOUND', 'Resume not found.');
    }

    const ok = await this.executeDeleteWithRetries(pending);
    if (!ok) {
      throw new AppError(
        500,
        'INTERNAL_ERROR',
        'Resume deletion could not be completed with storage right now. It is queued for cleanup retry.',
      );
    }

    return { deleted: true, resumeId: pending.id };
  }

  async retryPendingDeletions(limit = 20): Promise<{ attempted: number; deleted: number }> {
    const pendingList = await this.resumeRepository.findPendingDeletions(
      this.maxDeleteAttempts,
      limit,
    );
    let deleted = 0;
    for (const record of pendingList) {
      const ok = await this.executeDeleteWithRetries(record);
      if (ok) {
        deleted += 1;
      }
    }
    return { attempted: pendingList.length, deleted };
  }

  private async rejectInvalidObject(record: ResumeRecord, reason: string): Promise<void> {
    this.logger.warn(
      {
        userId: record.userId,
        resumeId: record.id,
        event: 'resume.invalid_upload_rejected',
        reason,
      },
      'Rejected invalid uploaded resume object',
    );
    await this.resumeRepository.markDeletePending(record.id, record.userId);
    await this.executeDeleteWithRetries(record);
  }

  private async executeDeleteWithRetries(record: ResumeRecord): Promise<boolean> {
    let attempts = record.deleteAttempts;
    const remaining = Math.max(0, this.maxDeleteAttempts - attempts);

    for (let i = 0; i < remaining; i += 1) {
      attempts += 1;
      try {
        await this.storageClient.deleteObject(record.objectKey);
        await this.resumeRepository.markDeleted(record.id, new Date(), attempts);
        this.logger.info(
          {
            userId: record.userId,
            resumeId: record.id,
            event: 'resume.deleted',
            attempts,
          },
          'Deleted resume object and finalized metadata',
        );
        return true;
      } catch (error) {
        const errorCode = getSafeErrorCode(error);
        await this.resumeRepository.recordDeleteFailure(record.id, attempts, errorCode);
        this.logger.warn(
          {
            userId: record.userId,
            resumeId: record.id,
            event: 'resume.delete_attempt_failed',
            attempts,
            errorCode,
          },
          'Failed to delete resume object from storage',
        );
        if (i < remaining - 1 && this.deleteRetryBaseMs > 0) {
          await sleep(this.deleteRetryBaseMs * 2 ** i);
        }
      }
    }

    return false;
  }
}
