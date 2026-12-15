import { NextRequest, NextResponse } from 'next/server';
import {
  fetchTelegramWithRetry,
  getActiveBotToken,
  getTelegramBotApiBase,
  isTimeoutOrNetworkError,
  readCatalogStore,
} from '@/lib/channel-store';
import { getMtprotoStatus, streamMtprotoMessageMedia } from '@/lib/mtproto-client';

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
    const metaRes = await fetchTelegramWithRetry(
      `${apiBase}/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`,
      {},
      { timeoutMs: 20000, retries: 1 }
    );
    const metaData = (await metaRes.json()) as TelegramFileResult;

    if (!metaData.ok || !metaData.result?.file_path) {
      const desc = metaData.description || 'Unable to locate Telegram media file';
      const isTooBig = desc.toLowerCase().includes('file is too big');
      if (isTooBig && getMtprotoStatus().connected) {
        const store = await readCatalogStore({ skipAutoSync: true });
        const matched = store.videos.find((v) => v.telegramFileId === fileId);
        if (matched?.telegramMessageId && store.channel.channelHandle) {
          const mtRes = await streamMtprotoMessageMedia({
            channel: store.channel.channelHandle,
            msgId: matched.telegramMessageId,
            kind: kind === 'thumb' ? 'thumb' : 'video',
            rangeHeader: req.headers.get('range'),
            signal: req.signal,
          });
          if (Buffer.isBuffer(mtRes.body)) {
            return new NextResponse(new Uint8Array(mtRes.body), {
              status: mtRes.status,
              headers: mtRes.headers,
            });
          }
          return new NextResponse(mtRes.body, {
            status: mtRes.status,
            headers: mtRes.headers,
          });
        }
      }
      return NextResponse.json(
        {
          error: isTooBig
            ? 'This video exceeds Telegram’s 20 MB Bot API limit. Enable 2GB+ Stream (MTProto) in Channel Settings (or set TELEGRAM_BOT_API_URL) to stream full movies & episodes directly here.'
            : desc,
          ...(isTooBig ? { code: 'TELEGRAM_FILE_TOO_BIG' } : {}),
        },
        { status: isTooBig ? 413 : 404 }
      );
    }

    const safeFilePath = metaData.result.file_path.replace(/^\/+/, '');
    if (
      !safeFilePath ||
      safeFilePath.includes('..') ||
      !/^[A-Za-z0-9_./-]{1,260}$/.test(safeFilePath)
    ) {
      return NextResponse.json(
        { error: 'Unsafe Telegram file path received.' },
        { status: 502 }
      );
    }
    const fileUrl = `${apiBase}/file/bot${botToken}/${safeFilePath}`;

    const upstreamHeaders: Record<string, string> = {};
    const rangeHeader = req.headers.get('range');
    if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
      upstreamHeaders['Range'] = rangeHeader.trim();
    }

    const connectController = new AbortController();
    const connectTimer = setTimeout(() => {
      connectController.abort(new DOMException('Telegram media connection timed out', 'TimeoutError'));
    }, 25000);
    const onClientAbort = () => connectController.abort();
    req.signal.addEventListener('abort', onClientAbort, { once: true });

    let mediaRes: Response;
    try {
      mediaRes = await fetch(fileUrl, {
        headers: upstreamHeaders,
        redirect: 'error',
        signal: connectController.signal,
      });
    } finally {
      clearTimeout(connectTimer);
      req.signal.removeEventListener('abort', onClientAbort);
    }

    if (!mediaRes.ok && mediaRes.status !== 206) {
      return NextResponse.json(
        { error: `Failed to stream Telegram media (HTTP ${mediaRes.status})` },
        { status: 502 }
      );
    }

    const responseHeaders = new Headers();
    const rawContentType = (mediaRes.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const lowerPath = safeFilePath.toLowerCase();
    let contentType = rawContentType;
    if (contentType === 'video/x-matroska') {
      contentType = 'video/webm';
    } else if (contentType === 'video/quicktime') {
      contentType = 'video/mp4';
    }
    if (
      !contentType ||
      contentType === 'application/octet-stream' ||
      contentType === 'binary/octet-stream'
    ) {
      if (kind === 'thumb') {
        contentType = lowerPath.endsWith('.png')
          ? 'image/png'
          : lowerPath.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
      } else if (lowerPath.endsWith('.webm') || lowerPath.endsWith('.mkv')) {
        contentType = 'video/webm';
      } else {
        contentType = 'video/mp4';
      }
    }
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
    const timedOut = isTimeoutOrNetworkError(error);
    const safeMsg = (error instanceof Error ? error.message : String(error)).replace(
      /\b\d{6,14}:[A-Za-z0-9_-]{20,}\b/g,
      '[REDACTED_BOT_TOKEN]'
    );
    if (timedOut) {
      console.warn('Telegram media proxy upstream timeout:', safeMsg);
    } else {
      console.error('Telegram media proxy error:', safeMsg);
    }
    return NextResponse.json(
      {
        error: timedOut
          ? 'Timed out connecting to Telegram media stream'
          : 'Unable to proxy Telegram media stream',
      },
      { status: timedOut ? 504 : 502 }
    );
  }
}
