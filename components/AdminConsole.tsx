'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Copy,
  Film,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import type { ActivityCategory, ActivityLogEntry } from '@/lib/activity-log';
import type { PublicOperatorSummary } from '@/lib/admin-auth';
import { computeAdminMetrics } from '@/lib/admin-helpers';
import type { AutoSyncRuntimeStatus } from '@/lib/auto-sync';
import type { AdminPanelSettings, AutoSyncInterval } from '@/lib/channel-store';
import { ChannelConfig, VideoItem, formatFileSize } from '@/lib/telegram-parser';
import AdminAuthGate, { AuthStatusPayload } from './admin/AdminAuthGate';
import CatalogManagerSection from './admin/CatalogManagerSection';
import {
  StreamingLogsSection,
  SyncManagementSection,
  UserManagementSection,
  WebhookManagementSection,
  WebhookStatusInfo,
} from './admin/OperationsSections';

type AdminSectionId =
  | 'dashboard'
  | 'channel'
  | 'api-session'
  | 'webhook'
  | 'catalog'
  | 'sync'
  | 'users'
  | 'logs';

type ChannelSyncModeTab = 'public' | 'mtproto' | 'bot';
type MtprotoAuthMethod = 'phone' | 'session' | 'bot';

interface MtprotoClientStatus {
  connected: boolean;
  hasApiCredentials: boolean;
  mode: 'user' | 'bot' | 'none';
}

interface EnvFlagsStatus {
  apiId: boolean;
  apiHash: boolean;
  botToken: boolean;
  sessionString: boolean;
  webhookSecret: boolean;
  customBotApiUrl: boolean;
}

interface AdminCatalogPayload {
  channel: ChannelConfig;
  videos: VideoItem[];
  hasBotToken: boolean;
  hasWebhookSecret?: boolean;
  mtproto: MtprotoClientStatus;
  settings?: AdminPanelSettings;
  autoSync?: AutoSyncRuntimeStatus;
  envFlags?: EnvFlagsStatus;
}

const ADMIN_TOKEN_SESSION_KEY = 'teleflix_admin_session_token_v1';

const DEFAULT_SETTINGS: AdminPanelSettings = {
  autoSyncInterval: 'manual',
  publicCatalogEnabled: true,
  autoWarmStreams: true,
  updatedAt: new Date().toISOString(),
};

const NAV_ITEMS: Array<{
  id: AdminSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'channel', label: 'Telegram Channel Connection', icon: Radio },
  { id: 'api-session', label: 'API & Session Settings', icon: Settings2 },
  { id: 'webhook', label: 'Webhook Management', icon: Webhook },
  { id: 'catalog', label: 'Movies & Series Management', icon: Film },
  { id: 'sync', label: 'Sync Management', icon: RefreshCw },
  { id: 'users', label: 'User Management', icon: Users },
  { id: 'logs', label: 'Streaming Logs', icon: Activity },
];

export default function AdminConsole() {
  // Admin bearer token kept in React state and synced to sessionStorage for cross-route / iframe continuity
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusPayload | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionIdentity, setSessionIdentity] = useState<{
    role: 'admin' | 'editor';
    label: string;
  }>({ role: 'admin', label: 'Primary Admin' });

  const [catalog, setCatalog] = useState<AdminCatalogPayload | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [settings, setSettings] = useState<AdminPanelSettings>(DEFAULT_SETTINGS);
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logCategoryFilter, setLogCategoryFilter] = useState<ActivityCategory | 'all'>('all');
  const [operators, setOperators] = useState<PublicOperatorSummary[]>([]);
  const [webhookStatus, setWebhookStatus] = useState<WebhookStatusInfo | null>(null);
  const [webhookLoading, setWebhookLoading] = useState(false);

  const [activeSection, setActiveSection] = useState<AdminSectionId>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Telegram channel sync inputs
  const [channelSyncTab, setChannelSyncTab] = useState<ChannelSyncModeTab>('public');
  const [publicChannelInput, setPublicChannelInput] = useState('');
  const [botChannelInput, setBotChannelInput] = useState('');
  const [botTokenInput, setBotTokenInput] = useState('');
  const [mtprotoChannelInput, setMtprotoChannelInput] = useState('');

  // API & Session Settings inputs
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

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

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

  const handleSessionExpired = useCallback((status: number): boolean => {
    if (status === 401) {
      try {
        sessionStorage.removeItem(ADMIN_TOKEN_SESSION_KEY);
      } catch {
        // ignore
      }
      setAdminToken(null);
      setCatalog(null);
      setAuthError('Admin session expired. Sign in again.');
      return true;
    }
    return false;
  }, []);

  const fetchLogs = useCallback(
    async (tokenOverride?: string, category?: ActivityCategory | 'all') => {
      const token = tokenOverride || adminToken;
      if (!token) return;
      setLogsLoading(true);
      try {
        const cat = category ?? logCategoryFilter;
        const qs = cat !== 'all' ? `?category=${encodeURIComponent(cat)}` : '';
        const res = await fetch(`/api/admin/logs${qs}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (handleSessionExpired(res.status)) return;
        const data = await res.json();
        if (res.ok && Array.isArray(data.logs)) {
          setLogs(data.logs);
        }
      } finally {
        setLogsLoading(false);
      }
    },
    [adminToken, handleSessionExpired, logCategoryFilter]
  );

  const fetchOperators = useCallback(
    async (tokenOverride?: string) => {
      const token = tokenOverride || adminToken;
      if (!token) return;
      try {
        const res = await fetch('/api/admin/auth', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: 'listUsers' }),
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.users)) {
            setOperators(data.users);
          }
        }
      } catch {
        // Ignore if editor role cannot list users
      }
    },
    [adminToken]
  );

  const fetchWebhookStatus = useCallback(
    async (tokenOverride?: string) => {
      const token = tokenOverride || adminToken;
      if (!token) return;
      setWebhookLoading(true);
      try {
        const res = await fetch('/api/telegram/setup-webhook', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (handleSessionExpired(res.status)) return;
        const data = await res.json();
        if (res.ok) {
          setWebhookStatus({
            configured: Boolean(data.configured),
            info: data.info || null,
            message: data.message,
          });
        }
      } finally {
        setWebhookLoading(false);
      }
    },
    [adminToken, handleSessionExpired]
  );

  const loadWorkspaceData = useCallback(
    async (token: string, role: 'admin' | 'editor') => {
      setCatalogLoading(true);
      try {
        const [res] = await Promise.all([
          fetch('/api/catalog?admin=1', {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetchLogs(token, 'all'),
          role === 'admin' ? fetchOperators(token) : Promise.resolve(),
        ]);
        if (res.status === 401) {
          try {
            sessionStorage.removeItem(ADMIN_TOKEN_SESSION_KEY);
          } catch {
            // ignore
          }
          setAdminToken(null);
          setCatalog(null);
          setAuthError('Session expired. Please sign in again.');
          return;
        }
        const data = (await res.json()) as AdminCatalogPayload;
        if (res.ok && data.channel && Array.isArray(data.videos)) {
          setCatalog(data);
          if (data.settings) setSettings(data.settings);
          if (data.channel.syncMode !== 'demo' && data.channel.channelHandle) {
            if (
              data.channel.syncMode === 'public' ||
              data.channel.syncMode === 'mtproto' ||
              data.channel.syncMode === 'bot'
            ) {
              setChannelSyncTab(data.channel.syncMode);
            }
            setMtprotoChannelInput((prev) => prev || data.channel.channelHandle);
            if (data.channel.syncMode === 'public') {
              setPublicChannelInput((prev) => prev || data.channel.channelHandle);
            } else if (data.channel.syncMode === 'bot') {
              setBotChannelInput((prev) => prev || data.channel.channelHandle);
            }
          }
        }
        void fetchWebhookStatus(token);
      } finally {
        setCatalogLoading(false);
      }
    },
    [fetchLogs, fetchOperators, fetchWebhookStatus]
  );

  const loadWorkspaceRef = useRef(loadWorkspaceData);
  useEffect(() => {
    loadWorkspaceRef.current = loadWorkspaceData;
  }, [loadWorkspaceData]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        let savedToken: string | null = null;
        try {
          savedToken = sessionStorage.getItem(ADMIN_TOKEN_SESSION_KEY);
        } catch {
          // ignore
        }
        const res = await fetch('/api/admin/auth', {
          cache: 'no-store',
          headers: savedToken ? { Authorization: `Bearer ${savedToken}` } : undefined,
        });
        const data = (await res.json()) as AuthStatusPayload;
        if (!active) return;
        setAuthStatus(data);
        if (data.authenticated && data.token) {
          try {
            sessionStorage.setItem(ADMIN_TOKEN_SESSION_KEY, data.token);
          } catch {
            // ignore
          }
          setAdminToken(data.token);
          setSessionIdentity({
            role: data.role || 'admin',
            label: data.label || 'Primary Admin',
          });
          await loadWorkspaceRef.current(data.token, data.role || 'admin');
        } else if (savedToken) {
          try {
            sessionStorage.removeItem(ADMIN_TOKEN_SESSION_KEY);
          } catch {
            // ignore
          }
        }
      } catch {
        if (active) setAuthError('Unable to check admin status.');
      } finally {
        if (active) setAuthChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleAuthenticated = async (payload: {
    token: string;
    source: 'env' | 'claimed' | 'unclaimed';
    role: 'admin' | 'editor';
    label: string;
  }) => {
    try {
      sessionStorage.setItem(ADMIN_TOKEN_SESSION_KEY, payload.token);
    } catch {
      // ignore
    }
    setAdminToken(payload.token);
    setAuthError(null);
    setSessionIdentity({ role: payload.role, label: payload.label });
    setAuthStatus({
      authenticated: true,
      configured: true,
      source: payload.source,
      role: payload.role,
      label: payload.label,
    });
    await loadWorkspaceData(payload.token, payload.role);
  };

  const handleSignOut = () => {
    try {
      sessionStorage.removeItem(ADMIN_TOKEN_SESSION_KEY);
    } catch {
      // ignore
    }
    setAdminToken(null);
    setCatalog(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    void fetch('/api/admin/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout' }),
    }).catch(() => {});
  };

  const switchSection = (id: AdminSectionId) => {
    setActiveSection(id);
    setMobileNavOpen(false);
    setErrorMsg(null);
    setSuccessMsg(null);
    if (id === 'logs' || id === 'sync' || id === 'dashboard') {
      void fetchLogs();
    }
    if (id === 'webhook') {
      void fetchWebhookStatus();
    }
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
        void fetchLogs();
        return;
      }
      setSuccessMsg(
        data.syncNote || `Synced ${data.videos.length} videos from ${data.channel.channelTitle}.`
      );
      setCatalog((prev) => ({
        ...prev,
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        settings: prev?.settings || settings,
        autoSync: data.autoSync || prev?.autoSync,
        mtproto:
          data.mtproto ||
          prev?.mtproto || { connected: false, hasApiCredentials: false, mode: 'none' },
      }));
      if (data.channel?.channelHandle) {
        setPublicChannelInput(data.channel.channelHandle);
        setMtprotoChannelInput((prev) => prev || data.channel.channelHandle);
      }
      void fetchLogs();
    } catch {
      setErrorMsg('Network error while connecting to Telegram.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRefreshActiveFeed = async () => {
    if (!catalog) return;
    if (catalog.channel.syncMode === 'demo') {
      setErrorMsg('Connect a channel under Telegram Channel Connection first.');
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
        void fetchLogs();
        return;
      }
      setSuccessMsg(
        data.syncNote || `Synced ${data.videos.length} videos from ${data.channel.channelTitle}.`
      );
      setCatalog((prev) => ({
        ...prev,
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        autoSync: data.autoSync || prev?.autoSync,
        mtproto:
          data.mtproto ||
          prev?.mtproto || { connected: false, hasApiCredentials: false, mode: 'none' },
      }));
      void fetchLogs();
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
        void fetchLogs();
        return;
      }
      setBotTokenInput('');
      setSuccessMsg(
        data.syncNote || `Connected to ${data.channel.channelTitle} via Bot API.`
      );
      setCatalog((prev) => ({
        ...prev,
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        settings: prev?.settings || settings,
        autoSync: data.autoSync || prev?.autoSync,
        mtproto:
          data.mtproto ||
          prev?.mtproto || { connected: false, hasApiCredentials: false, mode: 'none' },
      }));
      if (data.channel?.channelHandle) {
        setBotChannelInput(data.channel.channelHandle);
      }
      void fetchLogs();
    } catch {
      setErrorMsg('Network error during Bot API sync.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleMtprotoChannelSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!mtprotoChannelInput.trim()) {
      setErrorMsg('Enter the channel @username, t.me link, or -100... channel ID.');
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
        void fetchLogs();
        return;
      }
      setSuccessMsg(data.syncNote || `Synced ${data.videos.length} videos with 2GB+ streaming.`);
      setCatalog((prev) => ({
        ...prev,
        channel: data.channel,
        videos: data.videos,
        hasBotToken: Boolean(data.hasBotToken),
        settings: prev?.settings || settings,
        autoSync: data.autoSync || prev?.autoSync,
        mtproto:
          data.mtproto ||
          prev?.mtproto || { connected: false, hasApiCredentials: false, mode: 'none' },
      }));
      if (data.channel?.channelHandle) {
        setMtprotoChannelInput(data.channel.channelHandle);
      }
      void fetchLogs();
    } catch {
      setErrorMsg('Network error syncing channel via MTProto.');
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
        if (data.needsPassword) setNeeds2FAPassword(true);
        setErrorMsg(data.error || 'Verification failed.');
        return;
      }

      setAuthTokenId(null);
      setPhoneCodeInput('');
      setTwoFAPasswordInput('');
      setNeeds2FAPassword(false);
      if (data.sessionString) setGeneratedSessionString(data.sessionString);
      if (data.mtproto) {
        setCatalog((prev) => (prev ? { ...prev, mtproto: data.mtproto } : prev));
      }
      setSuccessMsg(data.message || 'Connected! 2GB+ streaming is now active.');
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
      if (data.sessionString) setGeneratedSessionString(data.sessionString);
      if (data.mtproto) {
        setCatalog((prev) => (prev ? { ...prev, mtproto: data.mtproto } : prev));
      }
      setSuccessMsg(data.message || 'MTProto session connected!');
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

  const handleRegisterWebhook = async (botToken?: string, webhookSecret?: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setWebhookLoading(true);
    try {
      const res = await fetch('/api/telegram/setup-webhook', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          botToken,
          webhookSecret,
          webhookUrl: webhookEndpoint,
        }),
      });
      if (handleSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Webhook registration failed.');
        void fetchLogs();
        return;
      }
      setSuccessMsg(data.message || 'Live Telegram webhook registered.');
      setCatalog((prev) =>
        prev
          ? {
              ...prev,
              hasBotToken: true,
              hasWebhookSecret: true,
            }
          : prev
      );
      await Promise.all([fetchWebhookStatus(), fetchLogs()]);
    } catch {
      setErrorMsg('Network error registering webhook.');
    } finally {
      setWebhookLoading(false);
    }
  };

  const handleRemoveWebhook = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setWebhookLoading(true);
    try {
      const res = await fetch('/api/telegram/setup-webhook', {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (handleSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to remove webhook.');
        return;
      }
      setSuccessMsg(data.message || 'Webhook removed.');
      await Promise.all([fetchWebhookStatus(), fetchLogs()]);
    } catch {
      setErrorMsg('Network error removing webhook.');
    } finally {
      setWebhookLoading(false);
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
        setSuccessMsg('Restored Cinema Vault sample catalog.');
        setCatalog((prev) => ({
          ...prev,
          channel: data.channel,
          videos: data.videos,
          hasBotToken: Boolean(data.hasBotToken),
          mtproto:
            data.mtproto ||
            prev?.mtproto || { connected: false, hasApiCredentials: false, mode: 'none' },
        }));
        void fetchLogs();
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdateSettings = async (
    patch: Partial<AdminPanelSettings> & { runNow?: boolean }
  ) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify(patch),
      });
      if (handleSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Unable to save settings.');
        return;
      }
      setSettings(data.settings);
      if (data.autoSync) {
        setCatalog((prev) => (prev ? { ...prev, autoSync: data.autoSync } : prev));
      }
      if (patch.runNow && adminToken) {
        const refreshed = await fetch('/api/catalog?admin=1', {
          headers: { Authorization: `Bearer ${adminToken}` },
          cache: 'no-store',
        });
        if (refreshed.ok) {
          const freshData = (await refreshed.json()) as AdminCatalogPayload;
          if (freshData.channel && Array.isArray(freshData.videos)) {
            setCatalog(freshData);
          }
        }
      }
      setSuccessMsg(
        patch.autoSyncInterval && patch.autoSyncInterval !== 'manual'
          ? `Auto Sync enabled (every ${patch.autoSyncInterval}).`
          : patch.autoSyncInterval === 'manual'
          ? 'Auto Sync turned off (manual mode).'
          : 'Workspace settings updated.'
      );
      void fetchLogs();
    } catch {
      setErrorMsg('Network error updating settings.');
    }
  };

  useEffect(() => {
    if (!adminToken || settings.autoSyncInterval === 'manual') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void (async () => {
        try {
          const res = await fetch('/api/catalog?admin=1', {
            headers: { Authorization: `Bearer ${adminToken}` },
            cache: 'no-store',
          });
          if (!res.ok) return;
          const data = (await res.json()) as AdminCatalogPayload;
          if (data.channel && Array.isArray(data.videos)) {
            setCatalog(data);
            if (data.settings) setSettings(data.settings);
          }
          void fetchLogs();
        } catch {
          // Ignore transient poll errors
        }
      })();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [adminToken, settings.autoSyncInterval, fetchLogs]);

  const handleClearLogs = async () => {
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/logs', {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (handleSessionExpired(res.status)) return;
      if (res.ok) {
        await fetchLogs();
        setSuccessMsg('Logs cleared.');
      }
    } catch {
      setErrorMsg('Unable to clear logs.');
    }
  };

  const metrics = useMemo(
    () =>
      catalog
        ? computeAdminMetrics(catalog.channel, catalog.videos)
        : computeAdminMetrics(
            {
              channelHandle: '',
              channelTitle: '',
              channelDescription: '',
              syncMode: 'demo',
              lastSyncedAt: '',
            },
            []
          ),
    [catalog]
  );

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#08080A] text-[#F4F4F5] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-zinc-400">
          <Loader2 className="w-5 h-5 animate-spin text-[#E50914]" />
          <span>Loading TELEFLIX ADMIN...</span>
        </div>
      </div>
    );
  }

  if (!adminToken || !catalog) {
    return (
      <AdminAuthGate
        authStatus={authStatus}
        initialError={authError}
        catalogLoading={catalogLoading}
        onAuthenticated={handleAuthenticated}
        onAlreadyClaimed={() =>
          setAuthStatus({ authenticated: false, configured: true, source: 'claimed' })
        }
      />
    );
  }

  const { channel, videos, hasBotToken, mtproto: mtprotoStatus, envFlags } = catalog;
  const activeNavItem = NAV_ITEMS.find((n) => n.id === activeSection) || NAV_ITEMS[0];
  const syncOnlyLogs = logs.filter((l) => l.category === 'sync');
  const webhookOnlyLogs = logs.filter((l) => l.category === 'webhook');

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0C0C10] border-r border-white/10">
      <div className="h-16 px-5 border-b border-white/10 flex items-center justify-between shrink-0">
        <div>
          <span className="font-display text-base font-bold tracking-tight text-white">
            TELE<span className="text-[#E50914]">FLIX</span>{' '}
            <span className="text-zinc-300 font-semibold">ADMIN</span>
          </span>
          <p className="text-[10px] font-mono uppercase tracking-widest text-zinc-500 mt-0.5">
            Private Workspace
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-zinc-400 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Admin sections" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchSection(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer ${
                active
                  ? 'bg-[#E50914] text-white'
                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-2 text-[11px] text-zinc-400">
        <div className="flex items-center justify-between">
          <span>Active Channel</span>
          <span className="font-mono text-zinc-200 truncate max-w-[125px]">
            {channel.channelHandle}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>2GB+ Stream</span>
          <span className={mtprotoStatus.connected ? 'text-emerald-400 font-mono' : 'font-mono'}>
            {mtprotoStatus.connected ? 'Connected' : 'Off'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Bot API</span>
          <span className={hasBotToken ? 'text-emerald-400 font-mono' : 'font-mono'}>
            {hasBotToken ? 'Configured' : 'Off'}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#08080A] text-[#F4F4F5] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[264px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 bg-black/75"
          />
          <aside className="relative w-[270px] max-w-[85vw] h-full z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Breadcrumb Bar */}
        <header className="sticky top-0 z-30 h-16 border-b border-white/10 bg-[#0C0C10]/95 backdrop-blur px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open admin menu"
              className="lg:hidden p-2 rounded-md border border-white/12 text-zinc-300 hover:text-white cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="hidden sm:inline font-mono text-xs text-zinc-400">
                TELEFLIX ADMIN
              </span>
              <span className="hidden sm:inline text-zinc-600">/</span>
              <h1 className="font-display text-sm sm:text-base font-semibold text-white truncate">
                {activeNavItem.label}
              </h1>
              <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 border border-white/12 px-1.5 py-0.5 rounded shrink-0">
                Private
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-zinc-400">
              {sessionIdentity.label}
            </span>
            <a
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/8 hover:bg-white/15 text-xs font-medium text-zinc-200 hover:text-white transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Public Storefront</span>
              <span className="sm:hidden">Site</span>
            </a>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-white/15 hover:bg-white/10 text-xs font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Lock</span>
            </button>
          </div>
        </header>

        {/* Active Section Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto space-y-6">
          {!settings.publicCatalogEnabled && (
            <div
              role="status"
              className="rounded-lg border border-amber-500/40 bg-amber-500/12 px-4 py-3 text-xs sm:text-sm text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <span>
                Public Storefront is currently <strong>Paused</strong> — viewers on Home see an empty catalog until you publish it live.
              </span>
              <button
                type="button"
                onClick={() => void handleUpdateSettings({ publicCatalogEnabled: true })}
                className="px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors shrink-0 cursor-pointer"
              >
                Publish Storefront Live
              </button>
            </div>
          )}

          {channel.syncMode === 'public' &&
            !mtprotoStatus.connected &&
            videos.some((v) => Boolean(v.playableNotice)) && (
              <div
                role="status"
                className="rounded-lg border border-amber-500/40 bg-amber-500/12 px-4 py-3 text-xs sm:text-sm text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <span>
                  {videos.filter((v) => Boolean(v.playableNotice)).length} of {videos.length} titles exceed Telegram’s 20 MB public web preview limit and cannot play directly in-browser until{' '}
                  <strong>2GB+ MTProto Sync</strong> is connected.
                </span>
                <button
                  type="button"
                  onClick={() => switchSection('api-session')}
                  className="px-3.5 py-1.5 rounded-md bg-amber-500/25 hover:bg-amber-500/35 text-white text-xs font-semibold transition-colors shrink-0 cursor-pointer"
                >
                  Connect 2GB+ MTProto
                </button>
              </div>
            )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/35 bg-red-500/12 px-4 py-3 text-xs sm:text-sm text-red-200 flex items-center justify-between gap-3"
            >
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                aria-label="Dismiss error"
                className="text-red-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-4 py-3 text-xs sm:text-sm text-emerald-200 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>{successMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setSuccessMsg(null)}
                aria-label="Dismiss message"
                className="text-emerald-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* 1. Dashboard */}
          {activeSection === 'dashboard' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-[#121216] border border-white/10 rounded-xl p-5">
                  <p className="text-xs text-zinc-400">Catalog Titles</p>
                  <p className="font-mono tabular-nums text-2xl font-bold text-white mt-1.5">
                    {metrics.totalTitles}
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-1 tabular-nums">
                    {metrics.movieCount} movies · {metrics.seriesCount} episodes
                  </p>
                </div>

                <div className="bg-[#121216] border border-white/10 rounded-xl p-5">
                  <p className="text-xs text-zinc-400">Active Sync Engine</p>
                  <p className="font-display text-xl font-bold text-white mt-1.5">
                    {metrics.syncModeLabel}
                  </p>
                  <p className="text-[11px] font-mono text-zinc-500 mt-1 truncate">
                    {channel.channelHandle}
                  </p>
                </div>

                <div className="bg-[#121216] border border-white/10 rounded-xl p-5">
                  <p className="text-xs text-zinc-400">Media Volume Indexed</p>
                  <p className="font-mono tabular-nums text-2xl font-bold text-white mt-1.5">
                    {formatFileSize(metrics.totalBytes) || '—'}
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-1 tabular-nums">
                    {metrics.mtprotoStreamCount} MTProto · {metrics.botStreamCount} Bot ·{' '}
                    {metrics.publicStreamCount} Public
                  </p>
                </div>

                <div className="bg-[#121216] border border-white/10 rounded-xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-zinc-400">Public Storefront</p>
                    <button
                      type="button"
                      onClick={() =>
                        void handleUpdateSettings({
                          publicCatalogEnabled: !settings.publicCatalogEnabled,
                        })
                      }
                      className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                        settings.publicCatalogEnabled
                          ? 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                          : 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                      }`}
                    >
                      {settings.publicCatalogEnabled ? 'Pause' : 'Publish Live'}
                    </button>
                  </div>
                  <p className="font-display text-xl font-bold text-white mt-1.5">
                    {settings.publicCatalogEnabled ? 'Live' : 'Paused'}
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-1">
                    Auto Sync:{' '}
                    {settings.autoSyncInterval === 'manual'
                      ? 'Manual'
                      : `Every ${settings.autoSyncInterval}`}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 bg-[#121216] border border-white/10 rounded-xl p-5 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-white">
                        {channel.channelTitle}
                      </h2>
                      <p className="text-xs text-zinc-400 mt-0.5 line-clamp-2">
                        {channel.channelDescription}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleRefreshActiveFeed}
                      disabled={isLoading || channel.syncMode === 'demo'}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-50 text-white text-xs font-semibold rounded-md transition-colors shrink-0 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                      <span>Sync Feed</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => switchSection('channel')}
                      className="p-3.5 rounded-lg bg-[#08080A] border border-white/10 hover:border-white/25 text-left transition-colors cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-white">Connect Channel</p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Switch public, Bot, or 2GB+ channel
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => switchSection('api-session')}
                      className="p-3.5 rounded-lg bg-[#08080A] border border-white/10 hover:border-white/25 text-left transition-colors cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-white">API &amp; Session</p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        {mtprotoStatus.connected ? 'Session active' : 'Configure Phone + OTP'}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => switchSection('catalog')}
                      className="p-3.5 rounded-lg bg-[#08080A] border border-white/10 hover:border-white/25 text-left transition-colors cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-white">Manage Catalog</p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Edit titles, categories &amp; posters
                      </p>
                    </button>
                  </div>
                </div>

                <div className="bg-[#121216] border border-white/10 rounded-xl p-5 flex flex-col justify-between space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold text-white">
                      Recent Activity
                    </h3>
                    <button
                      type="button"
                      onClick={() => switchSection('logs')}
                      className="text-xs text-[#E50914] hover:underline cursor-pointer"
                    >
                      View all
                    </button>
                  </div>
                  {logs.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-4">
                      No stream or sync events recorded yet.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {logs.slice(0, 5).map((item) => (
                        <div
                          key={item.id}
                          className="text-xs border-b border-white/8 pb-2 last:border-b-0 last:pb-0"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-zinc-200 truncate">
                              {item.action}
                            </span>
                            <span className="font-mono tabular-nums text-[10px] text-zinc-500 shrink-0">
                              {new Date(item.timestamp).toLocaleTimeString()}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                            {item.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. Telegram Channel Connection */}
          {activeSection === 'channel' && (
            <div className="space-y-5">
              {/* Current Connected Channel Summary */}
              <div className="bg-[#121216] border border-white/10 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-display text-base font-semibold text-white">
                      {channel.channelTitle}
                    </span>
                    <span className="font-mono text-xs text-zinc-400">
                      {channel.channelHandle}
                    </span>
                    {channel.subscriberLabel && (
                      <span className="text-xs text-zinc-400 tabular-nums">
                        · {channel.subscriberLabel}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 font-mono tabular-nums">
                    Engine: {metrics.syncModeLabel} · {videos.length} titles · Synced{' '}
                    {new Date(channel.lastSyncedAt).toLocaleString()}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="channel-autosync-select" className="sr-only">
                    Auto Sync Interval
                  </label>
                  <select
                    id="channel-autosync-select"
                    value={settings.autoSyncInterval}
                    onChange={(e) => {
                      const nextInterval = e.target.value as AutoSyncInterval;
                      void handleUpdateSettings({
                        autoSyncInterval: nextInterval,
                        ...(nextInterval !== 'manual' && channel.syncMode !== 'demo'
                          ? { runNow: true }
                          : {}),
                      });
                    }}
                    className={`px-3 py-2 rounded-md border text-xs font-medium focus:outline-none focus:border-[#E50914] cursor-pointer ${
                      settings.autoSyncInterval !== 'manual'
                        ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200'
                        : 'bg-[#08080A] border-white/12 text-zinc-300'
                    }`}
                  >
                    <option value="manual">Auto Sync: Off</option>
                    <option value="1m">Auto Sync: 1m</option>
                    <option value="5m">Auto Sync: 5m</option>
                    <option value="15m">Auto Sync: 15m</option>
                    <option value="1h">Auto Sync: 1h</option>
                    <option value="6h">Auto Sync: 6h</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleRefreshActiveFeed}
                    disabled={isLoading || channel.syncMode === 'demo'}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-50 text-white text-xs font-semibold rounded-md cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh Active Feed</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRestoreDemo}
                    disabled={isLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-white/8 hover:bg-white/15 text-xs text-zinc-200 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore Sample</span>
                  </button>
                </div>
              </div>

              <div className="bg-[#121216] border border-white/10 rounded-xl overflow-hidden">
                <div className="px-4 sm:px-6 py-4 border-b border-white/10">
                  <h2 className="font-display text-base font-semibold text-white">
                    Connect &amp; Sync Telegram Channel
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Choose how TeleFlix reads video posts from your Telegram channel.
                  </p>
                </div>

                <div className="px-4 sm:px-6 pt-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 bg-[#08080A] border border-white/10 rounded-lg">
                    {(
                      [
                        { id: 'public', label: 'Public Channel' },
                        { id: 'mtproto', label: '2GB+ MTProto Sync' },
                        { id: 'bot', label: 'Bot API Channel' },
                      ] as Array<{ id: ChannelSyncModeTab; label: string }>
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setChannelSyncTab(tab.id);
                          setErrorMsg(null);
                          setSuccessMsg(null);
                        }}
                        className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          channelSyncTab === tab.id
                            ? 'bg-[#E50914] text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-4 sm:p-6">
                  {channelSyncTab === 'public' && (
                    <form onSubmit={handlePublicSync} className="space-y-4">
                      <div>
                        <label
                          htmlFor="public-channel-input"
                          className="block text-xs font-medium text-zinc-300 mb-1.5"
                        >
                          Telegram Public Channel Username or t.me Link
                        </label>
                        <input
                          id="public-channel-input"
                          type="text"
                          value={publicChannelInput}
                          onChange={(e) => setPublicChannelInput(e.target.value)}
                          placeholder="@your_channel or https://t.me/your_channel"
                          className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                        />
                        <p className="text-xs text-zinc-400 mt-2">
                          Instant preview sync for public channels. For private channels or files over 20 MB, configure{' '}
                          <button
                            type="button"
                            onClick={() => switchSection('api-session')}
                            className="text-[#E50914] hover:underline font-medium cursor-pointer"
                          >
                            API &amp; Session Settings
                          </button>
                          .
                        </p>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={isLoading}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-sm font-semibold rounded-md cursor-pointer whitespace-nowrap"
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

                  {channelSyncTab === 'mtproto' && (
                    <form onSubmit={handleMtprotoChannelSync} className="space-y-4">
                      {!mtprotoStatus.connected && (
                        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-200">
                          <span>
                            Connect your Telegram MTProto session first to sync and stream files up to 2GB+.
                          </span>
                          <button
                            type="button"
                            onClick={() => switchSection('api-session')}
                            className="px-3 py-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-white font-medium shrink-0 cursor-pointer"
                          >
                            Open API &amp; Session Settings
                          </button>
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="mtproto-channel-input"
                          className="block text-xs font-medium text-zinc-300 mb-1.5"
                        >
                          Channel @username, t.me Link, or -100... Channel ID
                        </label>
                        <input
                          id="mtproto-channel-input"
                          type="text"
                          value={mtprotoChannelInput}
                          onChange={(e) => setMtprotoChannelInput(e.target.value)}
                          placeholder="@your_channel or -1001234567890"
                          className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={isLoading || !mtprotoStatus.connected}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-50 text-white text-sm font-semibold rounded-md cursor-pointer whitespace-nowrap"
                        >
                          {isLoading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <RefreshCw className="w-4 h-4" />
                          )}
                          <span>Sync &amp; Stream (2GB+)</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {channelSyncTab === 'bot' && (
                    <form onSubmit={handleBotSync} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor="bot-channel-input"
                            className="block text-xs font-medium text-zinc-300 mb-1.5"
                          >
                            Channel @username or numeric ID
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

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                        <span className="text-xs text-zinc-400 flex items-center gap-1.5">
                          <Bot className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <span>Ensure your Bot is added as Channel Administrator.</span>
                        </span>
                        <button
                          type="submit"
                          disabled={isLoading}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-sm font-semibold rounded-md cursor-pointer whitespace-nowrap"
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
                </div>
              </div>
            </div>
          )}

          {/* 3. API & Session Settings */}
          {activeSection === 'api-session' && (
            <div className="bg-[#121216] border border-white/10 rounded-xl p-5 sm:p-6 space-y-5">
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
                        ? `MTProto Session Active (${
                            mtprotoStatus.mode === 'user' ? 'Telegram User Account' : 'Bot Client'
                          } · 2GB+ Streaming Ready)`
                        : 'Configure Telegram MTProto API & Session'}
                    </p>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      {mtprotoStatus.hasApiCredentials
                        ? 'Server TELEGRAM_API_ID & TELEGRAM_API_HASH credentials detected.'
                        : 'Enter your API ID and API Hash from my.telegram.org to unlock 2GB+ video streaming.'}
                    </p>
                  </div>
                </div>

                {mtprotoStatus.connected && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setChannelSyncTab('mtproto');
                        switchSection('channel');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#E50914] hover:bg-[#F6121D] text-xs font-semibold text-white cursor-pointer"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>Connect &amp; Sync Channel</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleMtprotoDisconnect}
                      disabled={isLoading}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/8 hover:bg-white/15 text-xs text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Disconnect Session</span>
                    </button>
                  </div>
                )}
              </div>

              {!mtprotoStatus.connected && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 bg-[#08080A] border border-white/10 rounded-lg">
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
                        className={`px-2.5 py-2 sm:py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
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
                        {mtprotoStatus.hasApiCredentials ? '(Saved in Secrets)' : ''}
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
                        {mtprotoStatus.hasApiCredentials ? '(Saved in Secrets)' : ''}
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
                          className="inline-flex items-center gap-2 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-md cursor-pointer"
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
                              placeholder="Telegram 2FA password"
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
                          className="inline-flex items-center gap-2 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-md cursor-pointer"
                        >
                          {isLoading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                          <span>Verify &amp; Save Session</span>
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
                            BotFather Token (Bot must be Admin in channel)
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
                          className="inline-flex items-center gap-2 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-md cursor-pointer"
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
                <div className="rounded-lg bg-[#08080A] border border-emerald-500/25 p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-emerald-300">
                      Generated Session String (Save as TELEGRAM_SESSION in Secrets)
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

              {/* Server Secrets Matrix */}
              <div className="pt-4 border-t border-white/10 space-y-3">
                <h3 className="font-display text-sm font-semibold text-white">
                  Telegram Credentials &amp; Secrets Status
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                  {[
                    {
                      key: 'TELEGRAM_API_ID',
                      active: Boolean(envFlags?.apiId || mtprotoStatus.hasApiCredentials),
                      label: envFlags?.apiId ? 'Env Secret' : mtprotoStatus.hasApiCredentials ? 'Saved' : 'Not set',
                    },
                    {
                      key: 'TELEGRAM_API_HASH',
                      active: Boolean(envFlags?.apiHash || mtprotoStatus.hasApiCredentials),
                      label: envFlags?.apiHash ? 'Env Secret' : mtprotoStatus.hasApiCredentials ? 'Saved' : 'Not set',
                    },
                    {
                      key: 'TELEGRAM_BOT_TOKEN',
                      active: Boolean(envFlags?.botToken || hasBotToken),
                      label: envFlags?.botToken ? 'Env Secret' : hasBotToken ? 'Saved' : 'Not set',
                    },
                    {
                      key: 'TELEGRAM_SESSION',
                      active: Boolean(envFlags?.sessionString || mtprotoStatus.connected),
                      label: envFlags?.sessionString ? 'Env Secret' : mtprotoStatus.connected ? 'Saved' : 'Not set',
                    },
                    {
                      key: 'TELEGRAM_WEBHOOK_SECRET',
                      active: Boolean(envFlags?.webhookSecret || catalog.hasWebhookSecret),
                      label: envFlags?.webhookSecret ? 'Env Secret' : catalog.hasWebhookSecret ? 'Saved' : 'Not set',
                    },
                    {
                      key: 'TELEGRAM_BOT_API_URL',
                      active: Boolean(envFlags?.customBotApiUrl),
                      label: envFlags?.customBotApiUrl ? 'Env Secret' : 'Default',
                    },
                  ].map((item) => (
                    <div
                      key={item.key}
                      className="rounded-lg bg-[#08080A] border border-white/8 px-3.5 py-2.5 flex items-center justify-between gap-2"
                    >
                      <span className="font-mono text-[11px] text-zinc-300 truncate">
                        {item.key}
                      </span>
                      <span
                        className={`font-mono text-[11px] shrink-0 ${
                          item.active ? 'text-emerald-400' : 'text-zinc-500'
                        }`}
                      >
                        {item.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 4. Webhook Management */}
          {activeSection === 'webhook' && (
            <WebhookManagementSection
              webhookEndpoint={webhookEndpoint}
              hasBotToken={hasBotToken}
              webhookStatus={webhookStatus}
              webhookLogs={webhookOnlyLogs}
              loadingWebhook={webhookLoading}
              onCheckStatus={() => void fetchWebhookStatus()}
              onRegisterWebhook={handleRegisterWebhook}
              onRemoveWebhook={handleRemoveWebhook}
            />
          )}

          {/* 5. Movies & Series Management */}
          {activeSection === 'catalog' && (
            <CatalogManagerSection
              channel={channel}
              videos={videos}
              isLoading={isLoading}
              authHeaders={authHeaders}
              onSessionExpired={handleSessionExpired}
              onCatalogUpdated={(nextVideos, nextChannel, note) => {
                setCatalog((prev) =>
                  prev
                    ? {
                        ...prev,
                        channel: nextChannel || prev.channel,
                        videos: nextVideos,
                      }
                    : prev
                );
                if (note) setSuccessMsg(note);
                void fetchLogs();
              }}
              onError={(msg) => setErrorMsg(msg)}
            />
          )}

          {/* 6. Sync Management */}
          {activeSection === 'sync' && (
            <SyncManagementSection
              channel={channel}
              settings={settings}
              autoSync={catalog.autoSync}
              syncLogs={syncOnlyLogs}
              isLoading={isLoading}
              onRefreshFeed={handleRefreshActiveFeed}
              onRestoreDemo={handleRestoreDemo}
              onUpdateSettings={handleUpdateSettings}
            />
          )}

          {/* 7. User Management */}
          {activeSection === 'users' && (
            <UserManagementSection
              currentLabel={sessionIdentity.label}
              currentRole={sessionIdentity.role}
              authSource={authStatus?.source || 'claimed'}
              operators={operators}
              settings={settings}
              authHeaders={authHeaders}
              onSessionExpired={handleSessionExpired}
              onOperatorsChange={setOperators}
              onUpdateSettings={handleUpdateSettings}
              onSuccess={(msg) => setSuccessMsg(msg)}
              onError={(msg) => setErrorMsg(msg)}
            />
          )}

          {/* 8. Streaming Logs */}
          {activeSection === 'logs' && (
            <StreamingLogsSection
              logs={logs}
              loadingLogs={logsLoading}
              categoryFilter={logCategoryFilter}
              onCategoryChange={(cat) => {
                setLogCategoryFilter(cat);
                void fetchLogs(undefined, cat);
              }}
              onRefresh={() => void fetchLogs()}
              onClearLogs={handleClearLogs}
            />
          )}
        </main>
      </div>
    </div>
  );
}
