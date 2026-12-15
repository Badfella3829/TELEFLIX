'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Loader2, Radio, RefreshCw, RotateCcw, Upload, X } from 'lucide-react';
import { ChannelConfig, VideoItem } from '@/lib/telegram-parser';

interface ChannelConnectModalProps {
  isOpen: boolean;
  channel: ChannelConfig;
  hasBotToken: boolean;
  onClose: () => void;
  onCatalogUpdated: (data: {
    channel: ChannelConfig;
    videos: VideoItem[];
    hasBotToken: boolean;
    message?: string;
  }) => void;
}

type ModalTab = 'public' | 'bot' | 'import';

export default function ChannelConnectModal({
  isOpen,
  channel,
  hasBotToken,
  onClose,
  onCatalogUpdated,
}: ChannelConnectModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('public');
  const [publicChannelInput, setPublicChannelInput] = useState('');
  const [botChannelInput, setBotChannelInput] = useState('');
  const [botTokenInput, setBotTokenInput] = useState('');
  const [webhookSecretInput, setWebhookSecretInput] = useState('');

  // Quick Post Import / Parser Tester fields
  const [importCaption, setImportCaption] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importPresetMedia, setImportPresetMedia] = useState('neon-monsoon');

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const handleClose = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setErrorMsg(null);
        setSuccessMsg(null);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const webhookEndpoint =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/telegram/webhook`
      : '/api/telegram/webhook';

  const handlePublicSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!publicChannelInput.trim()) {
      setErrorMsg('Enter your public Telegram channel @username or t.me link.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/telegram/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelInput: publicChannelInput.trim(),
          syncMode: 'public',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Unable to sync public channel.');
        return;
      }
      setSuccessMsg(data.syncNote || `Synced ${data.videos.length} videos from ${data.channel.channelTitle}.`);
      onCatalogUpdated({
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        message: data.syncNote,
      });
    } catch {
      setErrorMsg('Network error while connecting to Telegram.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleBotSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!botChannelInput.trim()) {
      setErrorMsg('Enter your channel @username or numeric -100... channel ID.');
      return;
    }
    if (!botTokenInput.trim() && !hasBotToken) {
      setErrorMsg('Enter a BotFather token (or configure TELEGRAM_BOT_TOKEN in Secrets).');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/telegram/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelInput: botChannelInput.trim(),
          botToken: botTokenInput.trim() || undefined,
          syncMode: 'bot',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Bot API sync failed.');
        return;
      }
      setBotTokenInput('');
      setSuccessMsg(data.syncNote || `Connected to ${data.channel.channelTitle} via Bot API.`);
      onCatalogUpdated({
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        message: data.syncNote,
      });
    } catch {
      setErrorMsg('Network error during Bot API sync.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegisterWebhook = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch('/api/telegram/setup-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botToken: botTokenInput.trim() || undefined,
          webhookSecret: webhookSecretInput.trim() || undefined,
          webhookUrl: webhookEndpoint,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Webhook registration failed.');
        return;
      }
      setBotTokenInput('');
      setSuccessMsg(data.message || 'Live Telegram webhook registered.');
    } catch {
      setErrorMsg('Network error registering webhook.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleImportPost = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!importCaption.trim() && !importFileName.trim()) {
      setErrorMsg('Enter a Telegram post caption or video filename to import.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caption: importCaption.trim(),
          fileName: importFileName.trim(),
          videoUrl: `/videos/${importPresetMedia}.mp4`,
          thumbnailUrl: `/posters/${importPresetMedia}.jpg`,
          durationSeconds: 12,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Unable to import post.');
        return;
      }
      setImportCaption('');
      setImportFileName('');
      setSuccessMsg(`Imported "${data.imported.title}" into ${data.channel.channelTitle}.`);
      onCatalogUpdated({
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
      });
    } catch {
      setErrorMsg('Network error while importing post.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRestoreDemo = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch('/api/catalog?mode=demo');
      const data = await res.json();
      if (res.ok) {
        setSuccessMsg('Restored Cinema Vault sample channel.');
        onCatalogUpdated({
          channel: data.channel,
          videos: data.videos,
          hasBotToken: Boolean(data.hasBotToken),
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Connect Telegram Channel"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-2xl bg-[#121216] border border-white/12 rounded-xl overflow-hidden shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-white/10 flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-white tracking-tight">
              Telegram Channel Auto-Sync
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1">
              Connected: <span className="text-zinc-200 font-medium">{channel.channelTitle}</span>{' '}
              <span className="font-mono text-zinc-500">({channel.channelHandle})</span>
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close channel settings"
            className="p-2 rounded-full bg-white/8 hover:bg-white/15 text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented tabs */}
        <div className="px-6 pt-4">
          <div
            role="tablist"
            aria-label="Sync mode"
            className="grid grid-cols-3 gap-1 p-1 bg-[#08080A] border border-white/8 rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'public'}
              onClick={() => {
                setActiveTab('public');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'public'
                  ? 'bg-[#E50914] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Public Channel
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'bot'}
              onClick={() => {
                setActiveTab('bot');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'bot'
                  ? 'bg-[#E50914] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Bot API & Webhook
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'import'}
              onClick={() => {
                setActiveTab('import');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'import'
                  ? 'bg-[#E50914] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Add / Test Post
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {/* Status feedback */}
          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/35 bg-red-500/12 px-4 py-3 text-xs sm:text-sm text-red-200"
            >
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-4 py-3 text-xs sm:text-sm text-emerald-200"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Tab 1: Public Channel Sync */}
          {activeTab === 'public' && (
            <form onSubmit={handlePublicSync} className="space-y-4">
              <div>
                <label
                  htmlFor="public-channel-input"
                  className="block text-xs font-medium text-zinc-300 mb-1.5"
                >
                  Telegram Public Channel Username or Link
                </label>
                <input
                  id="public-channel-input"
                  type="text"
                  value={publicChannelInput}
                  onChange={(e) => setPublicChannelInput(e.target.value)}
                  placeholder="@your_channel or https://t.me/your_channel"
                  className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                />
                <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
                  Automatically pulls channel name, description, video titles, captions, durations, and thumbnails from your public Telegram channel without needing a Bot Token.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleRestoreDemo}
                  disabled={isLoading}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:text-white bg-white/6 hover:bg-white/12 rounded-md transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restore Sample Channel</span>
                </button>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-sm font-semibold rounded-md transition-colors cursor-pointer"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>Sync Public Channel</span>
                </button>
              </div>
            </form>
          )}

          {/* Tab 2: Bot API & Live Webhook */}
          {activeTab === 'bot' && (
            <form onSubmit={handleBotSync} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="bot-channel-input"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Channel @username or ID
                  </label>
                  <input
                    id="bot-channel-input"
                    type="text"
                    value={botChannelInput}
                    onChange={(e) => setBotChannelInput(e.target.value)}
                    placeholder="@mychannel or -1001234567890"
                    className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="bot-token-input"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    BotFather Token {hasBotToken ? '(Active on server)' : ''}
                  </label>
                  <input
                    id="bot-token-input"
                    type="password"
                    value={botTokenInput}
                    onChange={(e) => setBotTokenInput(e.target.value)}
                    placeholder={hasBotToken ? 'Using server token (optional override)' : '123456789:ABCdef...'}
                    className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                  />
                </div>
              </div>

              <div className="rounded-lg bg-[#08080A] border border-white/8 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-[#E50914]" />
                    Live Auto-Sync Webhook URL
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(webhookEndpoint).catch(() => {});
                      setCopiedWebhook(true);
                      setTimeout(() => setCopiedWebhook(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{copiedWebhook ? 'Copied' : 'Copy URL'}</span>
                  </button>
                </div>
                <p className="font-mono text-[11px] text-zinc-400 break-all">{webhookEndpoint}</p>
                <div className="pt-1">
                  <label
                    htmlFor="webhook-secret-input"
                    className="block text-[11px] font-medium text-zinc-400 mb-1"
                  >
                    Optional Webhook Secret Header
                  </label>
                  <input
                    id="webhook-secret-input"
                    type="password"
                    value={webhookSecretInput}
                    onChange={(e) => setWebhookSecretInput(e.target.value)}
                    placeholder="Optional secret token for webhook verification"
                    className="w-full px-3 py-2 bg-[#121216] border border-white/10 rounded-md text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                  />
                </div>
                <p className="text-[11px] text-zinc-500 leading-relaxed">
                  Add your Bot as an Administrator in your Telegram channel. Every video you upload there will automatically appear here with its title, caption, and playable stream (proxied safely on the server without exposing your token). For permanent deployments, store <span className="font-mono text-zinc-400">TELEGRAM_BOT_TOKEN</span> in Secrets.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleRegisterWebhook}
                  disabled={isLoading}
                  className="px-4 py-2.5 bg-white/10 hover:bg-white/18 text-white text-xs sm:text-sm font-medium rounded-md transition-colors cursor-pointer"
                >
                  Enable Live Webhook
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-sm font-semibold rounded-md transition-colors cursor-pointer"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>Sync Channel via Bot</span>
                </button>
              </div>
            </form>
          )}

          {/* Tab 3: Quick Post Importer / Auto-Parser Tester */}
          {activeTab === 'import' && (
            <form onSubmit={handleImportPost} className="space-y-4">
              <div>
                <label
                  htmlFor="import-caption-input"
                  className="block text-xs font-medium text-zinc-300 mb-1.5"
                >
                  Telegram Video Caption (Auto-parses Title, Episode, Category & Year)
                </label>
                <textarea
                  id="import-caption-input"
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
                    htmlFor="import-filename-input"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Optional Video Filename
                  </label>
                  <input
                    id="import-filename-input"
                    type="text"
                    value={importFileName}
                    onChange={(e) => setImportFileName(e.target.value)}
                    placeholder="Midnight_Horizon_S01E03_1080p.mp4"
                    className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="import-stream-select"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Sample Video Stream Clip
                  </label>
                  <select
                    id="import-stream-select"
                    value={importPresetMedia}
                    onChange={(e) => setImportPresetMedia(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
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

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-sm font-semibold rounded-md transition-colors cursor-pointer"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>Add to Channel Player</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
