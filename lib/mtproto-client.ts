import crypto from 'node:crypto';
import { Api, TelegramClient, helpers } from 'telegram';
import { LogLevel, Logger } from 'telegram/extensions/Logger';
import { StringSession } from 'telegram/sessions';
import { readStorageJson, readStorageJsonSync, writeStorageJsonSync } from './storage-dir';
import {
  ChannelConfig,
  VideoItem,
  formatDuration,
  formatFileSize,
  normalizeChannelInput,
  parseTelegramCaption,
} from './telegram-parser';

interface PendingPhoneAuth {
  client: TelegramClient;
  apiId: number;
  apiHash: string;
  phoneNumber: string;
  phoneCodeHash: string;
  failedAttempts: number;
  createdAt: number;
}

interface CachedMtprotoMessage {
  message: Api.Message;
  doc: Api.Document;
  fileSize: number;
  mimeType: string;
  fileName?: string;
  fetchedAt: number;
}

interface CachedChunkEntry {
  bytes: Buffer;
  fetchedAt: number;
}

const MTPROTO_STORE_FILENAME = 'teleflix-mtproto.json';

interface StoredMtprotoCredentials {
  apiId?: number;
  apiHash?: string;
  sessionString?: string;
  botToken?: string;
  mode?: 'user' | 'bot';
  envBypass?: boolean;
}

const globalMtproto = globalThis as typeof globalThis & {
  __teleflixMtprotoLoaded?: boolean;
  __teleflixMtprotoApiId?: number;
  __teleflixMtprotoApiHash?: string;
  __teleflixMtprotoSession?: string;
  __teleflixMtprotoBotToken?: string;
  __teleflixMtprotoMode?: 'user' | 'bot';
  __teleflixMtprotoEnvBypass?: boolean;
  __teleflixMtprotoClient?: TelegramClient | null;
  __teleflixMtprotoClientKey?: string;
  __teleflixMtprotoConnecting?: Promise<TelegramClient> | null;
  __teleflixMtprotoPendingAuth?: Map<string, PendingPhoneAuth>;
  __teleflixMtprotoMsgCache?: Map<string, CachedMtprotoMessage>;
  __teleflixMtprotoChunkCache?: Map<string, CachedChunkEntry>;
  __teleflixMtprotoChunkInflight?: Map<
    string,
    Promise<{ bytes: Buffer; client: TelegramClient; cached: CachedMtprotoMessage }>
  >;
  __teleflixMtprotoChunkCacheBytes?: number;
  __teleflixMtprotoWarmedVideos?: Map<string, number>;
};

function ensureMtprotoLoaded(): void {
  if (globalMtproto.__teleflixMtprotoLoaded) return;
  globalMtproto.__teleflixMtprotoLoaded = true;
  const stored = readStorageJsonSync<StoredMtprotoCredentials>(MTPROTO_STORE_FILENAME);
  if (stored) {
    if (!globalMtproto.__teleflixMtprotoApiId && typeof stored.apiId === 'number' && stored.apiId > 0) {
      globalMtproto.__teleflixMtprotoApiId = stored.apiId;
    }
    if (!globalMtproto.__teleflixMtprotoApiHash && typeof stored.apiHash === 'string' && stored.apiHash.trim()) {
      globalMtproto.__teleflixMtprotoApiHash = stored.apiHash.trim();
    }
    if (!globalMtproto.__teleflixMtprotoSession && typeof stored.sessionString === 'string' && stored.sessionString.trim()) {
      globalMtproto.__teleflixMtprotoSession = stored.sessionString.trim();
    }
    if (!globalMtproto.__teleflixMtprotoBotToken && typeof stored.botToken === 'string' && stored.botToken.trim()) {
      globalMtproto.__teleflixMtprotoBotToken = stored.botToken.trim();
    }
    if (!globalMtproto.__teleflixMtprotoMode && (stored.mode === 'user' || stored.mode === 'bot')) {
      globalMtproto.__teleflixMtprotoMode = stored.mode;
    }
    if (globalMtproto.__teleflixMtprotoEnvBypass === undefined && typeof stored.envBypass === 'boolean') {
      globalMtproto.__teleflixMtprotoEnvBypass = stored.envBypass;
    }
  }
}

function persistMtprotoCredentials(): void {
  writeStorageJsonSync(MTPROTO_STORE_FILENAME, {
    ...(globalMtproto.__teleflixMtprotoApiId ? { apiId: globalMtproto.__teleflixMtprotoApiId } : {}),
    ...(globalMtproto.__teleflixMtprotoApiHash ? { apiHash: globalMtproto.__teleflixMtprotoApiHash } : {}),
    ...(globalMtproto.__teleflixMtprotoSession ? { sessionString: globalMtproto.__teleflixMtprotoSession } : {}),
    ...(globalMtproto.__teleflixMtprotoBotToken ? { botToken: globalMtproto.__teleflixMtprotoBotToken } : {}),
    ...(globalMtproto.__teleflixMtprotoMode ? { mode: globalMtproto.__teleflixMtprotoMode } : {}),
    ...(globalMtproto.__teleflixMtprotoEnvBypass ? { envBypass: true } : {}),
  });
}

const MSG_CACHE_TTL_MS = 20 * 60 * 1000;
const CHUNK_CACHE_TTL_MS = 8 * 60 * 1000;
const MAX_CHUNK_CACHE_BYTES = 64 * 1024 * 1024; // 64 MB sliding chunk cache
const CHUNK_SIZE_BYTES = 256 * 1024; // 256 KB aligned chunk for fast Time-To-First-Byte & instant seeks
const PREFETCH_AHEAD_CHUNKS = 3; // Pipeline 768 KB ahead after initial byte delivery

function getPendingAuthMap(): Map<string, PendingPhoneAuth> {
  if (!globalMtproto.__teleflixMtprotoPendingAuth) {
    globalMtproto.__teleflixMtprotoPendingAuth = new Map();
  }
  return globalMtproto.__teleflixMtprotoPendingAuth;
}

function getMsgCache(): Map<string, CachedMtprotoMessage> {
  if (!globalMtproto.__teleflixMtprotoMsgCache) {
    globalMtproto.__teleflixMtprotoMsgCache = new Map();
  }
  return globalMtproto.__teleflixMtprotoMsgCache;
}

function getChunkCache(): Map<string, CachedChunkEntry> {
  if (!globalMtproto.__teleflixMtprotoChunkCache) {
    globalMtproto.__teleflixMtprotoChunkCache = new Map();
    globalMtproto.__teleflixMtprotoChunkCacheBytes = 0;
  }
  return globalMtproto.__teleflixMtprotoChunkCache;
}

function getInflightChunkMap(): Map<
  string,
  Promise<{ bytes: Buffer; client: TelegramClient; cached: CachedMtprotoMessage }>
> {
  if (!globalMtproto.__teleflixMtprotoChunkInflight) {
    globalMtproto.__teleflixMtprotoChunkInflight = new Map();
  }
  return globalMtproto.__teleflixMtprotoChunkInflight;
}

function putCachedChunk(key: string, bytes: Buffer): void {
  const cache = getChunkCache();
  const existing = cache.get(key);
  let totalBytes = globalMtproto.__teleflixMtprotoChunkCacheBytes || 0;
  if (existing) {
    totalBytes -= existing.bytes.length;
    cache.delete(key);
  }
  totalBytes += bytes.length;
  cache.set(key, { bytes, fetchedAt: Date.now() });

  while (totalBytes > MAX_CHUNK_CACHE_BYTES && cache.size > 1) {
    const oldestKey = cache.keys().next().value;
    if (!oldestKey) break;
    const oldest = cache.get(oldestKey);
    if (oldest) totalBytes -= oldest.bytes.length;
    cache.delete(oldestKey);
  }
  globalMtproto.__teleflixMtprotoChunkCacheBytes = Math.max(0, totalBytes);
}

function getCachedChunk(key: string): Buffer | null {
  const cache = getChunkCache();
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > CHUNK_CACHE_TTL_MS) {
    cache.delete(key);
    globalMtproto.__teleflixMtprotoChunkCacheBytes = Math.max(
      0,
      (globalMtproto.__teleflixMtprotoChunkCacheBytes || 0) - entry.bytes.length
    );
    return null;
  }
  // Refresh LRU order
  cache.delete(key);
  cache.set(key, entry);
  return entry.bytes;
}

export function getMtprotoCredentials(): {
  apiId?: number;
  apiHash?: string;
  sessionString?: string;
  botToken?: string;
  mode: 'user' | 'bot' | 'none';
} {
  ensureMtprotoLoaded();
  const envApiId = Number.parseInt(process.env.TELEGRAM_API_ID?.trim() || '', 10);
  const apiId =
    Number.isFinite(envApiId) && envApiId > 0
      ? envApiId
      : globalMtproto.__teleflixMtprotoApiId;

  const apiHash = process.env.TELEGRAM_API_HASH?.trim() || globalMtproto.__teleflixMtprotoApiHash;

  if (globalMtproto.__teleflixMtprotoEnvBypass && !globalMtproto.__teleflixMtprotoSession && !globalMtproto.__teleflixMtprotoBotToken) {
    return { apiId, apiHash, mode: 'none' };
  }

  const sessionString =
    globalMtproto.__teleflixMtprotoSession || process.env.TELEGRAM_SESSION?.trim();
  const botToken =
    globalMtproto.__teleflixMtprotoBotToken || process.env.TELEGRAM_BOT_TOKEN?.trim();

  let mode: 'user' | 'bot' | 'none' = 'none';
  if (apiId && apiHash) {
    if (sessionString) {
      mode = globalMtproto.__teleflixMtprotoMode || 'user';
    } else if (botToken) {
      mode = 'bot';
    }
  }

  return { apiId, apiHash, sessionString, botToken, mode };
}

export function getMtprotoStatus(): {
  connected: boolean;
  hasApiCredentials: boolean;
  mode: 'user' | 'bot' | 'none';
} {
  const creds = getMtprotoCredentials();
  return {
    connected: creds.mode !== 'none',
    hasApiCredentials: Boolean(creds.apiId && creds.apiHash),
    mode: creds.mode,
  };
}

function isMtprotoTimeoutOrConnectionError(err: unknown): boolean {
  if (!err) return false;
  const anyErr = err as { message?: string; errorMessage?: string; code?: string };
  const text = `${anyErr.message || ''} ${anyErr.errorMessage || ''} ${anyErr.code || ''} ${String(err)}`.toUpperCase();
  return (
    text.includes('TIMEOUT') ||
    text.includes('NOT CONNECTED') ||
    text.includes('CONNECTION_NOT_INITED') ||
    text.includes('ECONNRESET') ||
    text.includes('ETIMEDOUT') ||
    text.includes('EPIPE') ||
    text.includes('SOCKET CLOSED')
  );
}

async function destroyClientSafely(client: TelegramClient | null | undefined): Promise<void> {
  if (!client) return;
  try {
    await client.destroy();
  } catch {
    try {
      await client.disconnect();
    } catch {
      // ignore
    }
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function clearMtprotoRuntime(): void {
  ensureMtprotoLoaded();
  const existing = globalMtproto.__teleflixMtprotoClient;
  if (existing) {
    destroyClientSafely(existing).catch(() => {});
  }
  globalMtproto.__teleflixMtprotoClient = null;
  globalMtproto.__teleflixMtprotoClientKey = undefined;
  globalMtproto.__teleflixMtprotoConnecting = null;
  globalMtproto.__teleflixMtprotoSession = undefined;
  globalMtproto.__teleflixMtprotoBotToken = undefined;
  globalMtproto.__teleflixMtprotoMode = undefined;
  globalMtproto.__teleflixMtprotoEnvBypass = true;
  persistMtprotoCredentials();
  getMsgCache().clear();
  getChunkCache().clear();
  getInflightChunkMap().clear();
  globalMtproto.__teleflixMtprotoChunkCacheBytes = 0;
  globalMtproto.__teleflixMtprotoWarmedVideos?.clear();
}

function resetMtprotoSocketOnly(): void {
  const existing = globalMtproto.__teleflixMtprotoClient;
  if (existing) {
    destroyClientSafely(existing).catch(() => {});
  }
  globalMtproto.__teleflixMtprotoClient = null;
  globalMtproto.__teleflixMtprotoClientKey = undefined;
}

function createBaseClient(sessionStr: string, apiId: number, apiHash: string): TelegramClient {
  const baseLogger = new Logger(LogLevel.NONE);
  const client = new TelegramClient(new StringSession(sessionStr), apiId, apiHash, {
    connectionRetries: 3,
    retryDelay: 800,
    reconnectRetries: 3,
    requestRetries: 3,
    downloadRetries: 4,
    timeout: 20,
    useWSS: false,
    baseLogger,
  });

  // Prevent GramJS from spawning its background _updateLoop ping timer (which has a 3s wake-up ping bug causing [Error: TIMEOUT] stderr spam)
  const internals = client as unknown as {
    _loopStarted?: boolean;
    _errorHandler?: (err: Error) => Promise<void>;
  };
  internals._loopStarted = true;
  internals._errorHandler = async () => {};

  return client;
}

export async function getConnectedMtprotoClient(): Promise<TelegramClient> {
  const creds = getMtprotoCredentials();
  if (!creds.apiId || !creds.apiHash || creds.mode === 'none') {
    throw new Error(
      'MTProto is not configured. Add your Telegram API ID & API Hash and sign in under Channel Settings → 2GB+ Stream.'
    );
  }

  const key = `${creds.apiId}:${creds.mode}:${creds.sessionString || creds.botToken || ''}`;
  if (
    globalMtproto.__teleflixMtprotoClient &&
    globalMtproto.__teleflixMtprotoClientKey === key &&
    globalMtproto.__teleflixMtprotoClient.connected
  ) {
    return globalMtproto.__teleflixMtprotoClient;
  }

  if (globalMtproto.__teleflixMtprotoConnecting) {
    return globalMtproto.__teleflixMtprotoConnecting;
  }

  const connectPromise = (async () => {
    if (globalMtproto.__teleflixMtprotoClient) {
      await destroyClientSafely(globalMtproto.__teleflixMtprotoClient);
      globalMtproto.__teleflixMtprotoClient = null;
      globalMtproto.__teleflixMtprotoClientKey = undefined;
    }

    const client = createBaseClient(creds.sessionString || '', creds.apiId!, creds.apiHash!);
    try {
      if (creds.sessionString) {
        await withTimeout(client.connect(), 25000, 'Connection to Telegram MTProto timed out (TIMEOUT).');
        const authorized = await withTimeout(
          client.isUserAuthorized(),
          15000,
          'Telegram MTProto authorization check timed out (TIMEOUT).'
        );
        if (!authorized) {
          await destroyClientSafely(client);
          throw new Error('Saved Telegram MTProto session is expired or invalid. Please sign in again.');
        }
      } else if (creds.botToken) {
        await withTimeout(
          client.start({ botAuthToken: creds.botToken }),
          25000,
          'Telegram Bot MTProto sign-in timed out (TIMEOUT).'
        );
        const saved = client.session.save() as unknown as string;
        if (saved) {
          globalMtproto.__teleflixMtprotoSession = saved;
          globalMtproto.__teleflixMtprotoMode = 'bot';
        }
      }

      globalMtproto.__teleflixMtprotoClient = client;
      globalMtproto.__teleflixMtprotoClientKey = key;
      return client;
    } catch (err) {
      await destroyClientSafely(client);
      throw err;
    }
  })();

  globalMtproto.__teleflixMtprotoConnecting = connectPromise;
  try {
    return await connectPromise;
  } finally {
    globalMtproto.__teleflixMtprotoConnecting = null;
  }
}

export async function sendMtprotoPhoneCode(params: {
  apiId: number;
  apiHash: string;
  phoneNumber: string;
}): Promise<{ authTokenId: string; isCodeViaApp: boolean }> {
  const cleanPhone = params.phoneNumber.trim();
  if (!/^\+?\d{7,16}$/.test(cleanPhone.replace(/[\s()-]/g, ''))) {
    throw new Error('Enter a valid phone number with country code (e.g. +919876543210).');
  }

  const client = createBaseClient('', params.apiId, params.apiHash);
  try {
    await withTimeout(client.connect(), 25000, 'Connection to Telegram MTProto timed out (TIMEOUT).');

    const result = await withTimeout(
      client.sendCode({ apiId: params.apiId, apiHash: params.apiHash }, cleanPhone),
      20000,
      'Sending Telegram verification code timed out (TIMEOUT).'
    );

    const authTokenId = crypto.randomUUID();
    const map = getPendingAuthMap();
    // Prune stale pending auths (>10 mins)
    const now = Date.now();
    for (const [id, entry] of map.entries()) {
      if (now - entry.createdAt > 10 * 60 * 1000) {
        destroyClientSafely(entry.client).catch(() => {});
        map.delete(id);
      }
    }

    map.set(authTokenId, {
      client,
      apiId: params.apiId,
      apiHash: params.apiHash,
      phoneNumber: cleanPhone,
      phoneCodeHash: result.phoneCodeHash,
      failedAttempts: 0,
      createdAt: now,
    });

    return {
      authTokenId,
      isCodeViaApp: result.isCodeViaApp,
    };
  } catch (err) {
    await destroyClientSafely(client);
    throw err;
  }
}

export async function completeMtprotoPhoneSignIn(params: {
  authTokenId: string;
  phoneCode?: string;
  password?: string;
}): Promise<
  | { ok: true; sessionString: string }
  | { ok: false; needsPassword: true; error: string }
> {
  const map = getPendingAuthMap();
  const pending = map.get(params.authTokenId);
  if (!pending) {
    throw new Error('Login session expired. Request a new Telegram OTP code.');
  }

  if (Date.now() - pending.createdAt > 10 * 60 * 1000) {
    destroyClientSafely(pending.client).catch(() => {});
    map.delete(params.authTokenId);
    throw new Error('Login session expired. Request a new Telegram OTP code.');
  }

  const { client, apiId, apiHash, phoneNumber, phoneCodeHash } = pending;

  const isAuthorized = await client.isUserAuthorized().catch(() => false);
  if (!isAuthorized) {
    const code = (params.phoneCode || '').trim();
    if (!code) {
      throw new Error('Enter the verification code sent to your Telegram app or SMS.');
    }

    try {
      await client.invoke(
        new Api.auth.SignIn({
          phoneNumber,
          phoneCodeHash,
          phoneCode: code,
        })
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('SESSION_PASSWORD_NEEDED')) {
        if (!params.password) {
          return {
            ok: false,
            needsPassword: true,
            error: 'Two-step verification is enabled. Enter your Telegram cloud password.',
          };
        }
        try {
          await client.signInWithPassword(
            { apiId, apiHash },
            {
              password: async () => params.password!,
              onError: (e) => {
                throw e;
              },
            }
          );
        } catch (pwErr) {
          pending.failedAttempts += 1;
          if (pending.failedAttempts >= 5) {
            destroyClientSafely(client).catch(() => {});
            map.delete(params.authTokenId);
            throw new Error('Too many invalid password attempts. Please request a new OTP code.');
          }
          throw pwErr;
        }
      } else {
        pending.failedAttempts += 1;
        if (pending.failedAttempts >= 5) {
          destroyClientSafely(client).catch(() => {});
          map.delete(params.authTokenId);
          throw new Error('Too many invalid code attempts. Please request a new OTP code.');
        }
        throw err;
      }
    }
  }

  if (globalMtproto.__teleflixMtprotoClient && globalMtproto.__teleflixMtprotoClient !== client) {
    await destroyClientSafely(globalMtproto.__teleflixMtprotoClient);
  }

  const sessionString = client.session.save() as unknown as string;
  globalMtproto.__teleflixMtprotoEnvBypass = false;
  globalMtproto.__teleflixMtprotoApiId = apiId;
  globalMtproto.__teleflixMtprotoApiHash = apiHash;
  globalMtproto.__teleflixMtprotoSession = sessionString;
  globalMtproto.__teleflixMtprotoBotToken = undefined;
  globalMtproto.__teleflixMtprotoMode = 'user';
  globalMtproto.__teleflixMtprotoClient = client;
  globalMtproto.__teleflixMtprotoClientKey = `${apiId}:user:${sessionString}`;
  persistMtprotoCredentials();
  map.delete(params.authTokenId);

  return { ok: true, sessionString };
}

export async function connectMtprotoWithCredentials(params: {
  apiId?: number;
  apiHash?: string;
  sessionString?: string;
  botToken?: string;
}): Promise<{ mode: 'user' | 'bot'; sessionString: string }> {
  const envApiId = Number.parseInt(process.env.TELEGRAM_API_ID?.trim() || '', 10);
  const apiId =
    params.apiId && Number.isFinite(params.apiId) && params.apiId > 0
      ? params.apiId
      : Number.isFinite(envApiId) && envApiId > 0
      ? envApiId
      : globalMtproto.__teleflixMtprotoApiId || 0;
  const apiHash = (
    params.apiHash?.trim() ||
    process.env.TELEGRAM_API_HASH?.trim() ||
    globalMtproto.__teleflixMtprotoApiHash ||
    ''
  ).trim();
  const sessionStr = (params.sessionString || '').trim();
  const botToken = (params.botToken || '').trim();

  if (!apiId || !apiHash) {
    throw new Error('Enter both Telegram API ID and API Hash (from my.telegram.org).');
  }
  if (!sessionStr && !botToken) {
    throw new Error('Provide a Telegram Session String or a Bot Token.');
  }

  const client = createBaseClient(sessionStr, apiId, apiHash);
  try {
    if (sessionStr) {
      await withTimeout(client.connect(), 25000, 'Connection to Telegram MTProto timed out (TIMEOUT).');
      const ok = await withTimeout(
        client.isUserAuthorized(),
        15000,
        'Telegram MTProto authorization check timed out (TIMEOUT).'
      );
      if (!ok) {
        await destroyClientSafely(client);
        throw new Error('That Telegram session string is invalid or expired.');
      }
    } else {
      await withTimeout(
        client.start({ botAuthToken: botToken }),
        25000,
        'Telegram Bot MTProto sign-in timed out (TIMEOUT).'
      );
    }
  } catch (err) {
    await destroyClientSafely(client);
    throw err;
  }

  const savedSession = (client.session.save() as unknown as string) || sessionStr;
  const mode: 'user' | 'bot' = sessionStr ? 'user' : 'bot';

  if (globalMtproto.__teleflixMtprotoClient) {
    await destroyClientSafely(globalMtproto.__teleflixMtprotoClient);
  }

  globalMtproto.__teleflixMtprotoEnvBypass = false;
  globalMtproto.__teleflixMtprotoApiId = apiId;
  globalMtproto.__teleflixMtprotoApiHash = apiHash;
  globalMtproto.__teleflixMtprotoSession = savedSession;
  globalMtproto.__teleflixMtprotoBotToken = botToken || undefined;
  globalMtproto.__teleflixMtprotoMode = mode;
  globalMtproto.__teleflixMtprotoClient = client;
  globalMtproto.__teleflixMtprotoClientKey = `${apiId}:${mode}:${savedSession}`;
  persistMtprotoCredentials();

  return { mode, sessionString: savedSession };
}

function resolveEntityTarget(channelInput: string): string | number {
  const trimmed = channelInput.trim();
  if (/^-?\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  return trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
}

function inferVideoMimeType(rawMime?: string, fileName?: string): string {
  const clean = (rawMime || '').split(';')[0].trim().toLowerCase();
  const lower = (fileName || '').toLowerCase();
  // Chrome/Edge/Android reject video/x-matroska directly in <video>, whereas video/webm uses the same Chromium Matroska demuxer
  if (clean === 'video/x-matroska' || lower.endsWith('.mkv') || lower.endsWith('.webm')) {
    return 'video/webm';
  }
  if (clean === 'video/quicktime' || lower.endsWith('.mov')) {
    return 'video/mp4';
  }
  if (
    clean &&
    clean.startsWith('video/') &&
    clean !== 'video/x-unknown'
  ) {
    return clean;
  }
  return 'video/mp4';
}

function extractVideoDocFromMessage(msg: Api.Message): {
  doc: Api.Document;
  fileName?: string;
  durationSeconds: number;
  height?: number;
  mimeType: string;
  hasThumb: boolean;
} | null {
  if (!(msg.media instanceof Api.MessageMediaDocument)) return null;
  const doc = msg.media.document;
  if (!(doc instanceof Api.Document)) return null;

  let fileName: string | undefined;
  let durationSeconds = 0;
  let height: number | undefined;
  let isVideoAttr = false;

  for (const attr of doc.attributes || []) {
    if (attr instanceof Api.DocumentAttributeVideo) {
      isVideoAttr = true;
      durationSeconds = Math.round(Number(attr.duration) || 0);
      height = attr.h;
    } else if (attr instanceof Api.DocumentAttributeFilename) {
      fileName = attr.fileName;
    }
  }

  const mimeLower = (doc.mimeType || '').toLowerCase();
  const isVideoFileExt = Boolean(
    fileName && /\.(mp4|mkv|webm|mov|m4v|avi)$/i.test(fileName)
  );
  if (!isVideoAttr && !mimeLower.startsWith('video/') && !isVideoFileExt) {
    return null;
  }

  return {
    doc,
    fileName,
    durationSeconds,
    height,
    mimeType: inferVideoMimeType(doc.mimeType, fileName),
    hasThumb: Boolean(doc.thumbs && doc.thumbs.length > 0),
  };
}

async function collectBotCandidateMessageIds(params: {
  username?: string;
  channelId?: number;
  channelHandle: string;
  botToken?: string;
}): Promise<number[]> {
  const idSet = new Set<number>();

  // 1. Read any already-synced message IDs for this channel from local catalog store
  try {
    const parsed = await readStorageJson<{
      channel?: { channelHandle?: string };
      videos?: Array<{ telegramMessageId?: number }>;
    }>('teleflix-catalog.json');
    if (parsed) {
      const storedHandle = (parsed.channel?.channelHandle || '').toLowerCase();
      const targetHandle = params.channelHandle.toLowerCase();
      const altHandle = params.username ? `@${params.username.toLowerCase()}` : '';
      if (
        Array.isArray(parsed.videos) &&
        (storedHandle === targetHandle || (altHandle && storedHandle === altHandle))
      ) {
        for (const v of parsed.videos) {
          if (typeof v.telegramMessageId === 'number' && v.telegramMessageId > 0) {
            idSet.add(v.telegramMessageId);
          }
        }
      }
    }
  } catch {
    // Ignore if catalog file doesn't exist yet
  }

  // 2. If public channel username exists, scrape recent post IDs from t.me/s/<username>
  if (params.username) {
    try {
      const headers = {
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html',
      };
      const res = await fetch(`https://t.me/s/${encodeURIComponent(params.username)}`, {
        headers,
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const html = await res.text();
        const postRegex = new RegExp(
          `data-post="${params.username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/(\\d+)"`,
          'gi'
        );
        let match: RegExpExecArray | null;
        let minId = Infinity;
        while ((match = postRegex.exec(html)) !== null) {
          const id = Number.parseInt(match[1], 10);
          if (Number.isFinite(id) && id > 0) {
            idSet.add(id);
            if (id < minId) minId = id;
          }
        }
        // Fetch one earlier page to catch more recent posts
        if (Number.isFinite(minId) && minId > 1) {
          const prevRes = await fetch(
            `https://t.me/s/${encodeURIComponent(params.username)}?before=${minId}`,
            { headers, signal: AbortSignal.timeout(10000) }
          ).catch(() => null);
          if (prevRes && prevRes.ok) {
            const prevHtml = await prevRes.text();
            postRegex.lastIndex = 0;
            while ((match = postRegex.exec(prevHtml)) !== null) {
              const id = Number.parseInt(match[1], 10);
              if (Number.isFinite(id) && id > 0) {
                idSet.add(id);
              }
            }
          }
        }
      }
    } catch {
      // Ignore public preview fetch failures
    }
  }

  // 3. Also pull recent channel_post IDs from Bot API getUpdates
  if (params.botToken) {
    try {
      const apiBase = (process.env.TELEGRAM_BOT_API_URL?.trim() || 'https://api.telegram.org').replace(
        /\/+$/,
        ''
      );
      const updRes = await fetch(`${apiBase}/bot${params.botToken}/getUpdates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          limit: 100,
          allowed_updates: ['channel_post', 'edited_channel_post'],
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (updRes.ok) {
        const updData = (await updRes.json()) as {
          ok: boolean;
          result?: Array<{
            channel_post?: { message_id?: number; chat?: { id?: number; username?: string } };
            edited_channel_post?: { message_id?: number; chat?: { id?: number; username?: string } };
          }>;
        };
        if (updData.ok && Array.isArray(updData.result)) {
          for (const upd of updData.result) {
            const post = upd.edited_channel_post || upd.channel_post;
            if (!post?.message_id) continue;
            const postUser = post.chat?.username?.toLowerCase();
            const targetUser = params.username?.toLowerCase();
            const sameChannel =
              (targetUser && postUser === targetUser) ||
              (params.channelId && post.chat?.id === params.channelId);
            if (sameChannel) {
              idSet.add(post.message_id);
            }
          }
        }
      }
    } catch {
      // Ignore getUpdates errors (e.g. webhook active conflict 409)
    }
  }

  return Array.from(idSet)
    .sort((a, b) => b - a)
    .slice(0, 80);
}

async function resolveChannelEntityWithRetry(
  channelInput: string,
  creds: ReturnType<typeof getMtprotoCredentials>
): Promise<{ client: TelegramClient; entity: Api.TypeChat | Api.TypeUser }> {
  const target = resolveEntityTarget(channelInput);

  for (let attempt = 0; attempt < 2; attempt++) {
    const client = await getConnectedMtprotoClient();
    try {
      const entity = await withTimeout(
        client.getEntity(target),
        20000,
        'Looking up Telegram channel timed out (TIMEOUT).'
      );
      return { client, entity };
    } catch (err) {
      if (attempt === 0 && isMtprotoTimeoutOrConnectionError(err)) {
        resetMtprotoSocketOnly();
        continue;
      }

      const msg = err instanceof Error ? err.message : String(err);
      if (
        creds.botToken &&
        typeof target === 'number' &&
        msg.includes('Could not find the input entity')
      ) {
        // Ask Bot API for public @username if the channel has one
        const apiBase = (
          process.env.TELEGRAM_BOT_API_URL?.trim() || 'https://api.telegram.org'
        ).replace(/\/+$/, '');
        const chatRes = await fetch(
          `${apiBase}/bot${creds.botToken}/getChat?chat_id=${encodeURIComponent(String(target))}`,
          { signal: AbortSignal.timeout(10000) }
        ).catch(() => null);
        if (chatRes && chatRes.ok) {
          const chatJson = (await chatRes.json()) as {
            ok?: boolean;
            result?: { username?: string };
          };
          if (chatJson.ok && chatJson.result?.username) {
            const resolvedEntity = await withTimeout(
              client.getEntity(chatJson.result.username),
              20000,
              'Looking up Telegram channel timed out (TIMEOUT).'
            );
            return { client, entity: resolvedEntity };
          }
        }
        throw new Error(
          'Bot accounts cannot read history of private numeric channels via MTProto unless connected with Phone + OTP (User Session). Switch to Phone + OTP under 2GB+ Stream, or connect via Bot & Webhook for new posts.'
        );
      }

      throw err;
    }
  }

  throw new Error('Unable to connect to Telegram MTProto.');
}

export async function syncChannelViaMtproto(channelInput: string): Promise<{
  channel: ChannelConfig;
  videos: VideoItem[];
}> {
  const normalized = normalizeChannelInput(channelInput);
  if (!normalized.valid) {
    throw new Error(normalized.error);
  }

  const creds = getMtprotoCredentials();
  const { client, entity } = await resolveChannelEntityWithRetry(normalized.handle, creds);

  let channelTitle = normalized.handle;
  let channelHandle = normalized.handle;
  const channelDescription = `Connected via Telegram MTProto (${normalized.handle}).`;
  let subscriberLabel: string | undefined;
  let username: string | undefined;
  let botApiChatId: number | undefined;

  if (entity instanceof Api.Channel) {
    channelTitle = entity.title || normalized.handle;
    username = entity.username || undefined;
    channelHandle = entity.username ? `@${entity.username}` : normalized.handle;
    botApiChatId = Number(`-100${entity.id.toString()}`);
    if (entity.participantsCount) {
      subscriberLabel = `${entity.participantsCount.toLocaleString()} members`;
    }
  } else if (entity instanceof Api.Chat) {
    channelTitle = entity.title || normalized.handle;
    botApiChatId = -Number(entity.id.toString());
  }

  const isBotAccount = creds.mode === 'bot' || Boolean(await client.isBot().catch(() => false));
  let messages: Api.Message[] = [];

  if (isBotAccount) {
    const candidateIds = await collectBotCandidateMessageIds({
      username,
      channelId: botApiChatId,
      channelHandle,
      botToken: creds.botToken,
    });
    if (candidateIds.length > 0) {
      messages = await withTimeout(
        client.getMessages(entity, { ids: candidateIds }),
        25000,
        'Fetching Telegram channel messages timed out (TIMEOUT).'
      );
    }
  } else {
    try {
      messages = await withTimeout(
        client.getMessages(entity, { limit: 100 }),
        25000,
        'Fetching Telegram channel history timed out (TIMEOUT).'
      );
    } catch (err) {
      if (isMtprotoTimeoutOrConnectionError(err)) {
        resetMtprotoSocketOnly();
        const freshClient = await getConnectedMtprotoClient();
        messages = await withTimeout(
          freshClient.getMessages(entity, { limit: 100 }),
          25000,
          'Fetching Telegram channel history timed out (TIMEOUT).'
        );
      } else {
        throw err;
      }
    }
  }

  const channelParam = entity instanceof Api.Channel && entity.username
    ? entity.username
    : normalized.handle;

  const videos: VideoItem[] = [];
  for (const msg of messages) {
    if (!(msg instanceof Api.Message)) continue;
    const videoInfo = extractVideoDocFromMessage(msg);
    if (!videoInfo) continue;

    const rawCaption = msg.message || '';
    const parsed = parseTelegramCaption(rawCaption, videoInfo.fileName, 'Channel Uploads');
    const fileSizeBytes = Number(videoInfo.doc.size);

    const streamBase = `/api/telegram/mtproto/stream?channel=${encodeURIComponent(
      channelParam
    )}&msgId=${msg.id}`;

    const telegramLink =
      entity instanceof Api.Channel && entity.username
        ? `https://t.me/${entity.username}/${msg.id}`
        : undefined;

    getMsgCache().set(`${channelParam}:${msg.id}`, {
      message: msg,
      doc: videoInfo.doc,
      fileSize: fileSizeBytes,
      mimeType: videoInfo.mimeType,
      fileName: videoInfo.fileName,
      fetchedAt: Date.now(),
    });

    videos.push({
      id: `mtproto-${channelParam}-${msg.id}`,
      telegramMessageId: msg.id,
      title: parsed.title,
      synopsis: parsed.synopsis,
      rawCaption: rawCaption || videoInfo.fileName || parsed.title,
      category: parsed.category,
      tags: parsed.tags,
      season: parsed.season,
      episode: parsed.episode,
      year: parsed.year,
      quality:
        parsed.quality ||
        (videoInfo.height && videoInfo.height >= 2160
          ? '4K'
          : videoInfo.height && videoInfo.height >= 1080
          ? '1080P'
          : videoInfo.height && videoInfo.height >= 720
          ? '720P'
          : 'HD'),
      durationSeconds: videoInfo.durationSeconds,
      durationLabel:
        videoInfo.durationSeconds > 0 ? formatDuration(videoInfo.durationSeconds) : 'Stream',
      fileSizeBytes,
      fileSizeLabel: formatFileSize(fileSizeBytes),
      thumbnailUrl: videoInfo.hasThumb ? `${streamBase}&kind=thumb` : '/posters/neon-monsoon.jpg',
      videoUrl: streamBase,
      sourceType: 'telegram-mtproto',
      telegramLink,
      publishedAt: new Date((msg.date || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
      channelName: channelTitle,
    });
  }

  return {
    channel: {
      channelHandle,
      channelTitle,
      channelDescription,
      subscriberLabel,
      syncMode: 'mtproto',
      lastSyncedAt: new Date().toISOString(),
    },
    videos,
  };
}

async function getCachedOrFetchMessage(
  client: TelegramClient,
  channel: string,
  msgId: number,
  forceRefresh = false
): Promise<CachedMtprotoMessage> {
  const key = `${channel}:${msgId}`;
  const existing = getMsgCache().get(key);
  if (!forceRefresh && existing && Date.now() - existing.fetchedAt < MSG_CACHE_TTL_MS) {
    return existing;
  }

  const entity = await withTimeout(
    client.getEntity(resolveEntityTarget(channel)),
    20000,
    'Resolving Telegram channel timed out (TIMEOUT).'
  );
  const messages = await withTimeout(
    client.getMessages(entity, { ids: [msgId] }),
    20000,
    'Fetching Telegram message metadata timed out (TIMEOUT).'
  );
  const msg = messages[0];
  if (!(msg instanceof Api.Message)) {
    const creds = getMtprotoCredentials();
    if (creds.mode === 'bot') {
      throw new Error(
        'Your Telegram Bot could not access this video. Make sure the Bot is an Admin of the channel, or sign in with Phone + OTP under Channel Settings → 2GB+ Stream to play from any channel.'
      );
    }
    throw new Error('Telegram message could not be found via MTProto.');
  }

  const videoInfo = extractVideoDocFromMessage(msg);
  if (!videoInfo) {
    throw new Error('This Telegram message does not contain a streamable video.');
  }

  const entry: CachedMtprotoMessage = {
    message: msg,
    doc: videoInfo.doc,
    fileSize: Number(videoInfo.doc.size),
    mimeType: videoInfo.mimeType,
    fileName: videoInfo.fileName,
    fetchedAt: Date.now(),
  };
  getMsgCache().set(key, entry);
  return entry;
}

async function fetchAlignedDocChunkDirect(params: {
  client: TelegramClient;
  channel: string;
  msgId: number;
  cached: CachedMtprotoMessage;
  alignedOffset: number;
}): Promise<{
  bytes: Buffer;
  client: TelegramClient;
  cached: CachedMtprotoMessage;
}> {
  let activeClient = params.client;
  let activeCached = params.cached;
  let activeDcId = activeCached.doc.dcId;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const doc = activeCached.doc;
      const sender = await withTimeout(
        activeClient.getSender(activeDcId),
        18000,
        'Connecting to Telegram media DC timed out (TIMEOUT).'
      );
      const location = new Api.InputDocumentFileLocation({
        id: doc.id,
        accessHash: doc.accessHash,
        fileReference: doc.fileReference,
        thumbSize: '',
      });
      const result = await withTimeout(
        activeClient.invokeWithSender(
          new Api.upload.GetFile({
            location,
            offset: helpers.returnBigInt(params.alignedOffset),
            limit: CHUNK_SIZE_BYTES,
          }),
          sender
        ),
        22000,
        'Downloading Telegram video chunk timed out (TIMEOUT).'
      );

      if (result instanceof Api.upload.FileCdnRedirect) {
        throw new Error('Telegram CDN redirect is not supported for this file.');
      }
      const rawBytes = (result as Api.upload.File).bytes;
      const bytes = Buffer.isBuffer(rawBytes) ? rawBytes : Buffer.from(rawBytes);
      return { bytes, client: activeClient, cached: activeCached };
    } catch (err: unknown) {
      const anyErr = err as { errorMessage?: string; message?: string; newDc?: number };
      const msg = `${anyErr.errorMessage || ''} ${anyErr.message || ''} ${String(err)}`;

      const migrateMatch = msg.match(/FILE_MIGRATE_(\d+)/i);
      if (typeof anyErr.newDc === 'number') {
        activeDcId = anyErr.newDc;
        continue;
      }
      if (migrateMatch) {
        activeDcId = Number.parseInt(migrateMatch[1], 10);
        continue;
      }

      if (
        msg.includes('FILE_REFERENCE_EXPIRED') ||
        msg.includes('FILEREF_UPGRADE_NEEDED')
      ) {
        activeCached = await getCachedOrFetchMessage(
          activeClient,
          params.channel,
          params.msgId,
          true
        );
        activeDcId = activeCached.doc.dcId;
        continue;
      }

      if (attempt < 2 && isMtprotoTimeoutOrConnectionError(err)) {
        resetMtprotoSocketOnly();
        activeClient = await getConnectedMtprotoClient();
        continue;
      }

      throw err;
    }
  }

  throw new Error('Unable to download Telegram video chunk.');
}

function getAlignedDocChunk(params: {
  client: TelegramClient;
  channel: string;
  msgId: number;
  cached: CachedMtprotoMessage;
  alignedOffset: number;
}): Promise<{
  bytes: Buffer;
  client: TelegramClient;
  cached: CachedMtprotoMessage;
}> {
  const chunkKey = `${params.channel}:${params.msgId}:${params.alignedOffset}`;
  const cachedBytes = getCachedChunk(chunkKey);
  if (cachedBytes) {
    return Promise.resolve({
      bytes: cachedBytes,
      client: params.client,
      cached: params.cached,
    });
  }

  const inflightMap = getInflightChunkMap();
  const inflight = inflightMap.get(chunkKey);
  if (inflight) {
    return inflight;
  }

  const promise = fetchAlignedDocChunkDirect(params)
    .then((res) => {
      putCachedChunk(chunkKey, res.bytes);
      return res;
    })
    .finally(() => {
      inflightMap.delete(chunkKey);
    });

  inflightMap.set(chunkKey, promise);
  return promise;
}

function warmAheadChunks(params: {
  client: TelegramClient;
  channel: string;
  msgId: number;
  cached: CachedMtprotoMessage;
  nextOffset: number;
  rangeEnd: number;
  fileSize: number;
}): void {
  const maxEnd = Math.min(params.rangeEnd, params.fileSize - 1);
  let aligned = Math.floor(params.nextOffset / CHUNK_SIZE_BYTES) * CHUNK_SIZE_BYTES;
  for (let i = 0; i < PREFETCH_AHEAD_CHUNKS; i += 1) {
    if (aligned > maxEnd || aligned >= params.fileSize) break;
    const key = `${params.channel}:${params.msgId}:${aligned}`;
    if (!getCachedChunk(key) && !getInflightChunkMap().has(key)) {
      getAlignedDocChunk({
        client: params.client,
        channel: params.channel,
        msgId: params.msgId,
        cached: params.cached,
        alignedOffset: aligned,
      }).catch(() => {
        // Ignore background prefetch errors; active pull() handles retries cleanly
      });
    }
    aligned += CHUNK_SIZE_BYTES;
  }
}

export async function streamMtprotoMessageMedia(params: {
  channel: string;
  msgId: number;
  kind: 'video' | 'thumb';
  rangeHeader: string | null;
  signal: AbortSignal;
}): Promise<{
  status: number;
  headers: Headers;
  body: ReadableStream<Uint8Array> | Buffer;
}> {
  let client = await getConnectedMtprotoClient();
  let cached: CachedMtprotoMessage;
  try {
    cached = await getCachedOrFetchMessage(client, params.channel, params.msgId);
  } catch (err) {
    if (isMtprotoTimeoutOrConnectionError(err)) {
      resetMtprotoSocketOnly();
      client = await getConnectedMtprotoClient();
      cached = await getCachedOrFetchMessage(client, params.channel, params.msgId, true);
    } else {
      throw err;
    }
  }

  if (params.kind === 'thumb') {
    const thumbs = cached.doc.thumbs || [];
    const thumbIndex = Math.max(0, thumbs.length - 1);
    let buf: string | Buffer | undefined;
    try {
      buf = await withTimeout(
        client.downloadMedia(cached.message, { thumb: thumbIndex }),
        20000,
        'Downloading Telegram thumbnail timed out (TIMEOUT).'
      );
    } catch (err) {
      if (isMtprotoTimeoutOrConnectionError(err)) {
        resetMtprotoSocketOnly();
        client = await getConnectedMtprotoClient();
        buf = await withTimeout(
          client.downloadMedia(cached.message, { thumb: thumbIndex }),
          20000,
          'Downloading Telegram thumbnail timed out (TIMEOUT).'
        );
      } else {
        throw err;
      }
    }
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      throw new Error('No thumbnail available for this video.');
    }
    const headers = new Headers({
      'Content-Type': 'image/jpeg',
      'Content-Length': String(buf.length),
      'Cache-Control': 'private, max-age=3600',
    });
    return { status: 200, headers, body: buf };
  }

  const fileSize = cached.fileSize;
  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    throw new Error('Video file size is unavailable from Telegram.');
  }

  let start = 0;
  let end = fileSize - 1;
  let isRange = false;

  if (params.rangeHeader && params.rangeHeader.startsWith('bytes=')) {
    const spec = params.rangeHeader.replace(/^bytes=/, '').split(',')[0].trim();
    const [rawStart, rawEnd] = spec.split('-');
    if (rawStart === '' && rawEnd) {
      const suffixLen = Number.parseInt(rawEnd, 10);
      if (Number.isFinite(suffixLen) && suffixLen > 0) {
        start = Math.max(0, fileSize - suffixLen);
        end = fileSize - 1;
        isRange = true;
      }
    } else {
      const parsedStart = Number.parseInt(rawStart, 10);
      const parsedEnd = rawEnd ? Number.parseInt(rawEnd, 10) : fileSize - 1;
      if (Number.isFinite(parsedStart) && parsedStart >= 0 && parsedStart < fileSize) {
        start = parsedStart;
        end = Number.isFinite(parsedEnd) ? Math.min(fileSize - 1, parsedEnd) : fileSize - 1;
        if (end >= start) isRange = true;
      }
    }
  }

  const contentLength = end - start + 1;

  // Pre-fetch ONLY the first 256 KB chunk BEFORE returning HTTP 200/206 so TTFB is as fast as possible
  let remaining = contentLength;
  let currentOffset = start;
  const firstAlignedOffset = Math.floor(currentOffset / CHUNK_SIZE_BYTES) * CHUNK_SIZE_BYTES;
  const firstSkip = currentOffset - firstAlignedOffset;

  const firstRes = await getAlignedDocChunk({
    client,
    channel: params.channel,
    msgId: params.msgId,
    cached,
    alignedOffset: firstAlignedOffset,
  });
  client = firstRes.client;
  cached = firstRes.cached;

  const firstAvailable = firstRes.bytes.subarray(firstSkip);
  const firstSlice =
    firstAvailable.length > remaining ? firstAvailable.subarray(0, remaining) : firstAvailable;

  remaining -= firstSlice.length;
  currentOffset += firstSlice.length;

  const headers = new Headers({
    'Content-Type': cached.mimeType,
    'Content-Length': String(contentLength),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=1800',
  });
  if (isRange) {
    headers.set('Content-Range', `bytes ${start}-${end}/${fileSize}`);
  }

  let firstPushed = false;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (closed || params.signal.aborted) {
          closed = true;
          return;
        }

        if (!firstPushed) {
          firstPushed = true;
          if (firstSlice.length > 0) {
            controller.enqueue(new Uint8Array(firstSlice));
          }
          if (remaining <= 0 || firstRes.bytes.length < CHUNK_SIZE_BYTES) {
            closed = true;
            try {
              controller.close();
            } catch {
              // ignore
            }
          } else {
            // Start non-blocking read-ahead ONLY after chunk #0 has been sent to the browser
            warmAheadChunks({
              client,
              channel: params.channel,
              msgId: params.msgId,
              cached,
              nextOffset: firstAlignedOffset + CHUNK_SIZE_BYTES,
              rangeEnd: end,
              fileSize,
            });
          }
          return;
        }

        if (remaining <= 0) {
          closed = true;
          try {
            controller.close();
          } catch {
            // ignore
          }
          return;
        }

        try {
          const alignedOffset = Math.floor(currentOffset / CHUNK_SIZE_BYTES) * CHUNK_SIZE_BYTES;
          const skip = currentOffset - alignedOffset;

          if (remaining > CHUNK_SIZE_BYTES - skip) {
            warmAheadChunks({
              client,
              channel: params.channel,
              msgId: params.msgId,
              cached,
              nextOffset: alignedOffset + CHUNK_SIZE_BYTES,
              rangeEnd: end,
              fileSize,
            });
          }

          const chunkRes = await getAlignedDocChunk({
            client,
            channel: params.channel,
            msgId: params.msgId,
            cached,
            alignedOffset,
          });
          client = chunkRes.client;
          cached = chunkRes.cached;

          if (closed || params.signal.aborted) return;

          const available = chunkRes.bytes.subarray(skip);
          if (available.length === 0) {
            closed = true;
            controller.close();
            return;
          }

          const slice = available.length > remaining ? available.subarray(0, remaining) : available;
          controller.enqueue(new Uint8Array(slice));
          remaining -= slice.length;
          currentOffset += slice.length;

          if (remaining <= 0 || chunkRes.bytes.length < CHUNK_SIZE_BYTES) {
            closed = true;
            controller.close();
          }
        } catch (err) {
          closed = true;
          if (!params.signal.aborted) {
            try {
              controller.error(err);
            } catch {
              // ignore
            }
          }
        }
      },
      cancel() {
        closed = true;
      },
    },
    { highWaterMark: 4 }
  );

  return {
    status: isRange ? 206 : 200,
    headers,
    body: stream,
  };
}

export async function warmMtprotoVideo(params: {
  channel: string;
  msgId: number;
}): Promise<void> {
  if (!getMtprotoStatus().connected) return;
  if (!globalMtproto.__teleflixMtprotoWarmedVideos) {
    globalMtproto.__teleflixMtprotoWarmedVideos = new Map();
  }
  const warmKey = `${params.channel}:${params.msgId}`;
  const lastWarmed = globalMtproto.__teleflixMtprotoWarmedVideos.get(warmKey);
  if (lastWarmed && Date.now() - lastWarmed < 5 * 60 * 1000) {
    return;
  }
  globalMtproto.__teleflixMtprotoWarmedVideos.set(warmKey, Date.now());

  try {
    const client = await getConnectedMtprotoClient();
    const cached = await getCachedOrFetchMessage(client, params.channel, params.msgId);
    const fileSize = cached.fileSize;
    if (!Number.isFinite(fileSize) || fileSize <= 0) return;

    // Warm byte 0..256KB (header/EBML/ftyp)
    await getAlignedDocChunk({
      client,
      channel: params.channel,
      msgId: params.msgId,
      cached,
      alignedOffset: 0,
    });

    // Warm tail chunk (contains MKV Cues / MP4 moov atom when at EOF) so playback starts without tail stall
    const tailOffset =
      Math.floor(Math.max(0, fileSize - CHUNK_SIZE_BYTES) / CHUNK_SIZE_BYTES) * CHUNK_SIZE_BYTES;
    if (tailOffset > 0) {
      await getAlignedDocChunk({
        client,
        channel: params.channel,
        msgId: params.msgId,
        cached,
        alignedOffset: tailOffset,
      });
    }
  } catch {
    globalMtproto.__teleflixMtprotoWarmedVideos.delete(warmKey);
  }
}

export async function warmMtprotoVideosInBackground(videos: VideoItem[]): Promise<void> {
  if (!getMtprotoStatus().connected) return;
  const targets = videos
    .filter((v) => v.sourceType === 'telegram-mtproto' && v.videoUrl.includes('channel='))
    .slice(0, 2);

  for (const v of targets) {
    try {
      const urlObj = new URL(v.videoUrl, 'http://localhost');
      const channel = urlObj.searchParams.get('channel') || '';
      const msgId = Number.parseInt(urlObj.searchParams.get('msgId') || '0', 10);
      if (channel && Number.isFinite(msgId) && msgId > 0) {
        await warmMtprotoVideo({ channel, msgId });
      }
    } catch {
      // ignore invalid entries
    }
  }
}
