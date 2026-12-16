export interface PublicVideoItem {
  id: string;
  title: string;
  synopsis: string;
  category: string;
  tags: string[];
  season?: number;
  episode?: number;
  year?: number;
  quality?: string;
  durationSeconds: number;
  durationLabel: string;
  fileSizeBytes?: number;
  fileSizeLabel?: string;
  thumbnailUrl: string;
  videoUrl: string;
  publishedAt: string;
}

export interface VideoItem extends PublicVideoItem {
  telegramMessageId?: number;
  rawCaption: string;
  sourceType: 'demo' | 'telegram-public' | 'telegram-bot' | 'telegram-mtproto';
  telegramLink?: string;
  telegramFileId?: string;
  channelName: string;
  playableNotice?: string;
}

export interface ChannelConfig {
  channelHandle: string;
  channelTitle: string;
  channelDescription: string;
  subscriberLabel?: string;
  syncMode: 'demo' | 'public' | 'bot' | 'mtproto';
  lastSyncedAt: string;
}

export interface WatchProgressEntry {
  videoId: string;
  currentTime: number;
  duration: number;
  percent: number;
  updatedAt: string;
}

export interface Swimlane<T extends PublicVideoItem = PublicVideoItem> {
  id: string;
  title: string;
  subtitle?: string;
  videos: T[];
}

export interface ParsedCaptionMetadata {
  title: string;
  synopsis: string;
  category: string;
  tags: string[];
  season?: number;
  episode?: number;
  year?: number;
  quality?: string;
}

const CATEGORY_KEYWORDS: Array<{ category: string; keywords: string[] }> = [
  {
    category: 'Series & Episodes',
    keywords: ['series', 'episode', 'season', 'webseries', 'anime', 'drama', 'show'],
  },
  {
    category: 'Movies & Cinema',
    keywords: ['movie', 'film', 'cinema', 'thriller', 'action', 'scifi', 'sci-fi', 'bollywood', 'hollywood', 'noir'],
  },
  {
    category: 'Documentaries',
    keywords: ['doc', 'documentary', 'expedition', 'nature', 'history', 'culinary', 'space', 'science'],
  },
  {
    category: 'Music & Studio',
    keywords: ['music', 'synth', 'audio', 'concert', 'studio', 'live', 'session'],
  },
  {
    category: 'Tech & Tutorials',
    keywords: ['tutorial', 'course', 'coding', 'dev', 'tech', 'lecture', 'guide', 'howto'],
  },
];

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/&nbsp;/g, ' ');
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationBadge(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Short Clip';
  const mins = Math.floor(seconds / 60);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs > 0) return `${hrs}h ${remMins}m`;
  if (mins > 0) return `${mins}m`;
  return `${Math.max(1, Math.round(seconds))}s`;
}

export function formatFileSize(bytes?: number): string | undefined {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return undefined;
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}

export function parseDurationLabelToSeconds(label: string): number {
  const clean = label.trim();
  const parts = clean.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function cleanFileNameToTitle(fileName?: string): string {
  if (!fileName) return 'Untitled Channel Upload';
  const withoutExt = fileName.replace(/\.[a-zA-Z0-9]{2,5}$/, '');
  const spaced = withoutExt.replace(/[._-]+/g, ' ');
  const withoutTags = spaced
    .replace(/\b(2160p|1080p|720p|480p|4k|hd|uhd|webrip|bluray|x264|x265|hevc|aac)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return withoutTags || 'Untitled Channel Upload';
}

export function parseTelegramCaption(
  rawCaption: string,
  fileName?: string,
  fallbackCategory = 'Channel Uploads'
): ParsedCaptionMetadata {
  const normalizedFileName = (fileName || '').replace(/[._-]+/g, ' ');
  const combinedSource = [rawCaption || '', normalizedFileName].join(' ');

  // Extract hashtags
  const hashtagMatches = rawCaption.match(/#[A-Za-z0-9_]+/g) || [];
  const tags = Array.from(
    new Set(
      hashtagMatches
        .map((t) => t.slice(1))
        .filter((t) => t.length > 1 && t.length <= 28)
    )
  ).slice(0, 6);

  // Extract quality token
  const qualityMatch = combinedSource.match(/\b(4K|2160p|1080p|720p|480p|HDR)\b/i);
  const quality = qualityMatch ? qualityMatch[1].toUpperCase() : undefined;

  // Extract year
  const yearMatch = combinedSource.match(/(?:\(|\[|\b)(19\d{2}|20[0-3]\d)(?:\)|\]|\b)/);
  const year = yearMatch ? Number.parseInt(yearMatch[1], 10) : undefined;

  // Extract Season & Episode
  let season: number | undefined;
  let episode: number | undefined;

  const seMatch = combinedSource.match(/\bS(\d{1,2})\s*[-_. ]?\s*E(\d{1,3})\b/i);
  const wordSeMatch = combinedSource.match(/\bSeason\s+(\d{1,2})\s*(?:Episode|Ep)\s*(\d{1,3})\b/i);
  const epOnlyMatch = combinedSource.match(/\b(?:Episode|Ep)\s*[-:.#]?\s*(\d{1,3})\b/i);

  if (seMatch) {
    season = Number.parseInt(seMatch[1], 10);
    episode = Number.parseInt(seMatch[2], 10);
  } else if (wordSeMatch) {
    season = Number.parseInt(wordSeMatch[1], 10);
    episode = Number.parseInt(wordSeMatch[2], 10);
  } else if (epOnlyMatch) {
    episode = Number.parseInt(epOnlyMatch[1], 10);
    season = 1;
  }

  // Split caption lines cleanly
  const lines = rawCaption
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let rawTitleLine = '';
  const synopsisLines: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const withoutHashes = line.replace(/#[A-Za-z0-9_]+/g, '').trim();
    if (!rawTitleLine && withoutHashes.length > 0) {
      rawTitleLine = withoutHashes;
    } else if (withoutHashes.length > 0) {
      synopsisLines.push(withoutHashes);
    }
  }

  let title = rawTitleLine || cleanFileNameToTitle(fileName);
  // Strip common Telegram prefix labels like "Title:" or "Name:"
  title = title
    .replace(/^(?:title|name|movie|video|episode)\s*:\s*/i, '')
    .replace(/^[\u{1F300}-\u{1FAFF}\u2600-\u27BF]+\s*/u, '')
    .trim();

  if (title.length > 90) {
    const sentenceCut = title.slice(0, 88).lastIndexOf(' ');
    title = `${title.slice(0, sentenceCut > 30 ? sentenceCut : 85).trim()}...`;
  }

  const synopsis =
    synopsisLines.join(' ').trim() ||
    (rawCaption.trim() && rawCaption.trim() !== title
      ? rawCaption.replace(/#[A-Za-z0-9_]+/g, '').trim()
      : 'Stream in widescreen cinema quality.');

  // Infer category
  let category = fallbackCategory;
  const searchSpace = `${tags.join(' ')} ${rawCaption} ${fileName || ''}`.toLowerCase();

  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.keywords.some((kw) => searchSpace.includes(kw))) {
      category = rule.category;
      break;
    }
  }
  if (category === fallbackCategory && (season !== undefined || episode !== undefined)) {
    category = 'Series & Episodes';
  }

  return {
    title: title || 'Untitled Channel Upload',
    synopsis,
    category,
    tags,
    season,
    episode,
    year,
    quality,
  };
}

export function normalizeChannelInput(
  input: string
): { valid: true; handle: string; isNumericId: boolean; publicUrl?: string } | { valid: false; error: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter a Telegram channel @username, t.me link, or channel ID.' };
  }

  // Private channel post/chat link e.g. https://t.me/c/5995382685 or https://t.me/c/5995382685/12
  const privateLinkMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/c\/(\d{5,18})(?:\/\d+)*\/?(?:[?#].*)?$/i
  );
  if (privateLinkMatch) {
    return {
      valid: true,
      handle: `-100${privateLinkMatch[1]}`,
      isNumericId: true,
    };
  }

  // Numeric supergroup/channel ID: -1001234567890, 1001234567890 (missing '-'), or bare 1234567890
  if (/^-100\d{5,18}$/.test(trimmed)) {
    return { valid: true, handle: trimmed, isNumericId: true };
  }
  if (/^100\d{5,18}$/.test(trimmed)) {
    return { valid: true, handle: `-${trimmed}`, isNumericId: true };
  }
  if (/^\d{6,16}$/.test(trimmed)) {
    return { valid: true, handle: `-100${trimmed}`, isNumericId: true };
  }

  let username = trimmed;
  // Support t.me/s/username or t.me/username or telegram.me/username
  const urlMatch = trimmed.match(/^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]{5,32})(?:\/.*)?$/i);
  if (urlMatch) {
    username = urlMatch[1];
  } else if (username.startsWith('@')) {
    username = username.slice(1);
  }

  if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(username)) {
    return {
      valid: false,
      error: 'Enter a valid Telegram username (e.g. @mychannel or t.me/mychannel) or numeric -100... channel ID.',
    };
  }

  return {
    valid: true,
    handle: `@${username}`,
    isNumericId: false,
    publicUrl: `https://t.me/s/${username}`,
  };
}

export function isValidSafeMediaUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (
    trimmed.startsWith('/posters/') ||
    trimmed.startsWith('/videos/') ||
    trimmed.startsWith('/api/telegram/media') ||
    trimmed.startsWith('/api/telegram/mtproto/stream') ||
    trimmed.startsWith('/api/telegram/public-media')
  ) {
    return !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::' ||
      host === '::1' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isTelegramCdnUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase();
    return /(^|\.)(telesco\.pe|cdn-telegram\.org|telegram\.org|t\.me)$/i.test(host);
  } catch {
    return false;
  }
}

export function isValidTelegramPostLink(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return host === 't.me' || host === 'telegram.me';
  } catch {
    return false;
  }
}

export function extractTelegramPostPath(telegramLink?: string): string | null {
  if (!telegramLink) return null;
  const match = telegramLink.match(
    /^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]{4,32}\/\d{1,12})(?:[?#].*)?$/i
  );
  return match ? match[1] : null;
}

export function getPlayableVideoUrl(
  video: Pick<VideoItem, 'videoUrl'> & Partial<Pick<VideoItem, 'sourceType' | 'telegramLink'>>
): string {
  const raw = (video.videoUrl || '').trim();
  if (raw.startsWith('/videos/') || raw.startsWith('/api/telegram/')) {
    return raw;
  }

  const postPath = extractTelegramPostPath(video.telegramLink);
  if (video.sourceType === 'telegram-public' || isTelegramCdnUrl(raw)) {
    const params = new URLSearchParams({ kind: 'video' });
    if (postPath) params.set('post', postPath);
    if (raw && isTelegramCdnUrl(raw)) params.set('url', raw);
    if (postPath || (raw && isTelegramCdnUrl(raw))) {
      return `/api/telegram/public-media?${params.toString()}`;
    }
  }

  return raw;
}

export function getProxiedThumbUrl(thumbnailUrl: string, telegramLink?: string): string {
  const raw = (thumbnailUrl || '').trim();
  if (!raw || raw.startsWith('/posters/') || raw.startsWith('/api/telegram/')) {
    return raw;
  }
  if (isTelegramCdnUrl(raw)) {
    const params = new URLSearchParams({ kind: 'thumb', url: raw });
    const postPath = extractTelegramPostPath(telegramLink);
    if (postPath) params.set('post', postPath);
    return `/api/telegram/public-media?${params.toString()}`;
  }
  return raw;
}

export function parsePublicChannelHtml(
  html: string,
  channelUsername: string
): {
  channelTitle: string;
  channelDescription: string;
  subscriberLabel?: string;
  videos: VideoItem[];
} {
  const cleanHandle = channelUsername.startsWith('@') ? channelUsername.slice(1) : channelUsername;

  const titleMatch = html.match(/<div class="tgme_channel_info_header_title"[^>]*>([\s\S]*?)<\/div>/i);
  const channelTitle = titleMatch
    ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    : `@${cleanHandle}`;

  const descMatch = html.match(/<div class="tgme_channel_info_description"[^>]*>([\s\S]*?)<\/div>/i);
  const channelDescription = descMatch
    ? decodeHtmlEntities(descMatch[1].replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    : `Live video feed synced from @${cleanHandle}`;

  const subsMatch = html.match(/<div class="tgme_channel_info_counter"[^>]*>[\s\S]*?<span class="counter_value"[^>]*>([^<]+)<\/span>\s*<span class="counter_type"[^>]*>([^<]+)<\/span>/i);
  const subscriberLabel = subsMatch ? `${decodeHtmlEntities(subsMatch[1].trim())} ${decodeHtmlEntities(subsMatch[2].trim())}` : undefined;

  // Split by message blocks
  const blocks = html.split(/<div class="tgme_widget_message_wrap/i).slice(1);
  const videos: VideoItem[] = [];

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];

    // Check if this post contains a video player or video thumbnail
    const hasVideoWrap =
      block.includes('tgme_widget_message_video_wrap') ||
      block.includes('tgme_widget_message_video_player') ||
      block.includes('<video');

    if (!hasVideoWrap) continue;

    const postMatch = block.match(/data-post="([^"]+)"/i);
    const postPath = postMatch ? postMatch[1] : `${cleanHandle}/${i + 1}`;
    const msgIdNum = Number.parseInt(postPath.split('/').pop() || '0', 10) || undefined;

    const videoSrcMatch =
      block.match(/<video[^>]+src=["']([^"']+)["']/i) ||
      block.match(/<video[^>]*>[\s\S]*?<source[^>]+src=["']([^"']+)["']/i);
    const rawVideoUrl = videoSrcMatch ? decodeHtmlEntities(videoSrcMatch[1]) : '';
    const videoUrl = isValidSafeMediaUrl(rawVideoUrl) ? rawVideoUrl : '';

    const thumbMatch = block.match(
      /tgme_widget_message_video_thumb"[^>]*style=["'][^"']*background-image:\s*url\(["']?([^"')]+)["']?\)/i
    );
    const rawThumbUrl = thumbMatch ? decodeHtmlEntities(thumbMatch[1]) : '';
    const thumbnailUrl = isValidSafeMediaUrl(rawThumbUrl) ? rawThumbUrl : '/posters/neon-monsoon.jpg';

    const durMatch = block.match(/<time class="message_video_duration"[^>]*>([^<]+)<\/time>/i);
    const durationText = durMatch ? durMatch[1].trim() : '0:00';
    const durationSeconds = parseDurationLabelToSeconds(durationText);

    const timeMatch = block.match(/<time[^>]+datetime="([^"]+)"/i);
    const publishedAt = timeMatch ? timeMatch[1] : new Date().toISOString();

    const captionMatch = block.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const rawCaption = captionMatch
      ? decodeHtmlEntities(
          captionMatch[1]
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<[^>]+>/g, '')
            .trim()
        )
      : '';

    const parsed = parseTelegramCaption(rawCaption, undefined, 'Channel Uploads');

    const tooBigNotice = !videoUrl && block.includes('tgme_widget_message_video_player')
      ? 'Media exceeds Telegram web preview limit (20 MB). Connect 2GB+ MTProto Sync in Admin to stream directly.'
      : undefined;

    videos.push({
      id: `tg-${postPath.replace(/[^a-zA-Z0-9_-]/g, '-')}`,
      telegramMessageId: msgIdNum,
      title: parsed.title,
      synopsis: parsed.synopsis,
      rawCaption: rawCaption || parsed.title,
      category: parsed.category,
      tags: parsed.tags,
      season: parsed.season,
      episode: parsed.episode,
      year: parsed.year,
      quality: parsed.quality || 'HD',
      durationSeconds,
      durationLabel: durationSeconds > 0 ? formatDuration(durationSeconds) : 'Stream',
      thumbnailUrl,
      videoUrl,
      sourceType: 'telegram-public',
      telegramLink: `https://t.me/${postPath}`,
      publishedAt,
      channelName: channelTitle,
      playableNotice: tooBigNotice,
    });
  }

  // Show newest uploads first
  videos.reverse();

  return {
    channelTitle,
    channelDescription,
    subscriberLabel,
    videos,
  };
}

export function sanitizeVideoForPublic(video: VideoItem): PublicVideoItem {
  const cleanSynopsis =
    video.synopsis && !/\btelegram\b/i.test(video.synopsis)
      ? video.synopsis
      : 'Stream in widescreen cinema quality.';
  const cleanCategory =
    video.category === 'Channel Uploads' ? 'Featured' : video.category;

  return {
    id: video.id,
    title: video.title,
    synopsis: cleanSynopsis,
    category: cleanCategory,
    tags: video.tags,
    season: video.season,
    episode: video.episode,
    year: video.year,
    quality: video.quality,
    durationSeconds: video.durationSeconds,
    durationLabel: video.durationLabel,
    fileSizeBytes: video.fileSizeBytes,
    fileSizeLabel: video.fileSizeLabel,
    thumbnailUrl: getProxiedThumbUrl(video.thumbnailUrl, video.telegramLink),
    videoUrl: getPlayableVideoUrl(video),
    publishedAt: video.publishedAt,
  };
}

export function sanitizeVideosForPublic(videos: VideoItem[]): PublicVideoItem[] {
  return videos.map(sanitizeVideoForPublic);
}

export function groupVideosIntoSwimlanes<T extends PublicVideoItem>(
  videos: T[],
  progressMap: Record<string, WatchProgressEntry>,
  myListIds: string[]
): Swimlane<T>[] {
  const swimlanes: Swimlane<T>[] = [];

  // 1. Continue Watching
  const continueWatching = videos
    .filter((v) => {
      const p = progressMap[v.id];
      return p && p.percent > 2 && p.percent < 95;
    })
    .sort((a, b) => {
      const pa = progressMap[a.id]?.updatedAt || '';
      const pb = progressMap[b.id]?.updatedAt || '';
      return pb.localeCompare(pa);
    });

  if (continueWatching.length > 0) {
    swimlanes.push({
      id: 'continue-watching',
      title: 'Continue Watching',
      subtitle: 'Pick up right where you paused',
      videos: continueWatching,
    });
  }

  // 2. Latest Releases
  if (videos.length > 0) {
    swimlanes.push({
      id: 'latest-uploads',
      title: 'Latest Releases',
      subtitle: `${videos.length} ${videos.length === 1 ? 'title' : 'titles'}`,
      videos: [...videos].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
    });
  }

  // 3. My List
  const myListVideos = videos.filter((v) => myListIds.includes(v.id));
  if (myListVideos.length > 0) {
    swimlanes.push({
      id: 'my-list',
      title: 'My Watchlist',
      subtitle: 'Saved for later playback',
      videos: myListVideos,
    });
  }

  // 4. Category Swimlanes
  const byCategory = new Map<string, T[]>();
  for (const v of videos) {
    const bucket = byCategory.get(v.category) || [];
    bucket.push(v);
    byCategory.set(v.category, bucket);
  }

  for (const [category, items] of byCategory.entries()) {
    if (items.length > 0) {
      swimlanes.push({
        id: `cat-${category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        title: category,
        videos: items,
      });
    }
  }

  return swimlanes;
}
