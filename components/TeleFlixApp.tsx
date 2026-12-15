'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, X } from 'lucide-react';
import { motion } from 'motion/react';
import {
  ChannelConfig,
  VideoItem,
  WatchProgressEntry,
  groupVideosIntoSwimlanes,
} from '@/lib/telegram-parser';
import HeaderBar, { NavFilter } from './HeaderBar';
import HeroBanner from './HeroBanner';
import SwimlaneRow from './SwimlaneRow';
import VideoCard from './VideoCard';
import VideoPlayerModal from './VideoPlayerModal';
import DetailsModal from './DetailsModal';
import ChannelConnectModal, { ModalTab, MtprotoClientStatus } from './ChannelConnectModal';

interface TeleFlixAppProps {
  initialChannel: ChannelConfig;
  initialVideos: VideoItem[];
  initialHasBotToken: boolean;
  initialMtproto: MtprotoClientStatus;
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

export default function TeleFlixApp({
  initialChannel,
  initialVideos,
  initialHasBotToken,
  initialMtproto,
}: TeleFlixAppProps) {
  const [channel, setChannel] = useState<ChannelConfig>(initialChannel);
  const [videos, setVideos] = useState<VideoItem[]>(initialVideos);
  const [hasBotToken, setHasBotToken] = useState<boolean>(initialHasBotToken);
  const [mtprotoStatus, setMtprotoStatus] = useState<MtprotoClientStatus>(initialMtproto);

  const [activeNav, setActiveNav] = useState<NavFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [scrolled, setScrolled] = useState(false);

  const [playingVideo, setPlayingVideo] = useState<VideoItem | null>(null);
  const [detailsVideo, setDetailsVideo] = useState<VideoItem | null>(null);
  const [isConnectOpen, setIsConnectOpen] = useState(false);
  const [connectModalTab, setConnectModalTab] = useState<ModalTab>('public');

  const [progressMap, setProgressMap] = useState<Record<string, WatchProgressEntry>>({});
  const [myListIds, setMyListIds] = useState<string[]>([]);
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Hydrate persisted watch progress and My List safely
  useEffect(() => {
    queueMicrotask(() => {
      try {
        const rawProgress = localStorage.getItem(PROGRESS_STORAGE_KEY);
        if (rawProgress) {
          setProgressMap(sanitizeProgressMap(JSON.parse(rawProgress)));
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
    (videoId: string, currentTime: number, duration: number) => {
      if (!duration || duration <= 0) return;
      const percent = Math.min(100, Math.max(0, (currentTime / duration) * 100));
      setProgressMap((prev) => {
        const existing = prev[videoId];
        if (existing && Math.abs(existing.currentTime - currentTime) < 1.5 && percent < 95) {
          return prev;
        }
        const next = {
          ...prev,
          [videoId]: {
            videoId,
            currentTime,
            duration,
            percent,
            updatedAt: new Date().toISOString(),
          },
        };
        try {
          localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore quota errors
        }
        return next;
      });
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

  const handleRefreshSync = async () => {
    if (channel.syncMode === 'demo') {
      setIsConnectOpen(true);
      return;
    }
    setIsSyncingNow(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/telegram/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelInput: channel.channelHandle,
          syncMode: channel.syncMode,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setChannel(data.channel);
        setVideos(data.videos);
        setHasBotToken(Boolean(data.hasBotToken));
        if (data.mtproto) setMtprotoStatus(data.mtproto);
        setStatusBanner(data.syncNote || `Synced ${data.videos.length} videos from ${data.channel.channelTitle}.`);
      } else {
        setStatusBanner(data.error || 'Could not refresh channel right now.');
      }
    } catch {
      setStatusBanner('Network error refreshing Telegram channel.');
    } finally {
      setIsSyncingNow(false);
    }
  };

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

  const swimlanes = useMemo(() => {
    return groupVideosIntoSwimlanes(videos, progressMap, myListIds, channel.channelTitle);
  }, [videos, progressMap, myListIds, channel.channelTitle]);

  const isFilteredGridMode = activeNav !== 'all' || searchQuery.trim().length > 0;

  return (
    <div className="min-h-screen bg-[#08080A] text-[#F4F4F5] flex flex-col">
      <HeaderBar
        activeNav={activeNav}
        onSelectNav={(nav) => {
          setActiveNav(nav);
        }}
        onOpenConnect={() => setIsConnectOpen(true)}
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
            channelTitle={channel.channelTitle}
            channelHandle={channel.channelHandle}
            progressMap={progressMap}
            myListIds={myListIds}
            onPlay={(v) => setPlayingVideo(v)}
            onShowDetails={(v) => setDetailsVideo(v)}
            onToggleMyList={handleToggleMyList}
            onOpenConnect={() => setIsConnectOpen(true)}
          />
        </motion.div>

        {/* Channel Control & Search Toolbar */}
        <section
          aria-label="Channel sync and search controls"
          className="border-y border-white/8 bg-[#0C0C10]"
        >
          <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm">
                <span className="font-semibold text-white">{channel.channelTitle}</span>
                <span aria-hidden="true" className="text-zinc-600">
                  ·
                </span>
                <span className="font-mono text-zinc-400">{channel.channelHandle}</span>
                <span aria-hidden="true" className="text-zinc-600">
                  ·
                </span>
                <span className="text-zinc-400 tabular-nums">
                  {videos.length} {videos.length === 1 ? 'title' : 'titles'}
                </span>
                {channel.subscriberLabel && (
                  <>
                    <span aria-hidden="true" className="text-zinc-600">
                      ·
                    </span>
                    <span className="text-zinc-400 tabular-nums">{channel.subscriberLabel}</span>
                  </>
                )}
              </div>
              {statusBanner && (
                <p role="status" className="text-xs text-zinc-300 mt-1">
                  {statusBanner}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Mobile nav tabs */}
              <div className="flex md:hidden items-center gap-1 p-1 bg-[#121216] border border-white/8 rounded-lg">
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
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      activeNav === tab.id
                        ? 'bg-[#E50914] text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Search input */}
              <div className="relative w-full sm:w-64 md:w-72">
                <Search
                  className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search titles, episodes, tags..."
                  aria-label="Search channel catalog"
                  className="w-full pl-9 pr-8 py-2 bg-[#121216] border border-white/10 rounded-md text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleRefreshSync}
                disabled={isSyncingNow}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#121216] hover:bg-white/10 border border-white/12 text-xs sm:text-sm font-medium text-zinc-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isSyncingNow ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{channel.syncMode === 'demo' ? 'Sync Telegram' : 'Refresh Feed'}</span>
              </button>
            </div>
          </div>
        </section>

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
                    {filteredVideos.length === 1 ? 'upload' : 'uploads'}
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
                      : 'No matching videos found'}
                  </h3>
                  <p className="text-sm text-zinc-400 mb-5">
                    {activeNav === 'mylist'
                      ? 'Add any video from your channel using the My List button to save it here.'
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
                    Browse All Uploads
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
                No videos synced yet. Connect a public Telegram channel, Bot Token, or 2GB+ stream session to load your catalog.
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
            <span>Auto-synced Telegram channel cinema player</span>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setIsConnectOpen(true)}
              className="text-zinc-400 hover:text-white transition-colors cursor-pointer"
            >
              Channel &amp; Stream Settings
            </button>
          </div>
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
        onOpenConnect={() => {
          setPlayingVideo(null);
          setConnectModalTab('mtproto');
          setIsConnectOpen(true);
        }}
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

      <ChannelConnectModal
        isOpen={isConnectOpen}
        initialTab={connectModalTab}
        channel={channel}
        hasBotToken={hasBotToken}
        mtprotoStatus={mtprotoStatus}
        onMtprotoStatusChange={setMtprotoStatus}
        onClose={() => setIsConnectOpen(false)}
        onCatalogUpdated={({ channel: nextCh, videos: nextVids, hasBotToken: nextBot, mtproto, message }) => {
          setChannel(nextCh);
          setVideos(nextVids);
          setHasBotToken(nextBot);
          if (mtproto) setMtprotoStatus(mtproto);
          if (message) setStatusBanner(message);
        }}
      />
    </div>
  );
}
