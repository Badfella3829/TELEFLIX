import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { recordActivityLog } from '@/lib/activity-log';
import { requireAdminRequest } from '@/lib/admin-auth';
import { getAutoSyncStatusSnapshot, triggerAutoSyncIfDue } from '@/lib/auto-sync';
import {
  getActiveWebhookSecret,
  getAdminPanelSettings,
  getSeedCatalog,
  hasActiveBotToken,
  readCatalogStore,
  toPublicCatalogResponse,
  writeCatalogStore,
} from '@/lib/channel-store';

import { getMtprotoStatus, warmMtprotoVideosInBackground } from '@/lib/mtproto-client';
import { verifySameOriginRequest } from '@/lib/security';
import {
  formatDuration,
  isValidSafeMediaUrl,
  parseTelegramCaption,
} from '@/lib/telegram-parser';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const mode = req.nextUrl.searchParams.get('mode');
    const isAdminRequest = req.nextUrl.searchParams.get('admin') === '1';

    if (mode === 'demo' || isAdminRequest) {
      const auth = await requireAdminRequest(req);
      if (!auth.ok) {
        return NextResponse.json({ error: auth.error }, { status: auth.status });
      }
    }

    if (mode === 'demo') {
      const seed = getSeedCatalog();
      await writeCatalogStore(seed);
      try {
        revalidatePath('/');
      } catch {
        // Ignore if outside request revalidation context
      }
      void recordActivityLog({
        category: 'catalog',
        status: 'ok',
        action: 'Restored Sample Catalog',
        detail: `Reset storefront catalog to ${seed.videos.length} sample titles.`,
        channel: seed.channel.channelHandle,
        httpStatus: 200,
      });
      return NextResponse.json({
        ...seed,
        hasBotToken: hasActiveBotToken(),
        mtproto: getMtprotoStatus(),
      });
    }

    const [store, settings] = await Promise.all([
      readCatalogStore(),
      getAdminPanelSettings(),
    ]);
    if (settings.autoSyncInterval !== 'manual') {
      triggerAutoSyncIfDue({ revalidate: true });
    }
    const mtproto = getMtprotoStatus();
    if (mtproto.connected && settings.autoWarmStreams) {
      void warmMtprotoVideosInBackground(store.videos);
    }

    if (isAdminRequest) {
      const autoSync = await getAutoSyncStatusSnapshot();
      return NextResponse.json(
        {
          ...store,
          hasBotToken: hasActiveBotToken(),
          hasWebhookSecret: Boolean(getActiveWebhookSecret()),
          mtproto,
          settings,
          autoSync,
          envFlags: {
            apiId: Boolean(process.env.TELEGRAM_API_ID?.trim()),
            apiHash: Boolean(process.env.TELEGRAM_API_HASH?.trim()),
            botToken: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
            sessionString: Boolean(process.env.TELEGRAM_SESSION?.trim()),
            webhookSecret: Boolean(process.env.TELEGRAM_WEBHOOK_SECRET?.trim()),
            customBotApiUrl: Boolean(process.env.TELEGRAM_BOT_API_URL?.trim()),
          },
        },
        { headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    if (!settings.publicCatalogEnabled) {
      return NextResponse.json(
        { videos: [] },
        { headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    return NextResponse.json(toPublicCatalogResponse(store), {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (error) {
    console.error('Failed to read catalog:', error);
    return NextResponse.json(
      { error: 'Unable to load catalog right now.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    if (!verifySameOriginRequest(req)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const body = (await req.json()) as {
      caption?: string;
      fileName?: string;
      videoUrl?: string;
      thumbnailUrl?: string;
      durationSeconds?: number;
    };

    const rawCaption = (body.caption || '').slice(0, 4000).trim();
    const fileName = (body.fileName || '').slice(0, 255).trim();
    if (!rawCaption && !fileName) {
      return NextResponse.json(
        { error: 'Provide a Telegram post caption or video filename.' },
        { status: 400 }
      );
    }

    const candidateVideoUrl = (body.videoUrl || '/videos/neon-monsoon.mp4').trim();
    const candidateThumbUrl = (body.thumbnailUrl || '/posters/neon-monsoon.jpg').trim();

    if (!isValidSafeMediaUrl(candidateVideoUrl) || !isValidSafeMediaUrl(candidateThumbUrl)) {
      return NextResponse.json(
        { error: 'Invalid or unsafe media URL.' },
        { status: 400 }
      );
    }

    const store = await readCatalogStore();
    const parsed = parseTelegramCaption(rawCaption, fileName, 'Channel Uploads');
    const durationSeconds =
      typeof body.durationSeconds === 'number' &&
      Number.isFinite(body.durationSeconds) &&
      body.durationSeconds > 0
        ? Math.min(86400, Math.floor(body.durationSeconds))
        : 12;

    const newItem = {
      id: `manual-${Date.now()}`,
      telegramMessageId: Math.floor(1000 + Math.random() * 9000),
      title: parsed.title,
      synopsis: parsed.synopsis,
      rawCaption: rawCaption || fileName,
      category: parsed.category,
      tags: parsed.tags,
      season: parsed.season,
      episode: parsed.episode,
      year: parsed.year || new Date().getFullYear(),
      quality: parsed.quality || '1080P',
      durationSeconds,
      durationLabel: formatDuration(durationSeconds),
      thumbnailUrl: candidateThumbUrl,
      videoUrl: candidateVideoUrl,
      sourceType: store.channel.syncMode === 'bot' ? ('telegram-bot' as const) : ('demo' as const),
      publishedAt: new Date().toISOString(),
      channelName: store.channel.channelTitle,
    };

    const updated = {
      channel: {
        ...store.channel,
        lastSyncedAt: new Date().toISOString(),
      },
      videos: [newItem, ...store.videos],
    };

    await writeCatalogStore(updated);
    try {
      revalidatePath('/');
    } catch {
      // Ignore if outside request revalidation context
    }
    void recordActivityLog({
      category: 'catalog',
      status: 'ok',
      action: 'Added Catalog Title',
      detail: `Imported "${newItem.title}" (${newItem.category}).`,
      channel: store.channel.channelHandle,
      httpStatus: 200,
    });

    return NextResponse.json({
      ...updated,
      imported: newItem,
      hasBotToken: hasActiveBotToken(),
      mtproto: getMtprotoStatus(),
    });
  } catch (error) {
    console.error('Failed to add catalog post:', error);
    return NextResponse.json(
      { error: 'Unable to parse and save post.' },
      { status: 400 }
    );
  }
}
