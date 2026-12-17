import { NextRequest, NextResponse } from 'next/server';
import { recordActivityLog } from '@/lib/activity-log';
import { fetchTelegramWithRetry, isTimeoutOrNetworkError } from '@/lib/channel-store';
import { getMtprotoStatus, streamMtprotoMessageMedia } from '@/lib/mtproto-client';
import {
  decodeHtmlEntities,
  isTelegramCdnUrl,
  isValidSafeMediaUrl,
} from '@/lib/telegram-parser';

interface CachedPostMedia {
  videoUrl?: string;
  thumbUrl?: string;
  tooBig?: boolean;
  fetchedAt: number;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const globalCache = globalThis as typeof globalThis & {
  __teleflixPublicMediaCache?: Map<string, CachedPostMedia>;
  __teleflixPublicMediaInflight?: Map<string, Promise<CachedPostMedia>>;
};

function getMediaCache(): Map<string, CachedPostMedia> {
  if (!globalCache.__teleflixPublicMediaCache) {
    globalCache.__teleflixPublicMediaCache = new Map<string, CachedPostMedia>();
  }
  return globalCache.__teleflixPublicMediaCache;
}

function getInflightPostMap(): Map<string, Promise<CachedPostMedia>> {
  if (!globalCache.__teleflixPublicMediaInflight) {
    globalCache.__teleflixPublicMediaInflight = new Map<string, Promise<CachedPostMedia>>();
  }
  return globalCache.__teleflixPublicMediaInflight;
}

function inferContentType(upstreamType: string | null, url: string, kind: string): string {
  const cleanType = (upstreamType || '').split(';')[0].trim().toLowerCase();
  if (cleanType === 'video/x-matroska') return 'video/webm';
  if (cleanType === 'video/quicktime') return 'video/mp4';
  if (
    cleanType &&
    cleanType !== 'application/octet-stream' &&
    cleanType !== 'binary/octet-stream'
  ) {
    return cleanType;
  }

  const lowerPath = url.split('?')[0].toLowerCase();
  if (kind === 'thumb') {
    if (lowerPath.endsWith('.png')) return 'image/png';
    if (lowerPath.endsWith('.webp')) return 'image/webp';
    return 'image/jpeg';
  }

  if (lowerPath.endsWith('.webm') || lowerPath.endsWith('.mkv')) return 'video/webm';
  return 'video/mp4';
}

function extractMediaFromEmbedHtml(html: string): {
  videoUrl?: string;
  thumbUrl?: string;
  hasVideoPlayer: boolean;
} {
  const hasVideoPlayer =
    html.includes('tgme_widget_message_video_player') ||
    html.includes('tgme_widget_message_video_wrap') ||
    html.includes('<video');

  const videoMatch =
    html.match(/<video[^>]+src=["']([^"']+)["']/i) ||
    html.match(/<video[^>]*>[\s\S]*?<source[^>]+src=["']([^"']+)["']/i);
  const rawVideo = videoMatch ? decodeHtmlEntities(videoMatch[1]) : '';
  const videoUrl = isValidSafeMediaUrl(rawVideo) && isTelegramCdnUrl(rawVideo) ? rawVideo : undefined;

  const thumbMatch = html.match(
    /tgme_widget_message_video_thumb[^>]*style=["'][^"']*background-image:\s*url\(["']?([^"')]+)["']?\)/i
  );
  const rawThumb = thumbMatch ? decodeHtmlEntities(thumbMatch[1]) : '';
  const thumbUrl = isValidSafeMediaUrl(rawThumb) && isTelegramCdnUrl(rawThumb) ? rawThumb : undefined;

  return { videoUrl, thumbUrl, hasVideoPlayer };
}

async function resolveFreshPostMedia(post: string): Promise<CachedPostMedia> {
  const inflightMap = getInflightPostMap();
  const existing = inflightMap.get(post);
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<CachedPostMedia> => {
    const [channel, msgId] = post.split('/');
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml',
  };

  // Primary: single-post embed endpoint (lightweight & includes fresh IP-bound CDN tokens)
  const embedRes = await fetchTelegramWithRetry(
    `https://t.me/${encodeURIComponent(channel)}/${encodeURIComponent(msgId)}?embed=1&single=1`,
    { headers },
    { timeoutMs: 15000, retries: 1 }
  );

  if (embedRes.ok) {
    const html = await embedRes.text();
    const extracted = extractMediaFromEmbedHtml(html);
    if (extracted.videoUrl || extracted.thumbUrl) {
      const entry: CachedPostMedia = {
        videoUrl: extracted.videoUrl,
        thumbUrl: extracted.thumbUrl,
        tooBig: extracted.hasVideoPlayer && !extracted.videoUrl,
        fetchedAt: Date.now(),
      };
      getMediaCache().set(post, entry);
      return entry;
    }
    if (extracted.hasVideoPlayer) {
      const entry: CachedPostMedia = {
        tooBig: true,
        fetchedAt: Date.now(),
      };
      getMediaCache().set(post, entry);
      return entry;
    }
  }

  // Secondary fallback: public channel feed around that message ID
  const msgNum = Number.parseInt(msgId, 10);
  if (Number.isFinite(msgNum) && msgNum > 0) {
    const feedRes = await fetchTelegramWithRetry(
      `https://t.me/s/${encodeURIComponent(channel)}?before=${msgNum + 1}`,
      { headers },
      { timeoutMs: 15000, retries: 0 }
    );
    if (feedRes.ok) {
      const feedHtml = await feedRes.text();
      const postMarker = `data-post="${channel}/${msgId}"`;
      const idx = feedHtml.toLowerCase().indexOf(postMarker.toLowerCase());
      if (idx !== -1) {
        const slice = feedHtml.slice(Math.max(0, idx - 200), idx + 6000);
        const extracted = extractMediaFromEmbedHtml(slice);
        const entry: CachedPostMedia = {
          videoUrl: extracted.videoUrl,
          thumbUrl: extracted.thumbUrl,
          tooBig: extracted.hasVideoPlayer && !extracted.videoUrl,
          fetchedAt: Date.now(),
        };
        getMediaCache().set(post, entry);
        return entry;
      }
    }
  }

    return { fetchedAt: Date.now() };
  })().finally(() => {
    if (inflightMap.get(post) === run) {
      inflightMap.delete(post);
    }
  });

  inflightMap.set(post, run);
  return run;
}

async function tryMtprotoFallback(
  post: string,
  kind: 'video' | 'thumb',
  rangeHeader: string | null,
  signal: AbortSignal
): Promise<{ response: NextResponse | null; error?: unknown }> {
  if (!getMtprotoStatus().connected) return { response: null };
  const [ch, msgIdStr] = post.split('/');
  const msgId = Number.parseInt(msgIdStr, 10);
  if (!ch || !Number.isFinite(msgId) || msgId <= 0) return { response: null };
  try {
    const mtRes = await streamMtprotoMessageMedia({
      channel: ch,
      msgId,
      kind,
      rangeHeader,
      signal,
    });
    if (Buffer.isBuffer(mtRes.body)) {
      return {
        response: new NextResponse(new Uint8Array(mtRes.body), {
          status: mtRes.status,
          headers: mtRes.headers,
        }),
      };
    }
    return {
      response: new NextResponse(mtRes.body, {
        status: mtRes.status,
        headers: mtRes.headers,
      }),
    };
  } catch (err) {
    return { response: null, error: err };
  }
}

async function fetchMediaStream(
  targetUrl: string,
  rangeHeader: string | null,
  clientSignal: AbortSignal
): Promise<Response> {
  const upstreamHeaders: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  };
  if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
    upstreamHeaders['Range'] = rangeHeader.trim();
  }

  const connectController = new AbortController();
  const connectTimer = setTimeout(() => {
    connectController.abort(new DOMException('Telegram public media timeout', 'TimeoutError'));
  }, 25000);
  const onClientAbort = () => connectController.abort();
  clientSignal.addEventListener('abort', onClientAbort, { once: true });

  try {
    let currentUrl = targetUrl;
    for (let hop = 0; hop < 3; hop += 1) {
      if (!isTelegramCdnUrl(currentUrl)) {
        throw new Error('Blocked non-Telegram CDN target.');
      }
      const res = await fetch(currentUrl, {
        headers: upstreamHeaders,
        redirect: 'manual',
        signal: connectController.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) return res;
        const resolved = new URL(location, currentUrl).toString();
        if (!isTelegramCdnUrl(resolved)) {
          throw new Error('Blocked redirect outside Telegram CDN allowlist.');
        }
        currentUrl = resolved;
        continue;
      }
      return res;
    }
    throw new Error('Too many upstream redirects.');
  } finally {
    clearTimeout(connectTimer);
    clientSignal.removeEventListener('abort', onClientAbort);
  }
}

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  const post = req.nextUrl.searchParams.get('post')?.trim() || '';
  const kind = req.nextUrl.searchParams.get('kind') === 'thumb' ? 'thumb' : 'video';
  const rawUrl = req.nextUrl.searchParams.get('url')?.trim() || '';

  try {
    const hasValidPost = /^[A-Za-z0-9_]{4,32}\/\d{1,12}$/.test(post);
    const hasValidUrl =
      Boolean(rawUrl) && isValidSafeMediaUrl(rawUrl) && isTelegramCdnUrl(rawUrl);

    if (!hasValidPost && !hasValidUrl) {
      return NextResponse.json(
        { error: 'Invalid media parameters.' },
        { status: 400 }
      );
    }

    const cache = getMediaCache();
    const cached = hasValidPost ? cache.get(post) : undefined;
    const cacheValid = cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS;

    let targetUrl =
      (cacheValid ? (kind === 'thumb' ? cached.thumbUrl : cached.videoUrl) : undefined) ||
      (hasValidUrl ? rawUrl : undefined);

    let tooBigBlocked = Boolean(cacheValid && cached?.tooBig && !targetUrl);
    let mtprotoError: unknown = null;

    if (!targetUrl && hasValidPost) {
      const fresh = await resolveFreshPostMedia(post);
      targetUrl = kind === 'thumb' ? fresh.thumbUrl : fresh.videoUrl;
      if (!targetUrl) {
        const mtAttempt = await tryMtprotoFallback(
          post,
          kind,
          req.headers.get('range'),
          req.signal
        );
        if (mtAttempt.response) return mtAttempt.response;
        if (mtAttempt.error) mtprotoError = mtAttempt.error;

        if (fresh.tooBig && kind === 'video') {
          tooBigBlocked = true;
        }
      }
    }

    if (!targetUrl) {
      if (mtprotoError) {
        throw mtprotoError;
      }
      if (tooBigBlocked && kind === 'video') {
        return NextResponse.json(
          {
            code: 'TELEGRAM_PREVIEW_TOO_BIG',
            error:
              'This video exceeds Telegram’s 20 MB public web preview limit. Connect 2GB+ MTProto Sync in Admin (/admin) to stream large files directly, or watch it in Telegram.',
          },
          { status: 422 }
        );
      }
      return NextResponse.json(
        {
          code: 'TELEGRAM_POST_NOT_FOUND',
          error:
            'This video post is unavailable in Telegram web preview. Re-sync the channel in Admin or connect 2GB+ MTProto Sync.',
        },
        { status: 404 }
      );
    }

    const rangeHeader = req.headers.get('range');
    let mediaRes: Response | null = null;
    let streamFetchError: unknown = null;
    try {
      mediaRes = await fetchMediaStream(targetUrl, rangeHeader, req.signal);
    } catch (err) {
      streamFetchError = err;
    }

    // If cached/initial CDN token expired, failed, or was rejected (403/404/410), refresh from t.me and retry once
    if ((!mediaRes || (!mediaRes.ok && mediaRes.status !== 206)) && hasValidPost) {
      const fresh = await resolveFreshPostMedia(post).catch(() => ({ fetchedAt: Date.now() } as CachedPostMedia));
      const refreshedUrl = kind === 'thumb' ? fresh.thumbUrl : fresh.videoUrl;
      if (refreshedUrl && (refreshedUrl !== targetUrl || streamFetchError)) {
        targetUrl = refreshedUrl;
        streamFetchError = null;
        try {
          mediaRes = await fetchMediaStream(targetUrl, rangeHeader, req.signal);
        } catch (err) {
          streamFetchError = err;
          mediaRes = null;
        }
      }
      if (!mediaRes || (!mediaRes.ok && mediaRes.status !== 206)) {
        const mtAttempt = await tryMtprotoFallback(post, kind, rangeHeader, req.signal);
        if (mtAttempt.response) return mtAttempt.response;
        if (mtAttempt.error) {
          throw mtAttempt.error;
        }

        if (fresh.tooBig && kind === 'video') {
          return NextResponse.json(
            {
              code: 'TELEGRAM_PREVIEW_TOO_BIG',
              error:
                'This video exceeds Telegram’s 20 MB public web preview limit. Connect 2GB+ MTProto Sync in Admin (/admin) to stream large files directly, or watch it in Telegram.',
            },
            { status: 422 }
          );
        }
      }
    }

    if (streamFetchError) {
      throw streamFetchError;
    }

    if (!mediaRes || (!mediaRes.ok && mediaRes.status !== 206)) {
      return NextResponse.json(
        { error: 'Unable to load upstream media stream.' },
        { status: 502 }
      );
    }

    const responseHeaders = new Headers();
    responseHeaders.set(
      'Content-Type',
      inferContentType(mediaRes.headers.get('content-type'), targetUrl, kind)
    );

    const contentLength = mediaRes.headers.get('content-length');
    if (contentLength) responseHeaders.set('Content-Length', contentLength);

    const contentRange = mediaRes.headers.get('content-range');
    if (contentRange) responseHeaders.set('Content-Range', contentRange);

    const acceptRanges = mediaRes.headers.get('accept-ranges') || 'bytes';
    responseHeaders.set('Accept-Ranges', acceptRanges);
    responseHeaders.set('Cache-Control', 'private, max-age=1800');

    if (kind === 'video' && (!rangeHeader || rangeHeader === 'bytes=0-' || mediaRes.status === 200)) {
      void recordActivityLog({
        category: 'stream',
        status: 'ok',
        action: 'Public Media Stream',
        detail: post ? `Streaming ${post}` : 'Streaming Telegram CDN clip',
        channel: post ? `@${post.split('/')[0]}` : undefined,
        httpStatus: mediaRes.status,
        durationMs: Date.now() - startedAt,
      });
    }

    return new NextResponse(mediaRes.body, {
      status: mediaRes.status,
      headers: responseHeaders,
    });
  } catch (error) {
    const timedOut = isTimeoutOrNetworkError(error);
    if (kind === 'video') {
      void recordActivityLog({
        category: 'stream',
        status: 'error',
        action: timedOut ? 'Public Stream Timeout' : 'Public Stream Error',
        detail: error instanceof Error ? error.message : String(error),
        channel: post ? `@${post.split('/')[0]}` : undefined,
        httpStatus: timedOut ? 504 : 502,
        durationMs: Date.now() - startedAt,
      });
    }
    if (timedOut) {
      console.warn(
        'Telegram public media proxy timeout:',
        error instanceof Error ? error.message : String(error)
      );
    } else {
      console.error('Telegram public media proxy error:', error);
    }
    return NextResponse.json(
      {
        error: timedOut
          ? 'Timed out loading video stream.'
          : 'Unable to load video stream right now.',
      },
      { status: timedOut ? 504 : 502 }
    );
  }
}
