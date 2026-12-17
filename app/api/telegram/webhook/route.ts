import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { recordActivityLog } from '@/lib/activity-log';
import {
  TelegramBotMessageLike,
  getActiveWebhookSecret,
  readCatalogStore,
  telegramMessageToVideoItem,
  withCatalogWriteLock,
  writeCatalogStore,
} from '@/lib/channel-store';

interface TelegramWebhookUpdate {
  update_id?: number;
  channel_post?: TelegramBotMessageLike;
  edited_channel_post?: TelegramBotMessageLike;
}

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const expectedSecret = getActiveWebhookSecret();
    if (expectedSecret) {
      const incomingSecret = req.headers.get('x-telegram-bot-api-secret-token') || '';
      if (!timingSafeEquals(incomingSecret, expectedSecret)) {
        void recordActivityLog({
          category: 'webhook',
          status: 'warn',
          action: 'Webhook Unauthorized',
          detail: 'Rejected webhook POST with invalid secret header.',
          httpStatus: 401,
          durationMs: Date.now() - startedAt,
        });
        return NextResponse.json({ error: 'Unauthorized webhook secret' }, { status: 401 });
      }
    }

    const update = (await req.json()) as TelegramWebhookUpdate;
    const msg = update.edited_channel_post || update.channel_post;

    if (!msg) {
      return NextResponse.json({ ok: true, ignored: true, reason: 'No channel_post payload' });
    }

    const outcome = await withCatalogWriteLock(async () => {
      const store = await readCatalogStore({ skipAutoSync: true });
      const mapped = telegramMessageToVideoItem(msg, store.channel.channelTitle);

      if (!mapped) {
        return { ignored: true as const };
      }

      const filtered = store.videos.filter((v) => v.id !== mapped.id);
      const nextChannelTitle = msg.chat?.title || store.channel.channelTitle;
      const nextChannelHandle = msg.chat?.username
        ? `@${msg.chat.username}`
        : store.channel.channelHandle;

      const updatedStore = {
        channel: {
          ...store.channel,
          channelTitle: nextChannelTitle,
          channelHandle: nextChannelHandle,
          syncMode: 'bot' as const,
          lastSyncedAt: new Date().toISOString(),
        },
        videos: [mapped, ...filtered],
      };

      await writeCatalogStore(updatedStore);
      return { ignored: false as const, mapped, nextChannelHandle };
    });

    if (outcome.ignored) {
      return NextResponse.json({ ok: true, ignored: true, reason: 'Post does not contain video media' });
    }

    const { mapped, nextChannelHandle } = outcome;
    try {
      revalidatePath('/');
    } catch {
      // Ignore
    }
    void recordActivityLog({
      category: 'webhook',
      status: 'ok',
      action: update.edited_channel_post ? 'Webhook Post Updated' : 'Webhook Video Added',
      detail: `Ingested "${mapped.title}" (post #${msg.message_id}).`,
      channel: nextChannelHandle,
      httpStatus: 200,
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json({ ok: true, added: mapped.id, title: mapped.title });
  } catch (error) {
    console.error('Telegram webhook error:', error);
    void recordActivityLog({
      category: 'webhook',
      status: 'error',
      action: 'Webhook Payload Error',
      detail: 'Received malformed webhook update.',
      httpStatus: 400,
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json({ error: 'Invalid webhook payload' }, { status: 400 });
  }
}
