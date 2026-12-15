import React from 'react';
import { hasActiveBotToken, readCatalogStore } from '@/lib/channel-store';
import { getMtprotoStatus } from '@/lib/mtproto-client';
import TeleFlixApp from '@/components/TeleFlixApp';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const store = await readCatalogStore();
  const hasBotToken = hasActiveBotToken();
  const mtprotoStatus = getMtprotoStatus();

  return (
    <TeleFlixApp
      initialChannel={store.channel}
      initialVideos={store.videos}
      initialHasBotToken={hasBotToken}
      initialMtproto={mtprotoStatus}
    />
  );
}
