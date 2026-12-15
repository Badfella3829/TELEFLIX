'use client';

import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PublicVideoItem, Swimlane, WatchProgressEntry } from '@/lib/telegram-parser';
import VideoCard from './VideoCard';

interface SwimlaneRowProps {
  swimlane: Swimlane<PublicVideoItem>;
  progressMap: Record<string, WatchProgressEntry>;
  myListIds: string[];
  showRanks?: boolean;
  onPlay: (video: PublicVideoItem) => void;
  onShowDetails: (video: PublicVideoItem) => void;
  onToggleMyList: (videoId: string) => void;
}

export default function SwimlaneRow({
  swimlane,
  progressMap,
  myListIds,
  showRanks = false,
  onPlay,
  onShowDetails,
  onToggleMyList,
}: SwimlaneRowProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const handleScroll = (direction: 'left' | 'right') => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = Math.max(320, el.clientWidth * 0.8);
    el.scrollBy({
      left: direction === 'left' ? -distance : distance,
      behavior: 'smooth',
    });
  };

  return (
    <section aria-labelledby={`heading-${swimlane.id}`} className="py-5">
      <div className="flex items-end justify-between gap-4 mb-3 px-4 sm:px-8 max-w-[1440px] mx-auto">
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
      </div>

      {/* Edge-hover Netflix carousel container */}
      <div className="relative group/row max-w-[1440px] mx-auto">
        <button
          type="button"
          onClick={() => handleScroll('left')}
          aria-label={`Scroll ${swimlane.title} left`}
          className="hidden md:flex items-center justify-center absolute left-0 top-0 bottom-3 z-30 w-12 bg-gradient-to-r from-[#08080A]/95 via-[#08080A]/70 to-transparent text-white opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 transition-opacity duration-200 cursor-pointer"
        >
          <ChevronLeft className="w-7 h-7" />
        </button>

        <div
          ref={scrollRef}
          className="swimlane-scroll flex gap-4 overflow-x-auto px-4 sm:px-8 pb-3 snap-x snap-mandatory"
        >
          {swimlane.videos.map((video, idx) => (
            <div
              key={video.id}
              className={`${
                showRanks
                  ? 'w-[285px] sm:w-[330px] lg:w-[355px]'
                  : 'w-[255px] sm:w-[290px] lg:w-[310px]'
              } shrink-0 snap-start`}
            >
              <VideoCard
                video={video}
                progress={progressMap[video.id]}
                inMyList={myListIds.includes(video.id)}
                rank={showRanks && idx < 10 ? idx + 1 : undefined}
                onPlay={onPlay}
                onShowDetails={onShowDetails}
                onToggleMyList={onToggleMyList}
              />
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => handleScroll('right')}
          aria-label={`Scroll ${swimlane.title} right`}
          className="hidden md:flex items-center justify-center absolute right-0 top-0 bottom-3 z-30 w-12 bg-gradient-to-l from-[#08080A]/95 via-[#08080A]/70 to-transparent text-white opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 transition-opacity duration-200 cursor-pointer"
        >
          <ChevronRight className="w-7 h-7" />
        </button>
      </div>
    </section>
  );
}
