import { NextRequest } from 'next/server';

const globalSecurity = globalThis as typeof globalThis & {
  __teleflixRateLimits?: Map<string, number[]>;
};

function getRateLimitMap(): Map<string, number[]> {
  if (!globalSecurity.__teleflixRateLimits) {
    globalSecurity.__teleflixRateLimits = new Map();
  }
  return globalSecurity.__teleflixRateLimits;
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.headers.get('x-real-ip')?.trim() || 'local';
}

export function checkRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const map = getRateLimitMap();
  const existing = map.get(bucketKey) || [];
  const recent = existing.filter((ts) => now - ts < windowMs);

  if (recent.length >= maxRequests) {
    const oldest = recent[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    map.set(bucketKey, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  map.set(bucketKey, recent);

  // Periodically prune stale buckets
  if (map.size > 500) {
    for (const [k, list] of map.entries()) {
      if (list.every((ts) => now - ts >= windowMs)) {
        map.delete(k);
      }
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function verifySameOriginRequest(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');
  const forwardedHost = (req.headers.get('x-forwarded-host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const directHost = (req.headers.get('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const expectedHosts = [forwardedHost, directHost].filter(Boolean);

  if (expectedHosts.length === 0) return true;

  const matchesExpected = (candidateUrl: string): boolean => {
    try {
      const parsed = new URL(candidateUrl);
      const candidateHost = parsed.host.toLowerCase();
      const candidateHostname = parsed.hostname.toLowerCase();
      return expectedHosts.some(
        (h) => h === candidateHost || (!h.includes(':') && h === candidateHostname)
      );
    } catch {
      return false;
    }
  };

  if (origin) {
    return matchesExpected(origin);
  }

  if (referer) {
    return matchesExpected(referer);
  }

  // Non-browser direct API clients (e.g. curl/server calls) without Origin/Referer
  return true;
}

export function isBlockedIpOrHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  if (
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    host.startsWith('0.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
  ) {
    return true;
  }

  // IPv6 loopback / link-local / ULA
  if (
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('::ffff:127.') ||
    host.startsWith('::ffff:10.') ||
    host.startsWith('::ffff:192.168.') ||
    host.startsWith('::ffff:169.254.')
  ) {
    return true;
  }

  return false;
}

export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    if (isBlockedIpOrHostname(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function redactSensitiveTokens(text: string): string {
  return text
    .replace(/(\bbot)?\d{6,14}:[A-Za-z0-9_-]{20,}/g, (_match, botPrefix: string | undefined) =>
      `${botPrefix || ''}[REDACTED_BOT_TOKEN]`
    )
    .replace(/\b[a-f0-9]{32}\b/gi, '[REDACTED_HASH]');
}
