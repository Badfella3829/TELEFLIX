'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  LogOut,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { ChannelConfig, VideoItem } from '@/lib/telegram-parser';

export type ModalTab = 'public' | 'bot' | 'mtproto' | 'import';
type MtprotoAuthMethod = 'phone' | 'session' | 'bot';

export interface MtprotoClientStatus {
  connected: boolean;
  hasApiCredentials: boolean;
  mode: 'user' | 'bot' | 'none';
}

interface ChannelConnectModalProps {
  isOpen: boolean;
  initialTab?: ModalTab;
  channel: ChannelConfig;
  hasBotToken: boolean;
  mtprotoStatus: MtprotoClientStatus;
  onMtprotoStatusChange?: (status: MtprotoClientStatus) => void;
  onClose: () => void;
  onCatalogUpdated: (data: {
    channel: ChannelConfig;
    videos: VideoItem[];
    hasBotToken: boolean;
    mtproto?: MtprotoClientStatus;
    message?: string;
  }) => void;
}

export default function ChannelConnectModal(props: ChannelConnectModalProps) {
  if (!props.isOpen) return null;
  return (
    <ChannelConnectModalInner
      key={`${props.initialTab || 'public'}-${props.channel.channelHandle}`}
      {...props}
    />
  );
}

function ChannelConnectModalInner({
  isOpen,
  initialTab = 'public',
  channel,
  hasBotToken,
  mtprotoStatus,
  onMtprotoStatusChange,
  onClose,
  onCatalogUpdated,
}: ChannelConnectModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>(initialTab);
  const [publicChannelInput, setPublicChannelInput] = useState('');
  const [botChannelInput, setBotChannelInput] = useState('');
  const [botTokenInput, setBotTokenInput] = useState('');
  const [webhookSecretInput, setWebhookSecretInput] = useState('');

  // MTProto 2GB+ Streaming fields
  const [mtprotoAuthMethod, setMtprotoAuthMethod] = useState<MtprotoAuthMethod>('phone');
  const [apiIdInput, setApiIdInput] = useState('');
  const [apiHashInput, setApiHashInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [authTokenId, setAuthTokenId] = useState<string | null>(null);
  const [phoneCodeInput, setPhoneCodeInput] = useState('');
  const [needs2FAPassword, setNeeds2FAPassword] = useState(false);
  const [twoFAPasswordInput, setTwoFAPasswordInput] = useState('');
  const [sessionStringInput, setSessionStringInput] = useState('');
  const [mtprotoBotTokenInput, setMtprotoBotTokenInput] = useState('');
  const [generatedSessionString, setGeneratedSessionString] = useState<string | null>(null);
  const [copiedSession, setCopiedSession] = useState(false);
  const [mtprotoChannelInput, setMtprotoChannelInput] = useState(() =>
    channel.syncMode !== 'demo' && channel.channelHandle ? channel.channelHandle : ''
  );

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
      setSuccessMsg(
        data.syncNote || `Synced ${data.videos.length} videos from ${data.channel.channelTitle}.`
      );
      onCatalogUpdated({
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        mtproto: data.mtproto,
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
      setSuccessMsg(
        data.syncNote || `Connected to ${data.channel.channelTitle} via Bot API.`
      );
      onCatalogUpdated({
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        mtproto: data.mtproto,
        message: data.syncNote,
      });
    } catch {
      setErrorMsg('Network error during Bot API sync.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendMtprotoCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if ((!mtprotoStatus.hasApiCredentials && (!apiIdInput.trim() || !apiHashInput.trim())) || !phoneInput.trim()) {
      setErrorMsg(
        mtprotoStatus.hasApiCredentials
          ? 'Enter your Telegram phone number (+countrycode...).'
          : 'Enter your API ID, API Hash, and Telegram phone number (+countrycode...).'
      );
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/telegram/mtproto/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sendCode',
          apiId: apiIdInput.trim() || undefined,
          apiHash: apiHashInput.trim() || undefined,
          phoneNumber: phoneInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not send verification code.');
        return;
      }
      setAuthTokenId(data.authTokenId);
      setNeeds2FAPassword(false);
      setSuccessMsg(data.message || 'Verification code sent to your Telegram app.');
    } catch {
      setErrorMsg('Network error contacting Telegram servers.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyMtprotoCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!authTokenId) {
      setErrorMsg('Request an OTP verification code first.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/telegram/mtproto/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'signIn',
          authTokenId,
          phoneCode: phoneCodeInput.trim(),
          password: twoFAPasswordInput || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.needsPassword) {
          setNeeds2FAPassword(true);
        }
        setErrorMsg(data.error || 'Verification failed.');
        return;
      }

      setAuthTokenId(null);
      setPhoneCodeInput('');
      setTwoFAPasswordInput('');
      setNeeds2FAPassword(false);
      if (data.sessionString) {
        setGeneratedSessionString(data.sessionString);
      }
      if (data.mtproto) {
        onMtprotoStatusChange?.(data.mtproto);
      }
      setSuccessMsg(
        data.message || 'Connected! Any video up to 2GB+ can now stream directly in the player.'
      );
    } catch {
      setErrorMsg('Network error verifying Telegram code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleConnectMtprotoTokenOrSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const isBot = mtprotoAuthMethod === 'bot';
    if (!mtprotoStatus.hasApiCredentials && (!apiIdInput.trim() || !apiHashInput.trim())) {
      setErrorMsg('Enter your Telegram API ID and API Hash from my.telegram.org.');
      return;
    }
    if (isBot && !mtprotoBotTokenInput.trim()) {
      setErrorMsg('Enter your BotFather token.');
      return;
    }
    if (!isBot && !sessionStringInput.trim()) {
      setErrorMsg('Paste your GramJS StringSession.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/telegram/mtproto/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: isBot ? 'connectBot' : 'connectSession',
          apiId: apiIdInput.trim() || undefined,
          apiHash: apiHashInput.trim() || undefined,
          sessionString: isBot ? undefined : sessionStringInput.trim(),
          botToken: isBot ? mtprotoBotTokenInput.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to connect MTProto.');
        return;
      }
      setMtprotoBotTokenInput('');
      setSessionStringInput('');
      if (data.sessionString) {
        setGeneratedSessionString(data.sessionString);
      }
      if (data.mtproto) {
        onMtprotoStatusChange?.(data.mtproto);
      }
      setSuccessMsg(data.message || 'MTProto connected!');
    } catch {
      setErrorMsg('Network error connecting MTProto.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleMtprotoDisconnect = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch('/api/telegram/mtproto/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'disconnect' }),
      });
      const data = await res.json();
      if (res.ok && data.mtproto) {
        onMtprotoStatusChange?.(data.mtproto);
        setGeneratedSessionString(null);
        setSuccessMsg('Disconnected MTProto session.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleMtprotoChannelSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!mtprotoChannelInput.trim()) {
      setErrorMsg('Enter the channel @username, t.me link, or -100... channel ID to sync.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/telegram/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelInput: mtprotoChannelInput.trim(),
          syncMode: 'mtproto',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'MTProto channel sync failed.');
        return;
      }
      setSuccessMsg(
        data.syncNote || `Synced ${data.videos.length} videos with 2GB+ streaming.`
      );
      onCatalogUpdated({
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        mtproto: data.mtproto,
        message: data.syncNote,
      });
    } catch {
      setErrorMsg('Network error syncing channel via MTProto.');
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
            className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-[#08080A] border border-white/8 rounded-lg"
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
              aria-selected={activeTab === 'mtproto'}
              onClick={() => {
                setActiveTab('mtproto');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'mtproto'
                  ? 'bg-[#E50914] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              2GB+ Stream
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
              Bot & Webhook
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

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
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
                  Quickly pulls public channel videos (&lt;20 MB). For full-length movies &amp; episodes (&gt;20 MB up to 2GB+), connect once in the{' '}
                  <button
                    type="button"
                    onClick={() => setActiveTab('mtproto')}
                    className="text-[#E50914] hover:underline font-medium cursor-pointer"
                  >
                    2GB+ Stream
                  </button>{' '}
                  tab.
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

          {/* Tab 2: 2GB+ MTProto Streaming */}
          {activeTab === 'mtproto' && (
            <div className="space-y-5">
              <div className="rounded-lg bg-[#08080A] border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      mtprotoStatus.connected ? 'text-emerald-400' : 'text-zinc-400'
                    }`}
                  />
                  <div>
                    <p className="text-xs font-semibold text-white">
                      {mtprotoStatus.connected
                        ? `MTProto Active (${mtprotoStatus.mode === 'user' ? 'Telegram Account' : 'Bot'} · 2GB+ Streaming Ready)`
                        : 'Unlock 2GB+ Direct Movie & Episode Streaming'}
                    </p>
                    <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                      {mtprotoStatus.connected && mtprotoStatus.mode === 'bot' ? (
                        <>
                          Bot mode streams channels where your Bot is Admin. To stream any other public or private channel, click <span className="text-zinc-200 font-medium">Disconnect</span> and sign in with <span className="text-zinc-200 font-medium">Phone + OTP</span>.
                        </>
                      ) : (
                        <>
                          Streams full-size Telegram videos directly in TeleFlix without any separate server.{' '}
                          {mtprotoStatus.hasApiCredentials ? (
                            <span className="text-emerald-300">Server API credentials are already active.</span>
                          ) : (
                            <>
                              Get a free API ID &amp; API Hash at{' '}
                              <span className="font-mono text-zinc-300">my.telegram.org</span>.
                            </>
                          )}
                        </>
                      )}
                    </p>
                  </div>
                </div>

                {mtprotoStatus.connected && (
                  <button
                    type="button"
                    onClick={handleMtprotoDisconnect}
                    disabled={isLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/8 hover:bg-white/15 text-xs text-zinc-300 hover:text-white transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Disconnect</span>
                  </button>
                )}
              </div>

              {!mtprotoStatus.connected && (
                <div className="space-y-4">
                  {/* Auth method switch */}
                  <div className="grid grid-cols-3 gap-1 p-1 bg-[#08080A] border border-white/8 rounded-lg">
                    {(
                      [
                        { id: 'phone', label: 'Phone + OTP' },
                        { id: 'session', label: 'Session String' },
                        { id: 'bot', label: 'Bot + API ID' },
                      ] as Array<{ id: MtprotoAuthMethod; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setMtprotoAuthMethod(m.id);
                          setErrorMsg(null);
                          setSuccessMsg(null);
                        }}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                          mtprotoAuthMethod === m.id
                            ? 'bg-white/15 text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="mtproto-api-id"
                        className="block text-xs font-medium text-zinc-300 mb-1"
                      >
                        Telegram API ID {mtprotoStatus.hasApiCredentials ? '(Saved on server)' : ''}
                      </label>
                      <input
                        id="mtproto-api-id"
                        type="text"
                        inputMode="numeric"
                        value={apiIdInput}
                        onChange={(e) => setApiIdInput(e.target.value)}
                        placeholder={
                          mtprotoStatus.hasApiCredentials ? 'Using server Secrets (optional)' : 'e.g. 24198310'
                        }
                        className="w-full px-3.5 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="mtproto-api-hash"
                        className="block text-xs font-medium text-zinc-300 mb-1"
                      >
                        Telegram API Hash {mtprotoStatus.hasApiCredentials ? '(Saved on server)' : ''}
                      </label>
                      <input
                        id="mtproto-api-hash"
                        type="password"
                        value={apiHashInput}
                        onChange={(e) => setApiHashInput(e.target.value)}
                        placeholder={
                          mtprotoStatus.hasApiCredentials
                            ? 'Using server Secrets (optional)'
                            : '32-character hex hash'
                        }
                        className="w-full px-3.5 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                      />
                    </div>
                  </div>

                  {mtprotoAuthMethod === 'phone' && !authTokenId && (
                    <form onSubmit={handleSendMtprotoCode} className="space-y-3">
                      <div>
                        <label
                          htmlFor="mtproto-phone"
                          className="block text-xs font-medium text-zinc-300 mb-1"
                        >
                          Telegram Phone Number (with country code)
                        </label>
                        <input
                          id="mtproto-phone"
                          type="tel"
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder="+919876543210"
                          className="w-full px-3.5 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={isLoading}
                          className="inline-flex items-center gap-2 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer"
                        >
                          {isLoading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <KeyRound className="w-4 h-4" />
                          )}
                          <span>Send OTP Code</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {mtprotoAuthMethod === 'phone' && authTokenId && (
                    <form onSubmit={handleVerifyMtprotoCode} className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="mtproto-otp"
                            className="block text-xs font-medium text-zinc-300 mb-1"
                          >
                            Telegram Verification Code
                          </label>
                          <input
                            id="mtproto-otp"
                            type="text"
                            inputMode="numeric"
                            value={phoneCodeInput}
                            onChange={(e) => setPhoneCodeInput(e.target.value)}
                            placeholder="12345"
                            className="w-full px-3.5 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                          />
                        </div>
                        {needs2FAPassword && (
                          <div>
                            <label
                              htmlFor="mtproto-2fa"
                              className="block text-xs font-medium text-zinc-300 mb-1"
                            >
                              2FA Cloud Password
                            </label>
                            <input
                              id="mtproto-2fa"
                              type="password"
                              value={twoFAPasswordInput}
                              onChange={(e) => setTwoFAPasswordInput(e.target.value)}
                              placeholder="Your Telegram 2FA password"
                              className="w-full px-3.5 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                            />
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setAuthTokenId(null);
                            setNeeds2FAPassword(false);
                          }}
                          className="text-xs text-zinc-400 hover:text-white cursor-pointer"
                        >
                          Change Phone / Resend
                        </button>
                        <button
                          type="submit"
                          disabled={isLoading}
                          className="inline-flex items-center gap-2 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer"
                        >
                          {isLoading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                          <span>Verify &amp; Enable Streaming</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {(mtprotoAuthMethod === 'session' || mtprotoAuthMethod === 'bot') && (
                    <form onSubmit={handleConnectMtprotoTokenOrSession} className="space-y-3">
                      {mtprotoAuthMethod === 'session' ? (
                        <div>
                          <label
                            htmlFor="mtproto-session-str"
                            className="block text-xs font-medium text-zinc-300 mb-1"
                          >
                            GramJS StringSession
                          </label>
                          <input
                            id="mtproto-session-str"
                            type="password"
                            value={sessionStringInput}
                            onChange={(e) => setSessionStringInput(e.target.value)}
                            placeholder="1BQANOTE..."
                            className="w-full px-3.5 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                          />
                        </div>
                      ) : (
                        <div>
                          <label
                            htmlFor="mtproto-bot-token"
                            className="block text-xs font-medium text-zinc-300 mb-1"
                          >
                            BotFather Token (Bot must be in channel)
                          </label>
                          <input
                            id="mtproto-bot-token"
                            type="password"
                            value={mtprotoBotTokenInput}
                            onChange={(e) => setMtprotoBotTokenInput(e.target.value)}
                            placeholder="123456789:ABCdef..."
                            className="w-full px-3.5 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                          />
                        </div>
                      )}
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={isLoading}
                          className="inline-flex items-center gap-2 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer"
                        >
                          {isLoading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <ShieldCheck className="w-4 h-4" />
                          )}
                          <span>Connect MTProto</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {generatedSessionString && (
                <div className="rounded-lg bg-[#08080A] border border-emerald-500/25 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-emerald-300">
                      Save Session String (set as TELEGRAM_SESSION secret to stay signed in)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(generatedSessionString).catch(() => {});
                        setCopiedSession(true);
                        setTimeout(() => setCopiedSession(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 text-xs text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{copiedSession ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <p className="font-mono text-[11px] text-zinc-400 truncate">
                    {generatedSessionString}
                  </p>
                </div>
              )}

              {/* Sync Channel via MTProto */}
              <form
                onSubmit={handleMtprotoChannelSync}
                className="pt-2 border-t border-white/10 space-y-3"
              >
                <div>
                  <label
                    htmlFor="mtproto-channel-input"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Channel @username, t.me Link, or -100... ID
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      id="mtproto-channel-input"
                      type="text"
                      value={mtprotoChannelInput}
                      onChange={(e) => setMtprotoChannelInput(e.target.value)}
                      placeholder="@your_channel or https://t.me/your_channel"
                      className="flex-1 px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                    />
                    <button
                      type="submit"
                      disabled={isLoading || !mtprotoStatus.connected}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-50 text-white text-sm font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {isLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <RefreshCw className="w-4 h-4" />
                      )}
                      <span>Sync &amp; Stream (2GB+)</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* Tab 3: Bot API & Live Webhook */}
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
                    placeholder={
                      hasBotToken ? 'Using server token (optional override)' : '123456789:ABCdef...'
                    }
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
                  Add your Bot as an Administrator in your Telegram channel. Every video you upload there will automatically appear here. For files &gt;20 MB, either use the{' '}
                  <span className="text-zinc-300">2GB+ Stream</span> tab or configure{' '}
                  <span className="font-mono text-zinc-400">TELEGRAM_BOT_API_URL</span>.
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

          {/* Tab 4: Quick Post Importer / Auto-Parser Tester */}
          {activeTab === 'import' && (
            <form onSubmit={handleImportPost} className="space-y-4">
              <div>
                <label
                  htmlFor="import-caption-input"
                  className="block text-xs font-medium text-zinc-300 mb-1.5"
                >
                  Telegram Video Caption (Auto-parses Title, Episode, Category &amp; Year)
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
