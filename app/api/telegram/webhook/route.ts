import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  TelegramBotMessageLike,
  getActiveWebhookSecret,
  readCatalogStore,
  telegramMessageToVideoItem,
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
  try {
    const expectedSecret = getActiveWebhookSecret();
    if (expectedSecret) {
      const incomingSecret = req.headers.get('x-telegram-bot-api-secret-token') || '';
      if (!timingSafeEquals(incomingSecret, expectedSecret)) {
        return NextResponse.json({ error: 'Unauthorized webhook secret' }, { status: 401 });
      }
    }

    const update = (await req.json()) as TelegramWebhookUpdate;
    const msg = update.edited_channel_post || update.channel_post;

    if (!msg) {
      return NextResponse.json({ ok: true, ignored: true, reason: 'No channel_post payload' });
    }

    const store = await readCatalogStore();
    const mapped = telegramMessageToVideoItem(msg, store.channel.channelTitle);

    if (!mapped) {
      return NextResponse.json({ ok: true, ignored: true, reason: 'Post does not contain video media' });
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
    return NextResponse.json({ ok: true, added: mapped.id, title: mapped.title });
  } catch (error) {
    console.error('Telegram webhook error:', error);
    return NextResponse.json({ error: 'Invalid webhook payload' }, { status: 400 });
  }
}
