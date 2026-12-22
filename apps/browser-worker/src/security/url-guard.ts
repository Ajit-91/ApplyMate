import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export type UnsafeUrlReason =
  | 'INVALID_URL'
  | 'UNSUPPORTED_SCHEME'
  | 'CREDENTIALS_NOT_ALLOWED'
  | 'BLOCKED_HOST'
  | 'BLOCKED_IP'
  | 'DNS_RESOLUTION_FAILED';

export class UnsafeUrlError extends Error {
  public readonly reason: UnsafeUrlReason;

  constructor(reason: UnsafeUrlReason, message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
    this.reason = reason;
  }
}

export interface DnsRecord {
  address: string;
  family: number;
}

export type DnsResolver = (hostname: string) => Promise<DnsRecord[]>;

export interface UrlGuardOptions {
  allowHttp?: boolean;
  allowLocalhost?: boolean;
  resolveDns?: DnsResolver;
}

const BLOCKED_HOSTNAMES = new Set([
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
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    result = ((result << 8) | num) >>> 0;
  }
  return result;
}

function inIpv4Cidr(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(baseIp);
  if (baseInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function isBlockedIpv4(ip: string): boolean {
  const ipInt = ipv4ToInt(ip);
  if (ipInt === null) return true;

  const blockedCidrs: ReadonlyArray<readonly [string, number]> = [
    ['0.0.0.0', 8], // Current network / unspecified
    ['10.0.0.0', 8], // Private RFC 1918
    ['100.64.0.0', 10], // Carrier-grade NAT RFC 6598
    ['127.0.0.0', 8], // Loopback
    ['169.254.0.0', 16], // Link-local & cloud metadata (169.254.169.254)
    ['172.16.0.0', 12], // Private RFC 1918
    ['192.0.0.0', 24], // IETF protocol assignments
    ['192.0.2.0', 24], // TEST-NET-1
    ['192.168.0.0', 16], // Private RFC 1918
    ['198.18.0.0', 15], // Benchmarking
    ['198.51.100.0', 24], // TEST-NET-2
    ['203.0.113.0', 24], // TEST-NET-3
    ['224.0.0.0', 4], // Multicast
    ['240.0.0.0', 4], // Reserved
    ['255.255.255.255', 32], // Broadcast
  ];

  return blockedCidrs.some(([base, prefix]) => inIpv4Cidr(ipInt, base, prefix));
}

function expandIpv6(ip: string): number[] | null {
  const lower = ip.toLowerCase().split('%')[0] ?? '';
  // Check for dotted-quad IPv4 tail (e.g. ::ffff:127.0.0.1)
  const lastColon = lower.lastIndexOf(':');
  let working = lower;
  if (lastColon !== -1 && lower.slice(lastColon + 1).includes('.')) {
    const tailInt = ipv4ToInt(lower.slice(lastColon + 1));
    if (tailInt === null) return null;
    const high = ((tailInt >>> 16) & 0xffff).toString(16);
    const low = (tailInt & 0xffff).toString(16);
    working = `${lower.slice(0, lastColon)}:${high}:${low}`;
  }

  const halves = working.split('::');
  if (halves.length > 2) return null;

  const parseGroups = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(':');
    const out: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      out.push(parseInt(token, 16));
    }
    return out;
  };

  if (halves.length === 1) {
    const groups = parseGroups(halves[0] ?? '');
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseGroups(halves[0] ?? '');
  const right = parseGroups(halves[1] ?? '');
  if (!left || !right || left.length + right.length > 8) return null;
  const zeros = new Array<number>(8 - left.length - right.length).fill(0);
  return [...left, ...zeros, ...right];
}

function isBlockedIpv6(ip: string): boolean {
  const groups = expandIpv6(ip);
  if (!groups || groups.length !== 8) return true;

  const g0 = groups[0] ?? 0;
  const g1 = groups[1] ?? 0;
  const g2 = groups[2] ?? 0;
  const g3 = groups[3] ?? 0;
  const g4 = groups[4] ?? 0;
  const g5 = groups[5] ?? 0;
  const g6 = groups[6] ?? 0;
  const g7 = groups[7] ?? 0;

  // Unspecified ::
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0 &&
    g6 === 0 &&
    g7 === 0
  ) {
    return true;
  }
  // Loopback ::1
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0 &&
    g6 === 0 &&
    g7 === 1
  ) {
    return true;
  }
  // IPv4-mapped ::ffff:a.b.c.d
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    const ipv4 = `${(g6 >>> 8) & 0xff}.${g6 & 0xff}.${(g7 >>> 8) & 0xff}.${g7 & 0xff}`;
    return isBlockedIpv4(ipv4);
  }
  // NAT64 well-known prefix 64:ff9b::/96
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    const ipv4 = `${(g6 >>> 8) & 0xff}.${g6 & 0xff}.${(g7 >>> 8) & 0xff}.${g7 & 0xff}`;
    return isBlockedIpv4(ipv4);
  }
  // Unique local fc00::/7 (includes fd00:ec2::254 AWS/cloud metadata)
  if ((g0 & 0xfe00) === 0xfc00) return true;
  // Link-local fe80::/10
  if ((g0 & 0xffc0) === 0xfe80) return true;
  // Multicast ff00::/8
  if ((g0 & 0xff00) === 0xff00) return true;
  // Documentation 2001:db8::/32
  if (g0 === 0x2001 && g1 === 0x0db8) return true;

  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    return isBlockedIpv4(ip);
  }
  if (version === 6) {
    return isBlockedIpv6(ip);
  }
  return true;
}

async function defaultDnsResolver(hostname: string): Promise<DnsRecord[]> {
  return lookup(hostname, { all: true, verbatim: true });
}

function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

export async function validateNavigationUrl(
  rawUrl: string,
  options: UrlGuardOptions = {},
): Promise<{ url: URL; resolvedAddresses: string[] }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new UnsafeUrlError('INVALID_URL', 'The provided URL is invalid.');
  }

  const allowedProtocols = options.allowHttp ? new Set(['https:', 'http:']) : new Set(['https:']);
  if (!allowedProtocols.has(parsed.protocol)) {
    throw new UnsafeUrlError(
      'UNSUPPORTED_SCHEME',
      `URL scheme "${parsed.protocol}" is not permitted.`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new UnsafeUrlError(
      'CREDENTIALS_NOT_ALLOWED',
      'Embedded credentials in URLs are not allowed.',
    );
  }

  const rawHost = stripIpv6Brackets(parsed.hostname.toLowerCase().replace(/\.$/, ''));
  if (!rawHost) {
    throw new UnsafeUrlError('INVALID_URL', 'URL hostname is empty.');
  }

  if (
    options.allowLocalhost &&
    (rawHost === 'localhost' || rawHost === '127.0.0.1' || rawHost === '::1')
  ) {
    return { url: parsed, resolvedAddresses: [rawHost] };
  }

  if (
    BLOCKED_HOSTNAMES.has(rawHost) ||
    rawHost.endsWith('.localhost') ||
    rawHost.endsWith('.local') ||
    rawHost.endsWith('.internal')
  ) {
    throw new UnsafeUrlError('BLOCKED_HOST', 'Target hostname is not permitted.');
  }

  if (isIP(rawHost) !== 0) {
    if (isBlockedIpAddress(rawHost)) {
      throw new UnsafeUrlError('BLOCKED_IP', 'Target IP address is not permitted.');
    }
    return { url: parsed, resolvedAddresses: [rawHost] };
  }

  const resolver = options.resolveDns ?? defaultDnsResolver;
  let records: DnsRecord[];
  try {
    records = await resolver(rawHost);
  } catch {
    throw new UnsafeUrlError('DNS_RESOLUTION_FAILED', 'Unable to resolve target hostname.');
  }

  if (records.length === 0) {
    throw new UnsafeUrlError('DNS_RESOLUTION_FAILED', 'Target hostname returned no DNS records.');
  }

  for (const record of records) {
    if (isBlockedIpAddress(record.address)) {
      throw new UnsafeUrlError(
        'BLOCKED_IP',
        'Target hostname resolves to a restricted IP address.',
      );
    }
  }

  return {
    url: parsed,
    resolvedAddresses: records.map((r) => r.address),
  };
}
