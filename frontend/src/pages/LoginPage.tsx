import React, { useState } from 'react';
import { Lock, User as UserIcon, AlertCircle } from 'lucide-react';
import { apiFetch, HAS_EXTERNAL_API, setToken } from '../api';
import { User } from '../types';

interface Props {
  onLogin: (user: User) => void;
}

export default function LoginPage({ onLogin }: Props) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch<{ token?: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setToken(HAS_EXTERNAL_API ? data.token || null : null);
      onLogin(data.user);
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  function fillDemo(u: string, p: string) {
    setUsername(u);
    setPassword(p);
    setError('');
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
              <p className="text-xs text-blue-200">Billing &amp; Quotation System</p>
            </div>
          </div>
          <p className="text-sm text-slate-300 mt-3">
            Sanitary &amp; Electrical Billing, Universal Matching &amp; Brand Price Comparison
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-8 space-y-5">
          {error && (
            <div className="flex items-center gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Username or Plumber ID</label>
            <div className="relative">
              <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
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
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                required
                className="w-full pl-10 pr-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-navy-800 hover:bg-navy-900 text-white font-semibold py-2.5 rounded-lg text-sm transition cursor-pointer disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>

          <div className="pt-4 border-t border-slate-100">
            <p className="text-xs text-slate-500 mb-2 font-medium">Quick Sign-in Profiles:</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => fillDemo('admin', 'admin123')}
                className="text-xs py-1.5 px-2 rounded border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
              >
                Admin
              </button>
              <button
                type="button"
                onClick={() => fillDemo('manager', 'manager123')}
                className="text-xs py-1.5 px-2 rounded border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
              >
                Manager
              </button>
              <button
                type="button"
                onClick={() => fillDemo('operator', 'operator123')}
                className="text-xs py-1.5 px-2 rounded border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
              >
                Operator
              </button>
              <button
                type="button"
                onClick={() => fillDemo('ahmed', 'plumber123')}
                className="text-xs py-1.5 px-2 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold cursor-pointer"
              >
                Plumber
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
