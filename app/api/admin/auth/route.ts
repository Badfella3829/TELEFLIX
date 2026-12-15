import { NextRequest, NextResponse } from 'next/server';
import {
  claimInitialAdminPassword,
  extractBearerToken,
  getAdminAuthStatus,
  issueAdminToken,
  verifyAdminPassword,
  verifyAdminToken,
} from '@/lib/admin-auth';
import { checkRateLimit, getClientIp, verifySameOriginRequest } from '@/lib/security';

export async function GET(req: NextRequest) {
  const status = await getAdminAuthStatus();
  const token = extractBearerToken(req);
  const authenticated = verifyAdminToken(token);
  return NextResponse.json({
    authenticated,
    configured: status.configured,
    source: status.source,
  });
}

export async function POST(req: NextRequest) {
  try {
    if (!verifySameOriginRequest(req)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const clientIp = getClientIp(req);
    const rl = checkRateLimit(`admin-auth:${clientIp}`, 15, 5 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many login attempts. Try again in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const body = (await req.json()) as {
      action?: 'claim' | 'login';
      password?: string;
    };

    if (body.action === 'claim') {
      const res = await claimInitialAdminPassword(body.password || '');
      if (!res.ok) {
        return NextResponse.json({ error: res.error }, { status: res.status });
      }
      const token = issueAdminToken();
      const status = await getAdminAuthStatus();
      return NextResponse.json({
        ok: true,
        token,
        configured: status.configured,
        source: status.source,
      });
    }

    if (body.action === 'login') {
      const valid = await verifyAdminPassword(body.password || '');
      if (!valid) {
        return NextResponse.json(
          { error: 'Invalid admin password.' },
          { status: 401 }
        );
      }
      const token = issueAdminToken();
      const status = await getAdminAuthStatus();
      return NextResponse.json({
        ok: true,
        token,
        configured: status.configured,
        source: status.source,
      });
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
