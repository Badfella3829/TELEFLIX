import { NextRequest, NextResponse } from 'next/server';
import { recordActivityLog } from '@/lib/activity-log';
import {
  ADMIN_SESSION_COOKIE_NAME,
  changeClaimedAdminPassword,
  claimInitialAdminPassword,
  createAdminOperator,
  deleteAdminOperator,
  extractBearerToken,
  getAdminAuthStatus,
  issueAdminToken,
  listAdminOperators,
  requireAdminRequest,
  verifyAdminLogin,
  verifyAdminToken,
} from '@/lib/admin-auth';
import { checkRateLimit, getClientIp, verifySameOriginRequest } from '@/lib/security';

export const dynamic = 'force-dynamic';

function isHttpsRequest(req: NextRequest): boolean {
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0].trim().toLowerCase();
  return proto === 'https' || req.nextUrl.protocol === 'https:';
}

function attachSessionCookie(res: NextResponse, req: NextRequest, token: string): NextResponse {
  const isHttps = isHttpsRequest(req);
  res.cookies.set(ADMIN_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    maxAge: 12 * 60 * 60,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
  });
  return res;
}

function clearSessionCookie(res: NextResponse, req: NextRequest): NextResponse {
  const isHttps = isHttpsRequest(req);
  res.cookies.set(ADMIN_SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    path: '/',
    maxAge: 0,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
  });
  return res;
}

export async function GET(req: NextRequest) {
  const status = await getAdminAuthStatus();
  const token = extractBearerToken(req);
  const check = await verifyAdminToken(token);
  const freshToken =
    check.valid && token
      ? token
      : null;

  return NextResponse.json({
    authenticated: check.valid,
    configured: status.configured,
    source: status.source,
    role: check.valid ? check.role || 'admin' : null,
    label: check.valid ? check.label || 'Primary Admin' : null,
    ...(freshToken ? { token: freshToken } : {}),
  });
}

export async function POST(req: NextRequest) {
  try {
    if (!verifySameOriginRequest(req)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const clientIp = getClientIp(req);
    const body = (await req.json()) as {
      action?:
        | 'claim'
        | 'login'
        | 'logout'
        | 'changePassword'
        | 'listUsers'
        | 'createUser'
        | 'deleteUser';
      password?: string;
      email?: string;
      currentPassword?: string;
      newPassword?: string;
      name?: string;
      role?: 'admin' | 'editor';
      userId?: string;
    };

    if (body.action === 'logout') {
      return clearSessionCookie(NextResponse.json({ ok: true }), req);
    }

    if (body.action === 'claim' || body.action === 'login') {
      const rl = checkRateLimit(`admin-auth:${clientIp}`, 15, 5 * 60 * 1000);
      if (!rl.allowed) {
        return NextResponse.json(
          { error: `Too many login attempts. Try again in ${rl.retryAfterSec}s.` },
          { status: 429 }
        );
      }
    }

    if (body.action === 'claim') {
      const res = await claimInitialAdminPassword(body.password || '');
      if (!res.ok) {
        return NextResponse.json({ error: res.error }, { status: res.status });
      }
      const token = await issueAdminToken({ role: 'admin', label: 'Primary Admin' });
      const status = await getAdminAuthStatus();
      await recordActivityLog({
        category: 'auth',
        status: 'ok',
        action: 'Admin Access Claimed',
        detail: 'Primary administrator password configured.',
        httpStatus: 200,
      });
      return attachSessionCookie(
        NextResponse.json({
          ok: true,
          token,
          configured: status.configured,
          source: status.source,
          role: 'admin',
          label: 'Primary Admin',
        }),
        req,
        token
      );
    }

    if (body.action === 'login') {
      const result = await verifyAdminLogin(body.password || '', body.email);
      if (!result.valid) {
        await recordActivityLog({
          category: 'auth',
          status: 'warn',
          action: 'Failed Sign-In Attempt',
          detail: body.email
            ? `Failed operator sign-in for ${body.email.trim().toLowerCase()}.`
            : 'Invalid primary admin password attempt.',
          httpStatus: 401,
        });
        return NextResponse.json(
          { error: body.email ? 'Invalid operator email or password.' : 'Invalid admin password.' },
          { status: 401 }
        );
      }
      const token = await issueAdminToken({ role: result.role, label: result.label });
      const status = await getAdminAuthStatus();
      await recordActivityLog({
        category: 'auth',
        status: 'ok',
        action: 'Admin Sign-In',
        detail: `${result.label} (${result.role}) unlocked the admin console.`,
        httpStatus: 200,
      });
      return attachSessionCookie(
        NextResponse.json({
          ok: true,
          token,
          configured: status.configured,
          source: status.source,
          role: result.role,
          label: result.label,
        }),
        req,
        token
      );
    }

    // Authenticated administrative actions
    const auth = await requireAdminRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    if (auth.role !== 'admin') {
      return NextResponse.json(
        { error: 'Primary Admin privileges are required for user and security changes.' },
        { status: 403 }
      );
    }

    if (body.action === 'changePassword') {
      const result = await changeClaimedAdminPassword(
        body.currentPassword || '',
        body.newPassword || ''
      );
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      void recordActivityLog({
        category: 'auth',
        status: 'ok',
        action: 'Admin Password Rotated',
        detail: `${auth.label} updated the primary admin password.`,
        httpStatus: 200,
      });
      return NextResponse.json({ ok: true, message: 'Admin password updated.' });
    }

    if (body.action === 'listUsers') {
      const users = await listAdminOperators();
      return NextResponse.json({ ok: true, users });
    }

    if (body.action === 'createUser') {
      const result = await createAdminOperator({
        name: body.name || '',
        email: body.email || '',
        role: body.role === 'editor' ? 'editor' : 'admin',
        password: body.password || '',
      });
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      void recordActivityLog({
        category: 'auth',
        status: 'ok',
        action: 'Operator Added',
        detail: `Added ${result.operator.role} account for ${result.operator.email}.`,
        httpStatus: 200,
      });
      const users = await listAdminOperators();
      return NextResponse.json({ ok: true, operator: result.operator, users });
    }

    if (body.action === 'deleteUser') {
      if (!body.userId) {
        return NextResponse.json({ error: 'Operator ID is required.' }, { status: 400 });
      }
      const deleted = await deleteAdminOperator(body.userId);
      if (!deleted) {
        return NextResponse.json({ error: 'Operator not found.' }, { status: 404 });
      }
      void recordActivityLog({
        category: 'auth',
        status: 'warn',
        action: 'Operator Removed',
        detail: `Removed operator account (${body.userId.slice(0, 8)}).`,
        httpStatus: 200,
      });
      const users = await listAdminOperators();
      return NextResponse.json({ ok: true, users });
    }

    return NextResponse.json({ error: 'Invalid action.' }, { status: 400 });
  } catch (error) {
    if (error instanceof Error && error.message === 'ALREADY_CLAIMED') {
      return NextResponse.json(
        { error: 'Admin access has already been claimed. Sign in instead.' },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: 'Unable to process admin authentication.' },
      { status: 400 }
    );
  }
}
