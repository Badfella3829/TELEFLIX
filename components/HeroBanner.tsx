'use client';

import React, { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Info, Play, Plus } from 'lucide-react';
import { VideoItem, WatchProgressEntry } from '@/lib/telegram-parser';
import MediaPoster from './MediaPoster';

interface HeroBannerProps {
  videos: VideoItem[];
  channelTitle: string;
  channelHandle: string;
  progressMap: Record<string, WatchProgressEntry>;
  myListIds: string[];
  onPlay: (video: VideoItem) => void;
  onShowDetails: (video: VideoItem) => void;
  onToggleMyList: (videoId: string) => void;
  onOpenConnect: () => void;
}

export default function HeroBanner({
  videos,
  channelTitle,
  channelHandle,
  progressMap,
  myListIds,
  onPlay,
  onShowDetails,
  onToggleMyList,
  onOpenConnect,
}: HeroBannerProps) {
  const featured = videos.slice(0, 5);
  const [activeIndex, setActiveIndex] = useState(0);

  const safeIndex = featured.length > 0 ? activeIndex % featured.length : 0;
  const video = featured[safeIndex] || null;

  useEffect(() => {
    if (featured.length <= 1) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % featured.length);
    }, 9000);
    return () => clearInterval(timer);
  }, [featured.length]);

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
            Upload a video to your Telegram channel or sync another public username, Bot Token, or 2GB+ stream session.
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

  const progress = progressMap[video.id];
  const inMyList = myListIds.includes(video.id);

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
    video.fileSizeLabel || null,
  ].filter(Boolean);

  const hasResume = Boolean(progress && progress.percent > 2 && progress.percent < 95);

  return (
    <section
      id="top"
      aria-label="Featured channel upload"
      className="relative w-full min-h-[540px] sm:min-h-[600px] lg:min-h-[640px] flex items-end overflow-hidden"
    >
      {/* Full-bleed widescreen cinema backdrop */}
      <div className="absolute inset-0">
        <MediaPoster
          key={video.id}
          src={video.thumbnailUrl}
          alt={video.title}
          title={video.title}
          className="w-full h-full object-cover object-center scale-[1.02] transition-opacity duration-500"
        />
        {/* Netflix multi-directional measured contrast scrims */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#08080A] via-[#08080A]/55 to-[#08080A]/35"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#08080A] via-[#08080A]/75 to-transparent"
        />
      </div>

      {/* Foreground Netflix billboard content */}
      <div className="relative z-10 w-full max-w-[1440px] mx-auto px-4 sm:px-8 pt-28 pb-14 sm:pb-20 flex flex-col lg:flex-row lg:items-end justify-between gap-8">
        <div className="max-w-2xl">
          <p className="text-xs sm:text-sm font-medium text-zinc-300 mb-3 tracking-wide">
            <span className="text-[#E50914] font-semibold">Featured</span>
            <span aria-hidden="true" className="mx-2 text-zinc-500">
              ·
            </span>
            <span>{channelTitle}</span>
            <span aria-hidden="true" className="mx-2 text-zinc-500">
              ·
            </span>
            <span className="font-mono text-zinc-400">{channelHandle}</span>
          </p>

          <h1
            className="font-display font-bold text-white tracking-tight text-balance leading-[1.05] mb-3.5 drop-shadow-md"
            style={{ fontSize: 'clamp(2.35rem, 4.4vw, 4.1rem)' }}
          >
            {video.title}
          </h1>

          {/* Unboxed typographic metadata row */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-zinc-200 font-medium mb-4 tabular-nums">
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

          {hasResume && progress && (
            <div className="max-w-xs mb-5 space-y-1.5">
              <div className="h-1 bg-white/20 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#E50914] rounded-full"
                  style={{ width: `${Math.min(100, progress.percent)}%` }}
                />
              </div>
              <p className="text-xs text-zinc-400 tabular-nums">
                {Math.round(progress.percent)}% watched
              </p>
            </div>
          )}

          {/* Netflix Action Bar: White primary Play CTA + translucent More Info + My List */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onPlay(video)}
              className="inline-flex items-center gap-2.5 px-7 py-3 bg-white hover:bg-white/90 text-black font-semibold text-sm sm:text-base rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50914]"
            >
              <Play className="w-5 h-5 fill-current" aria-hidden="true" />
              <span>{hasResume ? 'Resume' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={() => onShowDetails(video)}
              className="inline-flex items-center gap-2 px-6 py-3 bg-zinc-500/35 hover:bg-zinc-500/50 backdrop-blur-sm text-white font-semibold text-sm sm:text-base rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Info className="w-5 h-5" aria-hidden="true" />
              <span>More Info</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleMyList(video.id)}
              aria-pressed={inMyList}
              className="inline-flex items-center gap-2 px-4 py-3 bg-black/45 hover:bg-black/70 text-zinc-100 font-medium text-sm rounded-md border border-white/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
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

        {/* Billboard slide switcher (only when multiple titles exist) */}
        {featured.length > 1 && (
          <div className="flex items-center gap-3 shrink-0 self-start lg:self-end">
            <button
              type="button"
              onClick={() =>
                setActiveIndex((prev) => (prev - 1 + featured.length) % featured.length)
              }
              aria-label="Previous featured title"
              className="p-2 rounded-full bg-black/55 hover:bg-black/85 border border-white/15 text-zinc-200 hover:text-white transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1.5" role="tablist" aria-label="Featured slides">
              {featured.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === safeIndex}
                  aria-label={`Feature ${item.title}`}
                  onClick={() => setActiveIndex(idx)}
                  className={`h-1 rounded-full transition-all cursor-pointer ${
                    idx === safeIndex ? 'w-7 bg-white' : 'w-3.5 bg-white/35 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() => setActiveIndex((prev) => (prev + 1) % featured.length)}
              aria-label="Next featured title"
              className="p-2 rounded-full bg-black/55 hover:bg-black/85 border border-white/15 text-zinc-200 hover:text-white transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
