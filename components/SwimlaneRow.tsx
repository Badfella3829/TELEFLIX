'use client';

import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Swimlane, VideoItem, WatchProgressEntry } from '@/lib/telegram-parser';
import VideoCard from './VideoCard';

interface SwimlaneRowProps {
  swimlane: Swimlane;
  progressMap: Record<string, WatchProgressEntry>;
  myListIds: string[];
  onPlay: (video: VideoItem) => void;
  onShowDetails: (video: VideoItem) => void;
  onToggleMyList: (videoId: string) => void;
}

export default function SwimlaneRow({
  swimlane,
  progressMap,
  myListIds,
  onPlay,
  onShowDetails,
  onToggleMyList,
}: SwimlaneRowProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const handleScroll = (direction: 'left' | 'right') => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = Math.max(320, el.clientWidth * 0.78);
    el.scrollBy({
      left: direction === 'left' ? -distance : distance,
      behavior: 'smooth',
    });
  };

  return (
    <section aria-labelledby={`heading-${swimlane.id}`} className="py-5">
      <div className="flex items-end justify-between gap-4 mb-3.5 px-4 sm:px-8 max-w-[1440px] mx-auto">
        <div>
          <h2
            id={`heading-${swimlane.id}`}
            className="font-display text-lg sm:text-xl font-semibold text-white tracking-tight"
          >
            {swimlane.title}
          </h2>
          {swimlane.subtitle && (
            <p className="text-xs text-zinc-400 mt-0.5">{swimlane.subtitle}</p>
          )}
        </div>

        <div className="hidden sm:flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => handleScroll('left')}
            aria-label={`Scroll ${swimlane.title} left`}
            className="p-1.5 rounded-md border border-white/10 bg-[#121216] text-zinc-300 hover:text-white hover:border-white/25 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleScroll('right')}
            aria-label={`Scroll ${swimlane.title} right`}
            className="p-1.5 rounded-md border border-white/10 bg-[#121216] text-zinc-300 hover:text-white hover:border-white/25 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="swimlane-scroll flex gap-4 overflow-x-auto px-4 sm:px-8 pb-3 max-w-[1440px] mx-auto snap-x snap-mandatory"
      >
        {swimlane.videos.map((video) => (
          <div
            key={video.id}
            className="w-[260px] sm:w-[300px] lg:w-[320px] shrink-0 snap-start"
          >
            <VideoCard
              video={video}
              progress={progressMap[video.id]}
              inMyList={myListIds.includes(video.id)}
              onPlay={onPlay}
              onShowDetails={onShowDetails}
              onToggleMyList={onToggleMyList}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
