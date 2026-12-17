'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Gauge,
  ListVideo,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Scaling,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  PublicVideoItem,
  WatchProgressEntry,
  formatDuration,
  getPlayableVideoUrl,
  getProxiedThumbUrl,
} from '@/lib/telegram-parser';
import MediaPoster from './MediaPoster';

interface VideoPlayerModalProps {
  video: PublicVideoItem | null;
  queue: PublicVideoItem[];
  savedProgress?: WatchProgressEntry;
  onClose: () => void;
  onSelectVideo: (video: PublicVideoItem) => void;
  onProgressUpdate: (
    videoId: string,
    currentTime: number,
    duration: number,
    flush?: boolean
  ) => void;
}

const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];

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
}: Omit<VideoPlayerModalProps, 'video'> & { video: PublicVideoItem }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const scrubBarRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appliedResumeRef = useRef<string | null>(null);
  const lastKnownTimeRef = useRef<number>(0);
  const resumeOverrideRef = useRef<number | null>(null);
  const autoRecoveryCountRef = useRef<number>(0);
  const lastRecoveryTimeRef = useRef<number>(0);
  const hasLoadedMetadataRef = useRef<boolean>(false);
  const warmedNextIdRef = useRef<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(video.durationSeconds || 0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(0.95);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [fillMode, setFillMode] = useState<'fit' | 'fill'>('fit');
  const [showRemaining, setShowRemaining] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPipSupported] = useState(
    () => typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled)
  );
  const [isPipActive, setIsPipActive] = useState(false);

  const [showHud, setShowHud] = useState(true);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showQueueDrawer, setShowQueueDrawer] = useState(false);
  const [showNextPreview, setShowNextPreview] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [upNextCancelled, setUpNextCancelled] = useState(false);
  const [hoverTime, setHoverTime] = useState<{ x: number; time: number } | null>(null);
  const [gestureFlash, setGestureFlash] = useState<{
    id: number;
    type: 'play' | 'pause' | 'rewind' | 'forward';
  } | null>(null);

  const baseStreamUrl = useMemo(() => getPlayableVideoUrl(video), [video]);
  const streamUrl = useMemo(() => {
    if (!baseStreamUrl) return '';
    if (retryCount === 0) return baseStreamUrl;
    const sep = baseStreamUrl.includes('?') ? '&' : '?';
    return `${baseStreamUrl}${sep}_retry=${retryCount}`;
  }, [baseStreamUrl, retryCount]);
  const posterUrl = useMemo(
    () => getProxiedThumbUrl(video.thumbnailUrl),
    [video.thumbnailUrl]
  );
  const externalTelegramUrl = useMemo(() => {
    if (!baseStreamUrl.startsWith('/api/telegram/public-media')) return null;
    try {
      const parsed = new URL(baseStreamUrl, 'http://localhost');
      const post = parsed.searchParams.get('post')?.trim();
      if (post && /^[A-Za-z0-9_]{4,32}\/\d{1,12}$/.test(post)) {
        return `https://t.me/${post}`;
      }
    } catch {
      // ignore
    }
    return null;
  }, [baseStreamUrl]);

  const nextVideo = useMemo(() => {
    if (queue.length <= 1) return null;
    const idx = queue.findIndex((item) => item.id === video.id);
    if (idx === -1) return queue[0];
    return queue[(idx + 1) % queue.length];
  }, [video, queue]);

  const triggerFlash = useCallback((type: 'play' | 'pause' | 'rewind' | 'forward') => {
    setGestureFlash({ id: Date.now(), type });
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => {
      setGestureFlash(null);
    }, 650);
  }, []);

  const wakeHud = useCallback(() => {
    setShowHud(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused && !showQueueDrawer && !showSpeedMenu) {
        setShowHud(false);
      }
    }, 2800);
  }, [showQueueDrawer, showSpeedMenu]);

  const handleClose = useCallback(() => {
    const el = videoRef.current;
    if (video && el) {
      const d =
        Number.isFinite(el.duration) && el.duration > 0
          ? el.duration
          : duration || video.durationSeconds;
      if (d > 0 && el.currentTime > 0) {
        onProgressUpdate(video.id, el.currentTime, d, true);
      }
    }
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => {});
    }
    onClose();
  }, [video, duration, onProgressUpdate, onClose]);

  const togglePlay = useCallback(() => {
    const el = videoRef.current;
    if (!el || !streamUrl) return;
    if (el.paused) {
      el.play().catch(() => {});
      triggerFlash('play');
    } else {
      el.pause();
      triggerFlash('pause');
    }
    wakeHud();
  }, [streamUrl, triggerFlash, wakeHud]);

  const skipSeconds = useCallback(
    (delta: number) => {
      const el = videoRef.current;
      if (!el) return;
      el.currentTime = Math.max(0, Math.min(el.duration || duration, el.currentTime + delta));
      triggerFlash(delta < 0 ? 'rewind' : 'forward');
      wakeHud();
    },
    [duration, triggerFlash, wakeHud]
  );

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (containerRef.current?.requestFullscreen) {
      containerRef.current.requestFullscreen().catch(() => {});
    } else {
      const webkitVideo = videoRef.current as
        | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
        | null;
      webkitVideo?.webkitEnterFullscreen?.();
    }
  }, []);

  const togglePip = useCallback(async () => {
    const el = videoRef.current;
    if (!el || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        setIsPipActive(false);
      } else {
        await el.requestPictureInPicture();
        setIsPipActive(true);
      }
    } catch {
      // Ignore PiP gesture failures
    }
  }, []);

  // Keyboard shortcuts (Space / K, J / ArrowLeft, L / ArrowRight, Up/Down Vol, M, F, P, N, Esc)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showSpeedMenu) {
          setShowSpeedMenu(false);
        } else if (showQueueDrawer) {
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
        togglePlay();
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') {
        e.preventDefault();
        skipSeconds(-10);
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
        e.preventDefault();
        skipSeconds(10);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const nextVol = Math.min(1, Number((el.volume + 0.1).toFixed(2)));
        el.volume = nextVol;
        el.muted = false;
        setVolume(nextVol);
        setIsMuted(false);
        wakeHud();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextVol = Math.max(0, Number((el.volume - 0.1).toFixed(2)));
        el.volume = nextVol;
        el.muted = nextVol === 0;
        setVolume(nextVol);
        setIsMuted(nextVol === 0);
        wakeHud();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        const nextMuted = !el.muted;
        el.muted = nextMuted;
        setIsMuted(nextMuted);
        wakeHud();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === 'p') {
        e.preventDefault();
        togglePip();
      } else if (e.key.toLowerCase() === 'n' && nextVideo) {
        e.preventDefault();
        onSelectVideo(nextVideo);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    showSpeedMenu,
    showQueueDrawer,
    handleClose,
    togglePlay,
    skipSeconds,
    toggleFullscreen,
    togglePip,
    nextVideo,
    onSelectVideo,
    wakeHud,
  ]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      if (autoRetryTimerRef.current) clearTimeout(autoRetryTimerRef.current);
    };
  }, []);

  const totalDuration = duration || video.durationSeconds || 0;

  const seekToClientX = useCallback(
    (clientX: number) => {
      const bar = scrubBarRef.current;
      const el = videoRef.current;
      const total = el?.duration || totalDuration;
      if (!bar || !el || !total) return;
      const rect = bar.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const targetTime = ratio * total;
      el.currentTime = targetTime;
      setCurrentTime(targetTime);
      setHoverTime({ x: ratio * 100, time: targetTime });
      wakeHud();
    },
    [totalDuration, wakeHud]
  );

  useEffect(() => {
    if (!isScrubbing) return;
    const onMove = (e: PointerEvent) => seekToClientX(e.clientX);
    const onUp = () => setIsScrubbing(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isScrubbing, seekToClientX]);

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number.parseFloat(e.target.value);
    setVolume(val);
    if (videoRef.current) {
      videoRef.current.volume = val;
      videoRef.current.muted = val === 0;
    }
    setIsMuted(val === 0);
  };

  const selectPlaybackRate = (rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
    setShowSpeedMenu(false);
  };

  const progressPercent = totalDuration > 0 ? Math.min(100, (currentTime / totalDuration) * 100) : 0;
  const bufferedPercent = totalDuration > 0 ? Math.min(100, (bufferedEnd / totalDuration) * 100) : 0;
  const secondsLeft = Math.max(0, Math.ceil(totalDuration - currentTime));
  const showUpNextCard =
    Boolean(nextVideo) &&
    !upNextCancelled &&
    totalDuration > 15 &&
    secondsLeft <= 10 &&
    currentTime > 3;

  const episodeLabel =
    video.season !== undefined && video.episode !== undefined
      ? `S${String(video.season).padStart(2, '0')} · E${String(video.episode).padStart(2, '0')}`
      : null;

  const cursorHidden = isPlaying && !showHud && !showQueueDrawer && !showSpeedMenu && !mediaError;

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Watching ${video.title}`}
      onMouseMove={wakeHud}
      onTouchStart={wakeHud}
      onClick={() => {
        setShowSpeedMenu(false);
        wakeHud();
      }}
      className={`fixed inset-0 z-50 bg-black flex flex-col justify-between select-none ${
        cursorHidden ? 'cursor-none' : ''
      }`}
    >
      {/* Video Surface */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-black">
        {streamUrl && !mediaError ? (
          <>
            <video
              ref={videoRef}
              key={`${video.id}-${retryCount}`}
              src={streamUrl}
              poster={posterUrl}
              playsInline
              autoPlay
              preload="auto"
              onClick={(e) => {
                e.stopPropagation();
                setShowSpeedMenu(false);
                togglePlay();
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                const isLeft = e.clientX - rect.left < rect.width / 2;
                skipSeconds(isLeft ? -10 : 10);
              }}
              onLoadStart={() => setIsBuffering(true)}
              onWaiting={() => setIsBuffering(true)}
              onSeeking={() => setIsBuffering(true)}
              onLoadedData={() => setIsBuffering(false)}
              onCanPlay={() => setIsBuffering(false)}
              onCanPlayThrough={() => setIsBuffering(false)}
              onPlaying={() => {
                if (autoRetryTimerRef.current) {
                  clearTimeout(autoRetryTimerRef.current);
                  autoRetryTimerRef.current = null;
                }
                setIsBuffering(false);
                setIsPlaying(true);
                wakeHud();
                if (
                  nextVideo &&
                  warmedNextIdRef.current !== nextVideo.id &&
                  (nextVideo.videoUrl.startsWith('/api/telegram/mtproto/stream') ||
                    nextVideo.videoUrl.startsWith('/api/telegram/public-media'))
                ) {
                  warmedNextIdRef.current = nextVideo.id;
                  const sep = nextVideo.videoUrl.includes('?') ? '&' : '?';
                  fetch(`${nextVideo.videoUrl}${sep}warm=1`).catch(() => {});
                }
              }}
              onLoadedMetadata={(e) => {
                hasLoadedMetadataRef.current = true;
                if (autoRetryTimerRef.current) {
                  clearTimeout(autoRetryTimerRef.current);
                  autoRetryTimerRef.current = null;
                }
                const el = e.currentTarget;
                const d = Number.isFinite(el.duration) ? el.duration : video.durationSeconds;
                setDuration(d);
                el.volume = volume;
                el.muted = isMuted;
                el.playbackRate = playbackRate;
                if (
                  resumeOverrideRef.current !== null &&
                  resumeOverrideRef.current > 0 &&
                  (!Number.isFinite(d) || d <= 0 || resumeOverrideRef.current < d - 1)
                ) {
                  el.currentTime = resumeOverrideRef.current;
                  resumeOverrideRef.current = null;
                } else if (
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
                setIsBuffering(false);
                const el = e.currentTarget;
                const d = Number.isFinite(el.duration) ? el.duration : totalDuration;
                setCurrentTime(el.currentTime);
                lastKnownTimeRef.current = el.currentTime;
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
                if (!el.paused && el.readyState >= 3) {
                  setIsBuffering(false);
                }
                lastKnownTimeRef.current = ct;
                if (
                  autoRecoveryCountRef.current > 0 &&
                  ct - lastRecoveryTimeRef.current > 5
                ) {
                  autoRecoveryCountRef.current = 0;
                }
                setCurrentTime(ct);
                if (d > 0) {
                  onProgressUpdate(video.id, ct, d);
                }
                if (el.buffered.length > 0) {
                  for (let i = 0; i < el.buffered.length; i += 1) {
                    if (ct >= el.buffered.start(i) && ct <= el.buffered.end(i)) {
                      setBufferedEnd(el.buffered.end(i));
                      break;
                    }
                  }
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
                const currentPos = Math.max(lastKnownTimeRef.current, videoEl.currentTime || 0);
                const streamWasActive = hasLoadedMetadataRef.current || currentPos > 0.5;
                const fallbackMsg =
                  'This video stream could not be decoded directly in your browser.';

                const triggerAutoRecover = (maxRetries = 3) => {
                  if (autoRecoveryCountRef.current >= maxRetries) return false;
                  autoRecoveryCountRef.current += 1;
                  const attemptNum = autoRecoveryCountRef.current;
                  lastRecoveryTimeRef.current = currentPos;
                  resumeOverrideRef.current = currentPos > 0.5 ? currentPos : null;
                  setIsBuffering(true);
                  if (autoRetryTimerRef.current) clearTimeout(autoRetryTimerRef.current);
                  autoRetryTimerRef.current = setTimeout(() => {
                    setRetryCount((c) => c + 1);
                  }, 250 * attemptNum);
                  return true;
                };

                if (streamUrl.startsWith('/api/telegram/')) {
                  fetch(streamUrl, {
                    headers: { Range: 'bytes=0-1' },
                    signal: AbortSignal.timeout(20000),
                  })
                    .then(async (res) => {
                      const isTransientStatus =
                        res.status === 502 || res.status === 503 || res.status === 504;
                      if (!res.ok && res.status !== 206) {
                        if (isTransientStatus && triggerAutoRecover(3)) {
                          return;
                        }
                        setIsBuffering(false);
                        const data = (await res.json().catch(() => null)) as {
                          error?: string;
                        } | null;
                        if (data?.error) {
                          setMediaError(data.error);
                        } else if (res.status === 401 || res.status === 503) {
                          setMediaError(
                            'This video stream is temporarily unavailable. Please try again later.'
                          );
                        } else {
                          setMediaError(fallbackMsg);
                        }
                      } else if (
                        (mediaErrCode === 2 || streamWasActive) &&
                        triggerAutoRecover(3)
                      ) {
                        return;
                      } else if (
                        (mediaErrCode === 3 || mediaErrCode === 4) &&
                        triggerAutoRecover(1)
                      ) {
                        return;
                      } else if (mediaErrCode === 3 || mediaErrCode === 4) {
                        setIsBuffering(false);
                        setMediaError(
                          'Your browser cannot decode this video codec or container (such as HEVC/x265, 10-bit, or MKV). Try another browser or watch the file in Telegram.'
                        );
                      } else {
                        setIsBuffering(false);
                        setMediaError(fallbackMsg);
                      }
                    })
                    .catch(() => {
                      if (!triggerAutoRecover(3)) {
                        setIsBuffering(false);
                        setMediaError(
                          'Connection interrupted while streaming this video. Click Retry Stream to resume.'
                        );
                      }
                    });
                } else if ((mediaErrCode === 2 || streamWasActive) && triggerAutoRecover(3)) {
                  return;
                } else {
                  setIsBuffering(false);
                  if (mediaErrCode === 3 || mediaErrCode === 4) {
                    setMediaError(
                      'Your browser cannot decode this video codec or container.'
                    );
                  } else {
                    setMediaError(fallbackMsg);
                  }
                }
              }}
              className={`w-full h-full max-h-screen cursor-pointer transition-all duration-200 ${
                fillMode === 'fill' ? 'object-cover' : 'object-contain'
              }`}
            />

            {/* Buffering Spinner */}
            {isBuffering && (
              <div
                aria-label="Buffering video stream"
                className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/35"
              >
                <div className="w-14 h-14 rounded-full bg-black/80 border border-white/15 flex items-center justify-center shadow-lg">
                  <Loader2 className="w-7 h-7 text-[#E50914] animate-spin" />
                </div>
                <span className="text-xs font-medium text-zinc-200 bg-black/70 px-3 py-1 rounded-md">
                  Buffering stream...
                </span>
              </div>
            )}

            {/* Center Play/Pause or Left/Right Seek Gesture Flash */}
            {gestureFlash && !isBuffering && (
              <div
                key={gestureFlash.id}
                aria-hidden="true"
                className={`pointer-events-none absolute inset-y-0 flex items-center justify-center ${
                  gestureFlash.type === 'rewind'
                    ? 'left-12 sm:left-24'
                    : gestureFlash.type === 'forward'
                    ? 'right-12 sm:right-24'
                    : 'inset-x-0'
                }`}
              >
                <div className="flex flex-col items-center gap-1.5 px-5 py-4 rounded-full bg-black/75 border border-white/15 text-white animate-pulse">
                  {gestureFlash.type === 'play' && <Play className="w-8 h-8 fill-current ml-0.5" />}
                  {gestureFlash.type === 'pause' && <Pause className="w-8 h-8 fill-current" />}
                  {gestureFlash.type === 'rewind' && (
                    <>
                      <RotateCcw className="w-7 h-7" />
                      <span className="font-mono text-xs font-semibold">-10s</span>
                    </>
                  )}
                  {gestureFlash.type === 'forward' && (
                    <>
                      <RotateCw className="w-7 h-7" />
                      <span className="font-mono text-xs font-semibold">+10s</span>
                    </>
                  )}
                </div>
              </div>
            )}
          </>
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
                  Unable to Play Video
                </h3>
                <p className="text-sm text-zinc-300 leading-relaxed">
                  {mediaError ||
                    'This video could not be played right now. Please try again or choose another title.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  {streamUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        resumeOverrideRef.current =
                          lastKnownTimeRef.current > 0.5 ? lastKnownTimeRef.current : null;
                        autoRecoveryCountRef.current = 0;
                        setMediaError(null);
                        setIsBuffering(true);
                        setRetryCount((c) => c + 1);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#E50914] hover:bg-[#F6121D] text-white text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>Retry Stream</span>
                    </button>
                  )}
                  {externalTelegramUrl && (
                    <a
                      href={externalTelegramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2.5 bg-white/12 hover:bg-white/20 text-white text-xs sm:text-sm font-medium rounded-md transition-colors"
                    >
                      <span>Open in Telegram</span>
                    </a>
                  )}
                  {(!streamUrl || streamUrl.startsWith('/api/telegram/')) && (
                    <a
                      href="/admin"
                      className="inline-flex items-center gap-2 px-4 py-2.5 border border-white/15 hover:bg-white/10 text-zinc-200 hover:text-white text-xs sm:text-sm font-medium rounded-md transition-colors"
                    >
                      <span>Admin 2GB+ Setup</span>
                    </a>
                  )}
                  {nextVideo && (
                    <button
                      type="button"
                      onClick={() => onSelectVideo(nextVideo)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 bg-white/10 hover:bg-white/20 text-zinc-200 text-xs sm:text-sm font-medium rounded-md transition-colors cursor-pointer"
                    >
                      <SkipForward className="w-4 h-4" />
                      <span>Next Video</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Top Theater Overlay Bar */}
        <div
          className={`absolute top-0 inset-x-0 px-3 sm:px-8 py-4 sm:py-5 bg-gradient-to-b from-black/90 via-black/50 to-transparent transition-opacity duration-200 flex items-center justify-between gap-3 sm:gap-4 ${
            showHud || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
            <button
              type="button"
              onClick={handleClose}
              aria-label="Back to catalog"
              className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-md bg-black/60 hover:bg-white/20 border border-white/15 text-white text-xs sm:text-sm font-medium transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Back to Browse</span>
              <span className="sm:hidden">Back</span>
            </button>

            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-xl font-semibold text-white truncate">
                {video.title}
              </h2>
              <p className="text-xs text-zinc-300 truncate tabular-nums">
                {[video.category, episodeLabel, video.quality, video.fileSizeLabel]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close video player"
            className="p-2.5 rounded-full bg-black/60 hover:bg-white/20 border border-white/15 text-white transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Up Next Netflix Auto-Advance Card */}
        {showUpNextCard && nextVideo && (
          <div
            className="absolute bottom-28 right-4 sm:right-8 z-20 w-72 sm:w-80 bg-[#141418]/95 backdrop-blur-md border border-white/15 rounded-xl p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-[11px] font-semibold text-zinc-400 mb-2 tabular-nums">
              Up Next in {secondsLeft}s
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
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white hover:bg-white/90 text-black text-xs font-semibold rounded-md transition-colors cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5 fill-current" />
                <span>Play Next</span>
              </button>
              <button
                type="button"
                onClick={() => setUpNextCancelled(true)}
                className="px-3 py-2 bg-white/10 hover:bg-white/20 text-zinc-200 text-xs font-medium rounded-md transition-colors cursor-pointer"
              >
                Watch Credits
              </button>
            </div>
          </div>
        )}

        {/* Playlist Drawer */}
        {showQueueDrawer && (
          <aside
            aria-label="Playback playlist"
            className="absolute top-16 right-4 sm:right-8 bottom-28 z-30 w-80 sm:w-96 max-w-[calc(100vw-2rem)] bg-[#141418]/95 backdrop-blur-md border border-white/15 rounded-xl flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">
                Playlist ({queue.length})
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
            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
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
                    <div className="w-24 aspect-video rounded overflow-hidden shrink-0 bg-black relative">
                      <MediaPoster
                        src={item.thumbnailUrl}
                        alt={item.title}
                        title={item.title}
                        className="w-full h-full object-cover"
                      />
                      {active && (
                        <span className="absolute inset-0 bg-black/45 flex items-center justify-center">
                          <Play className="w-4 h-4 text-white fill-current" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-white truncate">{item.title}</p>
                      <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums truncate">
                        {item.durationLabel}
                        {item.quality ? ` · ${item.quality}` : ''}
                        {item.fileSizeLabel ? ` · ${item.fileSizeLabel}` : ''}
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
        className={`relative z-20 px-3 sm:px-8 pt-6 sm:pt-8 pb-4 sm:pb-5 bg-gradient-to-t from-black via-black/90 to-transparent transition-opacity duration-200 ${
          showHud || !isPlaying || isScrubbing ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Interactive Pointer-Drag Scrub Bar */}
        <div className="relative mb-3 sm:mb-3.5">
          {hoverTime && (
            <div
              className="absolute -top-9 -translate-x-1/2 px-2.5 py-1 rounded bg-[#141418] border border-white/20 text-xs font-mono text-white tabular-nums pointer-events-none shadow-lg"
              style={{ left: `${Math.min(96, Math.max(4, hoverTime.x))}%` }}
            >
              {formatDuration(hoverTime.time)}
            </div>
          )}
          <div
            ref={scrubBarRef}
            role="slider"
            tabIndex={0}
            aria-label="Seek video timeline"
            aria-valuemin={0}
            aria-valuemax={Math.round(totalDuration)}
            aria-valuenow={Math.round(currentTime)}
            onPointerDown={(e) => {
              setIsScrubbing(true);
              seekToClientX(e.clientX);
            }}
            onMouseMove={(e) => {
              if (!totalDuration) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
              setHoverTime({ x: ratio * 100, time: ratio * totalDuration });
            }}
            onMouseLeave={() => {
              if (!isScrubbing) setHoverTime(null);
            }}
            className="group relative h-2.5 sm:h-2 hover:h-3 bg-white/20 rounded-full cursor-pointer transition-all touch-none"
          >
            <div
              className="absolute inset-y-0 left-0 bg-white/40 rounded-full"
              style={{ width: `${bufferedPercent}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-[#E50914] rounded-full"
              style={{ width: `${progressPercent}%` }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-[#E50914] ring-2 ring-white/80 opacity-0 group-hover:opacity-100 transition-opacity shadow"
              style={{ left: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Control buttons row */}
        <div className="flex items-center justify-between gap-1 sm:gap-4">
          <div className="flex items-center gap-0.5 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="p-1.5 sm:p-2.5 rounded-md text-white hover:bg-white/12 transition-colors cursor-pointer shrink-0"
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
              ) : (
                <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={() => skipSeconds(-10)}
              aria-label="Rewind 10 seconds"
              className="relative p-1.5 sm:p-2.5 rounded-md text-zinc-200 hover:text-white hover:bg-white/12 transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            <button
              type="button"
              onClick={() => skipSeconds(10)}
              aria-label="Forward 10 seconds"
              className="relative p-1.5 sm:p-2.5 rounded-md text-zinc-200 hover:text-white hover:bg-white/12 transition-colors cursor-pointer shrink-0"
            >
              <RotateCw className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            {/* Volume (Mute button available on all devices, slider on sm+) */}
            <div className="flex items-center gap-2 group/vol shrink-0">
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
                className="p-1.5 sm:p-2.5 rounded-md text-zinc-200 hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4 sm:w-5 sm:h-5" />
                ) : (
                  <Volume2 className="w-4 h-4 sm:w-5 sm:h-5" />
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
                className="hidden sm:block w-20 accent-[#E50914] cursor-pointer"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowRemaining((prev) => !prev)}
              aria-label="Toggle elapsed or remaining time"
              className="font-mono text-[11px] sm:text-sm text-zinc-200 hover:text-white tabular-nums ml-0.5 sm:ml-1 px-1.5 py-1 rounded hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
            >
              {showRemaining && totalDuration > 0
                ? `-${formatDuration(Math.max(0, totalDuration - currentTime))}`
                : `${formatDuration(currentTime)} / ${formatDuration(totalDuration)}`}
            </button>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
            {/* Next Video with hover preview card */}
            {nextVideo && (
              <div
                className="relative hidden sm:block"
                onMouseEnter={() => setShowNextPreview(true)}
                onMouseLeave={() => setShowNextPreview(false)}
              >
                {showNextPreview && (
                  <div className="absolute bottom-full right-0 mb-3 w-64 bg-[#141418] border border-white/15 rounded-lg p-2.5 shadow-2xl pointer-events-none">
                    <p className="text-[11px] font-medium text-zinc-400 mb-1.5">Up Next</p>
                    <div className="flex items-center gap-2.5">
                      <div className="w-16 aspect-video rounded overflow-hidden shrink-0 bg-black">
                        <MediaPoster
                          src={nextVideo.thumbnailUrl}
                          alt={nextVideo.title}
                          title={nextVideo.title}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {nextVideo.title}
                        </p>
                        <p className="text-[11px] text-zinc-400 tabular-nums">
                          {nextVideo.durationLabel}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onSelectVideo(nextVideo)}
                  aria-label={`Play next video: ${nextVideo.title}`}
                  className="p-2.5 rounded-md text-zinc-200 hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
                >
                  <SkipForward className="w-5 h-5" />
                </button>
              </div>
            )}

            {/* Playback Speed Menu */}
            <div className="relative">
              {showSpeedMenu && (
                <div
                  role="menu"
                  aria-label="Playback speed"
                  className="absolute bottom-full right-0 mb-2 w-32 bg-[#141418] border border-white/15 rounded-lg py-1.5 shadow-2xl z-30"
                >
                  <p className="px-3 py-1 text-[11px] font-semibold text-zinc-400">Speed</p>
                  {PLAYBACK_RATES.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      role="menuitemradio"
                      aria-checked={playbackRate === rate}
                      onClick={() => selectPlaybackRate(rate)}
                      className="w-full px-3 py-1.5 flex items-center justify-between text-xs font-mono text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer tabular-nums"
                    >
                      <span>{rate}x</span>
                      {playbackRate === rate && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() => setShowSpeedMenu((prev) => !prev)}
                aria-label={`Playback speed ${playbackRate}x`}
                aria-expanded={showSpeedMenu}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-md hover:bg-white/12 font-mono text-xs font-medium text-white tabular-nums transition-colors cursor-pointer"
              >
                <Gauge className="w-4 h-4 text-zinc-300" />
                <span>{playbackRate}x</span>
              </button>
            </div>

            {/* Aspect Fit/Fill Toggle */}
            <button
              type="button"
              onClick={() => setFillMode((prev) => (prev === 'fit' ? 'fill' : 'fit'))}
              aria-label={fillMode === 'fit' ? 'Zoom video to fill screen' : 'Fit video to screen'}
              title={fillMode === 'fit' ? 'Fill Screen' : 'Original Aspect'}
              className="hidden sm:inline-flex p-2.5 rounded-md text-zinc-200 hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
            >
              <Scaling className="w-5 h-5" />
            </button>

            {/* Picture-in-Picture */}
            {isPipSupported && (
              <button
                type="button"
                onClick={togglePip}
                aria-label={isPipActive ? 'Exit Picture-in-Picture' : 'Picture-in-Picture'}
                className={`hidden sm:inline-flex p-2.5 rounded-md transition-colors cursor-pointer ${
                  isPipActive
                    ? 'text-[#E50914] bg-white/12'
                    : 'text-zinc-200 hover:text-white hover:bg-white/12'
                }`}
              >
                <PictureInPicture2 className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowQueueDrawer((prev) => !prev)}
              aria-label="Toggle playlist"
              aria-expanded={showQueueDrawer}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                showQueueDrawer
                  ? 'bg-[#E50914] text-white'
                  : 'text-zinc-200 hover:text-white hover:bg-white/12'
              }`}
            >
              <ListVideo className="w-5 h-5" />
              <span className="hidden md:inline">Playlist</span>
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className="p-2.5 rounded-md text-zinc-200 hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
            >
              {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
