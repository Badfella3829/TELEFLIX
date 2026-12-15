'use client';

import React, { useState } from 'react';
import { Film } from 'lucide-react';
import { getProxiedThumbUrl } from '@/lib/telegram-parser';

interface MediaPosterProps {
  src: string;
  alt: string;
  title?: string;
  className?: string;
}

export default function MediaPoster({
  src,
  alt,
  title,
  className = 'w-full h-full object-cover',
}: MediaPosterProps) {
  const resolvedSrc = getProxiedThumbUrl(src);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = !resolvedSrc || failedSrc === resolvedSrc;

  if (failed) {
    return (
      <div
        className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#18181F] via-[#101015] to-[#1D0B0E] p-4 text-center select-none"
        aria-label={alt}
      >
        <Film className="w-8 h-8 text-[#E50914]/70 mb-2 shrink-0" aria-hidden="true" />
        {title && (
          <span className="font-display text-xs font-medium text-zinc-300 line-clamp-2 max-w-[90%]">
            {title}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(resolvedSrc)}
      className={className}
    />
  );
}
