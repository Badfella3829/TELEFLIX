import { NextRequest, NextResponse } from 'next/server';
import { recordActivityLog } from '@/lib/activity-log';
import {
  getMtprotoStatus,
  streamMtprotoMessageMedia,
  warmMtprotoVideo,
} from '@/lib/mtproto-client';
import { tryServePublicPostFallback } from '@/lib/public-media-proxy';
import { redactSensitiveTokens } from '@/lib/security';
import { normalizeChannelInput } from '@/lib/telegram-parser';

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  const rawChannel = req.nextUrl.searchParams.get('channel')?.trim() || '';
  const msgIdRaw = req.nextUrl.searchParams.get('msgId')?.trim() || '';
  const kind = req.nextUrl.searchParams.get('kind') === 'thumb' ? 'thumb' : 'video';
  const isWarmOnly = req.nextUrl.searchParams.get('warm') === '1';
  const rangeHeader = req.headers.get('range');

  try {
    const msgId = Number.parseInt(msgIdRaw, 10);
    const channelCheck = normalizeChannelInput(rawChannel);
    if (
      !rawChannel ||
      rawChannel.length > 64 ||
      !channelCheck.valid ||
      !Number.isFinite(msgId) ||
      msgId <= 0 ||
      msgId > 2_000_000_000
    ) {
      return NextResponse.json(
        { error: 'Invalid stream parameters.' },
        { status: 400 }
      );
    }

    if (!getMtprotoStatus().connected) {
      if (isWarmOnly) {
        return NextResponse.json({ ok: false, warming: false }, { status: 200 });
      }

      // If this is a public @username channel, seamlessly fall back to public Telegram CDN preview
      if (!channelCheck.isNumericId) {
        const publicFallback = await tryServePublicPostFallback({
          channelHandle: channelCheck.handle,
          msgId,
          kind,
          rangeHeader,
          signal: req.signal,
        });
        if (publicFallback.response) {
          return publicFallback.response;
        }
        if (publicFallback.tooBig && kind === 'video') {
          return NextResponse.json(
            {
              error:
                'This video exceeds Telegram’s 20 MB public preview limit and requires an active 2GB+ MTProto session. Connect MTProto in Admin (/admin) → API & Session Settings.',
            },
            { status: 503 }
          );
        }
      }

      if (kind === 'video') {
        void recordActivityLog({
          category: 'stream',
          status: 'warn',
          action: 'MTProto Stream Needs Sign-In',
          detail: `Post #${msgId} requires an active 2GB+ MTProto session in Admin (/admin).`,
          channel: channelCheck.handle,
          httpStatus: 503,
          durationMs: Date.now() - startedAt,
        });
      }
      return NextResponse.json(
        {
          error:
            '2GB+ MTProto session is disconnected. Open Admin (/admin) → API & Session Settings to connect.',
        },
        { status: 503 }
      );
    }

    if (isWarmOnly) {
      void warmMtprotoVideo({ channel: channelCheck.handle, msgId });
      return NextResponse.json({ ok: true, warming: true }, { status: 202 });
    }

    const result = await streamMtprotoMessageMedia({
      channel: channelCheck.handle,
      msgId,
      kind,
      rangeHeader,
      signal: req.signal,
    });

    if (kind === 'video' && (!rangeHeader || rangeHeader === 'bytes=0-' || result.status === 200)) {
      void recordActivityLog({
        category: 'stream',
        status: 'ok',
        action: 'MTProto Stream',
        detail: `Streaming post #${msgId}${rangeHeader ? ` (${rangeHeader})` : ''}.`,
        channel: channelCheck.handle,
        httpStatus: result.status,
        durationMs: Date.now() - startedAt,
      });
    }

    if (Buffer.isBuffer(result.body)) {
      return new NextResponse(new Uint8Array(result.body), {
        status: result.status,
        headers: result.headers,
      });
    }

    return new NextResponse(result.body, {
      status: result.status,
      headers: result.headers,
    });
  } catch (error) {
    if (req.signal.aborted) {
      return new NextResponse(null, { status: 499 });
    }
    const rawMsg = error instanceof Error ? error.message : String(error);
    const msg = redactSensitiveTokens(rawMsg);
    const isTimeout = msg.toUpperCase().includes('TIMEOUT');
    console.warn('MTProto stream warning:', msg);
    if (!isWarmOnly && kind === 'video') {
      void recordActivityLog({
        category: 'stream',
        status: 'error',
        action: isTimeout ? 'MTProto Stream Timeout' : 'MTProto Stream Error',
        detail: `Post #${msgIdRaw || '?'}: ${msg}`,
        channel: rawChannel || undefined,
        httpStatus: isTimeout ? 504 : 502,
        durationMs: Date.now() - startedAt,
      });
    }
    return NextResponse.json(
      {
        error: isTimeout
          ? 'Video stream timed out. Click Retry Stream to resume.'
          : 'Unable to load this video stream right now.',
      },
      { status: isTimeout ? 504 : 502 }
    );
  }
}
