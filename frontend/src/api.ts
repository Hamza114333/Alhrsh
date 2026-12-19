// Session uses HttpOnly cookie (zero localStorage / sessionStorage storage for security).
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
export const HAS_EXTERNAL_API = Boolean(API_BASE);

let memoryToken: string | null = null;

export function getToken(): string | null {
  return memoryToken;
}

export function setToken(token: string | null) {
  memoryToken = token;
  getResponseCache.clear();
  inFlightGets.clear();
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return API_BASE ? `${API_BASE}${path.startsWith('/') ? path : `/${path}`}` : path;
}

export interface ApiFetchOptions extends RequestInit {
  skipCache?: boolean;
}

const GET_CACHE_TTL_MS = 3000;
const inFlightGets = new Map<string, Promise<any>>();
const getResponseCache = new Map<string, { data: any; expiresAt: number }>();

export function invalidateApiCache(prefix?: string) {
  if (!prefix) {
    getResponseCache.clear();
    return;
  }
  for (const key of getResponseCache.keys()) {
    if (key.startsWith(prefix)) getResponseCache.delete(key);
  }
}

function withAbortSignal<T>(promise: Promise<T>, signal?: AbortSignal | null): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export async function apiFetch<T = any>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const method = String(options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> || {}),
  };

  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (memoryToken && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${memoryToken}`;
  }

  const isAuthPath = path.startsWith('/api/auth/');
  const canCacheGet = method === 'GET' && !options.skipCache && !isAuthPath && !options.body;
  const cacheKey = `${path}::${memoryToken || ''}`;

  if (method !== 'GET') {
    // Ensure subsequent reads never see stale data after any mutation
    getResponseCache.clear();
    inFlightGets.clear();
  } else if (canCacheGet) {
    const cached = getResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return withAbortSignal(Promise.resolve(cached.data as T), options.signal);
    }
    const existing = inFlightGets.get(cacheKey);
    if (existing) {
      return withAbortSignal(existing as Promise<T>, options.signal);
    }
  }

  const { skipCache: _skip, signal, ...fetchInit } = options;
  const execPromise = (async () => {
    const res = await fetch(resolveApiUrl(path), {
      ...fetchInit,
      // Only tie fetch lifetime to caller signal when not shared across callers
      ...(canCacheGet ? {} : { signal }),
      credentials: 'include',
      headers,
    });
    const contentType = res.headers.get('content-type') || '';

    if (!res.ok) {
      let errMsg = `Request failed (${res.status})`;
      if (contentType.includes('application/json')) {
        const data = await res.json().catch(() => ({}));
        if (data.error) errMsg = data.error;
      } else {
        const txt = await res.text().catch(() => '');
        if (txt) errMsg = txt;
      }
      throw new Error(errMsg);
    }

    if (contentType.includes('application/json')) {
      const json = await res.json();
      if (canCacheGet) {
        getResponseCache.set(cacheKey, { data: json, expiresAt: Date.now() + GET_CACHE_TTL_MS });
      }
      return json;
    }
    return res as unknown as T;
  })();

  if (canCacheGet) {
    inFlightGets.set(cacheKey, execPromise);
    execPromise.finally(() => {
      if (inFlightGets.get(cacheKey) === execPromise) {
        inFlightGets.delete(cacheKey);
      }
    });
    return withAbortSignal(execPromise, signal);
  }

  return execPromise;
}

export async function downloadWithAuth(path: string, filename?: string) {
  const res = await fetch(resolveApiUrl(path), {
    credentials: 'include',
    headers: memoryToken ? { Authorization: `Bearer ${memoryToken}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  const cd = res.headers.get('content-disposition') || '';
  const match = cd.match(/filename="?([^";]+)"?/i);
  a.download = filename || match?.[1] || 'download';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export function formatCurrency(amount: number | null | undefined, symbol = 'Rs.'): string {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return '-';
  return `${symbol} ${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
