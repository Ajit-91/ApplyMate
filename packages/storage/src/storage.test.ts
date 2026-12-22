import { describe, expect, it } from 'vitest';
import { B2S3StorageClient, buildResumeObjectKey, deriveB2Region } from './index.js';

describe('@applymate/storage helpers', () => {
  it('generates random user-scoped PDF object keys', () => {
    const key1 = buildResumeObjectKey('user-123');
    const key2 = buildResumeObjectKey('user-123');
    expect(key1).toMatch(/^resumes\/user-123\/[a-f0-9-]+\.pdf$/i);
    expect(key1).not.toBe(key2);
  });

  it('derives Backblaze B2 region from endpoint hostname', () => {
    expect(deriveB2Region('https://s3.us-west-004.backblazeb2.com')).toBe('us-west-004');
    expect(deriveB2Region('https://s3.eu-central-003.backblazeb2.com')).toBe('eu-central-003');
    expect(deriveB2Region('https://custom.example.com', 'us-east-1')).toBe('us-east-1');
  });

  it('creates short-lived presigned upload and download URLs with attachment disposition', async () => {
    const client = new B2S3StorageClient({
      endpoint: 'https://s3.us-west-004.backblazeb2.com',
      bucket: 'synthetic-private-bucket',
      keyId: 'synthetic-key-id',
      applicationKey: 'synthetic-application-key',
    });

    const upload = await client.createUploadUrl({
      objectKey: 'resumes/u1/test.pdf',
      contentType: 'application/pdf',
      contentLength: 1024,
      expiresInSeconds: 300,
    });
    expect(upload.url).toContain('X-Amz-Signature=');
    expect(upload.url).toContain('X-Amz-Expires=300');
    expect(upload.url).not.toContain('x-amz-checksum-crc32');
    expect(upload.url).not.toContain('x-amz-sdk-checksum-algorithm');
    expect(upload.requiredHeaders['Content-Type']).toBe('application/pdf');

    const download = await client.createDownloadUrl({
      objectKey: 'resumes/u1/test.pdf',
      filename: '../../my resume.pdf',
      contentType: 'application/pdf',
      expiresInSeconds: 120,
    });
    expect(download.url).toContain('X-Amz-Signature=');
    expect(download.url).toContain('X-Amz-Expires=120');
    expect(decodeURIComponent(download.url)).toContain('attachment; filename=');
    expect(download.url).not.toContain('synthetic-application-key');
  });

  it('permanently deletes exact-key versions and delete markers while ignoring sibling prefix keys', async () => {
    const client = new B2S3StorageClient({
      endpoint: 'https://s3.us-west-004.backblazeb2.com',
      bucket: 'synthetic-private-bucket',
      keyId: 'synthetic-key-id',
      applicationKey: 'synthetic-application-key',
    });

    const sent: Array<{ name: string; input: Record<string, unknown> }> = [];
    const internalClient = (
      client as unknown as {
        client: {
          send: (cmd: {
            constructor: { name: string };
            input: Record<string, unknown>;
          }) => Promise<unknown>;
        };
      }
    ).client;
    internalClient.send = async (cmd) => {
      sent.push({ name: cmd.constructor.name, input: cmd.input });
      if (cmd.constructor.name === 'ListObjectVersionsCommand') {
        return {
          IsTruncated: false,
          Versions: [
            { Key: 'resumes/u1/target.pdf', VersionId: 'ver-1' },
            { Key: 'resumes/u1/target.pdf.bak', VersionId: 'ver-other' },
          ],
          DeleteMarkers: [{ Key: 'resumes/u1/target.pdf', VersionId: 'dm-1' }],
        };
      }
      return {};
    };

    await client.deleteObject('resumes/u1/target.pdf');

    const deletes = sent.filter((c) => c.name === 'DeleteObjectCommand');
    expect(deletes.map((d) => d.input.VersionId)).toEqual(['ver-1', 'dm-1']);
    expect(deletes.every((d) => d.input.Key === 'resumes/u1/target.pdf')).toBe(true);
  });
});
