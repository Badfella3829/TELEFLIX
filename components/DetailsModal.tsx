'use client';

import React, { useEffect } from 'react';
import { Check, ExternalLink, Play, Plus, X } from 'lucide-react';
import { VideoItem } from '@/lib/telegram-parser';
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
  useEffect(() => {
    if (!video) return;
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Details for ${video.title}`}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-sm overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-3xl bg-[#121216] border border-white/12 rounded-xl overflow-hidden shadow-2xl my-auto"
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
            className="absolute inset-0 bg-gradient-to-t from-[#121216] via-[#121216]/35 to-transparent"
          />

          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="absolute top-4 right-4 w-9 h-9 rounded-full bg-black/75 hover:bg-black text-white flex items-center justify-center border border-white/15 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="absolute bottom-5 left-6 right-6">
            <p className="text-xs font-medium text-zinc-300 mb-1.5">
              {video.channelName}
              {video.telegramMessageId ? ` · Post #${video.telegramMessageId}` : ''}
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight text-balance mb-4">
              {video.title}
            </h2>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onPlay(video)}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#E50914] hover:bg-[#F6121D] text-white text-sm font-semibold rounded-md transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>Play Now</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleMyList(video.id)}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white text-sm font-medium rounded-md border border-white/15 transition-colors cursor-pointer"
              >
                {inMyList ? (
                  <Check className="w-4 h-4 text-[#E50914]" aria-hidden="true" />
                ) : (
                  <Plus className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{inMyList ? 'In My List' : 'Add to My List'}</span>
              </button>

              {video.telegramLink && (
                <a
                  href={video.telegramLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-zinc-300 hover:text-white text-sm font-medium rounded-md border border-white/10 hover:border-white/25 transition-colors"
                >
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  <span>Open Post</span>
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Details body */}
        <div className="p-6 space-y-5">
          {/* Clean unboxed metadata strip */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-zinc-400 tabular-nums">
            <span className="text-zinc-200 font-medium">{video.category}</span>
            {episodeLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{episodeLabel}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{video.durationLabel}</span>
            {video.quality && (
              <>
                <span aria-hidden="true">·</span>
                <span>{video.quality}</span>
              </>
            )}
            {video.fileSizeLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{video.fileSizeLabel}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>Uploaded {publishedDate}</span>
          </div>

          <p className="text-sm sm:text-base text-zinc-300 leading-relaxed">
            {video.synopsis}
          </p>

          {video.tags.length > 0 && (
            <p className="text-xs text-zinc-400">
              <span className="text-zinc-500 mr-2">Auto-detected tags:</span>
              {video.tags.join(' · ')}
            </p>
          )}

          {video.playableNotice && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              {video.playableNotice}
            </div>
          )}

          {/* Raw Telegram Caption Box */}
          <div className="border-t border-white/10 pt-4">
            <h3 className="text-xs font-semibold text-zinc-400 mb-2">
              Original Telegram Caption
            </h3>
            <pre className="whitespace-pre-wrap font-sans text-xs text-zinc-300 bg-[#08080A] border border-white/8 rounded-lg p-3.5 leading-relaxed">
              {video.rawCaption}
            </pre>
          </div>

          {/* Up Next in Channel */}
          {relatedVideos.length > 0 && (
            <div className="border-t border-white/10 pt-4">
              <h3 className="text-sm font-semibold text-white mb-3">
                More from {video.channelName}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {relatedVideos.slice(0, 4).map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => onPlay(rel)}
                    className="flex items-center gap-3 p-2 rounded-lg bg-[#08080A] hover:bg-white/8 border border-white/8 text-left transition-colors cursor-pointer"
                  >
                    <div className="w-24 aspect-video rounded overflow-hidden shrink-0 bg-[#18181F]">
                      <MediaPoster
                        src={rel.thumbnailUrl}
                        alt={rel.title}
                        title={rel.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-zinc-100 truncate">
                        {rel.title}
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                        {rel.category} · {rel.durationLabel}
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
