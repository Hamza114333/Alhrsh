// Session uses HttpOnly cookie (zero localStorage / sessionStorage storage for security).
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
export const HAS_EXTERNAL_API = Boolean(API_BASE);

let memoryToken: string | null = null;

export function getToken(): string | null {
  return memoryToken;
}

export function setToken(token: string | null) {
  memoryToken = token;
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return API_BASE ? `${API_BASE}${path.startsWith('/') ? path : `/${path}`}` : path;
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> || {}),
  };

  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (memoryToken && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${memoryToken}`;
  }

  const res = await fetch(resolveApiUrl(path), {
    ...options,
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
    return res.json();
  }
  return res as unknown as T;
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
