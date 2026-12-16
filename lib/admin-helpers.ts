import { ChannelConfig, VideoItem } from './telegram-parser';

export interface CatalogPatchInput {
  title?: unknown;
  synopsis?: unknown;
  category?: unknown;
  quality?: unknown;
  year?: unknown;
  season?: unknown;
  episode?: unknown;
  tags?: unknown;
}

export interface ValidatedCatalogPatch {
  title?: string;
  synopsis?: string;
  category?: string;
  quality?: string;
  year?: number | undefined;
  season?: number | undefined;
  episode?: number | undefined;
  tags?: string[];
}

export function validateCatalogPatch(
  raw: CatalogPatchInput
): { ok: true; patch: ValidatedCatalogPatch } | { ok: false; error: string } {
  const patch: ValidatedCatalogPatch = {};

  if (raw.title !== undefined) {
    if (typeof raw.title !== 'string' || !raw.title.trim()) {
      return { ok: false, error: 'Title cannot be empty.' };
    }
    patch.title = raw.title.trim().slice(0, 140);
  }

  if (raw.synopsis !== undefined) {
    if (typeof raw.synopsis !== 'string') {
      return { ok: false, error: 'Invalid synopsis value.' };
    }
    patch.synopsis = raw.synopsis.trim().slice(0, 1200) || 'Stream in widescreen cinema quality.';
  }

  if (raw.category !== undefined) {
    if (typeof raw.category !== 'string' || !raw.category.trim()) {
      return { ok: false, error: 'Category cannot be empty.' };
    }
    patch.category = raw.category.trim().slice(0, 60);
  }

  if (raw.quality !== undefined) {
    if (typeof raw.quality !== 'string') {
      return { ok: false, error: 'Invalid quality label.' };
    }
    patch.quality = raw.quality.trim().toUpperCase().slice(0, 20) || 'HD';
  }

  if (raw.year !== undefined) {
    if (raw.year === null || raw.year === '') {
      patch.year = undefined;
    } else {
      const parsedYear = Number(raw.year);
      if (!Number.isInteger(parsedYear) || parsedYear < 1900 || parsedYear > 2100) {
        return { ok: false, error: 'Year must be between 1900 and 2100.' };
      }
      patch.year = parsedYear;
    }
  }

  if (raw.season !== undefined) {
    if (raw.season === null || raw.season === '') {
      patch.season = undefined;
    } else {
      const parsedSeason = Number(raw.season);
      if (!Number.isInteger(parsedSeason) || parsedSeason < 0 || parsedSeason > 999) {
        return { ok: false, error: 'Season must be a valid number.' };
      }
      patch.season = parsedSeason;
    }
  }

  if (raw.episode !== undefined) {
    if (raw.episode === null || raw.episode === '') {
      patch.episode = undefined;
    } else {
      const parsedEp = Number(raw.episode);
      if (!Number.isInteger(parsedEp) || parsedEp < 0 || parsedEp > 9999) {
        return { ok: false, error: 'Episode must be a valid number.' };
      }
      patch.episode = parsedEp;
    }
  }

  if (raw.tags !== undefined) {
    if (Array.isArray(raw.tags)) {
      patch.tags = raw.tags
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && t.length <= 28)
        .slice(0, 10);
    } else if (typeof raw.tags === 'string') {
      patch.tags = raw.tags
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && t.length <= 28)
        .slice(0, 10);
    } else {
      return { ok: false, error: 'Invalid tags format.' };
    }
  }

  return { ok: true, patch };
}

export function filterAdminCatalogVideos(
  videos: VideoItem[],
  query: string,
  categoryFilter: string
): VideoItem[] {
  const q = query.trim().toLowerCase();
  return videos.filter((v) => {
    if (categoryFilter && categoryFilter !== 'all' && v.category !== categoryFilter) {
      return false;
    }
    if (!q) return true;
    return (
      v.title.toLowerCase().includes(q) ||
      v.category.toLowerCase().includes(q) ||
      v.rawCaption.toLowerCase().includes(q) ||
      v.tags.some((t) => t.toLowerCase().includes(q)) ||
      (v.telegramMessageId ? String(v.telegramMessageId).includes(q) : false)
    );
  });
}

export function computeAdminMetrics(
  channel: ChannelConfig,
  videos: VideoItem[]
): {
  totalTitles: number;
  seriesCount: number;
  movieCount: number;
  totalBytes: number;
  totalDurationSeconds: number;
  mtprotoStreamCount: number;
  publicStreamCount: number;
  botStreamCount: number;
  syncModeLabel: string;
} {
  let seriesCount = 0;
  let movieCount = 0;
  let totalBytes = 0;
  let totalDurationSeconds = 0;
  let mtprotoStreamCount = 0;
  let publicStreamCount = 0;
  let botStreamCount = 0;

  for (const v of videos) {
    if (
      v.category === 'Series & Episodes' ||
      v.season !== undefined ||
      v.episode !== undefined
    ) {
      seriesCount += 1;
    } else if (v.category === 'Movies & Cinema' || v.category === 'Documentaries') {
      movieCount += 1;
    }

    if (typeof v.fileSizeBytes === 'number' && Number.isFinite(v.fileSizeBytes)) {
      totalBytes += v.fileSizeBytes;
    }
    if (typeof v.durationSeconds === 'number' && Number.isFinite(v.durationSeconds)) {
      totalDurationSeconds += v.durationSeconds;
    }

    if (v.sourceType === 'telegram-mtproto') mtprotoStreamCount += 1;
    else if (v.sourceType === 'telegram-public') publicStreamCount += 1;
    else if (v.sourceType === 'telegram-bot') botStreamCount += 1;
  }

  const syncModeLabel =
    channel.syncMode === 'mtproto'
      ? '2GB+ MTProto'
      : channel.syncMode === 'bot'
      ? 'Bot API'
      : channel.syncMode === 'public'
      ? 'Public Web'
      : 'Sample Catalog';

  return {
    totalTitles: videos.length,
    seriesCount,
    movieCount,
    totalBytes,
    totalDurationSeconds,
    mtprotoStreamCount,
    publicStreamCount,
    botStreamCount,
    syncModeLabel,
  };
}
