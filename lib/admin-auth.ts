import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import { readStorageJson, writeStorageJson } from './storage-dir';

const ADMIN_AUTH_FILE = 'teleflix-admin.json';
const ADMIN_USERS_FILE = 'teleflix-admin-users.json';

interface StoredAdminCredential {
  salt: string;
  hash: string;
  claimedAt: string;
}

interface StoredOperatorAccount {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'editor';
  salt: string;
  hash: string;
  createdAt: string;
  lastLoginAt?: string;
}

export interface PublicOperatorSummary {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'editor';
  createdAt: string;
  lastLoginAt?: string;
}

const ADMIN_SESSION_KEY_FILE = 'teleflix-session-secret.json';
export const ADMIN_SESSION_COOKIE_NAME = 'teleflix_admin_session';

const globalAdmin = globalThis as typeof globalThis & {
  __teleflixAdminSigningSecret?: string;
};

async function getSigningSecret(): Promise<string> {
  const envSecret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;

  // Derive a deterministic signing key from server-side Secrets so multiple Cloud Run
  // containers or Next.js route workers verify tokens identically without extra env setup.
  const envSeed = [
    process.env.ADMIN_PASSCODE?.trim() || '',
    process.env.TELEGRAM_BOT_TOKEN?.trim() || '',
    process.env.TELEGRAM_API_HASH?.trim() || '',
    process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || '',
    process.env.TELEGRAM_SESSION?.trim() || '',
  ]
    .filter(Boolean)
    .join('|');

  if (envSeed) {
    return crypto
      .createHmac('sha256', 'teleflix-admin-session-v1')
      .update(envSeed)
      .digest('hex');
  }

  // In claimed-password mode without env vars, bind signing key to the claimed credential hash
  const claimed = await readStoredClaimedAdmin();
  if (claimed) {
    return crypto
      .createHmac('sha256', 'teleflix-claimed-session-v1')
      .update(`${claimed.salt}:${claimed.hash}`)
      .digest('hex');
  }

  if (globalAdmin.__teleflixAdminSigningSecret) {
    return globalAdmin.__teleflixAdminSigningSecret;
  }

  const persisted = await readStorageJson<{ secret?: string }>(ADMIN_SESSION_KEY_FILE);
  if (persisted?.secret && persisted.secret.length >= 32) {
    globalAdmin.__teleflixAdminSigningSecret = persisted.secret;
    return persisted.secret;
  }

  const fresh = crypto.randomBytes(32).toString('hex');
  globalAdmin.__teleflixAdminSigningSecret = fresh;
  await writeStorageJson(ADMIN_SESSION_KEY_FILE, { secret: fresh }).catch(() => {});
  return fresh;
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
  const parsed = await readStorageJson<Partial<StoredAdminCredential>>(ADMIN_AUTH_FILE);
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
  return null;
}

async function readOperatorAccounts(): Promise<StoredOperatorAccount[]> {
  const parsed = await readStorageJson<StoredOperatorAccount[]>(ADMIN_USERS_FILE);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (u) =>
      u &&
      typeof u.id === 'string' &&
      typeof u.name === 'string' &&
      typeof u.email === 'string' &&
      typeof u.salt === 'string' &&
      typeof u.hash === 'string'
  );
}

async function writeOperatorAccounts(users: StoredOperatorAccount[]): Promise<void> {
  await writeStorageJson(ADMIN_USERS_FILE, users);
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

  try {
    await writeStorageJson(ADMIN_AUTH_FILE, payload, { exclusive: true });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'EEXIST') {
      return {
        ok: false,
        status: 409,
        error: 'Admin access has already been claimed. Sign in with your admin password.',
      };
    }
    throw err;
  }

  return { ok: true };
}

export async function changeClaimedAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (process.env.ADMIN_PASSCODE?.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'ADMIN_PASSCODE is controlled via server Secrets. Update it in Settings -> Secrets.',
    };
  }

  const cleanNew = newPassword.trim();
  if (cleanNew.length < 8 || cleanNew.length > 128) {
    return {
      ok: false,
      status: 400,
      error: 'New password must be between 8 and 128 characters.',
    };
  }

  const valid = await verifyAdminPassword(currentPassword);
  if (!valid) {
    return {
      ok: false,
      status: 401,
      error: 'Current admin password is incorrect.',
    };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(cleanNew, salt);
  await writeStorageJson(ADMIN_AUTH_FILE, {
    salt,
    hash,
    claimedAt: new Date().toISOString(),
  });
  return { ok: true };
}

export async function verifyAdminPassword(password: string): Promise<boolean> {
  const result = await verifyAdminLogin(password);
  return result.valid;
}

export async function verifyAdminLogin(
  password: string,
  email?: string
): Promise<{ valid: boolean; role: 'admin' | 'editor'; label: string }> {
  const clean = password.trim();
  if (!clean) return { valid: false, role: 'admin', label: '' };

  const cleanEmail = (email || '').trim().toLowerCase();

  if (!cleanEmail) {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      return {
        valid: safeEqualStrings(clean, envPasscode),
        role: 'admin',
        label: 'Primary Admin',
      };
    }

    const stored = await readStoredClaimedAdmin();
    if (stored) {
      const candidate = hashPassword(clean, stored.salt);
      if (safeEqualStrings(candidate, stored.hash)) {
        return { valid: true, role: 'admin', label: 'Primary Admin' };
      }
    }
  }

  // Check named operator accounts if email provided (or fallback if no primary match)
  const operators = await readOperatorAccounts();
  for (const op of operators) {
    if (cleanEmail && op.email.toLowerCase() !== cleanEmail) continue;
    if (!cleanEmail) continue;
    const candidate = hashPassword(clean, op.salt);
    if (safeEqualStrings(candidate, op.hash)) {
      op.lastLoginAt = new Date().toISOString();
      await writeOperatorAccounts(operators).catch(() => {});
      return { valid: true, role: op.role, label: op.name };
    }
  }

  return { valid: false, role: 'admin', label: '' };
}

export async function listAdminOperators(): Promise<PublicOperatorSummary[]> {
  const operators = await readOperatorAccounts();
  return operators.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
  }));
}

export async function createAdminOperator(input: {
  name: string;
  email: string;
  role: 'admin' | 'editor';
  password: string;
}): Promise<
  { ok: true; operator: PublicOperatorSummary } | { ok: false; status: number; error: string }
> {
  const name = input.name.trim().slice(0, 80);
  const email = input.email.trim().toLowerCase().slice(0, 140);
  const password = input.password.trim();
  const role: 'admin' | 'editor' = input.role === 'editor' ? 'editor' : 'admin';

  if (!name || name.length < 2) {
    return { ok: false, status: 400, error: 'Enter a valid operator name.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, status: 400, error: 'Enter a valid email address.' };
  }
  if (password.length < 8 || password.length > 128) {
    return { ok: false, status: 400, error: 'Password must be between 8 and 128 characters.' };
  }

  const existing = await readOperatorAccounts();
  if (existing.some((u) => u.email.toLowerCase() === email)) {
    return { ok: false, status: 409, error: 'An operator with that email already exists.' };
  }
  if (existing.length >= 25) {
    return { ok: false, status: 400, error: 'Maximum operator limit reached.' };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(password, salt);
  const created: StoredOperatorAccount = {
    id: crypto.randomUUID(),
    name,
    email,
    role,
    salt,
    hash,
    createdAt: new Date().toISOString(),
  };

  await writeOperatorAccounts([created, ...existing]);
  return {
    ok: true,
    operator: {
      id: created.id,
      name: created.name,
      email: created.email,
      role: created.role,
      createdAt: created.createdAt,
    },
  };
}

export async function deleteAdminOperator(id: string): Promise<boolean> {
  const existing = await readOperatorAccounts();
  const next = existing.filter((u) => u.id !== id);
  if (next.length === existing.length) return false;
  await writeOperatorAccounts(next);
  return true;
}

export async function issueAdminToken(meta?: {
  role?: 'admin' | 'editor';
  label?: string;
}): Promise<string> {
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({
      role: meta?.role || 'admin',
      label: meta?.label || 'Primary Admin',
      iat: now,
      exp: now + 12 * 60 * 60 * 1000,
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const signingSecret = await getSigningSecret();
  const sig = crypto
    .createHmac('sha256', signingSecret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export async function verifyAdminToken(
  token: string | null | undefined
): Promise<{ valid: boolean; role?: 'admin' | 'editor'; label?: string }> {
  if (!token || typeof token !== 'string') return { valid: false };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payload, sig] = parts;
  if (!payload || !sig) return { valid: false };

  const signingSecret = await getSigningSecret();
  const expectedSig = crypto
    .createHmac('sha256', signingSecret)
    .update(payload)
    .digest('base64url');

  if (!safeEqualStrings(sig, expectedSig)) return { valid: false };

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      label?: string;
      exp?: number;
    };
    if (parsed.role !== 'admin' && parsed.role !== 'editor') return { valid: false };
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return { valid: false };
    return {
      valid: true,
      role: parsed.role,
      label: typeof parsed.label === 'string' ? parsed.label : 'Admin',
    };
  } catch {
    return { valid: false };
  }
}

export function extractBearerToken(req: NextRequest): string | null {
  const auth = req.headers.get('authorization');
  if (auth) {
    const match = auth.match(/^Bearer\s+([A-Za-z0-9._-]+)$/i);
    if (match) return match[1];
  }
  const cookieToken = req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value?.trim();
  if (cookieToken && /^[A-Za-z0-9._-]+$/.test(cookieToken)) {
    return cookieToken;
  }
  return null;
}

export async function requireAdminRequest(
  req: NextRequest
): Promise<
  | { ok: true; role: 'admin' | 'editor'; label: string }
  | { ok: false; status: number; error: string }
> {
  const token = extractBearerToken(req);
  const check = await verifyAdminToken(token);
  if (!check.valid) {
    return {
      ok: false,
      status: 401,
      error: 'Admin authentication required.',
    };
  }
  return {
    ok: true,
    role: check.role || 'admin',
    label: check.label || 'Admin',
  };
}
