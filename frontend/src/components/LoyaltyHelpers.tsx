import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calculator,
  Coins,
  Crown,
  Flame,
  Medal,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
  TrendingUp,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../api';
import { MembershipLevel, PlumberSummary, ReferredSale } from '../types';

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '0';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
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

export const TIER_SLABS: Array<{
  level: MembershipLevel;
  minSales: number;
  maxSales: number | null;
  ratePer100: number;
  rangeLabel: string;
  gradient: string;
  softBg: string;
  ring: string;
}> = [
  {
    level: 'Bronze',
    minSales: 0,
    maxSales: 200000,
    ratePer100: 1.0,
    rangeLabel: 'Rs. 1 – 200k',
    gradient: 'from-amber-700 to-orange-700',
    softBg: 'bg-amber-50/90 border-amber-200 text-amber-950',
    ring: 'ring-amber-400 border-amber-500',
  },
  {
    level: 'Silver',
    minSales: 200000,
    maxSales: 500000,
    ratePer100: 1.2,
    rangeLabel: 'Rs. 200k – 500k',
    gradient: 'from-slate-600 to-slate-800',
    softBg: 'bg-slate-100/90 border-slate-300 text-slate-900',
    ring: 'ring-slate-400 border-slate-600',
  },
  {
    level: 'Gold',
    minSales: 500000,
    maxSales: 1000000,
    ratePer100: 1.5,
    rangeLabel: 'Rs. 500k – 1M',
    gradient: 'from-yellow-500 to-amber-600',
    softBg: 'bg-yellow-50/90 border-yellow-300 text-yellow-950',
    ring: 'ring-yellow-400 border-yellow-600',
  },
  {
    level: 'Platinum',
    minSales: 1000000,
    maxSales: null,
    ratePer100: 2.0,
    rangeLabel: 'Rs. 1M+',
    gradient: 'from-indigo-600 via-blue-700 to-violet-800',
    softBg: 'bg-indigo-50/90 border-indigo-200 text-indigo-950',
    ring: 'ring-indigo-400 border-indigo-600',
  },
];

export function pointsForCumulativeSales(sales: number): number {
  const s = Math.max(0, Number(sales || 0));
  let pts = 0;
  pts += (Math.min(s, 200000) / 100) * 1.0;
  if (s > 200000) pts += (Math.min(s - 200000, 300000) / 100) * 1.2;
  if (s > 500000) pts += (Math.min(s - 500000, 500000) / 100) * 1.5;
  if (s > 1000000) pts += ((s - 1000000) / 100) * 2.0;
  return Math.round((pts + Number.EPSILON) * 100) / 100;
}

export function calculateSlabBreakdown(saleAmount: number, startingTierSales = 0) {
  const start = Math.max(0, Number(startingTierSales || 0));
  const add = Math.max(0, Number(saleAmount || 0));
  const end = start + add;

  const slices = TIER_SLABS.map((slab) => {
    const lo = slab.minSales;
    const hi = slab.maxSales ?? Infinity;
    const overlapStart = Math.max(start, lo);
    const overlapEnd = Math.min(end, hi);
    const sliceSales = Math.max(0, overlapEnd - overlapStart);
    const slicePoints = Math.round(((sliceSales / 100) * slab.ratePer100 + Number.EPSILON) * 100) / 100;
    return {
      level: slab.level,
      ratePer100: slab.ratePer100,
      sliceSales,
      slicePoints,
    };
  }).filter((x) => x.sliceSales > 0);

  const totalPoints = Math.round((pointsForCumulativeSales(end) - pointsForCumulativeSales(start) + Number.EPSILON) * 100) / 100;
  return { totalPoints, slices, endTierSales: end };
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
    dot: '#d97706',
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
    dot: '#eab308',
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
        className={`${dims} rounded-full object-cover border-2 border-white/80 bg-slate-100 shrink-0 shadow-xs`}
      />
    );
  }
  return (
    <div
      className={`${dims} rounded-full bg-gradient-to-br from-blue-600 to-indigo-700 text-white font-bold flex items-center justify-center shrink-0 shadow-sm border-2 border-white/30`}
    >
      {initials || 'P'}
    </div>
  );
}

export function TierRateCardsStrip({
  activeLevel = 'All',
  onSelectLevel,
  showFilterHint = false,
}: {
  activeLevel?: MembershipLevel | 'All';
  onSelectLevel?: (level: MembershipLevel | 'All') => void;
  showFilterHint?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {TIER_SLABS.map((slab) => {
        const Icon = TIER_STYLES[slab.level].icon;
        const isSelected = activeLevel === slab.level;
        const clickable = Boolean(onSelectLevel);
        return (
          <div
            key={slab.level}
            onClick={() => {
              if (!onSelectLevel) return;
              onSelectLevel(isSelected ? 'All' : slab.level);
            }}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
            className={`rounded-2xl border p-3.5 transition-all duration-200 ${slab.softBg} ${
              clickable ? 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md' : ''
            } ${isSelected ? `ring-2 ${slab.ring} shadow-md` : ''}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${slab.gradient} text-white flex items-center justify-center shadow-xs`}>
                  <Icon className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-wide">{slab.level}</div>
                  <div className="text-[11px] opacity-75 font-medium">{slab.rangeLabel}</div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-white/80 border border-black/10 text-[11px] font-extrabold shadow-2xs">
                {slab.ratePer100}x / 100
              </span>
            </div>
            <div className="mt-2.5 flex items-center justify-between text-[11px] opacity-80">
              <span>Rs. 100 = <strong>{slab.ratePer100}</strong> {slab.ratePer100 === 1 ? 'pt' : 'pts'}</span>
              {showFilterHint && (
                <span className="font-semibold underline">
                  {isSelected ? 'Filtered (Clear)' : 'Filter'}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function PointsSlabSimulator({
  startingTierSales = 0,
  currencySymbol = 'Rs.',
  title = 'Interactive Slab Points Calculator',
}: {
  startingTierSales?: number;
  currencySymbol?: string;
  title?: string;
}) {
  const [saleAmt, setSaleAmt] = useState<number>(150000);
  const [baseSales, setBaseSales] = useState<number>(Math.max(0, Math.round(startingTierSales)));

  const result = useMemo(() => calculateSlabBreakdown(saleAmt, baseSales), [saleAmt, baseSales]);

  return (
    <div className="bg-gradient-to-br from-slate-50 via-blue-50/40 to-indigo-50/60 rounded-2xl border border-indigo-200/80 p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white flex items-center justify-center shadow-xs">
            <Calculator className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
            <p className="text-[11px] text-slate-500">
              Marginal tier calculation — each bracket earns its own rate cleanly
            </p>
          </div>
        </div>
        <div className="bg-emerald-600 text-white px-3.5 py-1.5 rounded-xl text-xs font-extrabold shadow-xs flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5" />
          +{formatNumber(result.totalPoints)} Pts ({formatRs(result.totalPoints, currencySymbol)})
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 mb-1.5">
            <span>Current Tier Position</span>
            <span className="font-mono text-navy-900">{formatRs(baseSales, currencySymbol)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={1200000}
            step={25000}
            value={baseSales}
            onChange={(e) => setBaseSales(Number(e.target.value))}
            className="w-full accent-indigo-600 cursor-pointer"
          />
          <div className="flex flex-wrap gap-1 mt-1.5">
            {[
              ['0', 0],
              ['200k (Silver)', 200000],
              ['500k (Gold)', 500000],
              ['1M (Platinum)', 1000000],
            ].map(([lbl, val]) => (
              <button
                key={String(lbl)}
                type="button"
                onClick={() => setBaseSales(Number(val))}
                className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer border ${
                  baseSales === Number(val) ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 mb-1.5">
            <span>New Verified Sale Amount</span>
            <span className="font-mono text-emerald-700 font-bold">{formatRs(saleAmt, currencySymbol)}</span>
          </div>
          <input
            type="number"
            min={0}
            step={1000}
            value={saleAmt}
            onChange={(e) => setSaleAmt(Math.max(0, Number(e.target.value || 0)))}
            className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-bold mb-1.5"
          />
          <div className="flex flex-wrap gap-1">
            {[50000, 100000, 250000, 500000].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setSaleAmt(v)}
                className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer border ${
                  saleAmt === v ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                +{v >= 1000 ? `${v / 1000}k` : v}
              </button>
            ))}
          </div>
        </div>
      </div>

      {result.slices.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {result.slices.map((sl) => (
            <div
              key={sl.level}
              className="flex-1 min-w-[140px] bg-white rounded-xl border border-slate-200 px-3 py-2 flex items-center justify-between gap-2 text-xs"
            >
              <div>
                <span className="font-bold text-slate-800">{sl.level}</span>
                <div className="text-[10px] text-slate-500">
                  {formatRs(sl.sliceSales, currencySymbol)} × {sl.ratePer100}/100
                </div>
              </div>
              <span className="font-extrabold text-indigo-700">+{formatNumber(sl.slicePoints)} pts</span>
            </div>
          ))}
        </div>
      )}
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
  const [hovered, setHovered] = useState<{ month: string; sales: number; invoices: number } | null>(null);
  if (!data || data.length === 0) {
    return (
      <div className="h-52 flex flex-col items-center justify-center text-xs text-slate-400 gap-2">
        <TrendingUp className="w-6 h-6 text-slate-300" />
        No referred sales for selected filter
      </div>
    );
  }
  const maxSales = Math.max(...data.map((d) => d.sales), 1);

  return (
    <div className="space-y-2">
      <div className="h-6 flex items-center justify-between text-[11px]">
        <span className="text-slate-400">Hover or tap any month bar</span>
        {hovered && (
          <span className="px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-900 font-semibold">
            {formatMonthLabel(hovered.month)}: {formatRs(hovered.sales, currencySymbol)} ({hovered.invoices} inv)
          </span>
        )}
      </div>
      <div className="h-52 flex items-end gap-2 sm:gap-3 pt-5 pb-2 px-2 border-b border-slate-200 relative">
        {data.map((d) => {
          const pct = Math.max(8, Math.round((d.sales / maxSales) * 100));
          const active = hovered?.month === d.month;
          return (
            <div
              key={d.month}
              onMouseEnter={() => setHovered(d)}
              onClick={() => setHovered(d)}
              className="flex-1 flex flex-col items-center h-full justify-end group min-w-[36px] cursor-pointer"
            >
              <div className={`text-[10px] font-bold mb-1 transition ${active ? 'text-blue-700 scale-110' : 'text-navy-900 opacity-80'}`}>
                {d.sales >= 1000 ? `${Math.round(d.sales / 1000)}k` : d.sales}
              </div>
              <div className="w-full max-w-[44px] flex-1 flex items-end">
                <div
                  style={{ height: `${pct}%` }}
                  className={`w-full rounded-t-lg transition-all duration-300 shadow-xs ${
                    active
                      ? 'bg-gradient-to-t from-blue-700 to-cyan-400 ring-2 ring-blue-300'
                      : 'bg-gradient-to-t from-navy-800 to-blue-500 group-hover:from-blue-700 group-hover:to-cyan-400'
                  }`}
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

export function MonthlyPointsChart({
  data,
}: {
  data: Array<{ month: string; earned_points: number; redeemed_points: number }>;
}) {
  const [hovered, setHovered] = useState<{ month: string; earned_points: number; redeemed_points: number } | null>(null);
  if (!data || data.length === 0) {
    return (
      <div className="h-52 flex flex-col items-center justify-center text-xs text-slate-400 gap-2">
        <Coins className="w-6 h-6 text-slate-300" />
        No points activity for selected filter
      </div>
    );
  }
  const maxPts = Math.max(...data.flatMap((d) => [d.earned_points, d.redeemed_points]), 1);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 min-h-6">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" /> Issued
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" /> Redeemed
          </span>
        </div>
        {hovered && (
          <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold">
            {formatMonthLabel(hovered.month)}: +{formatNumber(hovered.earned_points)} / -{formatNumber(hovered.redeemed_points)} pts
          </span>
        )}
      </div>
      <div className="h-48 flex items-end gap-2 sm:gap-3 pt-4 pb-1 px-2 border-b border-slate-200">
        {data.map((d) => {
          const earnH = d.earned_points > 0 ? Math.max(8, Math.round((d.earned_points / maxPts) * 100)) : 2;
          const redH = d.redeemed_points > 0 ? Math.max(8, Math.round((d.redeemed_points / maxPts) * 100)) : 2;
          return (
            <div
              key={d.month}
              onMouseEnter={() => setHovered(d)}
              onClick={() => setHovered(d)}
              className="flex-1 flex flex-col items-center h-full justify-end min-w-[40px] cursor-pointer group"
            >
              <div className="w-full max-w-[48px] flex-1 flex items-end justify-center gap-1">
                <div
                  style={{ height: `${earnH}%` }}
                  className="w-1/2 rounded-t-md bg-gradient-to-t from-emerald-600 to-teal-400 group-hover:brightness-110 transition-all"
                />
                <div
                  style={{ height: `${redH}%` }}
                  className="w-1/2 rounded-t-md bg-gradient-to-t from-amber-600 to-yellow-400 group-hover:brightness-110 transition-all"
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
    return (
      <div className="h-48 flex flex-col items-center justify-center text-xs text-slate-400 gap-2">
        <Users className="w-6 h-6 text-slate-300" />
        No plumber registrations in period
      </div>
    );
  }
  const maxC = Math.max(...data.map((d) => d.count), 1);

  return (
    <div className="h-48 flex items-end gap-2 sm:gap-3 pt-5 pb-1 px-2 border-b border-slate-200">
      {data.map((d) => {
        const h = Math.max(12, Math.round((d.count / maxC) * 100));
        return (
          <div key={d.month} className="flex-1 flex flex-col items-center h-full justify-end min-w-[36px] group">
            <div className="text-xs font-bold text-indigo-700 mb-1">{d.count}</div>
            <div className="w-full max-w-[36px] flex-1 flex items-end">
              <div
                style={{ height: `${h}%` }}
                title={`${formatMonthLabel(d.month)}: ${d.count} new plumber(s)`}
                className="w-full rounded-t-lg bg-gradient-to-t from-indigo-600 to-violet-400 group-hover:from-indigo-700 group-hover:to-fuchsia-400 transition-all"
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
  activeLevel = 'All',
  onSelectLevel,
}: {
  data: Array<{ level: MembershipLevel; count: number; percentage: number }>;
  activeLevel?: MembershipLevel | 'All';
  onSelectLevel?: (level: MembershipLevel | 'All') => void;
}) {
  const total = data.reduce((s, d) => s + d.count, 0);
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6 py-2">
      <div className="relative w-36 h-36 shrink-0">
        <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90">
          <circle cx="55" cy="55" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="15" />
          {total > 0 &&
            data.map((seg) => {
              const frac = seg.count / total;
              const len = frac * circumference;
              const isSelected = activeLevel === seg.level;
              const el = (
                <circle
                  key={seg.level}
                  cx="55"
                  cy="55"
                  r={radius}
                  fill="none"
                  stroke={TIER_STYLES[seg.level]?.dot || '#64748b'}
                  strokeWidth={isSelected ? '18' : '15'}
                  strokeDasharray={`${len} ${circumference - len}`}
                  strokeDashoffset={-offset}
                  className={onSelectLevel ? 'cursor-pointer transition-all duration-200 hover:opacity-85' : ''}
                  onClick={() => onSelectLevel?.(isSelected ? 'All' : seg.level)}
                />
              );
              offset += len;
              return el;
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className="text-2xl font-extrabold text-slate-900">{total}</div>
          <div className="text-[10px] text-slate-500 uppercase font-semibold">Plumbers</div>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2">
        {data.map((d) => {
          const Icon = TIER_STYLES[d.level]?.icon || Trophy;
          const isSelected = activeLevel === d.level;
          return (
            <button
              type="button"
              key={d.level}
              onClick={() => onSelectLevel?.(isSelected ? 'All' : d.level)}
              className={`w-full flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg border transition cursor-pointer ${
                isSelected ? 'bg-blue-50 border-blue-300 font-bold' : 'bg-slate-50/70 border-slate-200/80 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block"
                  style={{ backgroundColor: TIER_STYLES[d.level]?.dot || '#64748b' }}
                />
                <Icon className="w-3.5 h-3.5 text-slate-600" />
                <span className="font-semibold text-slate-800">{d.level}</span>
              </div>
              <div className="text-slate-700 font-semibold">
                {d.count} <span className="text-slate-400 font-normal">({d.percentage}%)</span>
              </div>
            </button>
          );
        })}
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
  return formatNumber(val);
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
  const origPts = Number(sale.points_earned || 0);
  const estPtsImpact =
    validAmt && maxReturnable > 0
      ? Math.round((origPts > 0 ? (origPts * parsedAmt) / maxReturnable : parsedAmt / 100) * 100) / 100
      : 0;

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
              Deducts directly from plumber&apos;s active slab sales, points balance &amp; membership tier.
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
export function DeletePlumberWarningModal({
  plumber,
  currencySymbol = 'Rs.',
  busy = false,
  onClose,
  onConfirm,
}: {
  plumber: PlumberSummary;
  currencySymbol?: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden border border-red-200">
        <div className="bg-gradient-to-r from-red-700 to-rose-600 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4 text-amber-200" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base">
                Delete {plumber.partner_type || 'Plumber'} Account?
              </h3>
              <p className="text-[11px] text-red-100">Permanent action — cannot be undone</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-red-100 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm text-slate-900">{plumber.full_name}</span>
              <span className="font-mono font-bold text-navy-900 bg-white border border-slate-200 px-2 py-0.5 rounded">
                {plumber.plumber_code}
              </span>
            </div>
            <div className="text-slate-600">
              Mobile: <strong>{plumber.mobile_number}</strong> • Type: <strong>{plumber.partner_type || 'Plumber'}</strong>
            </div>
            <div className="flex flex-wrap gap-3 pt-1 text-slate-700">
              <span>
                Sales: <strong>{formatRs(plumber.lifetime_referred_sales, currencySymbol)}</strong>
              </span>
              <span>
                Available Points: <strong className="text-emerald-700">{formatNumber(plumber.available_points)} pts</strong>
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-1.5">
            <div className="font-bold flex items-center gap-1.5 text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              Warning — Please Review Before Deleting:
            </div>
            <ul className="list-disc list-inside space-y-1 text-amber-900">
              <li>This partner profile and their Mobile Portal login account will be permanently deleted.</li>
              <li>Their loyalty sales records, points ledger, and reward redemption history will be removed.</li>
              <li>Customer billing invoices remain safe in Billing (only the plumber link is cleared).</li>
            </ul>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              {busy ? 'Deleting...' : 'Yes, Delete Permanently'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export { Flame };
