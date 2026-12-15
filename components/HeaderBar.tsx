'use client';

import React from 'react';
import { Search, X } from 'lucide-react';

export type NavFilter = 'all' | 'series' | 'movies' | 'mylist';

interface HeaderBarProps {
  activeNav: NavFilter;
  onSelectNav: (nav: NavFilter) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  scrolled: boolean;
}

const NAV_ITEMS: Array<{ id: NavFilter; label: string }> = [
  { id: 'all', label: 'Home' },
  { id: 'series', label: 'Series' },
  { id: 'movies', label: 'Movies' },
  { id: 'mylist', label: 'My List' },
];

export default function HeaderBar({
  activeNav,
  onSelectNav,
  searchQuery,
  onSearchChange,
  scrolled,
}: HeaderBarProps) {
  return (
    <header
      className={`fixed top-0 inset-x-0 z-40 transition-colors duration-300 ${
        scrolled
          ? 'bg-[#08080A]/95 backdrop-blur-md border-b border-white/10'
          : 'bg-gradient-to-b from-black/90 via-black/50 to-transparent'
      }`}
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectNav('all');
            onSearchChange('');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50914] rounded-sm"
        >
          TELE<span className="text-[#E50914]">FLIX</span>
        </a>

        {/* Zone 2: Concise single-line nav links */}
        <nav
          aria-label="Primary catalog navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectNav(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50914] rounded-sm ${
                  isActive ? 'text-white font-semibold' : 'text-zinc-300 hover:text-white'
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

        {/* Zone 3: Viewer Search */}
        <div className="relative w-44 sm:w-64 md:w-72 shrink-0">
          <Search
            className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search titles, genres..."
            aria-label="Search catalog"
            className="w-full pl-9 pr-8 py-1.5 sm:py-2 bg-black/55 backdrop-blur-sm border border-white/15 rounded-md text-xs sm:text-sm text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#E50914] focus:bg-[#121216]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
