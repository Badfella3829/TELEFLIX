import { NextRequest, NextResponse } from 'next/server';
import { recordActivityLog } from '@/lib/activity-log';
import { isTimeoutOrNetworkError } from '@/lib/channel-store';
import { getMtprotoStatus, streamMtprotoMessageMedia } from '@/lib/mtproto-client';
import {
  CachedPostMedia,
  buildPublicMediaResponse,
  fetchPublicMediaStream,
  getPublicMediaCache,
  resolveFreshPostMedia,
} from '@/lib/public-media-proxy';
import { isTelegramCdnUrl, isValidSafeMediaUrl } from '@/lib/telegram-parser';

const CACHE_TTL_MS = 15 * 60 * 1000;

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

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  const post = req.nextUrl.searchParams.get('post')?.trim() || '';
  const kind = req.nextUrl.searchParams.get('kind') === 'thumb' ? 'thumb' : 'video';
  const rawUrl = req.nextUrl.searchParams.get('url')?.trim() || '';
  const isWarmOnly = req.nextUrl.searchParams.get('warm') === '1';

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

    const cache = getPublicMediaCache();
    const cached = hasValidPost ? cache.get(post) : undefined;
    const cacheValid = cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS;

    if (isWarmOnly && hasValidPost) {
      if (!cacheValid) {
        void resolveFreshPostMedia(post).catch(() => {});
      }
      return NextResponse.json({ ok: true, warming: !cacheValid }, { status: 202 });
    }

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
      mediaRes = await fetchPublicMediaStream(targetUrl, rangeHeader, req.signal);
    } catch (err) {
      streamFetchError = err;
    }

    if ((!mediaRes || (!mediaRes.ok && mediaRes.status !== 206)) && hasValidPost) {
      const fresh = await resolveFreshPostMedia(post).catch(
        () => ({ fetchedAt: Date.now() }) as CachedPostMedia
      );
      const refreshedUrl = kind === 'thumb' ? fresh.thumbUrl : fresh.videoUrl;
      if (refreshedUrl && (refreshedUrl !== targetUrl || streamFetchError)) {
        targetUrl = refreshedUrl;
        streamFetchError = null;
        try {
          mediaRes = await fetchPublicMediaStream(targetUrl, rangeHeader, req.signal);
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

    return buildPublicMediaResponse(mediaRes, targetUrl, kind);
  } catch (error) {
    if (req.signal.aborted) {
      return new NextResponse(null, { status: 499 });
    }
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
