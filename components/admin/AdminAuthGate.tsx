'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, Lock, ShieldCheck, UserCheck } from 'lucide-react';

export interface AuthStatusPayload {
  authenticated: boolean;
  configured: boolean;
  source: 'env' | 'claimed' | 'unclaimed';
  role?: 'admin' | 'editor' | null;
  label?: string | null;
  token?: string;
}

interface AdminAuthGateProps {
  authStatus: AuthStatusPayload | null;
  initialError?: string | null;
  catalogLoading: boolean;
  onAuthenticated: (payload: {
    token: string;
    source: 'env' | 'claimed' | 'unclaimed';
    role: 'admin' | 'editor';
    label: string;
  }) => Promise<void>;
  onAlreadyClaimed: () => void;
}

export default function AdminAuthGate({
  authStatus,
  initialError,
  catalogLoading,
  onAuthenticated,
  onAlreadyClaimed,
}: AdminAuthGateProps) {
  const isClaimMode = authStatus?.configured === false;
  const [loginMode, setLoginMode] = useState<'primary' | 'operator'>('primary');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(initialError || null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (passwordInput.trim().length < (isClaimMode ? 8 : 1)) {
      setAuthError(
        isClaimMode
          ? 'Choose an admin password of at least 8 characters.'
          : 'Enter your password.'
      );
      return;
    }

    if (isClaimMode && passwordInput.trim() !== confirmPasswordInput.trim()) {
      setAuthError('Passwords do not match.');
      return;
    }

    if (!isClaimMode && loginMode === 'operator' && !emailInput.trim()) {
      setAuthError('Enter your operator email address.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: isClaimMode ? 'claim' : 'login',
          password: passwordInput.trim(),
          email: !isClaimMode && loginMode === 'operator' ? emailInput.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Authentication failed.');
        if (res.status === 409) {
          onAlreadyClaimed();
        }
        return;
      }

      setPasswordInput('');
      setConfirmPasswordInput('');
      await onAuthenticated({
        token: data.token,
        source: data.source || 'claimed',
        role: data.role || 'admin',
        label: data.label || 'Primary Admin',
      });
    } catch {
      setAuthError('Network error signing in.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#08080A] text-[#F4F4F5] flex flex-col">
      <header className="border-b border-white/10 px-4 sm:px-8 h-16 flex items-center justify-between max-w-[1280px] w-full mx-auto">
        <div className="flex items-center gap-3">
          <span className="font-display text-lg font-bold tracking-tight text-white">
            TELE<span className="text-[#E50914]">FLIX</span>{' '}
            <span className="text-zinc-300 font-semibold">ADMIN</span>
          </span>
          <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 border border-white/12 px-2 py-0.5 rounded">
            Private
          </span>
        </div>
        <Link
          href="/"
          prefetch={false}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-zinc-300 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Public Storefront</span>
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-[#121216] border border-white/12 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#E50914]/15 border border-[#E50914]/35 flex items-center justify-center text-[#E50914]">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-white">
                {isClaimMode ? 'Initialize Admin Access' : 'TELEFLIX ADMIN'}
              </h1>
              <p className="text-xs text-zinc-400 mt-0.5">
                {isClaimMode
                  ? 'Set your private master password to unlock channel & stream controls.'
                  : 'Private operations console. Authenticate to continue.'}
              </p>
            </div>
          </div>

          {!isClaimMode && (
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#08080A] border border-white/10 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setLoginMode('primary');
                  setAuthError(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  loginMode === 'primary'
                    ? 'bg-white/15 text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Master Password
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginMode('operator');
                  setAuthError(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  loginMode === 'operator'
                    ? 'bg-white/15 text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Operator Account
              </button>
            </div>
          )}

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
              <span>Loading private workspace...</span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {!isClaimMode && loginMode === 'operator' && (
                <div>
                  <label
                    htmlFor="admin-operator-email"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Operator Email
                  </label>
                  <input
                    id="admin-operator-email"
                    type="email"
                    autoComplete="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="editor@yourdomain.com"
                    className="w-full px-3.5 py-2.5 bg-[#08080A] border border-white/12 rounded-lg text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#E50914]"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="admin-password-input"
                  className="block text-xs font-medium text-zinc-300 mb-1.5"
                >
                  {isClaimMode
                    ? 'Create Master Password (min 8 characters)'
                    : loginMode === 'operator'
                    ? 'Operator Password'
                    : 'Master Admin Password'}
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
                    Confirm Master Password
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
                ) : loginMode === 'operator' && !isClaimMode ? (
                  <UserCheck className="w-4 h-4" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                <span>
                  {isClaimMode ? 'Claim Admin Access' : 'Unlock Admin Panel'}
                </span>
              </button>

              {!isClaimMode && (
                <p className="text-[11px] text-zinc-500 text-center">
                  {authStatus?.source === 'env'
                    ? 'Master password is set via server ADMIN_PASSCODE secret, or sign in with an Operator Account.'
                    : 'Enter your claimed master admin password or an assigned Operator Account.'}
                </p>
              )}
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
