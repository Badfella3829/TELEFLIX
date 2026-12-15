'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  ListVideo,
  Maximize,
  Minimize,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Settings,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  VideoItem,
  WatchProgressEntry,
  formatDuration,
  getPlayableVideoUrl,
  getProxiedThumbUrl,
} from '@/lib/telegram-parser';
import MediaPoster from './MediaPoster';

interface VideoPlayerModalProps {
  video: VideoItem | null;
  queue: VideoItem[];
  savedProgress?: WatchProgressEntry;
  onClose: () => void;
  onSelectVideo: (video: VideoItem) => void;
  onProgressUpdate: (videoId: string, currentTime: number, duration: number) => void;
  onOpenConnect?: () => void;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

export default function VideoPlayerModal(props: VideoPlayerModalProps) {
  if (!props.video) return null;
  return <VideoPlayerInner key={props.video.id} {...props} video={props.video} />;
}

function VideoPlayerInner({
  video,
  queue,
  savedProgress,
  onClose,
  onSelectVideo,
  onProgressUpdate,
  onOpenConnect,
}: Omit<VideoPlayerModalProps, 'video'> & { video: VideoItem }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appliedResumeRef = useRef<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(video.durationSeconds || 0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showHud, setShowHud] = useState(true);
  const [showQueueDrawer, setShowQueueDrawer] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [upNextCancelled, setUpNextCancelled] = useState(false);
  const [hoverTime, setHoverTime] = useState<{ x: number; time: number } | null>(null);

  const baseStreamUrl = useMemo(() => getPlayableVideoUrl(video), [video]);
  const streamUrl = useMemo(() => {
    if (!baseStreamUrl) return '';
    if (retryCount === 0) return baseStreamUrl;
    const sep = baseStreamUrl.includes('?') ? '&' : '?';
    return `${baseStreamUrl}${sep}_retry=${retryCount}`;
  }, [baseStreamUrl, retryCount]);
  const posterUrl = useMemo(
    () => getProxiedThumbUrl(video.thumbnailUrl, video.telegramLink),
    [video.thumbnailUrl, video.telegramLink]
  );

  const nextVideo = useMemo(() => {
    if (queue.length <= 1) return null;
    const idx = queue.findIndex((item) => item.id === video.id);
    if (idx === -1) return queue[0];
    return queue[(idx + 1) % queue.length];
  }, [video, queue]);

  const wakeHud = useCallback(() => {
    setShowHud(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setShowHud(false);
      }
    }, 3000);
  }, []);

  const handleClose = useCallback(() => {
    const el = videoRef.current;
    if (video && el) {
      const d = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration || video.durationSeconds;
      if (d > 0 && el.currentTime > 0) {
        onProgressUpdate(video.id, el.currentTime, d);
      }
    }
    onClose();
  }, [video, duration, onProgressUpdate, onClose]);

  // Keyboard shortcuts (Space / K, J / ArrowLeft, L / ArrowRight, M, F, Esc)
  useEffect(() => {
    if (!video) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showQueueDrawer) {
          setShowQueueDrawer(false);
        } else {
          handleClose();
        }
        return;
      }

      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const el = videoRef.current;
      if (!el) return;

      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (el.paused) {
          el.play().catch(() => {});
        } else {
          el.pause();
        }
        wakeHud();
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') {
        e.preventDefault();
        el.currentTime = Math.max(0, el.currentTime - 10);
        wakeHud();
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
        e.preventDefault();
        el.currentTime = Math.min(el.duration || duration, el.currentTime + 10);
        wakeHud();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        const nextMuted = !el.muted;
        el.muted = nextMuted;
        setIsMuted(nextMuted);
        wakeHud();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          containerRef.current?.requestFullscreen().catch(() => {});
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [video, showQueueDrawer, handleClose, wakeHud, duration]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  if (!video) return null;

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el || !streamUrl) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
    wakeHud();
  };

  const skipSeconds = (delta: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(el.duration || duration, el.currentTime + delta));
    wakeHud();
  };

  const handleSeekClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = videoRef.current;
    const total = el?.duration || duration;
    if (!el || !total) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * total;
    setCurrentTime(el.currentTime);
    wakeHud();
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number.parseFloat(e.target.value);
    setVolume(val);
    if (videoRef.current) {
      videoRef.current.volume = val;
      videoRef.current.muted = val === 0;
    }
    setIsMuted(val === 0);
  };

  const cyclePlaybackRate = () => {
    const nextIdx = (PLAYBACK_RATES.indexOf(playbackRate) + 1) % PLAYBACK_RATES.length;
    const nextRate = PLAYBACK_RATES[nextIdx];
    setPlaybackRate(nextRate);
    if (videoRef.current) {
      videoRef.current.playbackRate = nextRate;
    }
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      containerRef.current?.requestFullscreen().catch(() => {});
    }
  };

  const totalDuration = duration || video.durationSeconds || 0;
  const progressPercent = totalDuration > 0 ? Math.min(100, (currentTime / totalDuration) * 100) : 0;
  const bufferedPercent = totalDuration > 0 ? Math.min(100, (bufferedEnd / totalDuration) * 100) : 0;
  const showUpNextCard =
    Boolean(nextVideo) &&
    !upNextCancelled &&
    totalDuration > 0 &&
    totalDuration - currentTime <= 4 &&
    currentTime > 1;

  const episodeLabel =
    video.season !== undefined && video.episode !== undefined
      ? `S${String(video.season).padStart(2, '0')} · E${String(video.episode).padStart(2, '0')}`
      : null;

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Watching ${video.title}`}
      onMouseMove={wakeHud}
      onClick={wakeHud}
      className="fixed inset-0 z-50 bg-black flex flex-col justify-between select-none"
    >
      {/* Video surface */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden bg-black">
        {streamUrl && !mediaError ? (
          <video
            ref={videoRef}
            key={`${video.id}-${retryCount}`}
            src={streamUrl}
            poster={posterUrl}
            playsInline
            autoPlay
            preload="metadata"
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            onLoadedMetadata={(e) => {
              const el = e.currentTarget;
              const d = Number.isFinite(el.duration) ? el.duration : video.durationSeconds;
              setDuration(d);
              el.volume = volume;
              el.muted = isMuted;
              el.playbackRate = playbackRate;
              if (
                savedProgress &&
                appliedResumeRef.current !== video.id &&
                savedProgress.percent > 3 &&
                savedProgress.percent < 93 &&
                savedProgress.currentTime < d - 2
              ) {
                el.currentTime = savedProgress.currentTime;
                appliedResumeRef.current = video.id;
              }
              el.play().catch(() => {
                el.muted = true;
                setIsMuted(true);
                el.play().catch(() => {});
              });
            }}
            onSeeked={(e) => {
              const el = e.currentTarget;
              const d = Number.isFinite(el.duration) ? el.duration : totalDuration;
              setCurrentTime(el.currentTime);
              if (d > 0) {
                onProgressUpdate(video.id, el.currentTime, d);
              }
            }}
            onPlay={() => {
              setIsPlaying(true);
              wakeHud();
            }}
            onPause={() => {
              setIsPlaying(false);
              setShowHud(true);
            }}
            onTimeUpdate={(e) => {
              const el = e.currentTarget;
              const ct = el.currentTime;
              const d = Number.isFinite(el.duration) ? el.duration : totalDuration;
              setCurrentTime(ct);
              if (d > 0) {
                onProgressUpdate(video.id, ct, d);
              }
              if (el.buffered.length > 0) {
                setBufferedEnd(el.buffered.end(el.buffered.length - 1));
              }
            }}
            onEnded={() => {
              setIsPlaying(false);
              setShowHud(true);
              if (nextVideo && !upNextCancelled) {
                onSelectVideo(nextVideo);
              }
            }}
            onError={(e) => {
              const videoEl = e.currentTarget;
              const mediaErrCode = videoEl.error?.code;
              const fallbackMsg =
                video.playableNotice ||
                'This video stream could not be decoded directly in browser preview.';
              setMediaError(fallbackMsg);
              if (streamUrl.startsWith('/api/telegram/')) {
                fetch(streamUrl, {
                  headers: { Range: 'bytes=0-1' },
                  signal: AbortSignal.timeout(20000),
                })
                  .then(async (res) => {
                    if (!res.ok && res.status !== 206) {
                      const data = (await res.json().catch(() => null)) as { error?: string } | null;
                      if (data?.error) {
                        setMediaError(data.error);
                      } else if (res.status === 401) {
                        setMediaError(
                          'Telegram session expired on the server. Reconnect in Channel Settings to stream directly here.'
                        );
                      }
                    } else if (mediaErrCode === 3 || mediaErrCode === 4) {
                      setMediaError(
                        'Your browser cannot decode this video codec (such as HEVC/H.265 or AC3 audio inside some Telegram files). Try an H.264/MP4 upload or view the original post in Telegram.'
                      );
                    }
                  })
                  .catch(() => {});
              } else if (mediaErrCode === 3 || mediaErrCode === 4) {
                setMediaError(
                  'Your browser could not decode this video format or codec.'
                );
              }
            }}
            className="w-full h-full object-contain max-h-screen cursor-pointer"
          />
        ) : (
          <div className="relative w-full h-full flex items-center justify-center">
            <MediaPoster
              src={posterUrl}
              alt={video.title}
              title={video.title}
              className="w-full h-full object-cover opacity-35"
            />
            <div className="absolute inset-0 flex items-center justify-center p-6">
              <div className="max-w-md w-full bg-[#121216]/95 border border-white/15 rounded-xl p-6 text-center space-y-4">
                <h3 className="font-display text-lg font-semibold text-white">
                  Unable to Stream Video Directly
                </h3>
                <p className="text-sm text-zinc-300 leading-relaxed">
                  {mediaError ||
                    video.playableNotice ||
                    'Telegram could not provide a browser-playable stream for this upload.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  {streamUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setMediaError(null);
                        setRetryCount((c) => c + 1);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#E50914] hover:bg-[#F6121D] text-white text-sm font-semibold rounded-md transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>Retry Stream</span>
                    </button>
                  )}
                  {onOpenConnect && (
                    <button
                      type="button"
                      onClick={onOpenConnect}
                      className="inline-flex items-center gap-2 px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white text-sm font-medium rounded-md border border-white/15 transition-colors cursor-pointer"
                    >
                      <Settings className="w-4 h-4" />
                      <span>
                        {(mediaError || '').includes('20 MB') || (mediaError || '').includes('MTProto')
                          ? 'Enable 2GB+ Stream'
                          : 'Channel Settings'}
                      </span>
                    </button>
                  )}
                </div>
                {video.telegramLink && (
                  <div className="pt-1">
                    <a
                      href={video.telegramLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>View original post in Telegram</span>
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Top Theater Overlay Bar */}
        <div
          className={`absolute top-0 inset-x-0 px-4 sm:px-8 py-5 bg-gradient-to-b from-black/90 via-black/45 to-transparent transition-opacity duration-200 flex items-center justify-between gap-4 ${
            showHud || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={handleClose}
              aria-label="Back to catalog"
              className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-medium transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-xl font-semibold text-white truncate">
                {video.title}
              </h2>
              <p className="text-xs text-zinc-400 truncate tabular-nums">
                {video.channelName}
                {episodeLabel ? ` · ${episodeLabel}` : ''}
                {video.quality ? ` · ${video.quality}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close video player"
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Up Next Netflix Auto-Advance Card */}
        {showUpNextCard && nextVideo && (
          <div className="absolute bottom-28 right-4 sm:right-8 z-20 w-72 sm:w-80 bg-[#121216]/95 border border-white/15 rounded-xl p-4 shadow-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">
              Up Next from Channel
            </p>
            <div className="flex items-center gap-3 mb-3">
              <div className="w-20 aspect-video rounded overflow-hidden shrink-0 bg-[#08080A]">
                <MediaPoster
                  src={nextVideo.thumbnailUrl}
                  alt={nextVideo.title}
                  title={nextVideo.title}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">{nextVideo.title}</p>
                <p className="text-xs text-zinc-400 tabular-nums">{nextVideo.durationLabel}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectVideo(nextVideo)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#E50914] hover:bg-[#F6121D] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>Play Next</span>
              </button>
              <button
                type="button"
                onClick={() => setUpNextCancelled(true)}
                className="px-3 py-2 bg-white/10 hover:bg-white/20 text-zinc-200 text-xs font-medium rounded-md transition-colors cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Channel Queue Drawer */}
        {showQueueDrawer && (
          <aside
            aria-label="Channel playback queue"
            className="absolute top-16 right-4 sm:right-8 bottom-24 z-30 w-80 max-w-[calc(100vw-2rem)] bg-[#121216]/95 backdrop-blur-md border border-white/15 rounded-xl flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">
                Channel Playlist ({queue.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowQueueDrawer(false)}
                aria-label="Close playlist"
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {queue.map((item) => {
                const active = item.id === video.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectVideo(item);
                      setShowQueueDrawer(false);
                    }}
                    className={`w-full flex items-center gap-3 p-2 rounded-lg text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#E50914]/20 border border-[#E50914]/50'
                        : 'hover:bg-white/8 border border-transparent'
                    }`}
                  >
                    <div className="w-20 aspect-video rounded overflow-hidden shrink-0 bg-black">
                      <MediaPoster
                        src={item.thumbnailUrl}
                        alt={item.title}
                        title={item.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-white truncate">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                        {item.durationLabel} · {item.category}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Netflix Player Control Deck */}
      <div
        className={`relative z-20 px-4 sm:px-8 pt-6 pb-5 bg-gradient-to-t from-black via-black/85 to-transparent transition-opacity duration-200 ${
          showHud || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Interactive Scrub Bar */}
        <div className="relative mb-3">
          {hoverTime && (
            <div
              className="absolute -top-8 -translate-x-1/2 px-2 py-0.5 rounded bg-black/90 border border-white/15 text-[11px] font-mono text-white tabular-nums pointer-events-none"
              style={{ left: `${hoverTime.x}%` }}
            >
              {formatDuration(hoverTime.time)}
            </div>
          )}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Seek video timeline"
            aria-valuemin={0}
            aria-valuemax={Math.round(totalDuration)}
            aria-valuenow={Math.round(currentTime)}
            onClick={handleSeekClick}
            onMouseMove={(e) => {
              if (!totalDuration) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
              setHoverTime({ x: ratio * 100, time: ratio * totalDuration });
            }}
            onMouseLeave={() => setHoverTime(null)}
            className="group relative h-2 hover:h-2.5 bg-white/20 rounded-full cursor-pointer transition-all"
          >
            <div
              className="absolute inset-y-0 left-0 bg-white/35 rounded-full"
              style={{ width: `${bufferedPercent}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-[#E50914] rounded-full"
              style={{ width: `${progressPercent}%` }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[#E50914] opacity-0 group-hover:opacity-100 transition-opacity shadow"
              style={{ left: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Control buttons row */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 sm:gap-4">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="p-2 rounded-md text-white hover:bg-white/12 transition-colors cursor-pointer"
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
            </button>

            <button
              type="button"
              onClick={() => skipSeconds(-10)}
              aria-label="Rewind 10 seconds"
              className="p-2 rounded-md text-zinc-200 hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => skipSeconds(10)}
              aria-label="Forward 10 seconds"
              className="p-2 rounded-md text-zinc-200 hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
            </button>

            {nextVideo && (
              <button
                type="button"
                onClick={() => onSelectVideo(nextVideo)}
                aria-label={`Play next video: ${nextVideo.title}`}
                className="hidden sm:inline-flex p-2 rounded-md text-zinc-200 hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            )}

            {/* Volume */}
            <div className="hidden sm:flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const el = videoRef.current;
                  if (!el) return;
                  const next = !isMuted;
                  el.muted = next;
                  setIsMuted(next);
                }}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                className="p-2 rounded-md text-zinc-200 hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={handleVolumeChange}
                aria-label="Volume"
                className="w-20 accent-[#E50914] cursor-pointer"
              />
            </div>

            <span className="font-mono text-xs text-zinc-300 tabular-nums ml-1">
              {formatDuration(currentTime)} / {formatDuration(totalDuration)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cyclePlaybackRate}
              aria-label={`Playback speed ${playbackRate}x`}
              className="px-2.5 py-1.5 rounded-md bg-white/10 hover:bg-white/20 font-mono text-xs font-medium text-white tabular-nums transition-colors cursor-pointer"
            >
              {playbackRate}x
            </button>

            <button
              type="button"
              onClick={() => setShowQueueDrawer((prev) => !prev)}
              aria-label="Toggle channel playlist"
              aria-expanded={showQueueDrawer}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                showQueueDrawer
                  ? 'bg-[#E50914] text-white'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <ListVideo className="w-4 h-4" />
              <span className="hidden sm:inline">Playlist</span>
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className="p-2 rounded-md text-zinc-200 hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
            >
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
