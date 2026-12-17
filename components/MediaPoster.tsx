'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Film } from 'lucide-react';
import { getProxiedThumbUrl } from '@/lib/telegram-parser';

interface MediaPosterProps {
  src: string;
  alt: string;
  title?: string;
  className?: string;
}

export default function MediaPoster(props: MediaPosterProps) {
  const resolvedSrc = getProxiedThumbUrl(props.src);
  if (!resolvedSrc) {
    return <PosterFallback alt={props.alt} title={props.title} />;
  }
  return <MediaPosterInner key={resolvedSrc} {...props} resolvedSrc={resolvedSrc} />;
}

function PosterFallback({ alt, title }: { alt: string; title?: string }) {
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

function MediaPosterInner({
  resolvedSrc,
  alt,
  title,
  className = 'w-full h-full object-cover',
}: MediaPosterProps & { resolvedSrc: string }) {
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [exhausted, setExhausted] = useState(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
      }
    };
  }, []);

  if (exhausted) {
    return <PosterFallback alt={alt} title={title} />;
  }

  const displaySrc =
    retryAttempt === 0
      ? resolvedSrc
      : `${resolvedSrc}${resolvedSrc.includes('?') ? '&' : '?'}_retry=${retryAttempt}`;

  return (
    <img
      src={displaySrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        const isTelegramProxy = resolvedSrc.startsWith('/api/telegram/');
        if (isTelegramProxy && retryAttempt < 2) {
          if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
          const delayMs = retryAttempt === 0 ? 750 : 1800;
          retryTimerRef.current = setTimeout(() => {
            setRetryAttempt((prev) => prev + 1);
          }, delayMs);
        } else {
          setExhausted(true);
        }
      }}
      className={className}
    />
  );
}
