import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequest } from '@/lib/admin-auth';
import {
  fetchTelegramWithRetry,
  getActiveBotToken,
  getActiveWebhookSecret,
  getTelegramBotApiBase,
  isTimeoutOrNetworkError,
  setRuntimeBotToken,
  setRuntimeWebhookSecret,
} from '@/lib/channel-store';
import {
  checkRateLimit,
  getClientIp,
  isSafePublicHttpsUrl,
  redactSensitiveTokens,
  verifySameOriginRequest,
} from '@/lib/security';

export async function POST(req: NextRequest) {
  try {
    const auth = requireAdminRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    if (!verifySameOriginRequest(req)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const clientIp = getClientIp(req);
    const rl = checkRateLimit(`setup-webhook:${clientIp}`, 12, 5 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many webhook requests. Try again in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const body = (await req.json()) as {
      botToken?: string;
      webhookSecret?: string;
      webhookUrl?: string;
    };

    if (body.botToken?.trim()) {
      setRuntimeBotToken(body.botToken.trim());
    }
    if (body.webhookSecret?.trim()) {
      setRuntimeWebhookSecret(body.webhookSecret.trim());
    } else if (!getActiveWebhookSecret()) {
      // Auto-generate a strong webhook verification secret so webhook updates are always authenticated
      setRuntimeWebhookSecret(crypto.randomBytes(24).toString('hex'));
    }

    const token = getActiveBotToken();
    if (!token) {
      return NextResponse.json(
        { error: 'Enter a Telegram Bot Token or configure TELEGRAM_BOT_TOKEN first.' },
        { status: 400 }
      );
    }

    const baseAppUrl =
      body.webhookUrl?.trim() ||
      (process.env.APP_URL ? `${process.env.APP_URL.replace(/\/+$/, '')}/api/telegram/webhook` : '');

    if (!baseAppUrl || !isSafePublicHttpsUrl(baseAppUrl)) {
      return NextResponse.json(
        {
          error:
            'Telegram webhooks require a valid public HTTPS URL (e.g. https://your-app/api/telegram/webhook).',
        },
        { status: 400 }
      );
    }

    const parsedWebhook = new URL(baseAppUrl);
    if (!parsedWebhook.pathname.endsWith('/api/telegram/webhook')) {
      return NextResponse.json(
        { error: 'Webhook URL must point to /api/telegram/webhook.' },
        { status: 400 }
      );
    }

    const apiBase = getTelegramBotApiBase();
    const secret = getActiveWebhookSecret();

    const tgRes = await fetchTelegramWithRetry(
      `${apiBase}/bot${token}/setWebhook`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: baseAppUrl,
          allowed_updates: ['channel_post', 'edited_channel_post'],
          ...(secret ? { secret_token: secret } : {}),
        }),
      },
      { timeoutMs: 20000, retries: 1 }
    );

    const data = (await tgRes.json()) as { ok: boolean; description?: string };
    if (!data.ok) {
      return NextResponse.json(
        { error: redactSensitiveTokens(data.description || 'Telegram setWebhook failed.') },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      webhookUrl: baseAppUrl,
      message: 'Webhook registered with secret verification! Any new video posted to your channel will auto-appear here.',
    });
  } catch (error) {
    const timedOut = isTimeoutOrNetworkError(error);
    const safeMsg = redactSensitiveTokens(error instanceof Error ? error.message : String(error));
    if (timedOut) {
      console.warn('Setup webhook upstream timeout/network issue:', safeMsg);
      return NextResponse.json(
        { error: 'Telegram webhook registration timed out. Please try again.' },
        { status: 504 }
      );
    }
    console.error('Setup webhook error:', safeMsg);
    return NextResponse.json(
      { error: 'Failed to register Telegram webhook.' },
      { status: 500 }
    );
  }
}
