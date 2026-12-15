'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { ChannelConfig, VideoItem } from '@/lib/telegram-parser';

type ModalTab = 'public' | 'bot' | 'mtproto' | 'import';
type MtprotoAuthMethod = 'phone' | 'session' | 'bot';

interface MtprotoClientStatus {
  connected: boolean;
  hasApiCredentials: boolean;
  mode: 'user' | 'bot' | 'none';
}

interface AdminCatalogPayload {
  channel: ChannelConfig;
  videos: VideoItem[];
  hasBotToken: boolean;
  mtproto: MtprotoClientStatus;
}

interface AuthStatusResponse {
  authenticated: boolean;
  configured: boolean;
  source: 'env' | 'claimed' | 'unclaimed';
}

export default function AdminConsole() {
  // Keep admin token strictly in React memory (never persisted to localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authChecking, setAuthChecking] = useState(true);

  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [catalog, setCatalog] = useState<AdminCatalogPayload | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);

  // Telegram configuration form state
  const [activeTab, setActiveTab] = useState<ModalTab>('public');
  const [publicChannelInput, setPublicChannelInput] = useState('');
  const [botChannelInput, setBotChannelInput] = useState('');
  const [botTokenInput, setBotTokenInput] = useState('');
  const [webhookSecretInput, setWebhookSecretInput] = useState('');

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
  const [mtprotoChannelInput, setMtprotoChannelInput] = useState('');

  const [importCaption, setImportCaption] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importPresetMedia, setImportPresetMedia] = useState('neon-monsoon');

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const webhookEndpoint =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/telegram/webhook`
      : '/api/telegram/webhook';

  const authHeaders = useCallback(
    (tokenOverride?: string): HeadersInit => {
      const token = tokenOverride || adminToken;
      return token
        ? {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          }
        : { 'Content-Type': 'application/json' };
    },
    [adminToken]
  );

  const loadAdminCatalog = useCallback(
    async (token: string) => {
      setCatalogLoading(true);
      try {
        const res = await fetch('/api/catalog?admin=1', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          setAdminToken(null);
          setCatalog(null);
          setAuthError('Session expired. Please sign in again.');
          return;
        }
        const data = (await res.json()) as AdminCatalogPayload;
        if (res.ok && data.channel && Array.isArray(data.videos)) {
          setCatalog(data);
          if (data.channel.syncMode !== 'demo' && data.channel.channelHandle) {
            setMtprotoChannelInput((prev) => prev || data.channel.channelHandle);
          }
        }
      } finally {
        setCatalogLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/auth');
        const data = (await res.json()) as AuthStatusResponse;
        if (active) {
          setAuthStatus(data);
        }
      } catch {
        if (active) {
          setAuthError('Unable to check admin status.');
        }
      } finally {
        if (active) {
          setAuthChecking(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleClaimOrLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    const isClaim = authStatus?.configured === false;
    if (passwordInput.trim().length < (isClaim ? 8 : 1)) {
      setAuthError(
        isClaim
          ? 'Choose an admin password of at least 8 characters.'
          : 'Enter your admin password.'
      );
      return;
    }

    if (isClaim && passwordInput.trim() !== confirmPasswordInput.trim()) {
      setAuthError('Passwords do not match.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: isClaim ? 'claim' : 'login',
          password: passwordInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Authentication failed.');
        if (res.status === 409) {
          setAuthStatus({ authenticated: false, configured: true, source: 'claimed' });
        }
        return;
      }

      setAdminToken(data.token);
      setAuthStatus({
        authenticated: true,
        configured: true,
        source: data.source || 'claimed',
      });
      setPasswordInput('');
      setConfirmPasswordInput('');
      await loadAdminCatalog(data.token);
    } catch {
      setAuthError('Network error signing in.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSignOut = () => {
    setAdminToken(null);
    setCatalog(null);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleSessionExpired = (status: number): boolean => {
    if (status === 401) {
      setAdminToken(null);
      setCatalog(null);
      setAuthError('Admin session expired. Sign in again.');
      return true;
    }
    return false;
  };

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
        headers: authHeaders(),
        body: JSON.stringify({
          channelInput: publicChannelInput.trim(),
          syncMode: 'public',
        }),
      });
      if (handleSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Unable to sync public channel.');
        return;
      }
      setSuccessMsg(
        data.syncNote || `Synced ${data.videos.length} videos from ${data.channel.channelTitle}.`
      );
      setCatalog({
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        mtproto: data.mtproto || catalog?.mtproto || { connected: false, hasApiCredentials: false, mode: 'none' },
      });
    } catch {
      setErrorMsg('Network error while connecting to Telegram.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRefreshActiveFeed = async () => {
    if (!catalog) return;
    if (catalog.channel.syncMode === 'demo') {
      setErrorMsg('Connect a channel below or restore the sample catalog.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch('/api/telegram/sync', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          channelInput: catalog.channel.channelHandle,
          syncMode: catalog.channel.syncMode,
        }),
      });
      if (handleSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not refresh channel right now.');
        return;
      }
      setSuccessMsg(
        data.syncNote || `Synced ${data.videos.length} videos from ${data.channel.channelTitle}.`
      );
      setCatalog({
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        mtproto: data.mtproto || catalog.mtproto,
      });
    } catch {
      setErrorMsg('Network error refreshing Telegram channel.');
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
    if (!botTokenInput.trim() && !catalog?.hasBotToken) {
      setErrorMsg('Enter a BotFather token (or configure TELEGRAM_BOT_TOKEN in Secrets).');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/telegram/sync', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          channelInput: botChannelInput.trim(),
          botToken: botTokenInput.trim() || undefined,
          syncMode: 'bot',
        }),
      });
      if (handleSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Bot API sync failed.');
        return;
      }
      setBotTokenInput('');
      setSuccessMsg(
        data.syncNote || `Connected to ${data.channel.channelTitle} via Bot API.`
      );
      setCatalog({
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        mtproto: data.mtproto || catalog?.mtproto || { connected: false, hasApiCredentials: false, mode: 'none' },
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

    const hasCreds = catalog?.mtproto.hasApiCredentials;
    if ((!hasCreds && (!apiIdInput.trim() || !apiHashInput.trim())) || !phoneInput.trim()) {
      setErrorMsg(
        hasCreds
          ? 'Enter your Telegram phone number (+countrycode...).'
          : 'Enter your API ID, API Hash, and Telegram phone number (+countrycode...).'
      );
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/telegram/mtproto/auth', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          action: 'sendCode',
          apiId: apiIdInput.trim() || undefined,
          apiHash: apiHashInput.trim() || undefined,
          phoneNumber: phoneInput.trim(),
        }),
      });
      if (handleSessionExpired(res.status)) return;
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
        headers: authHeaders(),
        body: JSON.stringify({
          action: 'signIn',
          authTokenId,
          phoneCode: phoneCodeInput.trim(),
          password: twoFAPasswordInput || undefined,
        }),
      });
      if (res.status === 401 && !res.headers.get('content-type')?.includes('json')) {
        handleSessionExpired(401);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        if (data.error === 'Admin authentication required.') {
          handleSessionExpired(401);
          return;
        }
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
        setCatalog((prev) => (prev ? { ...prev, mtproto: data.mtproto } : prev));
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
    if (!catalog?.mtproto.hasApiCredentials && (!apiIdInput.trim() || !apiHashInput.trim())) {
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
        headers: authHeaders(),
        body: JSON.stringify({
          action: isBot ? 'connectBot' : 'connectSession',
          apiId: apiIdInput.trim() || undefined,
          apiHash: apiHashInput.trim() || undefined,
          sessionString: isBot ? undefined : sessionStringInput.trim(),
          botToken: isBot ? mtprotoBotTokenInput.trim() : undefined,
        }),
      });
      if (handleSessionExpired(res.status)) return;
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
        setCatalog((prev) => (prev ? { ...prev, mtproto: data.mtproto } : prev));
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
        headers: authHeaders(),
        body: JSON.stringify({ action: 'disconnect' }),
      });
      if (handleSessionExpired(res.status)) return;
      const data = await res.json();
      if (res.ok && data.mtproto) {
        setCatalog((prev) => (prev ? { ...prev, mtproto: data.mtproto } : prev));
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
        headers: authHeaders(),
        body: JSON.stringify({
          channelInput: mtprotoChannelInput.trim(),
          syncMode: 'mtproto',
        }),
      });
      if (handleSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'MTProto channel sync failed.');
        return;
      }
      setSuccessMsg(
        data.syncNote || `Synced ${data.videos.length} videos with 2GB+ streaming.`
      );
      setCatalog({
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        mtproto: data.mtproto || catalog?.mtproto || { connected: false, hasApiCredentials: false, mode: 'none' },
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
        headers: authHeaders(),
        body: JSON.stringify({
          botToken: botTokenInput.trim() || undefined,
          webhookSecret: webhookSecretInput.trim() || undefined,
          webhookUrl: webhookEndpoint,
        }),
      });
      if (handleSessionExpired(res.status)) return;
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
        headers: authHeaders(),
        body: JSON.stringify({
          caption: importCaption.trim(),
          fileName: importFileName.trim(),
          videoUrl: `/videos/${importPresetMedia}.mp4`,
          thumbnailUrl: `/posters/${importPresetMedia}.jpg`,
          durationSeconds: 12,
        }),
      });
      if (handleSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Unable to import post.');
        return;
      }
      setImportCaption('');
      setImportFileName('');
      setSuccessMsg(`Imported "${data.imported.title}" into ${data.channel.channelTitle}.`);
      setCatalog({
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        mtproto: data.mtproto || catalog?.mtproto || { connected: false, hasApiCredentials: false, mode: 'none' },
      });
    } catch {
      setErrorMsg('Network error while importing post.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRestoreDemo = async () => {
    if (!adminToken) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch('/api/catalog?mode=demo', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (handleSessionExpired(res.status)) return;
      const data = await res.json();
      if (res.ok) {
        setSuccessMsg('Restored Cinema Vault sample channel.');
        setCatalog({
          channel: data.channel,
          videos: data.videos,
          hasBotToken: Boolean(data.hasBotToken),
          mtproto: data.mtproto || catalog?.mtproto || { connected: false, hasApiCredentials: false, mode: 'none' },
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#08080A] text-[#F4F4F5] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-zinc-400">
          <Loader2 className="w-5 h-5 animate-spin text-[#E50914]" />
          <span>Loading admin console...</span>
        </div>
      </div>
    );
  }

  // Gate: Claim or Sign-In
  if (!adminToken || !catalog) {
    const isClaimMode = authStatus?.configured === false;
    return (
      <div className="min-h-screen bg-[#08080A] text-[#F4F4F5] flex flex-col">
        <header className="border-b border-white/10 px-4 sm:px-8 h-16 flex items-center justify-between max-w-[1200px] w-full mx-auto">
          <span className="font-display text-xl font-bold tracking-tight text-white">
            TELE<span className="text-[#E50914]">FLIX</span>{' '}
            <span className="text-xs font-mono font-normal text-zinc-400 ml-1">ADMIN</span>
          </span>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-zinc-300 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Public Site</span>
          </Link>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#121216] border border-white/12 rounded-xl p-6 sm:p-8 shadow-2xl space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#E50914]/15 border border-[#E50914]/35 flex items-center justify-center text-[#E50914]">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display text-xl font-bold text-white">
                  {isClaimMode ? 'Set Up Admin Password' : 'Admin Sign In'}
                </h1>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {isClaimMode
                    ? 'Claim private access to manage Telegram sync & streaming settings.'
                    : 'Enter your admin password to manage channel sync & streaming.'}
                </p>
              </div>
            </div>

            {authError && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/35 bg-red-500/12 px-4 py-3 text-xs text-red-200"
              >
                {authError}
              </div>
            )}

            {catalogLoading ? (
              <div className="py-8 flex items-center justify-center gap-2 text-sm text-zinc-400">
                <Loader2 className="w-4 h-4 animate-spin text-[#E50914]" />
                <span>Loading channel configuration...</span>
              </div>
            ) : (
              <form onSubmit={handleClaimOrLogin} className="space-y-4">
                <div>
                  <label
                    htmlFor="admin-password-input"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    {isClaimMode ? 'Create Admin Password (min 8 chars)' : 'Admin Password'}
                  </label>
                  <input
                    id="admin-password-input"
                    type="password"
                    autoComplete={isClaimMode ? 'new-password' : 'current-password'}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                  />
                </div>

                {isClaimMode && (
                  <div>
                    <label
                      htmlFor="admin-password-confirm"
                      className="block text-xs font-medium text-zinc-300 mb-1.5"
                    >
                      Confirm Password
                    </label>
                    <input
                      id="admin-password-confirm"
                      type="password"
                      autoComplete="new-password"
                      value={confirmPasswordInput}
                      onChange={(e) => setConfirmPasswordInput(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-sm font-semibold rounded-md transition-colors cursor-pointer"
                >
                  {authSubmitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>{isClaimMode ? 'Claim Admin Access' : 'Unlock Admin Console'}</span>
                </button>
              </form>
            )}
          </div>
        </main>
      </div>
    );
  }

  const { channel, videos, hasBotToken, mtproto: mtprotoStatus } = catalog;

  return (
    <div className="min-h-screen bg-[#08080A] text-[#F4F4F5] flex flex-col">
      {/* Admin Top Bar */}
      <header className="border-b border-white/10 bg-[#0C0C10]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="font-display text-xl font-bold tracking-tight text-white">
              TELE<span className="text-[#E50914]">FLIX</span>
            </span>
            <span className="text-xs font-mono text-zinc-400 border-l border-white/15 pl-3">
              Telegram Admin Console
            </span>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/8 hover:bg-white/15 text-xs font-medium text-zinc-200 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Public Storefront</span>
            </Link>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-white/15 hover:bg-white/10 text-xs font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Lock</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 sm:px-8 py-8 space-y-6">
        {/* Channel Summary Toolbar (moved here from public site) */}
        <section className="rounded-xl border border-white/12 bg-[#121216] p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
              <span className="font-display text-lg font-bold text-white">
                {channel.channelTitle}
              </span>
              <span className="font-mono text-xs text-zinc-400">{channel.channelHandle}</span>
              {channel.subscriberLabel && (
                <span className="text-xs text-zinc-400 tabular-nums">
                  · {channel.subscriberLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400 tabular-nums">
              {videos.length} {videos.length === 1 ? 'title' : 'titles'} synced · Mode:{' '}
              <span className="text-zinc-200 font-mono">{channel.syncMode}</span> · MTProto:{' '}
              <span className={mtprotoStatus.connected ? 'text-emerald-400' : 'text-zinc-400'}>
                {mtprotoStatus.connected ? `Active (${mtprotoStatus.mode})` : 'Disconnected'}
              </span>{' '}
              · Bot Token:{' '}
              <span className={hasBotToken ? 'text-emerald-400' : 'text-zinc-400'}>
                {hasBotToken ? 'Configured' : 'Not set'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleRefreshActiveFeed}
              disabled={isLoading || channel.syncMode === 'demo'}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh Feed</span>
            </button>
            <button
              type="button"
              onClick={handleRestoreDemo}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/8 hover:bg-white/15 text-xs font-medium text-zinc-200 rounded-md transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore Sample</span>
            </button>
          </div>
        </section>

        {/* Telegram Configuration Panel (migrated from ChannelConnectModal) */}
        <section className="bg-[#121216] border border-white/12 rounded-xl overflow-hidden shadow-2xl">
          <div className="px-6 py-5 border-b border-white/10">
            <h2 className="font-display text-lg font-bold text-white tracking-tight">
              Telegram Channel &amp; Stream Configuration
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              All API credentials, tokens, OTP sign-in, and channel sync controls live exclusively in this admin workspace.
            </p>
          </div>

          {/* Segmented tabs */}
          <div className="px-6 pt-4">
            <div
              role="tablist"
              aria-label="Sync mode"
              className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-[#08080A] border border-white/8 rounded-lg"
            >
              {(
                [
                  { id: 'public', label: 'Public Channel' },
                  { id: 'mtproto', label: '2GB+ Stream' },
                  { id: 'bot', label: 'Bot & Webhook' },
                  { id: 'import', label: 'Add / Test Post' },
                ] as Array<{ id: ModalTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'bg-[#E50914] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-6 space-y-5">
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

                <div className="flex justify-end pt-1">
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
                            Bot mode streams channels where your Bot is Admin. To stream any other public or private channel, click{' '}
                            <span className="text-zinc-200 font-medium">Disconnect</span> and sign in with{' '}
                            <span className="text-zinc-200 font-medium">Phone + OTP</span>.
                          </>
                        ) : (
                          <>
                            Streams full-size Telegram videos directly through the app server.{' '}
                            {mtprotoStatus.hasApiCredentials ? (
                              <span className="text-emerald-300">
                                Server API credentials are already active.
                              </span>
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
                          Telegram API ID{' '}
                          {mtprotoStatus.hasApiCredentials ? '(Saved on server)' : ''}
                        </label>
                        <input
                          id="mtproto-api-id"
                          type="text"
                          inputMode="numeric"
                          value={apiIdInput}
                          onChange={(e) => setApiIdInput(e.target.value)}
                          placeholder={
                            mtprotoStatus.hasApiCredentials
                              ? 'Using server Secrets (optional)'
                              : 'e.g. 24198310'
                          }
                          className="w-full px-3.5 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="mtproto-api-hash"
                          className="block text-xs font-medium text-zinc-300 mb-1"
                        >
                          Telegram API Hash{' '}
                          {mtprotoStatus.hasApiCredentials ? '(Saved on server)' : ''}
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
                        hasBotToken
                          ? 'Using server token (optional override)'
                          : '123456789:ABCdef...'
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
                  <p className="font-mono text-[11px] text-zinc-400 break-all">
                    {webhookEndpoint}
                  </p>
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
                    Add your Bot as an Administrator in your Telegram channel. Every video uploaded there will automatically appear in the catalog.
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
                    <span>Add to Catalog</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>

        {/* Synced Catalog Inventory (Admin visibility) */}
        <section className="rounded-xl border border-white/12 bg-[#121216] overflow-hidden">
          <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">
              Synced Channel Inventory ({videos.length})
            </h2>
            <span className="text-xs text-zinc-400">
              Last synced: {new Date(channel.lastSyncedAt).toLocaleString()}
            </span>
          </div>
          {videos.length === 0 ? (
            <p className="p-6 text-xs text-zinc-400">
              No videos synced yet. Use one of the tabs above to sync your Telegram channel.
            </p>
          ) : (
            <div className="divide-y divide-white/8">
              {videos.map((v) => (
                <div
                  key={v.id}
                  className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">{v.title}</p>
                    <p className="text-zinc-400 truncate mt-0.5 tabular-nums">
                      {v.category} · {v.durationLabel}
                      {v.fileSizeLabel ? ` · ${v.fileSizeLabel}` : ''}
                      {v.telegramMessageId ? ` · Post #${v.telegramMessageId}` : ''}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-zinc-400 shrink-0">
                    {v.sourceType}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
