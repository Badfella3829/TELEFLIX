import crypto from 'node:crypto';
import { redactSensitiveTokens } from './security';
import { readStorageJson, writeStorageJson } from './storage-dir';

export type ActivityCategory = 'stream' | 'sync' | 'webhook' | 'auth' | 'catalog';
export type ActivityStatus = 'ok' | 'warn' | 'error';

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  category: ActivityCategory;
  status: ActivityStatus;
  action: string;
  detail: string;
  channel?: string;
  httpStatus?: number;
  durationMs?: number;
}

const LOGS_FILE = 'teleflix-logs.json';
const MAX_LOG_ENTRIES = 200;

const globalLogs = globalThis as typeof globalThis & {
  __teleflixLogsCache?: ActivityLogEntry[];
};

async function ensureLogsLoaded(): Promise<ActivityLogEntry[]> {
  if (globalLogs.__teleflixLogsCache) {
    return globalLogs.__teleflixLogsCache;
  }
  const stored = await readStorageJson<ActivityLogEntry[]>(LOGS_FILE);
  const clean = Array.isArray(stored) ? stored.slice(0, MAX_LOG_ENTRIES) : [];
  globalLogs.__teleflixLogsCache = clean;
  return clean;
}

export async function recordActivityLog(input: {
  category: ActivityCategory;
  status: ActivityStatus;
  action: string;
  detail: string;
  channel?: string;
  httpStatus?: number;
  durationMs?: number;
}): Promise<ActivityLogEntry> {
  const existing = await ensureLogsLoaded();
  const entry: ActivityLogEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    category: input.category,
    status: input.status,
    action: redactSensitiveTokens(input.action).slice(0, 120),
    detail: redactSensitiveTokens(input.detail).slice(0, 500),
    ...(input.channel ? { channel: redactSensitiveTokens(input.channel).slice(0, 80) } : {}),
    ...(typeof input.httpStatus === 'number' ? { httpStatus: input.httpStatus } : {}),
    ...(typeof input.durationMs === 'number'
      ? { durationMs: Math.max(0, Math.round(input.durationMs)) }
      : {}),
  };

  const next = [entry, ...existing].slice(0, MAX_LOG_ENTRIES);
  globalLogs.__teleflixLogsCache = next;
  writeStorageJson(LOGS_FILE, next).catch(() => {});
  return entry;
}

export async function getActivityLogs(options?: {
  category?: ActivityCategory;
  limit?: number;
}): Promise<ActivityLogEntry[]> {
  const logs = await ensureLogsLoaded();
  const filtered = options?.category
    ? logs.filter((l) => l.category === options.category)
    : logs;
  const limit = Math.min(MAX_LOG_ENTRIES, Math.max(1, options?.limit ?? 120));
  return filtered.slice(0, limit);
}

export async function clearActivityLogs(): Promise<void> {
  globalLogs.__teleflixLogsCache = [];
  await writeStorageJson(LOGS_FILE, []).catch(() => {});
}
