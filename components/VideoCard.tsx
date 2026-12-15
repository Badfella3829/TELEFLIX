'use client';

import React from 'react';
import { Check, Info, Play, Plus } from 'lucide-react';
import { VideoItem, WatchProgressEntry } from '@/lib/telegram-parser';
import MediaPoster from './MediaPoster';

interface VideoCardProps {
  video: VideoItem;
  progress?: WatchProgressEntry;
  inMyList: boolean;
  onPlay: (video: VideoItem) => void;
  onShowDetails: (video: VideoItem) => void;
  onToggleMyList: (videoId: string) => void;
}

export default function VideoCard({
  video,
  progress,
  inMyList,
  onPlay,
  onShowDetails,
  onToggleMyList,
}: VideoCardProps) {
  const episodeTag =
    video.season !== undefined && video.episode !== undefined
      ? `S${String(video.season).padStart(2, '0')}E${String(video.episode).padStart(2, '0')}`
      : null;

  const progressPct = progress ? Math.min(100, Math.max(0, progress.percent)) : 0;

  return (
    <article className="group flex flex-col bg-[#121216] border border-white/8 rounded-lg overflow-hidden transition-transform duration-200 ease-out hover:-translate-y-0.5 hover:border-white/20">
      {/* Primary clickable thumbnail trigger */}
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

        {/* Subtle bottom scrim */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent opacity-80 group-hover:opacity-95 transition-opacity"
        />

        {/* Center play icon on hover / focus */}
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150"
        >
          <span className="w-11 h-11 rounded-full bg-[#E50914] text-white flex items-center justify-center shadow-lg">
            <Play className="w-5 h-5 fill-current ml-0.5" />
          </span>
        </span>

        {/* Bottom-right duration readout (unboxed tabular text over scrim) */}
        <span className="absolute bottom-2.5 right-2.5 font-mono text-[11px] font-medium text-zinc-200 tabular-nums bg-black/75 px-1.5 py-0.5 rounded">
          {video.durationLabel}
        </span>

        {/* Watch progress bar */}
        {progressPct > 1 && (
          <div
            aria-hidden="true"
            className="absolute bottom-0 inset-x-0 h-1 bg-white/20"
          >
            <div
              className="h-full bg-[#E50914]"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </button>

      {/* Card body: direct title + clean unboxed metadata + action buttons */}
      <div className="p-3.5 flex flex-col flex-1 justify-between gap-2.5">
        <div>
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
          </p>
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-white/6">
          <button
            type="button"
            onClick={() => onShowDetails(video)}
            aria-label={`More info about ${video.title}`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white transition-colors py-1 px-1.5 -ml-1.5 rounded cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50914]"
          >
            <Info className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Details</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleMyList(video.id)}
            aria-label={inMyList ? `Remove ${video.title} from My List` : `Add ${video.title} to My List`}
            aria-pressed={inMyList}
            className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-white transition-colors py-1 px-1.5 -mr-1.5 rounded cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50914]"
          >
            {inMyList ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#E50914]" aria-hidden="true" />
                <span className="text-zinc-200">Saved</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>My List</span>
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
}
