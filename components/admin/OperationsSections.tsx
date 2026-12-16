'use client';

import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Radio,
  RefreshCw,
  RotateCcw,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type { ActivityCategory, ActivityLogEntry } from '@/lib/activity-log';
import type { PublicOperatorSummary } from '@/lib/admin-auth';
import type { AutoSyncRuntimeStatus } from '@/lib/auto-sync';
import type { AdminPanelSettings, AutoSyncInterval } from '@/lib/channel-store';
import type { ChannelConfig } from '@/lib/telegram-parser';

export interface WebhookStatusInfo {
  configured: boolean;
  info: {
    url: string;
    hasCustomCertificate: boolean;
    pendingUpdateCount: number;
    lastErrorMessage?: string;
    lastErrorDate?: string;
    maxConnections: number;
  } | null;
  message?: string;
}

/* ─────────────────────────── Webhook Management ─────────────────────────── */

export function WebhookManagementSection({
  webhookEndpoint,
  hasBotToken,
  webhookStatus,
  webhookLogs,
  loadingWebhook,
  onCheckStatus,
  onRegisterWebhook,
  onRemoveWebhook,
}: {
  webhookEndpoint: string;
  hasBotToken: boolean;
  webhookStatus: WebhookStatusInfo | null;
  webhookLogs: ActivityLogEntry[];
  loadingWebhook: boolean;
  onCheckStatus: () => void;
  onRegisterWebhook: (botToken?: string, webhookSecret?: string) => Promise<void>;
  onRemoveWebhook: () => Promise<void>;
}) {
  const [botToken, setBotToken] = useState('');
  const [secret, setSecret] = useState('');
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-5">
      {/* Endpoint & Status Card */}
      <div className="bg-[#121216] border border-white/10 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Radio className="w-4 h-4 text-[#E50914]" />
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Telegram Bot Webhook Endpoint
              </h2>
              <p className="text-xs text-zinc-400">
                Receives instant `channel_post` and `edited_channel_post` updates.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCheckStatus}
            disabled={loadingWebhook}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/8 hover:bg-white/15 text-xs font-medium text-zinc-200 cursor-pointer self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingWebhook ? 'animate-spin' : ''}`} />
            <span>Inspect Live Status</span>
          </button>
        </div>

        <div className="rounded-lg bg-[#08080A] border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <code className="font-mono text-xs text-zinc-200 break-all">{webhookEndpoint}</code>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(webhookEndpoint).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/8 hover:bg-white/15 text-xs text-zinc-200 shrink-0 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{copied ? 'Copied' : 'Copy URL'}</span>
          </button>
        </div>

        {webhookStatus && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="rounded-lg bg-[#08080A] border border-white/8 p-3.5">
              <p className="text-[11px] text-zinc-400">Registration State</p>
              <p className="text-sm font-semibold text-white mt-1">
                {!webhookStatus.configured
                  ? 'Bot Token Needed'
                  : webhookStatus.info?.url
                  ? 'Active'
                  : 'Not Registered'}
              </p>
            </div>
            <div className="rounded-lg bg-[#08080A] border border-white/8 p-3.5">
              <p className="text-[11px] text-zinc-400">Pending Queue</p>
              <p className="font-mono tabular-nums text-sm font-semibold text-white mt-1">
                {webhookStatus.info?.pendingUpdateCount ?? 0} updates
              </p>
            </div>
            <div className="rounded-lg bg-[#08080A] border border-white/8 p-3.5">
              <p className="text-[11px] text-zinc-400">Max Connections</p>
              <p className="font-mono tabular-nums text-sm font-semibold text-white mt-1">
                {webhookStatus.info?.maxConnections ?? 40}
              </p>
            </div>
            {webhookStatus.info?.lastErrorMessage && (
              <div className="sm:col-span-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                Last Telegram delivery error: {webhookStatus.info.lastErrorMessage}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Register / Remove Webhook Form */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await onRegisterWebhook(botToken.trim() || undefined, secret.trim() || undefined);
          setBotToken('');
        }}
        className="bg-[#121216] border border-white/10 rounded-xl p-5 sm:p-6 space-y-4"
      >
        <h3 className="font-display text-sm font-semibold text-white">
          Register or Rotate Webhook Secret
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="wh-bot-token"
              className="block text-xs font-medium text-zinc-300 mb-1.5"
            >
              BotFather Token {hasBotToken ? '(Active on server)' : ''}
            </label>
            <input
              id="wh-bot-token"
              type="password"
              value={botToken}
              onChange={(e) => setBotToken(e.target.value)}
              placeholder={hasBotToken ? 'Using server token (optional override)' : '123456789:ABCdef...'}
              className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
            />
          </div>

          <div>
            <label
              htmlFor="wh-secret"
              className="block text-xs font-medium text-zinc-300 mb-1.5"
            >
              Webhook Secret Token
            </label>
            <input
              id="wh-secret"
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="Auto-generated if left blank"
              className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onRemoveWebhook}
            disabled={loadingWebhook}
            className="px-4 py-2 bg-white/8 hover:bg-white/15 disabled:opacity-50 text-xs sm:text-sm font-medium text-zinc-200 rounded-md transition-colors cursor-pointer"
          >
            Remove Webhook
          </button>
          <button
            type="submit"
            disabled={loadingWebhook}
            className="inline-flex items-center gap-2 px-5 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer"
          >
            {loadingWebhook && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Register Live Webhook</span>
          </button>
        </div>
      </form>

      {/* Recent Webhook Deliveries */}
      <div className="bg-[#121216] border border-white/10 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10">
          <h3 className="font-display text-sm font-semibold text-white">
            Recent Webhook Activity ({webhookLogs.length})
          </h3>
        </div>
        {webhookLogs.length === 0 ? (
          <p className="p-6 text-xs text-zinc-400">
            No webhook deliveries recorded yet. Once registered, new Telegram channel posts trigger automatic catalog updates here.
          </p>
        ) : (
          <div className="divide-y divide-white/8">
            {webhookLogs.slice(0, 10).map((log) => (
              <div
                key={log.id}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span
                    className={`font-mono text-[11px] uppercase mr-2 ${
                      log.status === 'ok'
                        ? 'text-emerald-400'
                        : log.status === 'warn'
                        ? 'text-amber-400'
                        : 'text-red-400'
                    }`}
                  >
                    {log.status}
                  </span>
                  <span className="font-medium text-white">{log.action}</span>
                  <p className="text-zinc-400 truncate mt-0.5">{log.detail}</p>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-zinc-500 shrink-0">
                  {new Date(log.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ──────────────────────────── Sync Management ───────────────────────────── */

export function SyncManagementSection({
  channel,
  settings,
  autoSync,
  syncLogs,
  isLoading,
  onRefreshFeed,
  onRestoreDemo,
  onUpdateSettings,
}: {
  channel: ChannelConfig;
  settings: AdminPanelSettings;
  autoSync?: AutoSyncRuntimeStatus | null;
  syncLogs: ActivityLogEntry[];
  isLoading: boolean;
  onRefreshFeed: () => Promise<void>;
  onRestoreDemo: () => Promise<void>;
  onUpdateSettings: (patch: Partial<AdminPanelSettings> & { runNow?: boolean }) => Promise<void>;
}) {
  const autoSyncEnabled = settings.autoSyncInterval !== 'manual';

  return (
    <div className="space-y-5">
      <div className="bg-[#121216] border border-white/10 rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <p className="text-xs text-zinc-400">Active Catalog Source</p>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono uppercase ${
                autoSyncEnabled && channel.syncMode !== 'demo'
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'bg-white/8 text-zinc-400 border border-white/10'
              }`}
            >
              {autoSyncEnabled && channel.syncMode !== 'demo'
                ? `Auto Sync · Every ${settings.autoSyncInterval}`
                : 'Manual Sync'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-lg font-bold text-white">{channel.channelTitle}</h2>
            <span className="font-mono text-xs text-zinc-400">{channel.channelHandle}</span>
          </div>
          <p className="text-xs text-zinc-400 font-mono tabular-nums">
            Mode: {channel.syncMode} · Last synced: {new Date(channel.lastSyncedAt).toLocaleString()}
            {autoSync?.nextRunAt && autoSyncEnabled && channel.syncMode !== 'demo'
              ? ` · Next auto sync: ${new Date(autoSync.nextRunAt).toLocaleTimeString()}`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onRefreshFeed}
            disabled={isLoading || channel.syncMode === 'demo'}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Sync Channel Now</span>
          </button>
          <button
            type="button"
            onClick={onRestoreDemo}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/8 hover:bg-white/15 text-xs font-medium text-zinc-200 rounded-md transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restore Sample Catalog</span>
          </button>
        </div>
      </div>

      {/* Auto Sync & Pre-Warming Settings */}
      <div className="bg-[#121216] border border-white/10 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Automatic Channel Sync &amp; Pre-Warming
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Automatically pulls new Telegram channel posts in the background and keeps the Home storefront fresh.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoSyncEnabled}
            onClick={() =>
              void onUpdateSettings({
                autoSyncInterval: autoSyncEnabled ? 'manual' : '5m',
                ...(autoSyncEnabled ? {} : { runNow: channel.syncMode !== 'demo' }),
              })
            }
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer self-start sm:self-auto ${
              autoSyncEnabled
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-white/10 hover:bg-white/15 text-zinc-200'
            }`}
          >
            {autoSyncEnabled ? 'Auto Sync: ON' : 'Enable Auto Sync'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="sync-cadence-select"
              className="block text-xs font-medium text-zinc-300 mb-1.5"
            >
              Auto Sync Frequency
            </label>
            <select
              id="sync-cadence-select"
              value={settings.autoSyncInterval}
              onChange={(e) => {
                const nextInterval = e.target.value as AutoSyncInterval;
                void onUpdateSettings({
                  autoSyncInterval: nextInterval,
                  ...(nextInterval !== 'manual' && channel.syncMode !== 'demo'
                    ? { runNow: true }
                    : {}),
                });
              }}
              className="w-full px-3.5 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
            >
              <option value="manual">Manual + Live Webhook (Off)</option>
              <option value="1m">Every 1 Minute (Auto)</option>
              <option value="5m">Every 5 Minutes (Auto)</option>
              <option value="15m">Every 15 Minutes (Auto)</option>
              <option value="1h">Every 1 Hour (Auto)</option>
              <option value="6h">Every 6 Hours (Auto)</option>
            </select>
          </div>

          <div className="flex items-center justify-between rounded-lg bg-[#08080A] border border-white/10 px-4 py-3">
            <div>
              <p className="text-xs font-medium text-white">Pre-Warm Initial Stream Chunks</p>
              <p className="text-[11px] text-zinc-400">
                Caches opening moov atoms in memory for instant playback.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoWarmStreams}
              onClick={() => onUpdateSettings({ autoWarmStreams: !settings.autoWarmStreams })}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                settings.autoWarmStreams
                  ? 'bg-[#E50914] text-white'
                  : 'bg-white/10 text-zinc-300'
              }`}
            >
              {settings.autoWarmStreams ? 'Enabled' : 'Disabled'}
            </button>
          </div>
        </div>

        {autoSync?.lastMessage && (
          <div
            className={`rounded-lg border px-4 py-2.5 text-xs ${
              autoSync.lastStatus === 'error'
                ? 'border-red-500/30 bg-red-500/10 text-red-200'
                : 'border-white/10 bg-[#08080A] text-zinc-300'
            }`}
          >
            <span className="font-mono uppercase text-[10px] mr-2 text-zinc-400">
              Last Auto Sync ({autoSync.lastStatus}):
            </span>
            <span>{autoSync.lastMessage}</span>
          </div>
        )}
      </div>

      {/* Recent Sync History */}
      <div className="bg-[#121216] border border-white/10 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10">
          <h3 className="font-display text-sm font-semibold text-white">
            Recent Sync Runs ({syncLogs.length})
          </h3>
        </div>
        {syncLogs.length === 0 ? (
          <p className="p-6 text-xs text-zinc-400">
            No sync events recorded in this session yet. Trigger a sync to inspect timing and status.
          </p>
        ) : (
          <div className="divide-y divide-white/8">
            {syncLogs.slice(0, 15).map((log) => (
              <div
                key={log.id}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono text-[11px] uppercase ${
                        log.status === 'ok'
                          ? 'text-emerald-400'
                          : log.status === 'warn'
                          ? 'text-amber-400'
                          : 'text-red-400'
                      }`}
                    >
                      {log.status}
                    </span>
                    <span className="font-medium text-white">{log.action}</span>
                    {log.channel && (
                      <span className="font-mono text-zinc-400">{log.channel}</span>
                    )}
                  </div>
                  <p className="text-zinc-400 truncate mt-0.5">{log.detail}</p>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-zinc-500 shrink-0">
                  {log.durationMs !== undefined ? `${log.durationMs}ms · ` : ''}
                  {new Date(log.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ──────────────────────────── User Management ───────────────────────────── */

export function UserManagementSection({
  currentLabel,
  currentRole,
  authSource,
  operators,
  settings,
  authHeaders,
  onSessionExpired,
  onOperatorsChange,
  onUpdateSettings,
  onSuccess,
  onError,
}: {
  currentLabel: string;
  currentRole: 'admin' | 'editor';
  authSource: 'env' | 'claimed' | 'unclaimed';
  operators: PublicOperatorSummary[];
  settings: AdminPanelSettings;
  authHeaders: () => HeadersInit;
  onSessionExpired: (status: number) => boolean;
  onOperatorsChange: (next: PublicOperatorSummary[]) => void;
  onUpdateSettings: (patch: Partial<AdminPanelSettings>) => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [opName, setOpName] = useState('');
  const [opEmail, setOpEmail] = useState('');
  const [opRole, setOpRole] = useState<'admin' | 'editor'>('editor');
  const [opPassword, setOpPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          action: 'changePassword',
          currentPassword,
          newPassword,
        }),
      });
      if (onSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'Could not update password.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      onSuccess(data.message || 'Primary admin password updated.');
    } catch {
      onError('Network error updating password.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          action: 'createUser',
          name: opName,
          email: opEmail,
          role: opRole,
          password: opPassword,
        }),
      });
      if (onSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'Unable to add operator.');
        return;
      }
      setOpName('');
      setOpEmail('');
      setOpPassword('');
      onOperatorsChange(data.users || []);
      onSuccess(`Added ${data.operator.role} account for ${data.operator.email}.`);
    } catch {
      onError('Network error adding operator.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOperator = async (userId: string) => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ action: 'deleteUser', userId }),
      });
      if (onSessionExpired(res.status)) return;
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'Unable to remove operator.');
        return;
      }
      onOperatorsChange(data.users || []);
      onSuccess('Operator account removed.');
    } catch {
      onError('Network error removing operator.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Public Storefront & Session Card */}
      <div className="bg-[#121216] border border-white/10 rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#E50914]" />
            <h2 className="font-display text-base font-semibold text-white">
              Active Session: {currentLabel}
            </h2>
          </div>
          <p className="text-xs text-zinc-400">
            Role: <span className="font-mono text-zinc-200">{currentRole}</span> · Credential source:{' '}
            <span className="font-mono text-zinc-200">{authSource}</span>
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-lg bg-[#08080A] border border-white/10 px-4 py-2.5">
          <span className="text-xs text-zinc-300">Public Storefront Catalog</span>
          <button
            type="button"
            role="switch"
            aria-checked={settings.publicCatalogEnabled}
            onClick={() =>
              onUpdateSettings({ publicCatalogEnabled: !settings.publicCatalogEnabled })
            }
            className={`px-3 py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
              settings.publicCatalogEnabled
                ? 'bg-emerald-600 text-white'
                : 'bg-white/10 text-zinc-300'
            }`}
          >
            {settings.publicCatalogEnabled ? 'Live' : 'Paused'}
          </button>
        </div>
      </div>

      {/* Operator Accounts */}
      <div className="bg-[#121216] border border-white/10 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Admin &amp; Editor Accounts ({operators.length + 1})
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Grant team members private access to edit titles or sync channels.
            </p>
          </div>
        </div>

        <div className="divide-y divide-white/8">
          <div className="px-5 py-3.5 flex items-center justify-between text-xs bg-[#0C0C10]">
            <div>
              <p className="font-medium text-white">Primary Admin</p>
              <p className="text-zinc-400">Master Password ({authSource})</p>
            </div>
            <span className="font-mono text-[11px] uppercase text-emerald-400">admin · active</span>
          </div>

          {operators.map((op) => (
            <div
              key={op.id}
              className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div>
                <p className="font-medium text-white">{op.name}</p>
                <p className="text-zinc-400 font-mono">
                  {op.email}
                  {op.lastLoginAt
                    ? ` · Last sign-in ${new Date(op.lastLoginAt).toLocaleDateString()}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-[11px] uppercase text-zinc-300">{op.role}</span>
                {currentRole === 'admin' && (
                  <button
                    type="button"
                    onClick={() => handleDeleteOperator(op.id)}
                    disabled={saving}
                    aria-label={`Remove ${op.name}`}
                    className="p-1.5 rounded text-zinc-400 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {currentRole === 'admin' && (
          <form
            onSubmit={handleCreateOperator}
            className="p-5 border-t border-white/10 bg-[#0A0A0E] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
          >
            <div>
              <label htmlFor="op-name" className="block text-[11px] text-zinc-400 mb-1">
                Name
              </label>
              <input
                id="op-name"
                type="text"
                value={opName}
                onChange={(e) => setOpName(e.target.value)}
                placeholder="Alex Rivera"
                className="w-full px-3 py-2 bg-[#121216] border border-white/12 rounded-md text-xs text-white focus:outline-none focus:border-[#E50914]"
              />
            </div>
            <div>
              <label htmlFor="op-email" className="block text-[11px] text-zinc-400 mb-1">
                Email
              </label>
              <input
                id="op-email"
                type="email"
                value={opEmail}
                onChange={(e) => setOpEmail(e.target.value)}
                placeholder="alex@teleflix.in"
                className="w-full px-3 py-2 bg-[#121216] border border-white/12 rounded-md text-xs text-white focus:outline-none focus:border-[#E50914]"
              />
            </div>
            <div>
              <label htmlFor="op-role" className="block text-[11px] text-zinc-400 mb-1">
                Role
              </label>
              <select
                id="op-role"
                value={opRole}
                onChange={(e) => setOpRole(e.target.value === 'admin' ? 'admin' : 'editor')}
                className="w-full px-3 py-2 bg-[#121216] border border-white/12 rounded-md text-xs text-white focus:outline-none focus:border-[#E50914]"
              >
                <option value="editor">Catalog Editor</option>
                <option value="admin">Full Admin</option>
              </select>
            </div>
            <div>
              <label htmlFor="op-pass" className="block text-[11px] text-zinc-400 mb-1">
                Password (min 8)
              </label>
              <input
                id="op-pass"
                type="password"
                value={opPassword}
                onChange={(e) => setOpPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 bg-[#121216] border border-white/12 rounded-md text-xs text-white focus:outline-none focus:border-[#E50914]"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#E50914] hover:bg-[#F6121D] disabled:opacity-60 text-white text-xs font-semibold rounded-md cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add Operator</span>
            </button>
          </form>
        )}
      </div>

      {/* Rotate Master Password */}
      {currentRole === 'admin' && authSource === 'claimed' && (
        <form
          onSubmit={handlePasswordChange}
          className="bg-[#121216] border border-white/10 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#E50914]" />
            <h3 className="font-display text-sm font-semibold text-white">
              Rotate Master Admin Password
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="curr-master-pw" className="block text-xs text-zinc-300 mb-1">
                Current Password
              </label>
              <input
                id="curr-master-pw"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
              />
            </div>
            <div>
              <label htmlFor="new-master-pw" className="block text-xs text-zinc-300 mb-1">
                New Password (min 8 chars)
              </label>
              <input
                id="new-master-pw"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 bg-white/10 hover:bg-white/18 text-xs sm:text-sm font-medium text-white rounded-md cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Update Master Password</span>
            </button>
          </div>
        </form>
      )}

      {currentRole === 'admin' && authSource === 'env' && (
        <div className="bg-[#121216] border border-white/10 rounded-xl p-5 flex items-start gap-3">
          <KeyRound className="w-4 h-4 text-zinc-400 mt-0.5 shrink-0" />
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Master Password Managed via Server Secrets
            </h3>
            <p className="text-xs text-zinc-400 mt-1">
              Primary admin sign-in uses the <span className="font-mono text-zinc-200">ADMIN_PASSCODE</span> environment variable. Update it in your Secrets settings whenever you want to rotate it.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ──────────────────────────── Streaming Logs ────────────────────────────── */

export function StreamingLogsSection({
  logs,
  loadingLogs,
  categoryFilter,
  onCategoryChange,
  onRefresh,
  onClearLogs,
}: {
  logs: ActivityLogEntry[];
  loadingLogs: boolean;
  categoryFilter: ActivityCategory | 'all';
  onCategoryChange: (cat: ActivityCategory | 'all') => void;
  onRefresh: () => void;
  onClearLogs: () => Promise<void>;
}) {
  const [search, setSearch] = useState('');

  const visibleLogs = logs.filter((entry) => {
    if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      entry.action.toLowerCase().includes(q) ||
      entry.detail.toLowerCase().includes(q) ||
      (entry.channel || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="bg-[#121216] border border-white/10 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'All Events' },
              { id: 'stream', label: 'Streams' },
              { id: 'sync', label: 'Syncs' },
              { id: 'webhook', label: 'Webhooks' },
              { id: 'auth', label: 'Auth' },
              { id: 'catalog', label: 'Catalog' },
            ] as Array<{ id: ActivityCategory | 'all'; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onCategoryChange(item.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                categoryFilter === item.id
                  ? 'bg-[#E50914] text-white'
                  : 'bg-[#08080A] text-zinc-400 hover:text-white border border-white/10'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter logs..."
            aria-label="Filter streaming logs"
            className="px-3 py-1.5 bg-[#08080A] border border-white/12 rounded-md text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
          />
          <button
            type="button"
            onClick={onRefresh}
            disabled={loadingLogs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/8 hover:bg-white/15 text-xs text-zinc-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={onClearLogs}
            className="px-3 py-1.5 rounded-md border border-white/12 hover:bg-white/10 text-xs text-zinc-300 cursor-pointer"
          >
            Clear
          </button>
        </div>
      </div>

      <div className="bg-[#121216] border border-white/10 rounded-xl overflow-hidden">
        {visibleLogs.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Activity className="w-7 h-7 text-zinc-600 mx-auto" />
            <p className="text-sm text-zinc-300">No log entries recorded yet.</p>
            <p className="text-xs text-zinc-500">
              Video streams, channel syncs, webhooks, and admin sign-ins appear here in real time.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400 bg-[#0C0C10]">
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Timestamp</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Category</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Action</th>
                  <th className="py-3 px-4 font-medium">Detail</th>
                  <th className="py-3 px-4 font-medium text-right whitespace-nowrap">HTTP / ms</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {visibleLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-mono tabular-nums text-zinc-400 whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] uppercase text-zinc-300 whitespace-nowrap">
                      {log.category}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] uppercase whitespace-nowrap">
                      <span
                        className={
                          log.status === 'ok'
                            ? 'text-emerald-400'
                            : log.status === 'warn'
                            ? 'text-amber-400'
                            : 'text-red-400'
                        }
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-medium text-white whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3 px-4 text-zinc-300 max-w-md truncate">
                      {log.channel ? `[${log.channel}] ` : ''}
                      {log.detail}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-zinc-400 text-right whitespace-nowrap">
                      {log.httpStatus ? log.httpStatus : '—'}
                      {log.durationMs !== undefined ? ` · ${log.durationMs}ms` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
