'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  PublicVideoItem,
  WatchProgressEntry,
  groupVideosIntoSwimlanes,
} from '@/lib/telegram-parser';
import HeaderBar, { NavFilter } from './HeaderBar';
import HeroBanner from './HeroBanner';
import SwimlaneRow from './SwimlaneRow';
import VideoCard from './VideoCard';
import VideoPlayerModal from './VideoPlayerModal';
import DetailsModal from './DetailsModal';

interface TeleFlixAppProps {
  initialVideos: PublicVideoItem[];
}

const PROGRESS_STORAGE_KEY = 'teleflix_watch_progress_v1';
const MY_LIST_STORAGE_KEY = 'teleflix_my_list_v1';

function sanitizeProgressMap(raw: unknown): Record<string, WatchProgressEntry> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean: Record<string, WatchProgressEntry> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (
      typeof k === 'string' &&
      k.length <= 120 &&
      v &&
      typeof v === 'object' &&
      typeof (v as WatchProgressEntry).currentTime === 'number' &&
      typeof (v as WatchProgressEntry).duration === 'number' &&
      typeof (v as WatchProgressEntry).percent === 'number'
    ) {
      const entry = v as WatchProgressEntry;
      clean[k] = {
        videoId: k,
        currentTime: Math.max(0, entry.currentTime),
        duration: Math.max(0, entry.duration),
        percent: Math.min(100, Math.max(0, entry.percent)),
        updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '',
      };
    }
  }
  return clean;
}

function sanitizeMyList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === 'string' && id.length <= 120).slice(0, 500);
}

export default function TeleFlixApp({ initialVideos }: TeleFlixAppProps) {
  const [videos, setVideos] = useState<PublicVideoItem[]>(initialVideos);
  const [activeNav, setActiveNav] = useState<NavFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    queueMicrotask(() => {
      setVideos(initialVideos);
    });
  }, [initialVideos]);

  useEffect(() => {
    let active = true;
    const syncCatalog = async () => {
      try {
        const res = await fetch('/api/catalog', { cache: 'no-store' });
        if (!res.ok || !active) return;
        const data = (await res.json()) as { videos?: PublicVideoItem[] };
        if (active && Array.isArray(data.videos)) {
          setVideos(data.videos);
        }
      } catch {
        // Keep current catalog if transient network failure occurs
      }
    };

    void syncCatalog();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncCatalog();
      }
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncCatalog();
      }
    };
    const onFocus = () => {
      void syncCatalog();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const [playingVideo, setPlayingVideo] = useState<PublicVideoItem | null>(null);
  const [detailsVideo, setDetailsVideo] = useState<PublicVideoItem | null>(null);

  const [progressMap, setProgressMap] = useState<Record<string, WatchProgressEntry>>({});
  const [myListIds, setMyListIds] = useState<string[]>([]);

  const progressRef = useRef<Record<string, WatchProgressEntry>>({});
  const lastUiSyncRef = useRef<Record<string, number>>({});
  const warmedHeroIdRef = useRef<string | null>(null);

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const rawProgress = localStorage.getItem(PROGRESS_STORAGE_KEY);
        if (rawProgress) {
          const parsed = sanitizeProgressMap(JSON.parse(rawProgress));
          progressRef.current = parsed;
          setProgressMap(parsed);
        }
        const rawList = localStorage.getItem(MY_LIST_STORAGE_KEY);
        if (rawList) {
          setMyListIds(sanitizeMyList(JSON.parse(rawList)));
        }
      } catch {
        // Ignore corrupt localStorage entries
      }
    });
  }, []);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 24);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleProgressUpdate = useCallback(
    (videoId: string, currentTime: number, duration: number, flush = false) => {
      if (!duration || duration <= 0) return;
      const percent = Math.min(100, Math.max(0, (currentTime / duration) * 100));
      const existing = progressRef.current[videoId];
      if (!flush && existing && Math.abs(existing.currentTime - currentTime) < 2 && percent < 95) {
        return;
      }

      const entry: WatchProgressEntry = {
        videoId,
        currentTime,
        duration,
        percent,
        updatedAt: new Date().toISOString(),
      };
      const next = {
        ...progressRef.current,
        [videoId]: entry,
      };
      progressRef.current = next;
      try {
        localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }

      // Only trigger full homepage swimlane re-renders when flushed or every >= 6 seconds
      const lastUiTime = lastUiSyncRef.current[videoId] ?? -100;
      if (flush || Math.abs(currentTime - lastUiTime) >= 6 || percent >= 95) {
        lastUiSyncRef.current[videoId] = currentTime;
        setProgressMap(next);
      }
    },
    []
  );

  const handleToggleMyList = useCallback((videoId: string) => {
    setMyListIds((prev) => {
      const next = prev.includes(videoId)
        ? prev.filter((id) => id !== videoId)
        : [videoId, ...prev];
      try {
        localStorage.setItem(MY_LIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
      return next;
    });
  }, []);

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return videos.filter((v) => {
      if (activeNav === 'series') {
        const isSeries =
          v.category === 'Series & Episodes' ||
          v.season !== undefined ||
          v.episode !== undefined;
        if (!isSeries) return false;
      } else if (activeNav === 'movies') {
        const isMovie =
          v.category === 'Movies & Cinema' || v.category === 'Documentaries';
        if (!isMovie) return false;
      } else if (activeNav === 'mylist') {
        if (!myListIds.includes(v.id)) return false;
      }

      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        v.synopsis.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q) ||
        v.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [videos, activeNav, searchQuery, myListIds]);

  const heroVideos = useMemo(() => {
    if (filteredVideos.length > 0) return filteredVideos;
    return videos;
  }, [filteredVideos, videos]);

  const leadHeroId = heroVideos[0]?.id ?? '';
  const leadHeroUrl = heroVideos[0]?.videoUrl ?? '';

  useEffect(() => {
    if (!leadHeroId || !leadHeroUrl) return;
    if (warmedHeroIdRef.current === leadHeroId) return;
    if (
      !leadHeroUrl.startsWith('/api/telegram/mtproto/stream') &&
      !leadHeroUrl.startsWith('/api/telegram/public-media')
    ) {
      return;
    }
    warmedHeroIdRef.current = leadHeroId;
    const sep = leadHeroUrl.includes('?') ? '&' : '?';
    fetch(`${leadHeroUrl}${sep}warm=1`).catch(() => {});
  }, [leadHeroId, leadHeroUrl]);

  const swimlanes = useMemo(() => {
    return groupVideosIntoSwimlanes(videos, progressMap, myListIds);
  }, [videos, progressMap, myListIds]);

  const isFilteredGridMode = activeNav !== 'all' || searchQuery.trim().length > 0;

  return (
    <div className="min-h-screen bg-[#08080A] text-[#F4F4F5] flex flex-col">
      <HeaderBar
        activeNav={activeNav}
        onSelectNav={(nav) => {
          setActiveNav(nav);
        }}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        scrolled={scrolled}
      />

      <main className="flex-1">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.25 }}
        >
          <HeroBanner
            videos={heroVideos}
            progressMap={progressMap}
            myListIds={myListIds}
            onPlay={(v) => setPlayingVideo(v)}
            onShowDetails={(v) => setDetailsVideo(v)}
            onToggleMyList={handleToggleMyList}
          />
        </motion.div>

        {/* Mobile category switcher */}
        <div className="md:hidden px-4 pt-4">
          <div className="inline-flex items-center gap-1 p-1 bg-[#121216] border border-white/8 rounded-lg">
            {(
              [
                { id: 'all', label: 'Home' },
                { id: 'series', label: 'Series' },
                { id: 'movies', label: 'Movies' },
                { id: 'mylist', label: 'My List' },
              ] as Array<{ id: NavFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveNav(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  activeNav === tab.id
                    ? 'bg-[#E50914] text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Catalog Body: Netflix Swimlanes or Filtered Grid */}
        <div className="py-6">
          {isFilteredGridMode ? (
            <section className="max-w-[1440px] mx-auto px-4 sm:px-8 py-4">
              <div className="flex items-center justify-between gap-4 mb-5">
                <div>
                  <h2 className="font-display text-xl font-semibold text-white tracking-tight">
                    {activeNav === 'mylist'
                      ? 'My Watchlist'
                      : activeNav === 'series'
                      ? 'Series & Episodes'
                      : activeNav === 'movies'
                      ? 'Movies & Documentaries'
                      : 'Search Results'}
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                    Showing {filteredVideos.length}{' '}
                    {filteredVideos.length === 1 ? 'title' : 'titles'}
                    {searchQuery ? ` for "${searchQuery}"` : ''}
                  </p>
                </div>

                {(activeNav !== 'all' || searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveNav('all');
                      setSearchQuery('');
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white border border-white/12 rounded-md transition-colors cursor-pointer"
                  >
                    Show All Rows
                  </button>
                )}
              </div>

              {filteredVideos.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-[#121216] p-10 text-center max-w-lg mx-auto my-8">
                  <h3 className="font-display text-lg font-semibold text-white mb-2">
                    {activeNav === 'mylist'
                      ? 'Your watchlist is empty'
                      : 'No matching titles found'}
                  </h3>
                  <p className="text-sm text-zinc-400 mb-5">
                    {activeNav === 'mylist'
                      ? 'Add any movie or episode using the My List button to save it here.'
                      : 'Try another search keyword or clear your active filter.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveNav('all');
                      setSearchQuery('');
                    }}
                    className="px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] text-white text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer"
                  >
                    Browse All Titles
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                  {filteredVideos.map((video) => (
                    <VideoCard
                      key={video.id}
                      video={video}
                      progress={progressMap[video.id]}
                      inMyList={myListIds.includes(video.id)}
                      onPlay={(v) => setPlayingVideo(v)}
                      onShowDetails={(v) => setDetailsVideo(v)}
                      onToggleMyList={handleToggleMyList}
                    />
                  ))}
                </div>
              )}
            </section>
          ) : swimlanes.length === 0 ? (
            <section className="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 text-center">
              <p className="text-sm text-zinc-400">
                No titles are available right now. Check back soon for new releases.
              </p>
            </section>
          ) : (
            <div>
              {swimlanes.map((lane) => (
                <SwimlaneRow
                  key={lane.id}
                  swimlane={lane}
                  progressMap={progressMap}
                  myListIds={myListIds}
                  showRanks={lane.id === 'latest-uploads' && lane.videos.length >= 3}
                  onPlay={(v) => setPlayingVideo(v)}
                  onShowDetails={(v) => setDetailsVideo(v)}
                  onToggleMyList={handleToggleMyList}
                />
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Quiet Functional Footer */}
      <footer className="border-t border-white/8 bg-[#08080A]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-zinc-500">
          <div>
            <span className="font-display font-semibold text-zinc-300">TELEFLIX</span>
            <span aria-hidden="true" className="mx-2">
              ·
            </span>
            <span>Widescreen Cinema Streaming</span>
          </div>
          <span className="text-zinc-500">Movies, Series &amp; Documentaries</span>
        </div>
      </footer>

      {/* Modals */}
      <VideoPlayerModal
        video={playingVideo}
        queue={videos}
        savedProgress={playingVideo ? progressMap[playingVideo.id] : undefined}
        onClose={() => setPlayingVideo(null)}
        onSelectVideo={(next) => setPlayingVideo(next)}
        onProgressUpdate={handleProgressUpdate}
      />

      <DetailsModal
        video={detailsVideo}
        relatedVideos={
          detailsVideo ? videos.filter((v) => v.id !== detailsVideo.id) : []
        }
        inMyList={detailsVideo ? myListIds.includes(detailsVideo.id) : false}
        onClose={() => setDetailsVideo(null)}
        onPlay={(v) => {
          setDetailsVideo(null);
          setPlayingVideo(v);
        }}
        onToggleMyList={handleToggleMyList}
      />
    </div>
  );
}
