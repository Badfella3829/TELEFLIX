'use client';

import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, ExternalLink, Play, Plus, X } from 'lucide-react';
import { VideoItem, isValidTelegramPostLink } from '@/lib/telegram-parser';
import MediaPoster from './MediaPoster';

interface DetailsModalProps {
  video: VideoItem | null;
  relatedVideos: VideoItem[];
  inMyList: boolean;
  onClose: () => void;
  onPlay: (video: VideoItem) => void;
  onToggleMyList: (videoId: string) => void;
}

export default function DetailsModal({
  video,
  relatedVideos,
  inMyList,
  onClose,
  onPlay,
  onToggleMyList,
}: DetailsModalProps) {
  const [showRawCaption, setShowRawCaption] = useState(false);

  useEffect(() => {
    if (!video) return;
    if (
      video.sourceType === 'telegram-mtproto' &&
      video.videoUrl.startsWith('/api/telegram/mtproto/stream')
    ) {
      const sep = video.videoUrl.includes('?') ? '&' : '?';
      fetch(`${video.videoUrl}${sep}warm=1`).catch(() => {});
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [video, onClose]);

  if (!video) return null;

  const publishedDate = new Date(video.publishedAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const episodeLabel =
    video.season !== undefined && video.episode !== undefined
      ? `Season ${video.season} · Episode ${video.episode}`
      : video.episode !== undefined
      ? `Episode ${video.episode}`
      : null;

  const safeTelegramLink = isValidTelegramPostLink(video.telegramLink) ? video.telegramLink : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Details for ${video.title}`}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/85 backdrop-blur-sm overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl bg-[#141418] border border-white/12 rounded-xl overflow-hidden shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top widescreen banner */}
        <div className="relative aspect-video w-full bg-[#08080A]">
          <MediaPoster
            src={video.thumbnailUrl}
            alt={video.title}
            title={video.title}
            className="w-full h-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#141418] via-[#141418]/45 to-transparent"
          />

          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="absolute top-4 right-4 w-9 h-9 rounded-full bg-black/80 hover:bg-black text-white flex items-center justify-center border border-white/15 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="absolute bottom-6 left-6 right-6 sm:left-8 sm:right-8">
            <p className="text-xs font-medium text-zinc-300 mb-1.5">
              {video.channelName}
              {video.telegramMessageId ? ` · Post #${video.telegramMessageId}` : ''}
            </p>
            <h2 className="font-display text-2xl sm:text-4xl font-bold text-white tracking-tight text-balance mb-5">
              {video.title}
            </h2>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onPlay(video)}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-white hover:bg-white/90 text-black text-sm font-semibold rounded-md transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>Play</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleMyList(video.id)}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-zinc-500/35 hover:bg-zinc-500/50 text-white text-sm font-medium rounded-md border border-white/15 transition-colors cursor-pointer"
              >
                {inMyList ? (
                  <Check className="w-4 h-4 text-[#E50914]" aria-hidden="true" />
                ) : (
                  <Plus className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{inMyList ? 'In My List' : 'My List'}</span>
              </button>

              {safeTelegramLink && (
                <a
                  href={safeTelegramLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-zinc-200 hover:text-white text-sm font-medium rounded-md border border-white/15 hover:border-white/30 transition-colors"
                >
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  <span>Open Post</span>
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Netflix 2-column details body */}
        <div className="p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2 space-y-4">
              {/* Clean unboxed metadata strip */}
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-zinc-300 tabular-nums">
                {video.year && <span className="font-semibold text-white">{video.year}</span>}
                {video.year && (
                  <span aria-hidden="true" className="text-zinc-500">
                    ·
                  </span>
                )}
                <span>{video.durationLabel}</span>
                {video.quality && (
                  <>
                    <span aria-hidden="true" className="text-zinc-500">
                      ·
                    </span>
                    <span className="font-semibold text-white">{video.quality}</span>
                  </>
                )}
                {video.fileSizeLabel && (
                  <>
                    <span aria-hidden="true" className="text-zinc-500">
                      ·
                    </span>
                    <span>{video.fileSizeLabel}</span>
                  </>
                )}
                {episodeLabel && (
                  <>
                    <span aria-hidden="true" className="text-zinc-500">
                      ·
                    </span>
                    <span>{episodeLabel}</span>
                  </>
                )}
              </div>

              <p className="text-sm sm:text-base text-zinc-200 leading-relaxed">
                {video.synopsis}
              </p>

              {video.playableNotice && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                  {video.playableNotice}
                </div>
              )}
            </div>

            <div className="space-y-2.5 text-xs leading-relaxed">
              <p>
                <span className="text-zinc-500">Category: </span>
                <span className="text-zinc-200">{video.category}</span>
              </p>
              <p>
                <span className="text-zinc-500">Channel: </span>
                <span className="text-zinc-200">{video.channelName}</span>
              </p>
              <p className="tabular-nums">
                <span className="text-zinc-500">Uploaded: </span>
                <span className="text-zinc-200">{publishedDate}</span>
              </p>
              {video.tags.length > 0 && (
                <p>
                  <span className="text-zinc-500">Tags: </span>
                  <span className="text-zinc-300">{video.tags.join(', ')}</span>
                </p>
              )}
            </div>
          </div>

          {/* Collapsible Raw Telegram Caption */}
          <div className="border-t border-white/10 pt-4">
            <button
              type="button"
              onClick={() => setShowRawCaption((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white transition-colors cursor-pointer"
            >
              <span>Original Telegram Caption</span>
              {showRawCaption ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            {showRawCaption && (
              <pre className="mt-2.5 whitespace-pre-wrap font-sans text-xs text-zinc-300 bg-[#08080A] border border-white/8 rounded-lg p-3.5 leading-relaxed">
                {video.rawCaption}
              </pre>
            )}
          </div>

          {/* More Like This / Channel Playlist */}
          {relatedVideos.length > 0 && (
            <div className="border-t border-white/10 pt-5">
              <h3 className="font-display text-base font-semibold text-white mb-3.5">
                More Like This from {video.channelName}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {relatedVideos.slice(0, 6).map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => onPlay(rel)}
                    className="group flex flex-col rounded-lg bg-[#0C0C10] hover:bg-[#1C1C22] border border-white/8 overflow-hidden text-left transition-colors cursor-pointer"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-[#18181F]">
                      <MediaPoster
                        src={rel.thumbnailUrl}
                        alt={rel.title}
                        title={rel.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <span className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/35">
                        <span className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center shadow">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </span>
                      </span>
                      <span className="absolute bottom-2 right-2 font-mono text-[11px] text-zinc-200 tabular-nums drop-shadow">
                        {rel.durationLabel}
                      </span>
                    </div>
                    <div className="p-3 min-w-0">
                      <p className="text-xs font-semibold text-zinc-100 truncate">
                        {rel.title}
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums truncate">
                        {rel.category}
                        {rel.quality ? ` · ${rel.quality}` : ''}
                        {rel.fileSizeLabel ? ` · ${rel.fileSizeLabel}` : ''}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
