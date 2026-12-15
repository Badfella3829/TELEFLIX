import { NextRequest, NextResponse } from 'next/server';
import {
  getMtprotoStatus,
  streamMtprotoMessageMedia,
  warmMtprotoVideo,
} from '@/lib/mtproto-client';
import { redactSensitiveTokens } from '@/lib/security';
import { normalizeChannelInput } from '@/lib/telegram-parser';

export async function GET(req: NextRequest) {
  try {
    const rawChannel = req.nextUrl.searchParams.get('channel')?.trim() || '';
    const msgIdRaw = req.nextUrl.searchParams.get('msgId')?.trim() || '';
    const kind = req.nextUrl.searchParams.get('kind') === 'thumb' ? 'thumb' : 'video';
    const isWarmOnly = req.nextUrl.searchParams.get('warm') === '1';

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
        { error: 'Invalid MTProto stream parameters.' },
        { status: 400 }
      );
    }

    if (!getMtprotoStatus().connected) {
      if (isWarmOnly) {
        return NextResponse.json({ ok: false, warming: false }, { status: 200 });
      }
      return NextResponse.json(
        {
          error:
            'MTProto session is not active on the server. Reconnect in Channel Settings → 2GB+ Stream to play large videos.',
        },
        { status: 401 }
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
      rangeHeader: req.headers.get('range'),
      signal: req.signal,
    });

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
    const rawMsg = error instanceof Error ? error.message : String(error);
    const msg = redactSensitiveTokens(rawMsg);
    const isTimeout = msg.toUpperCase().includes('TIMEOUT');
    console.warn('MTProto stream warning:', msg);
    return NextResponse.json(
      {
        error: isTimeout
          ? 'Connection to Telegram stream timed out. Click Retry Stream to resume.'
          : msg || 'Unable to stream video via Telegram MTProto.',
      },
      { status: isTimeout ? 504 : 502 }
    );
  }
}
