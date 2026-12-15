import { NextRequest, NextResponse } from 'next/server';
import { getActiveBotToken, getTelegramBotApiBase } from '@/lib/channel-store';

interface TelegramFileResult {
  ok: boolean;
  result?: {
    file_id: string;
    file_path?: string;
    file_size?: number;
  };
  description?: string;
}

export async function GET(req: NextRequest) {
  try {
    const fileId = req.nextUrl.searchParams.get('fileId')?.trim() || '';
    const kind = req.nextUrl.searchParams.get('kind') || 'video';

    if (!/^[A-Za-z0-9_-]{8,240}$/.test(fileId)) {
      return NextResponse.json({ error: 'Invalid Telegram fileId' }, { status: 400 });
    }

    const botToken = getActiveBotToken();
    if (!botToken) {
      return NextResponse.json(
        { error: 'Bot token is not configured on the server' },
        { status: 401 }
      );
    }

    const apiBase = getTelegramBotApiBase();
    const metaRes = await fetch(
      `${apiBase}/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`,
      { signal: AbortSignal.timeout(10000) }
    );
    const metaData = (await metaRes.json()) as TelegramFileResult;

    if (!metaData.ok || !metaData.result?.file_path) {
      return NextResponse.json(
        { error: metaData.description || 'Unable to locate Telegram media file' },
        { status: 404 }
      );
    }

    const safeFilePath = metaData.result.file_path.replace(/^\/+/, '');
    const fileUrl = `${apiBase}/file/bot${botToken}/${safeFilePath}`;

    const upstreamHeaders: Record<string, string> = {};
    const rangeHeader = req.headers.get('range');
    if (rangeHeader) {
      upstreamHeaders['Range'] = rangeHeader;
    }

    const mediaRes = await fetch(fileUrl, {
      headers: upstreamHeaders,
      signal: AbortSignal.timeout(25000),
    });

    if (!mediaRes.ok && mediaRes.status !== 206) {
      return NextResponse.json(
        { error: `Failed to stream Telegram media (HTTP ${mediaRes.status})` },
        { status: 502 }
      );
    }

    const responseHeaders = new Headers();
    const contentType =
      mediaRes.headers.get('content-type') ||
      (kind === 'thumb' ? 'image/jpeg' : 'video/mp4');
    responseHeaders.set('Content-Type', contentType);

    const contentLength = mediaRes.headers.get('content-length');
    if (contentLength) responseHeaders.set('Content-Length', contentLength);

    const contentRange = mediaRes.headers.get('content-range');
    if (contentRange) responseHeaders.set('Content-Range', contentRange);

    const acceptRanges = mediaRes.headers.get('accept-ranges') || 'bytes';
    responseHeaders.set('Accept-Ranges', acceptRanges);
    responseHeaders.set('Cache-Control', 'private, max-age=3600');

    return new NextResponse(mediaRes.body, {
      status: mediaRes.status,
      headers: responseHeaders,
    });
  } catch (error) {
    console.error('Telegram media proxy error:', error);
    return NextResponse.json(
      { error: 'Unable to proxy Telegram media stream' },
      { status: 502 }
    );
  }
}
