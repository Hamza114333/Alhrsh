import React, { useState } from 'react';
import { Lock, User as UserIcon, AlertCircle, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { apiFetch, HAS_EXTERNAL_API, setToken } from '../api';
import { User } from '../types';

interface Props {
  onLogin: (user: User) => void;
}

export default function LoginPage({ onLogin }: Props) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Please enter your username (or Plumber ID) and password.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch<{ token?: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      setToken(HAS_EXTERNAL_API ? data.token || null : null);
      onLogin(data.user);
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  function handlePasswordKeyCheck(e: React.KeyboardEvent<HTMLInputElement>) {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-white to-blue-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
        <div className="bg-navy-900 text-white px-8 py-7">
          <div className="flex items-center gap-3 mb-2">
            <img
              src="/logo.png"
              alt="ALHRSH Logo"
              className="w-11 h-11 rounded-xl object-contain border border-blue-400/30 bg-[#0b1f3a]"
            />
            <div>
              <h1 className="text-xl font-bold tracking-tight">ALHRSH</h1>
              <p className="text-xs text-blue-200">Billing, Quotation &amp; Loyalty System</p>
            </div>
          </div>
          <p className="text-sm text-slate-300 mt-3">
            Sanitary &amp; Electrical Billing, Universal Matching, Brand Comparison &amp; Plumber Portal
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-8 space-y-5" autoComplete="on">
          {error && (
            <div className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Username or Plumber ID</label>
            <div className="relative">
              <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                name="username"
                autoComplete="username"
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username or Plumber ID (e.g. PLB-1001)"
                required
                className="w-full pl-10 pr-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type={showPassword ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyUp={handlePasswordKeyCheck}
                onKeyDown={handlePasswordKeyCheck}
                placeholder="Enter your password"
                required
                className="w-full pl-10 pr-10 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {capsLockOn && (
              <p className="text-xs text-amber-700 mt-1">Caps Lock is active.</p>
            )}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-navy-800 hover:bg-navy-900 text-white font-semibold py-2.5 rounded-lg text-sm transition cursor-pointer disabled:opacity-60"
          >
            {loading ? 'Verifying Credentials...' : 'Sign In Securely'}
          </button>

          <div className="pt-4 border-t border-slate-100 flex items-start gap-2 text-[11px] text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              Secured with salted <code className="text-slate-700">scrypt</code> password hashing, HMAC-SHA256{' '}
              <code className="text-slate-700">HttpOnly</code> sessions, and brute-force protection. Staff, Admin, and
              Plumber accounts sign in from this portal.
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
