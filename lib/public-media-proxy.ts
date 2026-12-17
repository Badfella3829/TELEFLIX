import { NextResponse } from 'next/server';
import { fetchTelegramWithRetry } from './channel-store';
import {
  decodeHtmlEntities,
  isTelegramCdnUrl,
  isValidSafeMediaUrl,
} from './telegram-parser';

export interface CachedPostMedia {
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

export function getPublicMediaCache(): Map<string, CachedPostMedia> {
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

export function inferPublicMediaContentType(
  upstreamType: string | null,
  url: string,
  kind: 'video' | 'thumb'
): string {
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
  const videoUrl =
    isValidSafeMediaUrl(rawVideo) && isTelegramCdnUrl(rawVideo) ? rawVideo : undefined;

  const thumbMatch = html.match(
    /tgme_widget_message_video_thumb[^>]*style=["'][^"']*background-image:\s*url\(["']?([^"')]+)["']?\)/i
  );
  const rawThumb = thumbMatch ? decodeHtmlEntities(thumbMatch[1]) : '';
  const thumbUrl =
    isValidSafeMediaUrl(rawThumb) && isTelegramCdnUrl(rawThumb) ? rawThumb : undefined;

  return { videoUrl, thumbUrl, hasVideoPlayer };
}

export async function resolveFreshPostMedia(post: string): Promise<CachedPostMedia> {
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
        getPublicMediaCache().set(post, entry);
        return entry;
      }
      if (extracted.hasVideoPlayer) {
        const entry: CachedPostMedia = {
          tooBig: true,
          fetchedAt: Date.now(),
        };
        getPublicMediaCache().set(post, entry);
        return entry;
      }
    }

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
          getPublicMediaCache().set(post, entry);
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

export async function fetchPublicMediaStream(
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

export function buildPublicMediaResponse(
  mediaRes: Response,
  targetUrl: string,
  kind: 'video' | 'thumb'
): NextResponse {
  const responseHeaders = new Headers();
  responseHeaders.set(
    'Content-Type',
    inferPublicMediaContentType(mediaRes.headers.get('content-type'), targetUrl, kind)
  );

  const contentLength = mediaRes.headers.get('content-length');
  if (contentLength) responseHeaders.set('Content-Length', contentLength);

  const contentRange = mediaRes.headers.get('content-range');
  if (contentRange) responseHeaders.set('Content-Range', contentRange);

  const acceptRanges = mediaRes.headers.get('accept-ranges') || 'bytes';
  responseHeaders.set('Accept-Ranges', acceptRanges);
  responseHeaders.set('Cache-Control', 'private, max-age=1800');

  return new NextResponse(mediaRes.body, {
    status: mediaRes.status,
    headers: responseHeaders,
  });
}

export async function tryServePublicPostFallback(params: {
  channelHandle: string;
  msgId: number;
  kind: 'video' | 'thumb';
  rangeHeader: string | null;
  signal: AbortSignal;
}): Promise<{ response: NextResponse | null; tooBig: boolean }> {
  const username = params.channelHandle.replace(/^@/, '').trim();
  const post = `${username}/${params.msgId}`;
  if (!/^[A-Za-z0-9_]{4,32}\/\d{1,12}$/.test(post)) {
    return { response: null, tooBig: false };
  }

  const cache = getPublicMediaCache();
  const cached = cache.get(post);
  const cacheValid = cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS;
  let targetUrl = cacheValid
    ? params.kind === 'thumb'
      ? cached.thumbUrl
      : cached.videoUrl
    : undefined;
  let tooBig = Boolean(cacheValid && cached?.tooBig && !targetUrl);

  if (!targetUrl) {
    const fresh = await resolveFreshPostMedia(post).catch(
      () => ({ fetchedAt: Date.now() }) as CachedPostMedia
    );
    targetUrl = params.kind === 'thumb' ? fresh.thumbUrl : fresh.videoUrl;
    if (fresh.tooBig && !targetUrl) {
      tooBig = true;
    }
  }

  if (!targetUrl) {
    return { response: null, tooBig };
  }

  try {
    const mediaRes = await fetchPublicMediaStream(targetUrl, params.rangeHeader, params.signal);
    if (mediaRes.ok || mediaRes.status === 206) {
      return {
        response: buildPublicMediaResponse(mediaRes, targetUrl, params.kind),
        tooBig: false,
      };
    }
  } catch {
    // Retry once after cache refresh below
  }

  const refreshed = await resolveFreshPostMedia(post).catch(
    () => ({ fetchedAt: Date.now() }) as CachedPostMedia
  );
  const freshUrl = params.kind === 'thumb' ? refreshed.thumbUrl : refreshed.videoUrl;
  if (freshUrl && freshUrl !== targetUrl) {
    try {
      const retryRes = await fetchPublicMediaStream(freshUrl, params.rangeHeader, params.signal);
      if (retryRes.ok || retryRes.status === 206) {
        return {
          response: buildPublicMediaResponse(retryRes, freshUrl, params.kind),
          tooBig: false,
        };
      }
    } catch {
      // ignore
    }
  }

  return {
    response: null,
    tooBig: Boolean(refreshed.tooBig),
  };
}
