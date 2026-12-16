import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { recordActivityLog } from '@/lib/activity-log';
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

interface TelegramWebhookInfo {
  url?: string;
  has_custom_certificate?: boolean;
  pending_update_count?: number;
  last_error_message?: string;
  last_error_date?: number;
  max_connections?: number;
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  try {
    const raw = await res.text();
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const token = getActiveBotToken();
    if (!token) {
      return NextResponse.json({
        ok: true,
        configured: false,
        info: null,
        message: 'Configure a Bot Token first to inspect Telegram webhook status.',
      });
    }

    const apiBase = getTelegramBotApiBase();
    const tgRes = await fetchTelegramWithRetry(
      `${apiBase}/bot${token}/getWebhookInfo`,
      {},
      { timeoutMs: 15000, retries: 1 }
    );
    const data = await parseJsonSafe<{
      ok: boolean;
      result?: TelegramWebhookInfo;
      description?: string;
    }>(tgRes);

    if (!data || !data.ok || !data.result) {
      return NextResponse.json(
        {
          ok: false,
          configured: true,
          error: redactSensitiveTokens(data?.description || 'Unable to query Telegram getWebhookInfo.'),
        },
        { status: 502 }
      );
    }

    const info = data.result;
    return NextResponse.json({
      ok: true,
      configured: true,
      info: {
        url: info.url || '',
        hasCustomCertificate: Boolean(info.has_custom_certificate),
        pendingUpdateCount: info.pending_update_count ?? 0,
        lastErrorMessage: info.last_error_message
          ? redactSensitiveTokens(info.last_error_message)
          : undefined,
        lastErrorDate: info.last_error_date
          ? new Date(info.last_error_date * 1000).toISOString()
          : undefined,
        maxConnections: info.max_connections ?? 40,
      },
    });
  } catch (error) {
    const timedOut = isTimeoutOrNetworkError(error);
    return NextResponse.json(
      {
        error: timedOut
          ? 'Timed out checking Telegram webhook status.'
          : 'Unable to check webhook status.',
      },
      { status: timedOut ? 504 : 502 }
    );
  }
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const auth = await requireAdminRequest(req);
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

    const data = await parseJsonSafe<{ ok: boolean; description?: string }>(tgRes);
    if (!data || !data.ok) {
      const msg = redactSensitiveTokens(data?.description || 'Telegram setWebhook failed.');
      void recordActivityLog({
        category: 'webhook',
        status: 'error',
        action: 'Webhook Registration Failed',
        detail: msg,
        httpStatus: 400,
        durationMs: Date.now() - startedAt,
      });
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    void recordActivityLog({
      category: 'webhook',
      status: 'ok',
      action: 'Webhook Registered',
      detail: `Registered Telegram webhook at ${baseAppUrl}.`,
      httpStatus: 200,
      durationMs: Date.now() - startedAt,
    });

    return NextResponse.json({
      ok: true,
      webhookUrl: baseAppUrl,
      message:
        'Webhook registered with secret verification! Any new video posted to your channel will auto-appear here.',
    });
  } catch (error) {
    const timedOut = isTimeoutOrNetworkError(error);
    const safeMsg = redactSensitiveTokens(error instanceof Error ? error.message : String(error));
    void recordActivityLog({
      category: 'webhook',
      status: 'error',
      action: 'Webhook Registration Error',
      detail: safeMsg || 'Failed to register webhook.',
      httpStatus: timedOut ? 504 : 500,
      durationMs: Date.now() - startedAt,
    });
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

export async function DELETE(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const auth = await requireAdminRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    if (!verifySameOriginRequest(req)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const token = getActiveBotToken();
    if (!token) {
      return NextResponse.json(
        { error: 'No Bot Token is configured.' },
        { status: 400 }
      );
    }

    const apiBase = getTelegramBotApiBase();
    const tgRes = await fetchTelegramWithRetry(
      `${apiBase}/bot${token}/deleteWebhook`,
      { method: 'POST' },
      { timeoutMs: 15000, retries: 1 }
    );
    const data = await parseJsonSafe<{ ok: boolean; description?: string }>(tgRes);
    if (!data || !data.ok) {
      return NextResponse.json(
        { error: redactSensitiveTokens(data?.description || 'Failed to remove webhook.') },
        { status: 400 }
      );
    }

    void recordActivityLog({
      category: 'webhook',
      status: 'warn',
      action: 'Webhook Removed',
      detail: 'Disconnected live Telegram webhook.',
      httpStatus: 200,
      durationMs: Date.now() - startedAt,
    });

    return NextResponse.json({
      ok: true,
      message: 'Telegram webhook removed. Switch back anytime.',
    });
  } catch (error) {
    const safeMsg = redactSensitiveTokens(error instanceof Error ? error.message : String(error));
    return NextResponse.json(
      { error: safeMsg || 'Failed to remove Telegram webhook.' },
      { status: 500 }
    );
  }
}
