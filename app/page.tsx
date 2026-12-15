import React from 'react';
import { readCatalogStore } from '@/lib/channel-store';
import { getMtprotoStatus, warmMtprotoVideosInBackground } from '@/lib/mtproto-client';
import { sanitizeVideosForPublic } from '@/lib/telegram-parser';
import TeleFlixApp from '@/components/TeleFlixApp';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const store = await readCatalogStore();
  const mtprotoStatus = getMtprotoStatus();

  if (mtprotoStatus.connected) {
    void warmMtprotoVideosInBackground(store.videos);
  }

  const publicVideos = sanitizeVideosForPublic(store.videos);

  return <TeleFlixApp initialVideos={publicVideos} />;
}
