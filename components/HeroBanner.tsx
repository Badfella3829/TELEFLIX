'use client';

import React from 'react';
import { Check, Info, Play, Plus } from 'lucide-react';
import { VideoItem, WatchProgressEntry } from '@/lib/telegram-parser';
import MediaPoster from './MediaPoster';

interface HeroBannerProps {
  video: VideoItem | null;
  channelTitle: string;
  channelHandle: string;
  inMyList: boolean;
  progress?: WatchProgressEntry;
  onPlay: (video: VideoItem) => void;
  onShowDetails: (video: VideoItem) => void;
  onToggleMyList: (videoId: string) => void;
  onOpenConnect: () => void;
}

export default function HeroBanner({
  video,
  channelTitle,
  channelHandle,
  inMyList,
  progress,
  onPlay,
  onShowDetails,
  onToggleMyList,
  onOpenConnect,
}: HeroBannerProps) {
  if (!video) {
    return (
      <section className="relative pt-28 pb-16 px-4 sm:px-8 max-w-[1440px] mx-auto">
        <div className="rounded-xl border border-white/10 bg-[#121216] p-8 sm:p-12 max-w-2xl">
          <p className="text-xs font-medium text-zinc-400 mb-3">
            Connected Channel · {channelTitle} ({channelHandle})
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight text-balance mb-3">
            No videos found in this channel yet
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed mb-6">
            Upload a video to your Telegram channel or sync another public username or Bot Token to stream automatically here.
          </p>
          <button
            type="button"
            onClick={onOpenConnect}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-[#E50914] hover:bg-[#F6121D] rounded-md transition-colors cursor-pointer"
          >
            Configure Channel Sync
          </button>
        </div>
      </section>
    );
  }

  const episodeLabel =
    video.season !== undefined && video.episode !== undefined
      ? `S${String(video.season).padStart(2, '0')} E${String(video.episode).padStart(2, '0')}`
      : video.episode !== undefined
      ? `Episode ${video.episode}`
      : null;

  const metaParts = [
    video.category,
    episodeLabel,
    video.year ? String(video.year) : null,
    video.quality || null,
    video.durationLabel,
  ].filter(Boolean);

  const hasResume = Boolean(progress && progress.percent > 2 && progress.percent < 95);

  return (
    <section
      id="top"
      aria-label="Featured channel upload"
      className="relative w-full min-h-[460px] lg:min-h-[520px] flex items-end overflow-hidden border-b border-white/10"
    >
      {/* Full-bleed background still */}
      <div className="absolute inset-0">
        <MediaPoster
          src={video.thumbnailUrl}
          alt={video.title}
          title={video.title}
          className="w-full h-full object-cover object-center scale-[1.01]"
        />
        {/* Measured scrims for high text contrast */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#08080A] via-[#08080A]/60 to-[#08080A]/30"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#08080A] via-[#08080A]/70 to-transparent"
        />
      </div>

      {/* Foreground editorial content */}
      <div className="relative z-10 w-full max-w-[1440px] mx-auto px-4 sm:px-8 pt-28 pb-12 sm:pb-16">
        <div className="max-w-2xl">
          <p className="text-xs sm:text-sm font-medium text-zinc-300 mb-3 tracking-wide">
            <span>{channelTitle}</span>
            <span aria-hidden="true" className="mx-2 text-zinc-500">
              ·
            </span>
            <span className="font-mono text-zinc-400">{channelHandle}</span>
          </p>

          <h1
            className="font-display font-bold text-white tracking-tight text-balance leading-[1.08] mb-3"
            style={{ fontSize: 'clamp(2.25rem, 4.2vw, 3.75rem)' }}
          >
            {video.title}
          </h1>

          {/* Clean unboxed metadata row */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-zinc-300 font-medium mb-4 tabular-nums">
            {metaParts.map((part, idx) => (
              <React.Fragment key={`${part}-${idx}`}>
                {idx > 0 && (
                  <span aria-hidden="true" className="text-zinc-500">
                    ·
                  </span>
                )}
                <span>{part}</span>
              </React.Fragment>
            ))}
          </div>

          <p className="text-sm sm:text-base text-zinc-300 leading-relaxed line-clamp-3 max-w-xl mb-6">
            {video.synopsis}
          </p>

          {/* Action bar: 1 primary CTA + secondary actions */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onPlay(video)}
              className="inline-flex items-center gap-2.5 px-6 py-3 bg-[#E50914] hover:bg-[#F6121D] text-white font-semibold text-sm sm:text-base rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              <span>{hasResume ? 'Resume Play' : 'Play Now'}</span>
            </button>

            <button
              type="button"
              onClick={() => onShowDetails(video)}
              className="inline-flex items-center gap-2 px-5 py-3 bg-white/12 hover:bg-white/20 text-white font-medium text-sm sm:text-base rounded-md border border-white/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Info className="w-4 h-4" aria-hidden="true" />
              <span>More Info</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleMyList(video.id)}
              aria-pressed={inMyList}
              className="inline-flex items-center gap-2 px-4 py-3 bg-transparent hover:bg-white/10 text-zinc-200 font-medium text-sm rounded-md border border-white/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {inMyList ? (
                <Check className="w-4 h-4 text-[#E50914]" aria-hidden="true" />
              ) : (
                <Plus className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{inMyList ? 'In My List' : 'My List'}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
