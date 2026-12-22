import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { AppError } from '../http/errors.js';

export type ApiDnsResolver = (
  hostname: string,
) => Promise<Array<{ address: string; family: number }>>;

const BLOCKED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let out = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    out = ((out << 8) | n) >>> 0;
  }
  return out;
}

function inCidr(ipInt: number, base: string, prefix: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function isBlockedIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) {
    const int = ipv4ToInt(ip);
    if (int === null) return true;
    const cidrs: ReadonlyArray<readonly [string, number]> = [
      ['0.0.0.0', 8],
      ['10.0.0.0', 8],
      ['100.64.0.0', 10],
      ['127.0.0.0', 8],
      ['169.254.0.0', 16],
      ['172.16.0.0', 12],
      ['192.0.0.0', 24],
      ['192.0.2.0', 24],
      ['192.168.0.0', 16],
      ['198.18.0.0', 15],
      ['198.51.100.0', 24],
      ['203.0.113.0', 24],
      ['224.0.0.0', 4],
      ['240.0.0.0', 4],
      ['255.255.255.255', 32],
    ];
    return cidrs.some(([b, p]) => inCidr(int, b, p));
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('::ffff:')) {
      return isBlockedIp(lower.slice('::ffff:'.length));
    }
    if (
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

export async function validateApplicationUrl(
  rawUrl: string,
  options?: { allowHttp?: boolean; resolveDns?: ApiDnsResolver },
): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', 'Application URL is invalid.');
  }

  const allowed = options?.allowHttp ? new Set(['https:', 'http:']) : new Set(['https:']);
  if (!allowed.has(parsed.protocol)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Only HTTPS application URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Embedded URL credentials are not allowed.');
  }

  const host = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (
    !host ||
    BLOCKED_HOSTS.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Application host is not permitted.');
  }

  if (isIP(host) !== 0) {
    if (isBlockedIp(host)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Application IP address is not permitted.');
    }
    return parsed.toString();
  }

  const resolveDns = options?.resolveDns ?? ((h) => lookup(h, { all: true, verbatim: true }));
  let records: Array<{ address: string; family: number }>;
  try {
    records = await resolveDns(host);
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', 'Unable to resolve application URL host.');
  }
  if (records.length === 0 || records.some((r) => isBlockedIp(r.address))) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Application URL resolves to a restricted address.',
    );
  }
  return parsed.toString();
}
