import { NextRequest, NextResponse } from 'next/server';
import { getMtprotoStatus, streamMtprotoMessageMedia } from '@/lib/mtproto-client';

export async function GET(req: NextRequest) {
  try {
    const channel = req.nextUrl.searchParams.get('channel')?.trim() || '';
    const msgIdRaw = req.nextUrl.searchParams.get('msgId')?.trim() || '';
    const kind = req.nextUrl.searchParams.get('kind') === 'thumb' ? 'thumb' : 'video';

    const msgId = Number.parseInt(msgIdRaw, 10);
    if (!channel || !Number.isFinite(msgId) || msgId <= 0) {
      return NextResponse.json(
        { error: 'Invalid MTProto stream parameters.' },
        { status: 400 }
      );
    }

    if (!getMtprotoStatus().connected) {
      return NextResponse.json(
        {
          error:
            'MTProto session is not active on the server. Reconnect in Channel Settings → 2GB+ Stream to play large videos.',
        },
        { status: 401 }
      );
    }

    const result = await streamMtprotoMessageMedia({
      channel,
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
    const msg = error instanceof Error ? error.message : String(error);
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
