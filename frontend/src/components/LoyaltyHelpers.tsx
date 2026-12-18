import React, { useState } from 'react';
import { Award, Crown, Medal, RotateCcw, Shield, X } from 'lucide-react';
import { apiFetch } from '../api';
import { MembershipLevel, ReferredSale } from '../types';

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '0';
  return Number(n).toLocaleString('en-US');
}

export function formatRs(n: number | null | undefined, symbol = 'Rs.'): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return `${symbol} 0`;
  return `${symbol} ${Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

export function resizeImageToDataUrl(file: File, maxDim = 320): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file (JPG, PNG, WEBP).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const TIER_STYLES: Record<
  MembershipLevel,
  {
    badge: string;
    card: string;
    accent: string;
    bar: string;
    dot: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  Bronze: {
    badge: 'bg-amber-100 text-amber-900 border-amber-300',
    card: 'from-amber-800 via-amber-700 to-orange-800 text-white',
    accent: 'text-amber-700',
    bar: 'bg-amber-600',
    dot: '#b45309',
    icon: Shield,
  },
  Silver: {
    badge: 'bg-slate-200 text-slate-800 border-slate-400',
    card: 'from-slate-600 via-slate-500 to-slate-700 text-white',
    accent: 'text-slate-700',
    bar: 'bg-slate-500',
    dot: '#64748b',
    icon: Medal,
  },
  Gold: {
    badge: 'bg-yellow-100 text-yellow-900 border-yellow-400',
    card: 'from-yellow-600 via-amber-500 to-yellow-700 text-white',
    accent: 'text-yellow-700',
    bar: 'bg-yellow-500',
    dot: '#ca8a04',
    icon: Award,
  },
  Platinum: {
    badge: 'bg-indigo-100 text-indigo-950 border-indigo-400',
    card: 'from-slate-900 via-indigo-950 to-blue-900 text-white',
    accent: 'text-indigo-700',
    bar: 'bg-indigo-600',
    dot: '#4f46e5',
    icon: Crown,
  },
};

export function MembershipBadge({ level, size = 'sm' }: { level: MembershipLevel; size?: 'sm' | 'md' }) {
  const style = TIER_STYLES[level] || TIER_STYLES.Bronze;
  const Icon = style.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold ${style.badge} ${
        size === 'md' ? 'px-3 py-1 text-xs' : 'px-2 py-0.5 text-[11px]'
      }`}
    >
      <Icon className={size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
      {level}
    </span>
  );
}

export function PlumberAvatar({
  name,
  src,
  size = 'md',
}: {
  name: string;
  src?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dims = size === 'lg' ? 'w-16 h-16 text-xl' : size === 'sm' ? 'w-8 h-8 text-xs' : 'w-10 h-10 text-sm';
  const initials = (name || 'P')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={`${dims} rounded-full object-cover border border-slate-200 bg-slate-100 shrink-0`}
      />
    );
  }
  return (
    <div
      className={`${dims} rounded-full bg-gradient-to-br from-navy-800 to-blue-600 text-white font-bold flex items-center justify-center shrink-0 shadow-xs`}
    >
      {initials || 'P'}
    </div>
  );
}

export function formatMonthLabel(ym: string): string {
  if (!ym || ym.length < 7) return ym;
  const [y, m] = ym.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Number(m) - 1;
  return `${names[idx] || m} ${y.slice(2)}`;
}

export function MonthlySalesBarChart({
  data,
  currencySymbol = 'Rs.',
}: {
  data: Array<{ month: string; sales: number; invoices: number }>;
  currencySymbol?: string;
}) {
  if (!data || data.length === 0) {
    return <div className="h-52 flex items-center justify-center text-xs text-slate-400">No referred sales for selected filter</div>;
  }
  const maxSales = Math.max(...data.map((d) => d.sales), 1);

  return (
    <div className="h-56 flex items-end gap-2 sm:gap-3 pt-6 pb-2 px-2">
      {data.map((d) => {
        const pct = Math.max(6, Math.round((d.sales / maxSales) * 100));
        return (
          <div key={d.month} className="flex-1 flex flex-col items-center h-full justify-end group min-w-[36px]">
            <div className="text-[10px] font-semibold text-navy-900 mb-1 opacity-80 group-hover:opacity-100 text-center">
              {d.sales >= 1000 ? `${Math.round(d.sales / 1000)}k` : d.sales}
            </div>
            <div className="w-full max-w-[44px] flex-1 flex items-end">
              <div
                style={{ height: `${pct}%` }}
                title={`${formatMonthLabel(d.month)}: ${formatRs(d.sales, currencySymbol)} (${d.invoices} invoices)`}
                className="w-full rounded-t-lg bg-gradient-to-t from-navy-800 to-blue-500 group-hover:from-blue-700 group-hover:to-cyan-500 transition-all duration-300 shadow-xs"
              />
            </div>
            <div className="text-[11px] font-medium text-slate-500 mt-2 truncate">{formatMonthLabel(d.month)}</div>
          </div>
        );
      })}
    </div>
  );
}

export function MonthlyPointsChart({
  data,
}: {
  data: Array<{ month: string; earned_points: number; redeemed_points: number }>;
}) {
  if (!data || data.length === 0) {
    return <div className="h-52 flex items-center justify-center text-xs text-slate-400">No points activity for selected filter</div>;
  }
  const maxPts = Math.max(...data.flatMap((d) => [d.earned_points, d.redeemed_points]), 1);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end gap-4 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" /> Issued Points
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" /> Redeemed Points
        </span>
      </div>
      <div className="h-48 flex items-end gap-2 sm:gap-3 pt-4 pb-1 px-2">
        {data.map((d) => {
          const earnH = d.earned_points > 0 ? Math.max(6, Math.round((d.earned_points / maxPts) * 100)) : 2;
          const redH = d.redeemed_points > 0 ? Math.max(6, Math.round((d.redeemed_points / maxPts) * 100)) : 2;
          return (
            <div key={d.month} className="flex-1 flex flex-col items-center h-full justify-end min-w-[40px]">
              <div className="w-full max-w-[48px] flex-1 flex items-end justify-center gap-1">
                <div
                  style={{ height: `${earnH}%` }}
                  title={`${formatMonthLabel(d.month)} Issued: ${formatNumber(d.earned_points)} pts`}
                  className="w-1/2 rounded-t bg-emerald-500 hover:bg-emerald-600 transition-all"
                />
                <div
                  style={{ height: `${redH}%` }}
                  title={`${formatMonthLabel(d.month)} Redeemed: ${formatNumber(d.redeemed_points)} pts`}
                  className="w-1/2 rounded-t bg-amber-500 hover:bg-amber-600 transition-all"
                />
              </div>
              <div className="text-[11px] font-medium text-slate-500 mt-2 truncate">{formatMonthLabel(d.month)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function RegistrationsTrendChart({ data }: { data: Array<{ month: string; count: number }> }) {
  if (!data || data.length === 0) {
    return <div className="h-48 flex items-center justify-center text-xs text-slate-400">No plumber registrations in period</div>;
  }
  const maxC = Math.max(...data.map((d) => d.count), 1);

  return (
    <div className="h-48 flex items-end gap-2 sm:gap-3 pt-5 pb-1 px-2">
      {data.map((d) => {
        const h = Math.max(10, Math.round((d.count / maxC) * 100));
        return (
          <div key={d.month} className="flex-1 flex flex-col items-center h-full justify-end min-w-[36px]">
            <div className="text-xs font-bold text-indigo-700 mb-1">{d.count}</div>
            <div className="w-full max-w-[36px] flex-1 flex items-end">
              <div
                style={{ height: `${h}%` }}
                title={`${formatMonthLabel(d.month)}: ${d.count} new plumber(s)`}
                className="w-full rounded-t-md bg-gradient-to-t from-indigo-600 to-violet-400"
              />
            </div>
            <div className="text-[11px] text-slate-500 mt-2 truncate">{formatMonthLabel(d.month)}</div>
          </div>
        );
      })}
    </div>
  );
}

export function MembershipDonutChart({
  data,
}: {
  data: Array<{ level: MembershipLevel; count: number; percentage: number }>;
}) {
  const total = data.reduce((s, d) => s + d.count, 0);
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6 py-2">
      <div className="relative w-32 h-32 shrink-0">
        <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90">
          <circle cx="55" cy="55" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="14" />
          {total > 0 &&
            data.map((seg) => {
              const frac = seg.count / total;
              const len = frac * circumference;
              const el = (
                <circle
                  key={seg.level}
                  cx="55"
                  cy="55"
                  r={radius}
                  fill="none"
                  stroke={TIER_STYLES[seg.level]?.dot || '#64748b'}
                  strokeWidth="14"
                  strokeDasharray={`${len} ${circumference - len}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += len;
              return el;
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div className="text-xl font-bold text-slate-900">{total}</div>
          <div className="text-[10px] text-slate-500 uppercase font-medium">Plumbers</div>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2">
        {data.map((d) => (
          <div key={d.level} className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-full inline-block"
                style={{ backgroundColor: TIER_STYLES[d.level]?.dot || '#64748b' }}
              />
              <span className="font-semibold text-slate-700">{d.level}</span>
            </div>
            <div className="text-slate-600 font-medium">
              {d.count} <span className="text-slate-400">({d.percentage}%)</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export interface PlumberPeriodPoint {
  month?: string;
  year?: string;
  sales: number;
  invoice_total?: number;
  pending_sales: number;
  earned_points: number;
  redeemed_points: number;
  invoices: number;
  verified_invoices: number;
}

function compactMetric(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${Math.round(val / 1_000)}k`;
  return String(Math.round(val));
}

export function PlumberMonthlySalesChart({
  data,
  metric = 'sales',
  currencySymbol = 'Rs.',
  onSelectPeriod,
}: {
  data: PlumberPeriodPoint[];
  metric?: 'sales' | 'points';
  currencySymbol?: string;
  onSelectPeriod?: (p: PlumberPeriodPoint) => void;
}) {
  if (!data || data.length === 0) {
    return <div className="h-56 flex items-center justify-center text-xs text-slate-400">No monthly activity recorded yet</div>;
  }

  const maxVal = Math.max(
    ...data.map((d) => (metric === 'points' ? d.earned_points : d.sales + d.pending_sales)),
    1
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>Peak: {metric === 'points' ? `${formatNumber(maxVal)} pts` : formatRs(maxVal, currencySymbol)}</span>
        <div className="flex items-center gap-3">
          {metric === 'sales' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-navy-800 inline-block" /> Verified Paid Sales
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" /> Pending / Unpaid
              </span>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" /> Points Earned
            </span>
          )}
        </div>
      </div>

      <div className="relative h-60 border-b border-slate-200 px-1 pt-6 pb-1 flex items-end gap-1.5 sm:gap-2 overflow-x-auto">
        <div className="pointer-events-none absolute inset-x-0 top-6 bottom-7 flex flex-col justify-between">
          <div className="border-t border-dashed border-slate-200/80 w-full" />
          <div className="border-t border-dashed border-slate-200/80 w-full" />
          <div className="border-t border-dashed border-slate-200/80 w-full" />
        </div>

        {data.map((d) => {
          const ym = d.month || '';
          const verified = metric === 'points' ? d.earned_points : d.sales;
          const pending = metric === 'points' ? 0 : d.pending_sales;
          const total = verified + pending;
          const verifiedPct = verified > 0 ? Math.max(4, Math.round((verified / maxVal) * 100)) : 0;
          const pendingPct = pending > 0 ? Math.max(3, Math.round((pending / maxVal) * 100)) : 0;

          return (
            <button
              type="button"
              key={ym}
              onClick={() => onSelectPeriod?.(d)}
              title={`${formatMonthLabel(ym)} — Verified: ${formatRs(d.sales, currencySymbol)} | Pending: ${formatRs(
                d.pending_sales,
                currencySymbol
              )} | Points: ${formatNumber(d.earned_points)} (${d.invoices} inv)`}
              className="relative z-10 flex-1 min-w-[34px] h-full flex flex-col items-center justify-end group cursor-pointer focus:outline-none"
            >
              <div className="text-[10px] font-semibold text-slate-700 mb-1 h-4 flex items-center">
                {total > 0 ? compactMetric(total) : ''}
              </div>
              <div className="w-full max-w-[38px] flex-1 flex flex-col justify-end items-stretch">
                {pendingPct > 0 && (
                  <div
                    style={{ height: `${pendingPct}%` }}
                    className="w-full bg-amber-400 group-hover:bg-amber-500 rounded-t transition-all"
                  />
                )}
                {verifiedPct > 0 ? (
                  <div
                    style={{ height: `${verifiedPct}%` }}
                    className={`w-full transition-all ${pendingPct > 0 ? '' : 'rounded-t-md'} ${
                      metric === 'points'
                        ? 'bg-gradient-to-t from-emerald-600 to-teal-400 group-hover:from-emerald-700 group-hover:to-teal-500'
                        : 'bg-gradient-to-t from-navy-900 to-blue-500 group-hover:from-blue-700 group-hover:to-cyan-500'
                    }`}
                  />
                ) : (
                  pendingPct === 0 && <div className="w-full h-[2px] bg-slate-200 rounded" />
                )}
              </div>
              <div className="text-[10px] font-medium text-slate-500 mt-1.5 truncate max-w-full">
                {formatMonthLabel(ym)}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PlumberYearlySalesChart({
  data,
  currencySymbol = 'Rs.',
}: {
  data: PlumberPeriodPoint[];
  currencySymbol?: string;
}) {
  if (!data || data.length === 0) {
    return <div className="h-56 flex items-center justify-center text-xs text-slate-400">No yearly sales history available</div>;
  }
  const maxSales = Math.max(...data.map((d) => d.sales + d.pending_sales), 1);

  return (
    <div className="relative h-60 border-b border-slate-200 px-2 pt-6 pb-1 flex items-end gap-4 overflow-x-auto">
      <div className="pointer-events-none absolute inset-x-0 top-6 bottom-8 flex flex-col justify-between">
        <div className="border-t border-dashed border-slate-200/80 w-full" />
        <div className="border-t border-dashed border-slate-200/80 w-full" />
        <div className="border-t border-dashed border-slate-200/80 w-full" />
      </div>

      {data.map((y) => {
        const verifiedPct = y.sales > 0 ? Math.max(6, Math.round((y.sales / maxSales) * 100)) : 0;
        const pendingPct = y.pending_sales > 0 ? Math.max(4, Math.round((y.pending_sales / maxSales) * 100)) : 0;
        return (
          <div
            key={y.year}
            title={`Year ${y.year}: Verified ${formatRs(y.sales, currencySymbol)} | Pending ${formatRs(
              y.pending_sales,
              currencySymbol
            )} | ${formatNumber(y.earned_points)} pts (${y.invoices} invoices)`}
            className="relative z-10 flex-1 min-w-[64px] max-w-[120px] h-full flex flex-col items-center justify-end group"
          >
            <div className="text-[11px] font-bold text-navy-900 mb-1 text-center">
              {y.sales + y.pending_sales > 0 ? formatRs(y.sales, currencySymbol) : 'Rs. 0'}
            </div>
            <div className="w-12 sm:w-14 flex-1 flex flex-col justify-end items-stretch">
              {pendingPct > 0 && (
                <div style={{ height: `${pendingPct}%` }} className="w-full bg-amber-400 rounded-t transition-all" />
              )}
              {verifiedPct > 0 ? (
                <div
                  style={{ height: `${verifiedPct}%` }}
                  className={`w-full bg-gradient-to-t from-navy-900 via-blue-700 to-indigo-500 group-hover:from-blue-800 group-hover:to-cyan-500 transition-all shadow-xs ${
                    pendingPct > 0 ? '' : 'rounded-t-lg'
                  }`}
                />
              ) : (
                pendingPct === 0 && <div className="w-full h-[3px] bg-slate-200 rounded" />
              )}
            </div>
            <div className="mt-1.5 text-center">
              <div className="text-xs font-bold text-slate-800">{y.year}</div>
              <div className="text-[10px] text-slate-400">{y.invoices} inv</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function PartialReturnModal({
  sale,
  currencySymbol = 'Rs.',
  onClose,
  onSubmitted,
}: {
  sale: ReferredSale;
  currencySymbol?: string;
  onClose: () => void;
  onSubmitted: (res: { returned_amount: number; net_eligible_sales: number }) => void;
}) {
  const maxReturnable = Math.max(0, Number(sale.eligible_sales_amount || 0));
  const [returnAmount, setReturnAmount] = useState('');
  const [returnDate, setReturnDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const parsedAmt = Number(returnAmount || 0);
  const validAmt = Number.isFinite(parsedAmt) && parsedAmt > 0 && parsedAmt <= maxReturnable;
  const netAfter = validAmt ? Math.max(0, maxReturnable - parsedAmt) : maxReturnable;
  const estPtsImpact = validAmt ? Math.floor(parsedAmt / 100) : 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validAmt) {
      setError(`Enter a valid return amount between 1 and ${maxReturnable}`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ returned_amount: number; net_eligible_sales: number }>(
        `/api/loyalty/sales/${sale.id}/partial-return`,
        {
          method: 'POST',
          body: JSON.stringify({
            return_amount: parsedAmt,
            return_date: returnDate,
            reason: reason.trim(),
          }),
        }
      );
      onSubmitted(res);
    } catch (err: any) {
      setError(err.message || 'Failed to record goods return');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 bg-navy-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-amber-300" />
            <h3 className="font-semibold text-sm">Leftover / Goods Return Adjustment</h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-500">Invoice #:</span>
              <span className="font-bold text-navy-900">{sale.invoice_number}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Customer:</span>
              <span className="font-medium text-slate-900">{sale.customer_name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Current Eligible Sales:</span>
              <span className="font-bold text-emerald-700">{formatRs(maxReturnable, currencySymbol)}</span>
            </div>
            {Number(sale.returned_amount || 0) > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-500">Previously Returned:</span>
                <span className="font-semibold text-red-700">-{formatRs(sale.returned_amount, currencySymbol)}</span>
              </div>
            )}
          </div>

          {error && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-xs">{error}</div>}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700">Returned Goods Amount ({currencySymbol}) *</label>
              <button
                type="button"
                onClick={() => setReturnAmount(String(maxReturnable))}
                className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                Full Return ({formatRs(maxReturnable, currencySymbol)})
              </button>
            </div>
            <input
              type="number"
              min="1"
              max={maxReturnable}
              step="0.01"
              required
              autoFocus
              value={returnAmount}
              onChange={(e) => setReturnAmount(e.target.value)}
              placeholder={`Max ${maxReturnable}`}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Return Date</label>
            <input
              type="date"
              value={returnDate}
              onChange={(e) => setReturnDate(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Return Details / Items Returned (Optional)</label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Leftover 4 inch PPRC pipes & elbows returned after completion"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            />
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 space-y-1">
            <div className="flex justify-between">
              <span>New Net Eligible Sale:</span>
              <span className="font-bold">{formatRs(netAfter, currencySymbol)}</span>
            </div>
            <div className="flex justify-between">
              <span>Estimated Points Deducted:</span>
              <span className="font-bold text-red-700">~ -{formatNumber(estPtsImpact)} pts</span>
            </div>
            <p className="text-[11px] text-amber-800 pt-1">
              Deducts directly from plumber&apos;s lifetime sales, points balance &amp; membership tier.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !validAmt}
              className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {busy ? 'Deducting...' : 'Deduct Return from Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

