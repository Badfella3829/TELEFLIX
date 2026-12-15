import dns from 'node:dns';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  getMtprotoStatus,
  syncChannelViaMtproto,
  warmMtprotoVideosInBackground,
} from './mtproto-client';
import {
  ChannelConfig,
  PublicVideoItem,
  VideoItem,
  formatDuration,
  formatFileSize,
  normalizeChannelInput,
  parsePublicChannelHtml,
  parseTelegramCaption,
  sanitizeVideosForPublic,
} from './telegram-parser';

export function toPublicCatalogResponse(store: CatalogStoreState): {
  videos: PublicVideoItem[];
} {
  return {
    videos: sanitizeVideosForPublic(store.videos),
  };
}

try {
  // Prefer IPv4 first so containers without working IPv6 routes don't hang on dual-stack Telegram hosts
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // Ignore if unsupported in current runtime
}

export function isTimeoutOrNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'TimeoutError' ||
    error.name === 'AbortError' ||
    error.message.toLowerCase().includes('timeout') ||
    error.message.toLowerCase().includes('fetch failed')
  );
}

export async function fetchTelegramWithRetry(
  url: string,
  init: RequestInit = {},
  options: { timeoutMs?: number; retries?: number } = {}
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 20000;
  const retries = options.retries ?? 1;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      lastError = error;
      if (attempt < retries && isTimeoutOrNetworkError(error)) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }
      throw error;
    }
  }

  throw lastError;
}

export interface CatalogStoreState {
  channel: ChannelConfig;
  videos: VideoItem[];
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const CATALOG_FILE = path.resolve(DATA_DIR, 'teleflix-catalog.json');

// Verify path confinement
if (!CATALOG_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid catalog storage path');
}

// Keep runtime-entered bot tokens strictly in server memory (never written to disk, never sent to client)
const globalRuntime = globalThis as typeof globalThis & {
  __teleflixBotToken?: string;
  __teleflixWebhookSecret?: string;
};

export function setRuntimeBotToken(token?: string): void {
  if (token && token.trim()) {
    globalRuntime.__teleflixBotToken = token.trim();
  }
}

export function getActiveBotToken(): string | undefined {
  const envToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (envToken) return envToken;
  return globalRuntime.__teleflixBotToken?.trim() || undefined;
}

export function hasActiveBotToken(): boolean {
  return Boolean(getActiveBotToken());
}

export function getTelegramBotApiBase(): string {
  const custom = process.env.TELEGRAM_BOT_API_URL?.trim();
  if (custom && custom.startsWith('https://')) {
    return custom.replace(/\/+$/, '');
  }
  return 'https://api.telegram.org';
}

export function setRuntimeWebhookSecret(secret?: string): void {
  if (secret && secret.trim()) {
    globalRuntime.__teleflixWebhookSecret = secret.trim();
  }
}

export function getActiveWebhookSecret(): string | undefined {
  return process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || globalRuntime.__teleflixWebhookSecret?.trim() || undefined;
}

export function getSeedCatalog(): CatalogStoreState {
  const channelTitle = 'Cinema Vault Official';
  return {
    channel: {
      channelHandle: '@cinema_vault_demo',
      channelTitle,
      channelDescription:
        'Curated widescreen originals, documentaries, and short films auto-synced from your Telegram channel uploads.',
      subscriberLabel: '42.8K members',
      syncMode: 'demo',
      lastSyncedAt: new Date().toISOString(),
    },
    videos: [
      {
        id: 'demo-neon-monsoon',
        telegramMessageId: 108,
        title: 'Neon Monsoon',
        synopsis:
          'When an encrypted archive surfaces above a rain-drenched skyline, an independent courier races city gridlocks to deliver the final master tape before dawn.',
        rawCaption:
          'Neon Monsoon S01E01 (2026) 1080p\nWhen an encrypted archive surfaces above a rain-drenched skyline, an independent courier races city gridlocks to deliver the final master tape before dawn.\n#Movies #Thriller #SciFi',
        category: 'Movies & Cinema',
        tags: ['Thriller', 'SciFi', '1080p'],
        season: 1,
        episode: 1,
        year: 2026,
        quality: '1080P',
        durationSeconds: 12,
        durationLabel: '0:12',
        fileSizeBytes: 4_500_000,
        fileSizeLabel: '4.3 MB',
        thumbnailUrl: '/posters/neon-monsoon.jpg',
        videoUrl: '/videos/neon-monsoon.mp4',
        sourceType: 'demo',
        publishedAt: '2026-12-14T20:15:00Z',
        channelName: channelTitle,
      },
      {
        id: 'demo-alpine-expedition',
        telegramMessageId: 107,
        title: 'Above the Ridge: Winter Ascent',
        synopsis:
          'Two high-altitude cinematographers traverse an untouched Himalayan ice ridge at twilight, documenting sub-zero weather shifts and razor-edge camp builds.',
        rawCaption:
          'Above the Ridge: Winter Ascent Ep 01 (2026) 4K\nTwo high-altitude cinematographers traverse an untouched Himalayan ice ridge at twilight.\n#Documentary #Expedition',
        category: 'Documentaries',
        tags: ['Documentary', 'Expedition', '4K'],
        season: 1,
        episode: 1,
        year: 2026,
        quality: '4K',
        durationSeconds: 12,
        durationLabel: '0:12',
        fileSizeBytes: 7_300_000,
        fileSizeLabel: '7.0 MB',
        thumbnailUrl: '/posters/alpine-expedition.jpg',
        videoUrl: '/videos/alpine-expedition.mp4',
        sourceType: 'demo',
        publishedAt: '2026-12-13T17:40:00Z',
        channelName: channelTitle,
      },
      {
        id: 'demo-aurora-station',
        telegramMessageId: 106,
        title: 'Aurora Station: Orbit Zero',
        synopsis:
          'Inside the inaugural 90-day crew rotation aboard a solar-powered orbital lab as engineers calibrate deep-space optical relays above the terminator line.',
        rawCaption:
          'Aurora Station: Orbit Zero S01E02 (2026) 1080p\nInside the inaugural 90-day crew rotation aboard a solar-powered orbital lab.\n#Series #SciFi #Space',
        category: 'Series & Episodes',
        tags: ['Series', 'SciFi', 'Space'],
        season: 1,
        episode: 2,
        year: 2026,
        quality: '1080P',
        durationSeconds: 12,
        durationLabel: '0:12',
        fileSizeBytes: 5_900_000,
        fileSizeLabel: '5.7 MB',
        thumbnailUrl: '/posters/aurora-station.jpg',
        videoUrl: '/videos/aurora-station.mp4',
        sourceType: 'demo',
        publishedAt: '2026-12-12T15:10:00Z',
        channelName: channelTitle,
      },
      {
        id: 'demo-analog-signal',
        telegramMessageId: 105,
        title: 'Analog Signal Sessions',
        synopsis:
          'A late-night studio breakdown tracing how vintage patchable modular synthesizers and quarter-inch tape machines shape modern film scores.',
        rawCaption:
          'Analog Signal Sessions Ep 04\nA late-night studio breakdown tracing how vintage patchable modular synthesizers shape modern film scores.\n#Music #Studio #Tutorial',
        category: 'Music & Studio',
        tags: ['Music', 'Studio', 'Analog'],
        season: 1,
        episode: 4,
        year: 2026,
        quality: '1080P',
        durationSeconds: 12,
        durationLabel: '0:12',
        fileSizeBytes: 5_900_000,
        fileSizeLabel: '5.7 MB',
        thumbnailUrl: '/posters/analog-signal.jpg',
        videoUrl: '/videos/analog-signal.mp4',
        sourceType: 'demo',
        publishedAt: '2026-12-11T12:00:00Z',
        channelName: channelTitle,
      },
      {
        id: 'demo-midnight-broth',
        telegramMessageId: 104,
        title: 'Midnight Broth: Kyoto Counter',
        synopsis:
          'After midnight in an eight-seat Kyoto alleyway, a third-generation chef simmers bone stock for eighteen hours before the first lantern turns on.',
        rawCaption:
          'Midnight Broth: Kyoto Counter (2025)\nAfter midnight in an eight-seat Kyoto alleyway, a third-generation chef simmers bone stock for eighteen hours.\n#Documentary #Culinary',
        category: 'Documentaries',
        tags: ['Documentary', 'Culinary'],
        year: 2025,
        quality: '4K',
        durationSeconds: 12,
        durationLabel: '0:12',
        fileSizeBytes: 4_600_000,
        fileSizeLabel: '4.4 MB',
        thumbnailUrl: '/posters/midnight-broth.jpg',
        videoUrl: '/videos/midnight-broth.mp4',
        sourceType: 'demo',
        publishedAt: '2026-12-10T09:30:00Z',
        channelName: channelTitle,
      },
      {
        id: 'demo-red-dune-rally',
        telegramMessageId: 103,
        title: 'Red Dune Telemetry',
        synopsis:
          'Stage-by-stage onboard telemetry and dust-storm chase footage from the 600km red canyon endurance rally at golden hour.',
        rawCaption:
          'Red Dune Telemetry S02E01 (2026) 1080p\nStage-by-stage onboard telemetry and dust-storm chase footage from the 600km red canyon endurance rally.\n#Movies #Action #Motorsport',
        category: 'Movies & Cinema',
        tags: ['Action', 'Motorsport', '1080p'],
        season: 2,
        episode: 1,
        year: 2026,
        quality: '1080P',
        durationSeconds: 12,
        durationLabel: '0:12',
        fileSizeBytes: 5_000_000,
        fileSizeLabel: '4.8 MB',
        thumbnailUrl: '/posters/red-dune-rally.jpg',
        videoUrl: '/videos/red-dune-rally.mp4',
        sourceType: 'demo',
        publishedAt: '2026-12-09T19:00:00Z',
        channelName: channelTitle,
      },
    ],
  };
}

export async function readCatalogStore(options?: { skipAutoSync?: boolean }): Promise<CatalogStoreState> {
  let current: CatalogStoreState | null = null;
  try {
    const raw = await fs.readFile(CATALOG_FILE, 'utf8');
    const parsed = JSON.parse(raw) as CatalogStoreState;
    if (parsed && parsed.channel && Array.isArray(parsed.videos)) {
      current = parsed;
    }
  } catch {
    // Initialize with curated demo catalog on first read
  }

  if (!current) {
    current = getSeedCatalog();
    await writeCatalogStore(current);
  }

  const envChannelId = process.env.TELEGRAM_CHANNEL_ID?.trim();
  if (!options?.skipAutoSync && current.channel.syncMode === 'demo' && envChannelId) {
    const autoSynced = await syncChannelFromTelegram({
      channelInput: envChannelId,
      syncMode: hasActiveBotToken() ? 'bot' : 'public',
      timeoutMs: 8000,
      retries: 0,
    });
    if (autoSynced.ok) {
      return {
        channel: autoSynced.channel,
        videos: autoSynced.videos,
      };
    }
  }

  return current;
}

export async function writeCatalogStore(state: CatalogStoreState): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(CATALOG_FILE, JSON.stringify(state, null, 2), 'utf8');
}

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

interface TelegramChatInfo {
  id: number;
  title?: string;
  username?: string;
  description?: string;
}

interface TelegramUpdate {
  update_id: number;
  channel_post?: TelegramBotMessageLike;
  edited_channel_post?: TelegramBotMessageLike;
}

export type SyncChannelResult =
  | {
      ok: true;
      channel: ChannelConfig;
      videos: VideoItem[];
      syncNote: string;
      hasBotToken: boolean;
    }
  | {
      ok: false;
      error: string;
      status: number;
    };

export async function syncChannelFromTelegram(params: {
  channelInput?: string;
  botToken?: string;
  syncMode?: 'public' | 'bot' | 'mtproto';
  timeoutMs?: number;
  retries?: number;
}): Promise<SyncChannelResult> {
  const rawChannelInput = (params.channelInput || process.env.TELEGRAM_CHANNEL_ID || '').trim();
  const normalized = normalizeChannelInput(rawChannelInput);

  if (!normalized.valid) {
    return { ok: false, error: normalized.error, status: 400 };
  }

  if (params.syncMode === 'mtproto') {
    try {
      if (!getMtprotoStatus().connected) {
        return {
          ok: false,
          error: 'Connect your Telegram MTProto session first under the 2GB+ Stream tab.',
          status: 400,
        };
      }
      const mtSynced = await syncChannelViaMtproto(normalized.handle);
      const nextState: CatalogStoreState = {
        channel: mtSynced.channel,
        videos: mtSynced.videos,
      };
      await writeCatalogStore(nextState);
      void warmMtprotoVideosInBackground(nextState.videos);
      return {
        ok: true,
        ...nextState,
        syncNote:
          mtSynced.videos.length > 0
            ? `Synced ${mtSynced.videos.length} video${mtSynced.videos.length === 1 ? '' : 's'} from ${mtSynced.channel.channelTitle} with 2GB+ MTProto streaming.`
            : `Connected to ${mtSynced.channel.channelTitle} via MTProto, but no video posts were found.`,
        hasBotToken: hasActiveBotToken(),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'MTProto channel sync failed.';
      const isTimeout = msg.toUpperCase().includes('TIMEOUT');
      console.warn('MTProto sync warning:', msg);
      return {
        ok: false,
        error: isTimeout
          ? 'Telegram MTProto sync timed out. Please try again.'
          : msg,
        status: isTimeout ? 504 : 400,
      };
    }
  }

  const incomingToken = params.botToken?.trim();
  if (incomingToken) {
    if (!/^\d{5,15}:[A-Za-z0-9_-]{20,80}$/.test(incomingToken)) {
      return {
        ok: false,
        error: 'Invalid Telegram Bot Token format. Expected format: 123456789:ABCdef...',
        status: 400,
      };
    }
    setRuntimeBotToken(incomingToken);
  }

  const activeToken = getActiveBotToken();
  const useBotMode = params.syncMode === 'bot' || (normalized.isNumericId && Boolean(activeToken));
  const timeoutMs = params.timeoutMs ?? 20000;
  const retries = params.retries ?? 1;

  try {
    if (useBotMode) {
      if (!activeToken) {
        return {
          ok: false,
          error:
            'A Telegram Bot Token is required for Bot API sync or private channels. Enter a BotFather token or set TELEGRAM_BOT_TOKEN in Secrets.',
          status: 400,
        };
      }

      const apiBase = getTelegramBotApiBase();
      const chatRes = await fetchTelegramWithRetry(
        `${apiBase}/bot${activeToken}/getChat?chat_id=${encodeURIComponent(normalized.handle)}`,
        {},
        { timeoutMs, retries }
      );
      const chatData = (await chatRes.json()) as TelegramApiResponse<TelegramChatInfo>;

      if (!chatData.ok || !chatData.result) {
        return {
          ok: false,
          error:
            chatData.description ||
            'Telegram Bot could not access that channel. Make sure your Bot is added as an Administrator in the channel.',
          status: 400,
        };
      }

      const chat = chatData.result;
      const updatesRes = await fetchTelegramWithRetry(
        `${apiBase}/bot${activeToken}/getUpdates`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            limit: 100,
            allowed_updates: ['channel_post', 'edited_channel_post'],
          }),
        },
        { timeoutMs, retries }
      );

      const updatesData = (await updatesRes.json()) as TelegramApiResponse<TelegramUpdate[]>;
      const existingStore = await readCatalogStore({ skipAutoSync: true });

      const channelTitle = chat.title || normalized.handle;
      const channelDescription =
        chat.description || `Connected live via Telegram Bot API (${normalized.handle}).`;

      const fetchedVideos: VideoItem[] = [];
      if (updatesData.ok && Array.isArray(updatesData.result)) {
        for (const upd of updatesData.result) {
          const msg = upd.edited_channel_post || upd.channel_post;
          if (!msg) continue;
          if (msg.chat && msg.chat.id !== chat.id) continue;
          const mapped = telegramMessageToVideoItem(msg, channelTitle);
          if (mapped) {
            fetchedVideos.push(mapped);
          }
        }
      }

      const sameChannelExisting =
        existingStore.channel.channelHandle === normalized.handle ||
        existingStore.channel.channelHandle === (chat.username ? `@${chat.username}` : '')
          ? existingStore.videos
          : [];

      const byId = new Map<string, VideoItem>();
      for (const v of sameChannelExisting) byId.set(v.id, v);
      for (const v of fetchedVideos) byId.set(v.id, v);

      const mergedVideos = Array.from(byId.values()).sort((a, b) =>
        b.publishedAt.localeCompare(a.publishedAt)
      );

      let syncNote = `Connected to "${channelTitle}" via Bot API.`;
      if (mergedVideos.length === 0 && normalized.publicUrl) {
        try {
          const pubRes = await fetchTelegramWithRetry(
            normalized.publicUrl,
            {
              headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; TeleFlixSync/1.0)',
                Accept: 'text/html',
              },
            },
            { timeoutMs: Math.min(timeoutMs, 10000), retries: 0 }
          );
          if (pubRes.ok) {
            const html = await pubRes.text();
            const parsedPublic = parsePublicChannelHtml(html, normalized.handle);
            mergedVideos.push(...parsedPublic.videos);
          }
        } catch {
          // Ignore public fallback error
        }
      }

      if (mergedVideos.length === 0) {
        syncNote = `Connected to "${channelTitle}"! Upload a video in your Telegram channel (or enable the live webhook) and it will appear automatically.`;
      } else {
        syncNote = `Synced ${mergedVideos.length} video${mergedVideos.length === 1 ? '' : 's'} from "${channelTitle}".`;
      }

      const nextState: CatalogStoreState = {
        channel: {
          channelHandle: chat.username ? `@${chat.username}` : normalized.handle,
          channelTitle,
          channelDescription,
          syncMode: 'bot',
          lastSyncedAt: new Date().toISOString(),
        },
        videos: mergedVideos,
      };

      await writeCatalogStore(nextState);
      return {
        ok: true,
        ...nextState,
        syncNote,
        hasBotToken: hasActiveBotToken(),
      };
    }

    if (!normalized.publicUrl) {
      return {
        ok: false,
        error:
          'Numeric channel IDs require Bot API mode. Enter a public @username or provide a Bot Token.',
        status: 400,
      };
    }

    const res = await fetchTelegramWithRetry(
      normalized.publicUrl,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
        },
      },
      { timeoutMs, retries }
    );

    if (!res.ok) {
      return {
        ok: false,
        error: `Could not reach public Telegram channel ${normalized.handle} (HTTP ${res.status}). Make sure the channel is public or use Bot API mode.`,
        status: 502,
      };
    }

    const html = await res.text();
    if (!html.includes('tgme_channel_info') && !html.includes('tgme_page_title')) {
      return {
        ok: false,
        error: `Channel ${normalized.handle} does not have a public web preview. For private channels, switch to Bot API & Webhook mode.`,
        status: 404,
      };
    }

    const parsed = parsePublicChannelHtml(html, normalized.handle);

    const nextState: CatalogStoreState = {
      channel: {
        channelHandle: normalized.handle,
        channelTitle: parsed.channelTitle,
        channelDescription: parsed.channelDescription,
        subscriberLabel: parsed.subscriberLabel,
        syncMode: 'public',
        lastSyncedAt: new Date().toISOString(),
      },
      videos: parsed.videos,
    };

    await writeCatalogStore(nextState);

    const syncNote =
      parsed.videos.length > 0
        ? `Synced ${parsed.videos.length} video${parsed.videos.length === 1 ? '' : 's'} from ${parsed.channelTitle}.`
        : `Connected to ${parsed.channelTitle}, but no recent video posts were found in its public preview.`;

    return {
      ok: true,
      ...nextState,
      syncNote,
      hasBotToken: hasActiveBotToken(),
    };
  } catch (error) {
    const timedOut = isTimeoutOrNetworkError(error);
    if (timedOut) {
      console.warn(
        'Telegram sync upstream timeout/network issue:',
        error instanceof Error ? error.message : String(error)
      );
    } else {
      console.error('Telegram sync error:', error);
    }
    return {
      ok: false,
      error: timedOut
        ? 'Telegram request timed out. Please verify the channel is reachable and try again.'
        : 'Unable to sync with Telegram right now. Check your channel name or Bot Token.',
      status: 502,
    };
  }
}

export interface TelegramBotVideoLike {
  file_id: string;
  file_unique_id?: string;
  file_name?: string;
  mime_type?: string;
  duration?: number;
  file_size?: number;
  width?: number;
  height?: number;
  thumbnail?: { file_id: string };
  thumb?: { file_id: string };
}

export interface TelegramBotMessageLike {
  message_id: number;
  date: number;
  caption?: string;
  text?: string;
  chat?: {
    id: number;
    title?: string;
    username?: string;
  };
  video?: TelegramBotVideoLike;
  document?: TelegramBotVideoLike;
}

export function telegramMessageToVideoItem(
  msg: TelegramBotMessageLike,
  fallbackChannelTitle: string
): VideoItem | null {
  const isVideoDoc = Boolean(
    msg.document &&
      (msg.document.mime_type?.startsWith('video/') ||
        (msg.document.file_name &&
          /\.(mp4|mkv|webm|mov|m4v|avi)$/i.test(msg.document.file_name)))
  );
  const media = msg.video || (isVideoDoc ? msg.document : undefined);

  if (!media || !media.file_id) return null;

  const channelTitle = msg.chat?.title || fallbackChannelTitle || 'TeleFlix';
  const rawCaption = msg.caption || msg.text || '';
  const parsed = parseTelegramCaption(rawCaption, media.file_name, 'Channel Uploads');

  const durationSeconds = media.duration || 0;
  const thumbFileId = media.thumbnail?.file_id || media.thumb?.file_id;
  const fileSizeBytes = media.file_size;
  const tooBigForStandardBotApi =
    typeof fileSizeBytes === 'number' &&
    fileSizeBytes > 20 * 1024 * 1024 &&
    getTelegramBotApiBase() === 'https://api.telegram.org';

  const chatUsername = msg.chat?.username;
  const telegramLink = chatUsername
    ? `https://t.me/${chatUsername}/${msg.message_id}`
    : undefined;

  return {
    id: `bot-${msg.chat?.id || 'ch'}-${msg.message_id}`,
    telegramMessageId: msg.message_id,
    title: parsed.title,
    synopsis: parsed.synopsis,
    rawCaption: rawCaption || media.file_name || parsed.title,
    category: parsed.category,
    tags: parsed.tags,
    season: parsed.season,
    episode: parsed.episode,
    year: parsed.year,
    quality:
      parsed.quality ||
      (media.height && media.height >= 2160
        ? '4K'
        : media.height && media.height >= 1080
        ? '1080P'
        : media.height && media.height >= 720
        ? '720P'
        : 'HD'),
    durationSeconds,
    durationLabel: durationSeconds > 0 ? formatDuration(durationSeconds) : 'Stream',
    fileSizeBytes,
    fileSizeLabel: formatFileSize(fileSizeBytes),
    thumbnailUrl: thumbFileId
      ? `/api/telegram/media?fileId=${encodeURIComponent(thumbFileId)}&kind=thumb`
      : '/posters/neon-monsoon.jpg',
    videoUrl: `/api/telegram/media?fileId=${encodeURIComponent(media.file_id)}`,
    sourceType: 'telegram-bot',
    telegramLink,
    telegramFileId: media.file_id,
    publishedAt: new Date((msg.date || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
    channelName: channelTitle,
    playableNotice: tooBigForStandardBotApi
      ? 'File exceeds Telegram standard 20MB Bot API download limit. Configure TELEGRAM_BOT_API_URL for up to 2GB files.'
      : undefined,
  };
}
