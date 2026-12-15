import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest } from 'next/server';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const ADMIN_AUTH_FILE = path.resolve(DATA_DIR, 'teleflix-admin.json');

if (!ADMIN_AUTH_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid admin credential storage path');
}

interface StoredAdminCredential {
  salt: string;
  hash: string;
  claimedAt: string;
}

const globalAdmin = globalThis as typeof globalThis & {
  __teleflixAdminSigningSecret?: string;
};

function getSigningSecret(): string {
  const envSecret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  if (!globalAdmin.__teleflixAdminSigningSecret) {
    globalAdmin.__teleflixAdminSigningSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalAdmin.__teleflixAdminSigningSecret;
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function readStoredClaimedAdmin(): Promise<StoredAdminCredential | null> {
  try {
    const raw = await fs.readFile(ADMIN_AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminCredential>;
    if (
      parsed &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string' &&
      parsed.salt.length >= 16 &&
      parsed.hash.length >= 64
    ) {
      return {
        salt: parsed.salt,
        hash: parsed.hash,
        claimedAt: typeof parsed.claimedAt === 'string' ? parsed.claimedAt : '',
      };
    }
  } catch {
    // Not claimed yet
  }
  return null;
}

export async function getAdminAuthStatus(): Promise<{
  configured: boolean;
  source: 'env' | 'claimed' | 'unclaimed';
}> {
  if (process.env.ADMIN_PASSCODE?.trim()) {
    return { configured: true, source: 'env' };
  }
  const stored = await readStoredClaimedAdmin();
  if (stored) {
    return { configured: true, source: 'claimed' };
  }
  return { configured: false, source: 'unclaimed' };
}

export async function claimInitialAdminPassword(password: string): Promise<
  | { ok: true }
  | { ok: false; status: number; error: string }
> {
  const clean = password.trim();
  if (clean.length < 8 || clean.length > 128) {
    return {
      ok: false,
      status: 400,
      error: 'Choose an admin password between 8 and 128 characters.',
    };
  }

  if (process.env.ADMIN_PASSCODE?.trim()) {
    return {
      ok: false,
      status: 409,
      error: 'Admin passcode is already configured in server Secrets.',
    };
  }

  const existing = await readStoredClaimedAdmin();
  if (existing) {
    return {
      ok: false,
      status: 409,
      error: 'Admin access has already been claimed. Sign in with your admin password.',
    };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(clean, salt);
  const payload: StoredAdminCredential = {
    salt,
    hash,
    claimedAt: new Date().toISOString(),
  };

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(ADMIN_AUTH_FILE, JSON.stringify(payload, null, 2), {
    encoding: 'utf8',
    flag: 'wx',
  }).catch(async (err: unknown) => {
    const code = (err as { code?: string })?.code;
    if (code === 'EEXIST') {
      throw new Error('ALREADY_CLAIMED');
    }
    throw err;
  });

  return { ok: true };
}

export async function verifyAdminPassword(password: string): Promise<boolean> {
  const clean = password.trim();
  if (!clean) return false;

  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  if (envPasscode) {
    return safeEqualStrings(clean, envPasscode);
  }

  const stored = await readStoredClaimedAdmin();
  if (!stored) return false;
  const candidate = hashPassword(clean, stored.salt);
  return safeEqualStrings(candidate, stored.hash);
}

export function issueAdminToken(): string {
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({
      role: 'admin',
      iat: now,
      exp: now + 12 * 60 * 60 * 1000,
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAdminToken(token: string | null | undefined): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');

  if (!safeEqualStrings(sig, expectedSig)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    if (parsed.role !== 'admin') return false;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return false;
    return true;
  } catch {
    return false;
  }
}

export function extractBearerToken(req: NextRequest): string | null {
  const auth = req.headers.get('authorization');
  if (!auth) return null;
  const match = auth.match(/^Bearer\s+([A-Za-z0-9._-]+)$/i);
  return match ? match[1] : null;
}

export function requireAdminRequest(
  req: NextRequest
): { ok: true } | { ok: false; status: number; error: string } {
  const token = extractBearerToken(req);
  if (!verifyAdminToken(token)) {
    return {
      ok: false,
      status: 401,
      error: 'Admin authentication required.',
    };
  }
  return { ok: true };
}
