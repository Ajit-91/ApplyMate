import { randomUUID } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface PresignedUploadResult {
  url: string;
  expiresAt: Date;
  requiredHeaders: Record<string, string>;
}

export interface PresignedDownloadResult {
  url: string;
  expiresAt: Date;
}

export interface ObjectHeadResult {
  exists: boolean;
  contentLength?: number;
  contentType?: string;
  etag?: string;
}

export interface ObjectStorageClient {
  readonly bucket: string;
  createUploadUrl(input: {
    objectKey: string;
    contentType: string;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<PresignedUploadResult>;
  createDownloadUrl(input: {
    objectKey: string;
    filename: string;
    contentType: string;
    expiresInSeconds: number;
  }): Promise<PresignedDownloadResult>;
  headObject(objectKey: string): Promise<ObjectHeadResult>;
  readObjectRange(objectKey: string, start: number, endInclusive: number): Promise<Uint8Array>;
  deleteObject(objectKey: string): Promise<void>;
}

export interface B2StorageConfig {
  endpoint: string;
  bucket: string;
  keyId: string;
  applicationKey: string;
  region?: string;
}

/**
 * Generates an opaque, random storage key scoped to the user.
 * User-supplied filenames are NEVER used as object keys.
 */
export function buildResumeObjectKey(userId: string): string {
  const safeUserSegment = userId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUserSegment) {
    throw new Error('Invalid user identifier for object key.');
  }
  return `resumes/${safeUserSegment}/${randomUUID()}.pdf`;
}

/**
 * Extracts Backblaze B2 region from an S3-compatible endpoint such as
 * https://s3.us-west-004.backblazeb2.com.
 */
export function deriveB2Region(endpoint: string, fallback = 'us-west-000'): string {
  try {
    const hostname = new URL(endpoint).hostname;
    const match = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i.exec(hostname);
    if (match?.[1]) {
      return match[1];
    }
  } catch {
    // Fall through to default region
  }
  return fallback;
}

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const maybeError = error as { name?: unknown; $metadata?: { httpStatusCode?: unknown } };
  return (
    maybeError.name === 'NotFound' ||
    maybeError.name === 'NoSuchKey' ||
    maybeError.$metadata?.httpStatusCode === 404
  );
}

function sanitizeHeaderFilename(filename: string): string {
  const cleaned = filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  if (!cleaned) {
    return 'resume.pdf';
  }
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

export class B2S3StorageClient implements ObjectStorageClient {
  public readonly bucket: string;
  private readonly client: S3Client;

  constructor(config: B2StorageConfig) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region ?? deriveB2Region(config.endpoint),
      credentials: {
        accessKeyId: config.keyId,
        secretAccessKey: config.applicationKey,
      },
      forcePathStyle: true,
      // Prevent AWS SDK v3 from embedding an empty-body CRC32 checksum
      // (x-amz-checksum-crc32=AAAAAA==) into presigned PUT URLs, which
      // causes Backblaze B2 to reject real browser uploads.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async createUploadUrl(input: {
    objectKey: string;
    contentType: string;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<PresignedUploadResult> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: input.objectKey,
      ContentType: input.contentType,
      ContentLength: input.contentLength,
    });
    const url = await getSignedUrl(this.client, command, {
      expiresIn: input.expiresInSeconds,
    });
    return {
      url,
      expiresAt: new Date(Date.now() + input.expiresInSeconds * 1000),
      requiredHeaders: {
        'Content-Type': input.contentType,
      },
    };
  }

  async createDownloadUrl(input: {
    objectKey: string;
    filename: string;
    contentType: string;
    expiresInSeconds: number;
  }): Promise<PresignedDownloadResult> {
    const safeFilename = sanitizeHeaderFilename(input.filename);
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: input.objectKey,
      ResponseContentType: input.contentType,
      ResponseContentDisposition: `attachment; filename="${safeFilename}"`,
    });
    const url = await getSignedUrl(this.client, command, {
      expiresIn: input.expiresInSeconds,
    });
    return {
      url,
      expiresAt: new Date(Date.now() + input.expiresInSeconds * 1000),
    };
  }

  async headObject(objectKey: string): Promise<ObjectHeadResult> {
    try {
      const response = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: objectKey,
        }),
      );
      return {
        exists: true,
        ...(response.ContentLength !== undefined ? { contentLength: response.ContentLength } : {}),
        ...(response.ContentType !== undefined ? { contentType: response.ContentType } : {}),
        ...(response.ETag !== undefined ? { etag: response.ETag } : {}),
      };
    } catch (error) {
      if (isNotFoundError(error)) {
        return { exists: false };
      }
      throw error;
    }
  }

  async readObjectRange(
    objectKey: string,
    start: number,
    endInclusive: number,
  ): Promise<Uint8Array> {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        Range: `bytes=${start}-${endInclusive}`,
      }),
    );
    if (!response.Body) {
      return new Uint8Array();
    }
    return response.Body.transformToByteArray();
  }

  async deleteObject(objectKey: string): Promise<void> {
    try {
      // Backblaze B2 keeps object versions internally; a plain DeleteObject
      // without VersionId only writes a hide/delete marker and leaves bytes behind.
      // Enumerate exact-key versions and delete markers so deletion is permanent.
      let keyMarker: string | undefined;
      let versionIdMarker: string | undefined;
      let deletedAnyVersion = false;

      do {
        const listed = await this.client.send(
          new ListObjectVersionsCommand({
            Bucket: this.bucket,
            Prefix: objectKey,
            ...(keyMarker ? { KeyMarker: keyMarker } : {}),
            ...(versionIdMarker ? { VersionIdMarker: versionIdMarker } : {}),
          }),
        );

        const targets: Array<{ versionId: string }> = [];
        for (const v of listed.Versions ?? []) {
          if (v.Key === objectKey && v.VersionId) {
            targets.push({ versionId: v.VersionId });
          }
        }
        for (const m of listed.DeleteMarkers ?? []) {
          if (m.Key === objectKey && m.VersionId) {
            targets.push({ versionId: m.VersionId });
          }
        }

        for (const target of targets) {
          await this.client.send(
            new DeleteObjectCommand({
              Bucket: this.bucket,
              Key: objectKey,
              VersionId: target.versionId,
            }),
          );
          deletedAnyVersion = true;
        }

        if (listed.IsTruncated && listed.NextKeyMarker) {
          keyMarker = listed.NextKeyMarker;
          versionIdMarker = listed.NextVersionIdMarker;
        } else {
          keyMarker = undefined;
          versionIdMarker = undefined;
        }
      } while (keyMarker);

      if (!deletedAnyVersion) {
        // Fallback for non-versioned S3-compatible targets or already-absent objects.
        await this.client.send(
          new DeleteObjectCommand({
            Bucket: this.bucket,
            Key: objectKey,
          }),
        );
      }
    } catch (error) {
      if (isNotFoundError(error)) {
        return;
      }
      throw error;
    }
  }
}
