'use client';

import React from 'react';

export type NavFilter = 'all' | 'series' | 'movies' | 'mylist';

interface HeaderBarProps {
  activeNav: NavFilter;
  onSelectNav: (nav: NavFilter) => void;
  onOpenConnect: () => void;
  scrolled: boolean;
}

const NAV_ITEMS: Array<{ id: NavFilter; label: string }> = [
  { id: 'all', label: 'All Uploads' },
  { id: 'series', label: 'Series' },
  { id: 'movies', label: 'Movies' },
  { id: 'mylist', label: 'My List' },
];

export default function HeaderBar({
  activeNav,
  onSelectNav,
  onOpenConnect,
  scrolled,
}: HeaderBarProps) {
  return (
    <header
      className={`fixed top-0 inset-x-0 z-40 transition-colors duration-200 ${
        scrolled
          ? 'bg-[#08080A]/95 backdrop-blur-md border-b border-white/10'
          : 'bg-gradient-to-b from-[#08080A]/90 via-[#08080A]/55 to-transparent'
      }`}
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectNav('all');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50914] rounded-sm"
        >
          TELE<span className="text-[#E50914]">FLIX</span>
        </a>

        {/* Zone 2: Concise single-line nav links */}
        <nav
          aria-label="Primary catalog navigation"
          className="hidden md:flex items-center gap-6 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectNav(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50914] rounded-sm ${
                  isActive ? 'text-white font-semibold' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 -bottom-0.5 h-0.5 bg-[#E50914]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenConnect}
            className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#E50914] hover:bg-[#F6121D] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Connect Channel
          </button>
        </div>
      </div>
    </header>
  );
}
