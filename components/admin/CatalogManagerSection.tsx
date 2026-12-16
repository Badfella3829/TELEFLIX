'use client';

import React, { useMemo, useState } from 'react';
import {
  Film,
  Loader2,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { filterAdminCatalogVideos } from '@/lib/admin-helpers';
import {
  ChannelConfig,
  PublicVideoItem,
  VideoItem,
  sanitizeVideoForPublic,
} from '@/lib/telegram-parser';
import MediaPoster from '../MediaPoster';
import VideoPlayerModal from '../VideoPlayerModal';

interface CatalogManagerSectionProps {
  channel: ChannelConfig;
  videos: VideoItem[];
  isLoading: boolean;
  authHeaders: () => HeadersInit;
  onSessionExpired: (status: number) => boolean;
  onCatalogUpdated: (videos: VideoItem[], channel?: ChannelConfig, note?: string) => void;
  onError: (msg: string) => void;
}

const CATEGORY_OPTIONS = [
  'Movies & Cinema',
  'Series & Episodes',
  'Documentaries',
  'Music & Studio',
  'Tech & Tutorials',
  'Channel Uploads',
  'Featured',
];

export default function CatalogManagerSection({
  videos,
  isLoading,
  authHeaders,
  onSessionExpired,
  onCatalogUpdated,
  onError,
}: CatalogManagerSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [showAddForm, setShowAddForm] = useState(false);

  // Add / import post form
  const [importCaption, setImportCaption] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importPresetMedia, setImportPresetMedia] = useState('neon-monsoon');
  const [submittingAdd, setSubmittingAdd] = useState(false);

  // Edit title modal state
  const [editingVideo, setEditingVideo] = useState<VideoItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('Movies & Cinema');
  const [editQuality, setEditQuality] = useState('1080P');
  const [editYear, setEditYear] = useState('');
  const [editSeason, setEditSeason] = useState('');
  const [editEpisode, setEditEpisode] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editSynopsis, setEditSynopsis] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Inline delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [previewVideo, setPreviewVideo] = useState<PublicVideoItem | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>(videos.map((v) => v.category).filter(Boolean));
    return Array.from(set).sort();
  }, [videos]);

  const filteredVideos = useMemo(
    () => filterAdminCatalogVideos(videos, searchQuery, categoryFilter),
    [videos, searchQuery, categoryFilter]
  );

  const openEditModal = (video: VideoItem) => {
    setEditingVideo(video);
    setEditTitle(video.title);
    setEditCategory(video.category || 'Movies & Cinema');
    setEditQuality(video.quality || '1080P');
    setEditYear(video.year ? String(video.year) : '');
    setEditSeason(video.season !== undefined ? String(video.season) : '');
    setEditEpisode(video.episode !== undefined ? String(video.episode) : '');
    setEditTags(video.tags.join(', '));
    setEditSynopsis(video.synopsis);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVideo) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/catalog/${encodeURIComponent(editingVideo.id)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({
          title: editTitle,
          category: editCategory,
          quality: editQuality,
          year: editYear.trim() || null,
          season: editSeason.trim() || null,
          episode: editEpisode.trim() || null,
          tags: editTags,
          synopsis: editSynopsis,
        }),
      });
      if (onSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'Unable to update title.');
        return;
      }
      setEditingVideo(null);
      onCatalogUpdated(data.videos, data.channel, `Updated "${editTitle.trim()}".`);
    } catch {
      onError('Network error saving title changes.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (video: VideoItem) => {
    setDeletingId(video.id);
    try {
      const res = await fetch(`/api/catalog/${encodeURIComponent(video.id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (onSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'Unable to remove title.');
        return;
      }
      setConfirmDeleteId(null);
      onCatalogUpdated(data.videos, data.channel, `Removed "${video.title}" from catalog.`);
    } catch {
      onError('Network error removing title.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleImportPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importCaption.trim() && !importFileName.trim()) {
      onError('Enter a post caption or video filename to add.');
      return;
    }

    setSubmittingAdd(true);
    try {
      const res = await fetch('/api/catalog', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          caption: importCaption.trim(),
          fileName: importFileName.trim(),
          videoUrl: `/videos/${importPresetMedia}.mp4`,
          thumbnailUrl: `/posters/${importPresetMedia}.jpg`,
          durationSeconds: 12,
        }),
      });
      if (onSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'Unable to add title.');
        return;
      }
      setImportCaption('');
      setImportFileName('');
      setShowAddForm(false);
      onCatalogUpdated(data.videos, data.channel, `Added "${data.imported.title}" to catalog.`);
    } catch {
      onError('Network error importing title.');
    } finally {
      setSubmittingAdd(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter & Actions Bar */}
      <div className="bg-[#121216] border border-white/10 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search titles, tags, or post ID..."
              aria-label="Search catalog titles"
              className="w-full pl-9 pr-3.5 py-2 bg-[#08080A] border border-white/12 rounded-lg text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="px-3 py-2 bg-[#08080A] border border-white/12 rounded-lg text-xs sm:text-sm text-zinc-200 focus:outline-none focus:border-[#E50914]"
          >
            <option value="all">All Categories ({videos.length})</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] text-white text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{showAddForm ? 'Close Importer' : 'Add / Import Post'}</span>
        </button>
      </div>

      {/* Collapsible Manual Post Importer */}
      {showAddForm && (
        <form
          onSubmit={handleImportPost}
          className="bg-[#121216] border border-white/12 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-white">
              Add or Test Caption Parser
            </h3>
            <span className="text-[11px] text-zinc-400">
              Auto-parses Title, Season/Episode, Year &amp; Category
            </span>
          </div>

          <div>
            <label
              htmlFor="admin-import-caption"
              className="block text-xs font-medium text-zinc-300 mb-1.5"
            >
              Video Caption
            </label>
            <textarea
              id="admin-import-caption"
              rows={3}
              value={importCaption}
              onChange={(e) => setImportCaption(e.target.value)}
              placeholder={`Midnight Horizon S01E03 (2026) 1080p\nAn orbital rescue crew intercepts a rogue signal.\n#Series #SciFi`}
              className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="admin-import-filename"
                className="block text-xs font-medium text-zinc-300 mb-1.5"
              >
                Optional Filename
              </label>
              <input
                id="admin-import-filename"
                type="text"
                value={importFileName}
                onChange={(e) => setImportFileName(e.target.value)}
                placeholder="Midnight_Horizon_S01E03_1080p.mp4"
                className="w-full px-3.5 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-import-preset"
                className="block text-xs font-medium text-zinc-300 mb-1.5"
              >
                Sample Stream Clip
              </label>
              <select
                id="admin-import-preset"
                value={importPresetMedia}
                onChange={(e) => setImportPresetMedia(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
              >
                <option value="neon-monsoon">Neon Monsoon (1080p Clip)</option>
                <option value="aurora-station">Aurora Station (Sci-Fi Clip)</option>
                <option value="alpine-expedition">Alpine Expedition (4K Clip)</option>
                <option value="analog-signal">Analog Signal (Studio Clip)</option>
                <option value="midnight-broth">Midnight Broth (Culinary Clip)</option>
                <option value="red-dune-rally">Red Dune Rally (Action Clip)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3.5 py-2 text-xs text-zinc-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingAdd || isLoading}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer"
            >
              {submittingAdd ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              <span>Add to Catalog</span>
            </button>
          </div>
        </form>
      )}

      {/* Movies & Series Table */}
      <div className="bg-[#121216] border border-white/10 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-300 tabular-nums">
            Showing {filteredVideos.length} of {videos.length} titles
          </span>
        </div>

        {filteredVideos.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Film className="w-7 h-7 text-zinc-600 mx-auto" />
            <p className="text-sm text-zinc-300">No matching movies or episodes found.</p>
            <p className="text-xs text-zinc-500">
              Try clearing filters or syncing a channel under Telegram Channel Connection.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400 bg-[#0C0C10]">
                  <th className="py-3 px-4 font-medium">Title</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Episode / Year</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Quality / Size</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Source</th>
                  <th className="py-3 px-4 font-medium text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {filteredVideos.map((v) => (
                  <tr key={v.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 px-4 max-w-[290px]">
                      <div className="flex items-center gap-3">
                        <div className="w-14 h-8 rounded overflow-hidden bg-[#08080A] border border-white/10 shrink-0">
                          <MediaPoster
                            src={v.thumbnailUrl}
                            alt={v.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-white truncate">{v.title}</p>
                          <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                            {v.telegramMessageId ? `Post #${v.telegramMessageId}` : v.id}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-zinc-300 whitespace-nowrap">{v.category}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-zinc-400 whitespace-nowrap">
                      {v.season !== undefined && v.episode !== undefined
                        ? `S${String(v.season).padStart(2, '0')}E${String(v.episode).padStart(2, '0')}`
                        : 'Feature'}
                      {v.year ? ` · ${v.year}` : ''}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-zinc-300 whitespace-nowrap">
                      {v.quality || 'HD'} · {v.durationLabel}
                      {v.fileSizeLabel ? ` · ${v.fileSizeLabel}` : ''}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                      {v.sourceType}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      {confirmDeleteId === v.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDelete(v)}
                            disabled={deletingId === v.id}
                            className="px-2.5 py-1 bg-red-600 hover:bg-red-500 text-white text-[11px] font-medium rounded cursor-pointer"
                          >
                            {deletingId === v.id ? 'Removing...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewVideo(sanitizeVideoForPublic(v))}
                            aria-label={`Preview ${v.title}`}
                            className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(v)}
                            aria-label={`Edit ${v.title}`}
                            className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(v.id)}
                            aria-label={`Delete ${v.title}`}
                            className="p-1.5 rounded text-zinc-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Metadata Modal */}
      {editingVideo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit title metadata"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-[#121216] border border-white/15 rounded-xl overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-white">
                Edit Title Metadata
              </h3>
              <button
                type="button"
                onClick={() => setEditingVideo(null)}
                aria-label="Close modal"
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="edit-video-title"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Title
                </label>
                <input
                  id="edit-video-title"
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-video-category"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Category
                  </label>
                  <select
                    id="edit-video-category"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
                  >
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="edit-video-quality"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Quality Badge
                  </label>
                  <input
                    id="edit-video-quality"
                    type="text"
                    value={editQuality}
                    onChange={(e) => setEditQuality(e.target.value)}
                    placeholder="1080P"
                    className="w-full px-3 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="edit-video-year"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Year
                  </label>
                  <input
                    id="edit-video-year"
                    type="number"
                    value={editYear}
                    onChange={(e) => setEditYear(e.target.value)}
                    placeholder="2026"
                    className="w-full px-3 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-video-season"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Season
                  </label>
                  <input
                    id="edit-video-season"
                    type="number"
                    value={editSeason}
                    onChange={(e) => setEditSeason(e.target.value)}
                    placeholder="1"
                    className="w-full px-3 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-video-episode"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Episode
                  </label>
                  <input
                    id="edit-video-episode"
                    type="number"
                    value={editEpisode}
                    onChange={(e) => setEditEpisode(e.target.value)}
                    placeholder="1"
                    className="w-full px-3 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-video-tags"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Tags (comma-separated)
                </label>
                <input
                  id="edit-video-tags"
                  type="text"
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                  placeholder="SciFi, Thriller, 1080p"
                  className="w-full px-3 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-video-synopsis"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Synopsis
                </label>
                <textarea
                  id="edit-video-synopsis"
                  rows={3}
                  value={editSynopsis}
                  onChange={(e) => setEditSynopsis(e.target.value)}
                  className="w-full px-3 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingVideo(null)}
                  className="px-4 py-2 text-xs text-zinc-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-md cursor-pointer"
                >
                  {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <VideoPlayerModal
        video={previewVideo}
        queue={filteredVideos.map(sanitizeVideoForPublic)}
        onClose={() => setPreviewVideo(null)}
        onSelectVideo={(next) => setPreviewVideo(next)}
        onProgressUpdate={() => {}}
      />
    </div>
  );
}
