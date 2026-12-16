import React from 'react';
import { triggerAutoSyncIfDue } from '@/lib/auto-sync';
import { getAdminPanelSettings, readCatalogStore } from '@/lib/channel-store';
import { getMtprotoStatus, warmMtprotoVideosInBackground } from '@/lib/mtproto-client';
import { sanitizeVideosForPublic } from '@/lib/telegram-parser';
import TeleFlixApp from '@/components/TeleFlixApp';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [store, settings] = await Promise.all([
    readCatalogStore(),
    getAdminPanelSettings(),
  ]);
  const mtprotoStatus = getMtprotoStatus();

  if (settings.autoSyncInterval !== 'manual') {
    triggerAutoSyncIfDue();
  }

  if (mtprotoStatus.connected && settings.autoWarmStreams) {
    void warmMtprotoVideosInBackground(store.videos);
  }

  const publicVideos = settings.publicCatalogEnabled
    ? sanitizeVideosForPublic(store.videos)
    : [];

  return <TeleFlixApp initialVideos={publicVideos} />;
}
