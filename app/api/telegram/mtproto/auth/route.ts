import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequest } from '@/lib/admin-auth';
import {
  clearMtprotoRuntime,
  completeMtprotoPhoneSignIn,
  connectMtprotoWithCredentials,
  getMtprotoCredentials,
  getMtprotoStatus,
  sendMtprotoPhoneCode,
} from '@/lib/mtproto-client';
import {
  checkRateLimit,
  getClientIp,
  redactSensitiveTokens,
  verifySameOriginRequest,
} from '@/lib/security';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const auth = await requireAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  return NextResponse.json(getMtprotoStatus());
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    if (!verifySameOriginRequest(req)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const clientIp = getClientIp(req);
    const rl = checkRateLimit(`mtproto-auth:${clientIp}`, 20, 5 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many authentication attempts. Try again in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const body = (await req.json()) as {
      action?: 'sendCode' | 'signIn' | 'connectSession' | 'connectBot' | 'disconnect';
      apiId?: string | number;
      apiHash?: string;
      phoneNumber?: string;
      authTokenId?: string;
      phoneCode?: string;
      password?: string;
      sessionString?: string;
      botToken?: string;
    };

    if (body.action === 'disconnect') {
      clearMtprotoRuntime();
      return NextResponse.json({
        ok: true,
        mtproto: getMtprotoStatus(),
      });
    }

    if (body.action === 'sendCode') {
      const existingCreds = getMtprotoCredentials();
      const parsedApiId = Number.parseInt(String(body.apiId || ''), 10);
      const apiId =
        Number.isFinite(parsedApiId) && parsedApiId > 0
          ? parsedApiId
          : existingCreds.apiId || 0;
      const apiHash = (body.apiHash || existingCreds.apiHash || '').trim();
      const phoneNumber = (body.phoneNumber || '').trim();

      if (!Number.isFinite(apiId) || apiId <= 0 || !apiHash) {
        return NextResponse.json(
          { error: 'Enter your Telegram API ID and API Hash from my.telegram.org.' },
          { status: 400 }
        );
      }
      if (!phoneNumber || phoneNumber.length > 32) {
        return NextResponse.json(
          { error: 'Enter your Telegram phone number with country code (e.g. +91...).' },
          { status: 400 }
        );
      }

      const res = await sendMtprotoPhoneCode({ apiId, apiHash, phoneNumber });
      return NextResponse.json({
        ok: true,
        authTokenId: res.authTokenId,
        isCodeViaApp: res.isCodeViaApp,
        message: res.isCodeViaApp
          ? 'Verification code sent to your Telegram app!'
          : 'Verification code sent via SMS!',
      });
    }

    if (body.action === 'signIn') {
      if (!body.authTokenId || !UUID_REGEX.test(body.authTokenId)) {
        return NextResponse.json(
          { error: 'Missing or invalid login session token. Request a new code.' },
          { status: 400 }
        );
      }
      const res = await completeMtprotoPhoneSignIn({
        authTokenId: body.authTokenId,
        phoneCode: body.phoneCode,
        password: body.password,
      });

      if (!res.ok) {
        return NextResponse.json(
          { needsPassword: res.needsPassword, error: res.error },
          { status: 401 }
        );
      }

      return NextResponse.json({
        ok: true,
        sessionString: res.sessionString,
        mtproto: getMtprotoStatus(),
        message: 'Connected via Telegram MTProto! 2GB+ video streaming is now active.',
      });
    }

    if (body.action === 'connectSession' || body.action === 'connectBot') {
      const apiId = Number.parseInt(String(body.apiId || ''), 10);
      const apiHash = (body.apiHash || '').trim();
      const res = await connectMtprotoWithCredentials({
        apiId,
        apiHash,
        sessionString: body.action === 'connectSession' ? body.sessionString : undefined,
        botToken: body.action === 'connectBot' ? body.botToken : undefined,
      });

      return NextResponse.json({
        ok: true,
        mode: res.mode,
        mtproto: getMtprotoStatus(),
        message: 'MTProto connected! Videos up to 2GB+ can now stream directly here.',
      });
    }

    return NextResponse.json({ error: 'Invalid MTProto action.' }, { status: 400 });
  } catch (error) {
    const rawMsg = redactSensitiveTokens(error instanceof Error ? error.message : String(error));
    console.warn('MTProto auth issue:', rawMsg);

    let friendly = rawMsg || 'Telegram MTProto authentication failed.';
    let status = 400;
    if (rawMsg.toUpperCase().includes('TIMEOUT')) {
      friendly = 'Connection to Telegram servers timed out. Please try again.';
      status = 504;
    } else if (rawMsg.includes('PHONE_CODE_INVALID')) {
      friendly = 'Invalid Telegram verification code. Check the code and try again.';
    } else if (rawMsg.includes('PHONE_CODE_EXPIRED')) {
      friendly = 'Verification code expired. Please request a new code.';
    } else if (rawMsg.includes('PASSWORD_HASH_INVALID')) {
      friendly = 'Incorrect Telegram 2FA cloud password.';
    } else if (rawMsg.includes('API_ID_INVALID')) {
      friendly = 'Invalid Telegram API ID or API Hash. Check your credentials at my.telegram.org.';
    } else if (rawMsg.includes('ACCESS_TOKEN_INVALID')) {
      friendly = 'Invalid Telegram Bot Token.';
    }

    return NextResponse.json({ error: friendly }, { status });
  }
}
