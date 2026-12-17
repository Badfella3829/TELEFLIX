'use client';

import React, { useRef } from 'react';
import { Check, ChevronDown, Play, Plus } from 'lucide-react';
import { PublicVideoItem, WatchProgressEntry } from '@/lib/telegram-parser';
import MediaPoster from './MediaPoster';

const warmedCardIds = new Set<string>();

interface VideoCardProps {
  video: PublicVideoItem;
  progress?: WatchProgressEntry;
  inMyList: boolean;
  rank?: number;
  onPlay: (video: PublicVideoItem) => void;
  onShowDetails: (video: PublicVideoItem) => void;
  onToggleMyList: (videoId: string) => void;
}

export default function VideoCard({
  video,
  progress,
  inMyList,
  rank,
  onPlay,
  onShowDetails,
  onToggleMyList,
}: VideoCardProps) {
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const warmNow = () => {
    if (
      warmedCardIds.has(video.id) ||
      (!video.videoUrl.startsWith('/api/telegram/mtproto/stream') &&
        !video.videoUrl.startsWith('/api/telegram/public-media'))
    ) {
      return;
    }
    warmedCardIds.add(video.id);
    const sep = video.videoUrl.includes('?') ? '&' : '?';
    fetch(`${video.videoUrl}${sep}warm=1`).catch(() => {});
  };

  const scheduleWarm = () => {
    if (warmedCardIds.has(video.id)) return;
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(warmNow, 110);
  };

  const cancelWarm = () => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  const episodeTag =
    video.season !== undefined && video.episode !== undefined
      ? `S${String(video.season).padStart(2, '0')}E${String(video.episode).padStart(2, '0')}`
      : null;

  const progressPct = progress ? Math.min(100, Math.max(0, progress.percent)) : 0;

  return (
    <div
      className="flex items-stretch gap-1"
      onMouseEnter={scheduleWarm}
      onMouseLeave={cancelWarm}
      onPointerDown={warmNow}
      onFocus={scheduleWarm}
    >
      {rank !== undefined && (
        <span
          aria-hidden="true"
          className="font-display font-bold text-[5.2rem] sm:text-[6.2rem] leading-[0.82] tracking-tighter text-zinc-900 select-none self-end -mr-2 z-0 shrink-0 tabular-nums"
          style={{
            WebkitTextStroke: '2px rgba(255,255,255,0.38)',
          }}
        >
          {rank}
        </span>
      )}

      <article className="group relative z-10 flex-1 flex flex-col bg-[#141418] border border-white/8 rounded-md overflow-hidden transition-all duration-200 ease-out hover:scale-[1.03] hover:z-20 hover:border-white/25 hover:shadow-2xl hover:shadow-black/80">
        {/* Primary clickable widescreen thumbnail trigger */}
        <button
          type="button"
          onClick={() => onPlay(video)}
          aria-label={`Play ${video.title}`}
          className="relative aspect-video w-full overflow-hidden bg-[#0E0E12] text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50914]"
        >
          <MediaPoster
            src={video.thumbnailUrl}
            alt={video.title}
            title={video.title}
            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
          />

          {/* Cinematic bottom scrim */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent opacity-85 group-hover:opacity-95 transition-opacity"
          />

          {/* Center Netflix Play button on hover/focus */}
          <span
            aria-hidden="true"
            className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150"
          >
            <span className="w-12 h-12 rounded-full bg-white text-black flex items-center justify-center shadow-xl transition-transform duration-150 group-hover:scale-105">
              <Play className="w-5 h-5 fill-current ml-0.5" />
            </span>
          </span>

          {/* Bottom-right duration readout (clean tabular text over dark scrim) */}
          <span className="absolute bottom-2.5 right-2.5 font-mono text-[11px] font-medium text-zinc-100 tabular-nums drop-shadow">
            {video.durationLabel}
          </span>

          {/* Watch progress bar */}
          {progressPct > 1 && (
            <div
              aria-hidden="true"
              className="absolute bottom-0 inset-x-0 h-1 bg-white/25"
            >
              <div
                className="h-full bg-[#E50914]"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
        </button>

        {/* Netflix hover/quick action deck & unboxed metadata */}
        <div className="p-3.5 flex flex-col flex-1 justify-between gap-2.5">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onPlay(video)}
                  aria-label={`Play ${video.title}`}
                  className="w-8 h-8 rounded-full bg-white hover:bg-white/90 text-black flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current ml-0.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onToggleMyList(video.id)}
                  aria-label={inMyList ? `Remove ${video.title} from My List` : `Add ${video.title} to My List`}
                  aria-pressed={inMyList}
                  className="w-8 h-8 rounded-full bg-transparent hover:bg-white/15 border border-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  {inMyList ? (
                    <Check className="w-3.5 h-3.5 text-[#E50914]" aria-hidden="true" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={() => onShowDetails(video)}
                aria-label={`More info about ${video.title}`}
                className="w-8 h-8 rounded-full bg-transparent hover:bg-white/15 border border-white/25 text-zinc-200 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <h3 className="font-display text-sm sm:text-base font-semibold text-zinc-100 line-clamp-1 leading-snug">
              {video.title}
            </h3>
            <p className="mt-1 text-xs text-zinc-400 flex items-center gap-1.5 flex-wrap tabular-nums">
              <span>{video.category}</span>
              {episodeTag && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{episodeTag}</span>
                </>
              )}
              {video.quality && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{video.quality}</span>
                </>
              )}
              {video.fileSizeLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{video.fileSizeLabel}</span>
                </>
              )}
            </p>
          </div>
        </div>
      </article>
    </div>
  );
}
