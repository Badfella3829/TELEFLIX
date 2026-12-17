import { NextRequest, NextResponse } from 'next/server';
import { recordActivityLog } from '@/lib/activity-log';
import {
  getMtprotoStatus,
  streamMtprotoMessageMedia,
  warmMtprotoVideo,
} from '@/lib/mtproto-client';
import { redactSensitiveTokens } from '@/lib/security';
import { normalizeChannelInput } from '@/lib/telegram-parser';

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  const rawChannel = req.nextUrl.searchParams.get('channel')?.trim() || '';
  const msgIdRaw = req.nextUrl.searchParams.get('msgId')?.trim() || '';
  const kind = req.nextUrl.searchParams.get('kind') === 'thumb' ? 'thumb' : 'video';
  const isWarmOnly = req.nextUrl.searchParams.get('warm') === '1';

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
      if (kind === 'video') {
        void recordActivityLog({
          category: 'stream',
          status: 'warn',
          action: 'MTProto Stream Unavailable',
          detail: `Requested post #${msgId} while MTProto session is disconnected.`,
          channel: channelCheck.handle,
          httpStatus: 503,
          durationMs: Date.now() - startedAt,
        });
      }
      return NextResponse.json(
        {
          error: 'This video stream is currently unavailable. Please try again later.',
        },
        { status: 503 }
      );
    }

    if (isWarmOnly) {
      void warmMtprotoVideo({ channel: channelCheck.handle, msgId });
      return NextResponse.json({ ok: true, warming: true }, { status: 202 });
    }

    const rangeHeader = req.headers.get('range');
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
