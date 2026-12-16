import { revalidatePath } from 'next/cache';
import {
  AutoSyncInterval,
  getAdminPanelSettings,
  readCatalogStore,
  syncChannelFromTelegram,
} from './channel-store';

export const AUTO_SYNC_INTERVAL_MS: Record<Exclude<AutoSyncInterval, 'manual'>, number> = {
  '1m': 60 * 1000,
  '5m': 5 * 60 * 1000,
  '15m': 15 * 60 * 1000,
  '1h': 60 * 60 * 1000,
  '6h': 6 * 60 * 60 * 1000,
};

export interface AutoSyncRuntimeStatus {
  enabled: boolean;
  interval: AutoSyncInterval;
  running: boolean;
  channelHandle: string | null;
  syncMode: 'demo' | 'public' | 'bot' | 'mtproto';
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  nextRunAt: string | null;
  lastStatus: 'idle' | 'ok' | 'error' | 'skipped';
  lastMessage: string | null;
}

interface AutoSyncGlobalState {
  timerStarted: boolean;
  inFlight: Promise<AutoSyncRuntimeStatus> | null;
  lastAttemptAtMs: number;
  lastSuccessAt: string | null;
  lastStatus: 'idle' | 'ok' | 'error' | 'skipped';
  lastMessage: string | null;
}

const globalAutoSync = globalThis as typeof globalThis & {
  __teleflixAutoSyncState?: AutoSyncGlobalState;
};

function getAutoSyncRuntime(): AutoSyncGlobalState {
  if (!globalAutoSync.__teleflixAutoSyncState) {
    globalAutoSync.__teleflixAutoSyncState = {
      timerStarted: false,
      inFlight: null,
      lastAttemptAtMs: 0,
      lastSuccessAt: null,
      lastStatus: 'idle',
      lastMessage: null,
    };
  }
  return globalAutoSync.__teleflixAutoSyncState;
}

export async function getAutoSyncStatusSnapshot(): Promise<AutoSyncRuntimeStatus> {
  const runtime = getAutoSyncRuntime();
  const [settings, store] = await Promise.all([
    getAdminPanelSettings(),
    readCatalogStore({ skipAutoSync: true }),
  ]);

  const interval = settings.autoSyncInterval;
  const enabled = interval !== 'manual';
  const isRealChannel =
    store.channel.syncMode !== 'demo' && Boolean(store.channel.channelHandle);

  let nextRunAt: string | null = null;
  if (enabled && isRealChannel) {
    const intervalMs = AUTO_SYNC_INTERVAL_MS[interval];
    const lastSyncedMs = Date.parse(store.channel.lastSyncedAt || '') || 0;
    const lastRefMs = Math.max(lastSyncedMs, runtime.lastAttemptAtMs);
    nextRunAt = new Date(
      (lastRefMs > 0 ? lastRefMs : Date.now()) + intervalMs
    ).toISOString();
  }

  return {
    enabled,
    interval,
    running: Boolean(runtime.inFlight),
    channelHandle: store.channel.channelHandle || null,
    syncMode: store.channel.syncMode,
    lastRunAt:
      runtime.lastAttemptAtMs > 0
        ? new Date(runtime.lastAttemptAtMs).toISOString()
        : null,
    lastSuccessAt:
      runtime.lastSuccessAt ||
      (isRealChannel && store.channel.lastSyncedAt
        ? store.channel.lastSyncedAt
        : null),
    nextRunAt,
    lastStatus: runtime.lastStatus,
    lastMessage: runtime.lastMessage,
  };
}

export async function runAutoSyncCheck(options?: {
  force?: boolean;
  revalidate?: boolean;
}): Promise<AutoSyncRuntimeStatus> {
  const runtime = getAutoSyncRuntime();
  ensureAutoSyncScheduler();

  if (runtime.inFlight) {
    if (!options?.force) {
      return runtime.inFlight;
    }
    await runtime.inFlight.catch(() => {});
  }

  const task = (async (): Promise<AutoSyncRuntimeStatus> => {
    const [settings, store] = await Promise.all([
      getAdminPanelSettings(),
      readCatalogStore({ skipAutoSync: true }),
    ]);

    const interval = settings.autoSyncInterval;
    if (interval === 'manual' && !options?.force) {
      return getAutoSyncStatusSnapshot();
    }

    if (store.channel.syncMode === 'demo' || !store.channel.channelHandle) {
      runtime.lastStatus = 'skipped';
      runtime.lastMessage =
        'Connect a real Telegram channel to run Auto Sync.';
      return getAutoSyncStatusSnapshot();
    }

    const lastSyncedMs = Date.parse(store.channel.lastSyncedAt || '') || 0;
    const lastRefMs = Math.max(lastSyncedMs, runtime.lastAttemptAtMs);
    const now = Date.now();

    if (!options?.force && interval !== 'manual') {
      const intervalMs = AUTO_SYNC_INTERVAL_MS[interval];
      if (lastRefMs > 0 && now - lastRefMs < intervalMs) {
        return getAutoSyncStatusSnapshot();
      }
    }

    runtime.lastAttemptAtMs = now;
    const result = await syncChannelFromTelegram({
      channelInput: store.channel.channelHandle,
      syncMode: store.channel.syncMode,
      source: 'auto',
      timeoutMs: 15000,
      retries: 0,
    });

    if (result.ok) {
      runtime.lastSuccessAt = new Date().toISOString();
      runtime.lastStatus = 'ok';
      runtime.lastMessage = result.syncNote;
      if (options?.revalidate) {
        try {
          revalidatePath('/');
        } catch {
          // Ignore outside Next.js request context
        }
      }
    } else {
      runtime.lastStatus = 'error';
      runtime.lastMessage = result.error;
    }

    return getAutoSyncStatusSnapshot();
  })();

  runtime.inFlight = task;
  try {
    return await task;
  } finally {
    if (runtime.inFlight === task) {
      runtime.inFlight = null;
    }
  }
}

export function ensureAutoSyncScheduler(): void {
  const runtime = getAutoSyncRuntime();
  if (runtime.timerStarted) return;
  runtime.timerStarted = true;

  const timer = setInterval(() => {
    void runAutoSyncCheck({ force: false, revalidate: false });
  }, 30_000);
  if (typeof timer === 'object' && typeof timer.unref === 'function') {
    timer.unref();
  }
}

export function triggerAutoSyncIfDue(options?: { revalidate?: boolean }): void {
  ensureAutoSyncScheduler();
  void runAutoSyncCheck({
    force: false,
    revalidate: options?.revalidate,
  });
}
