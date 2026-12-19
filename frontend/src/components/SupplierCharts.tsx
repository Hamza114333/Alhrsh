import React, { useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  CheckCircle2,
  MapPin,
  PackageCheck,
  PieChart,
  ShieldCheck,
  TrendingUp,
  Truck,
} from 'lucide-react';
import { formatCurrency } from '../api';
import { FlushTankIcon, PipeElbowIcon, WaterTankIcon } from './SupplierIcons';

export interface SupplierSeriesPoint {
  period: string;
  gross_purchases: number;
  net_purchases: number;
  fixed_discount: number;
  upvc_pprc_sales: number;
  water_tanks_sales: number;
  other_items_sales: number;
  payments: number;
  incentives_confirmed: number;
  incentives_pending: number;
  invoice_count: number;
  payment_count: number;
}

interface DeliveryBreakdown {
  company_delivered_count: number;
  company_delivered_amount: number;
  site_delivery_count: number;
  site_delivery_amount: number;
  self_pickup_count: number;
  self_pickup_amount: number;
  total_delivery_charges: number;
}

interface SupplierChartsProps {
  dash: any;
  invoices: any[];
  payments: any[];
  incentives: any[];
  currencySymbol?: string;
}

function compactAmount(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(val >= 10_000 ? 0 : 1)}k`;
  return String(Math.round(val));
}

function formatPeriodLabel(period: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(period)) {
    const dt = new Date(`${period}T00:00:00`);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });
    }
  }
  if (/^\d{4}-\d{2}$/.test(period)) {
    const dt = new Date(`${period}-01T00:00:00`);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    }
  }
  return period;
}

export function SupplierDashboardCharts({
  dash,
  invoices,
  payments,
  incentives,
  currencySymbol = 'Rs.',
}: SupplierChartsProps) {
  const [granularity, setGranularity] = useState<'daily' | 'monthly' | 'yearly'>('daily');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredSeg, setHoveredSeg] = useState<number | null>(null);

  const k = dash?.kpis || {};
  const calc = dash?.actualDiscountCalculator || {};
  const cat = dash?.categoryReports || {};
  const rec = dash?.reconciliation || {};
  const filterFrom = String(dash?.filter?.date_from || '');
  const filterTo = String(dash?.filter?.date_to || '');

  const inFilter = (dateStr: string) => {
    const d = String(dateStr || '').slice(0, 10);
    if (filterFrom && d < filterFrom) return false;
    if (filterTo && d > filterTo) return false;
    return true;
  };

  // Filtered date-wise purchases and payments lists + daily/monthly/yearly series
  const { dailySeries, monthlySeries, yearlySeries, deliveryBreakdown, filteredInvoices, filteredPayments } = useMemo(() => {
    const fInvoices = (invoices || [])
      .filter((i) => inFilter(i.invoice_date))
      .slice()
      .sort((a, b) => String(b.invoice_date || '').localeCompare(String(a.invoice_date || '')) || Number(b.id) - Number(a.id));
    const fPayments = (payments || [])
      .filter((p) => inFilter(p.payment_date))
      .slice()
      .sort((a, b) => String(b.payment_date || '').localeCompare(String(a.payment_date || '')) || Number(b.id) - Number(a.id));

    const dMap = new Map<string, SupplierSeriesPoint>();
    const mMap = new Map<string, SupplierSeriesPoint>();
    const yMap = new Map<string, SupplierSeriesPoint>();
    const ensure = (map: Map<string, SupplierSeriesPoint>, period: string) => {
      if (!map.has(period)) {
        map.set(period, {
          period,
          gross_purchases: 0,
          net_purchases: 0,
          fixed_discount: 0,
          upvc_pprc_sales: 0,
          water_tanks_sales: 0,
          other_items_sales: 0,
          payments: 0,
          incentives_confirmed: 0,
          incentives_pending: 0,
          invoice_count: 0,
          payment_count: 0,
        });
      }
      return map.get(period)!;
    };

    for (const inv of fInvoices) {
      const dt = String(inv.invoice_date || '').slice(0, 10);
      const dKey = dt || 'Unknown';
      const mKey = dt.length >= 7 ? dt.slice(0, 7) : 'Unknown';
      const yKey = dt.length >= 4 ? dt.slice(0, 4) : 'Unknown';
      for (const b of [ensure(dMap, dKey), ensure(mMap, mKey), ensure(yMap, yKey)]) {
        b.gross_purchases += Number(inv.gross_amount || 0);
        b.net_purchases += Number(inv.net_amount || 0);
        b.fixed_discount += Number(inv.fixed_discount_amount || 0);
        b.upvc_pprc_sales += Number(inv.upvc_pprc_amount || 0);
        b.water_tanks_sales += Number(inv.water_tanks_amount || 0);
        b.other_items_sales += Number(inv.other_items_amount || 0);
        b.invoice_count += 1;
      }
    }
    for (const pay of fPayments) {
      const dt = String(pay.payment_date || '').slice(0, 10);
      const dKey = dt || 'Unknown';
      const mKey = dt.length >= 7 ? dt.slice(0, 7) : 'Unknown';
      const yKey = dt.length >= 4 ? dt.slice(0, 4) : 'Unknown';
      for (const b of [ensure(dMap, dKey), ensure(mMap, mKey), ensure(yMap, yKey)]) {
        b.payments += Number(pay.amount || 0);
        b.payment_count += 1;
      }
    }
    for (const inc of incentives || []) {
      if (!inFilter(inc.incentive_date)) continue;
      const dt = String(inc.incentive_date || '').slice(0, 10);
      const dKey = dt || 'Unknown';
      const mKey = dt.length >= 7 ? dt.slice(0, 7) : 'Unknown';
      const yKey = dt.length >= 4 ? dt.slice(0, 4) : 'Unknown';
      const ok = inc.status === 'Received' || inc.status === 'Adjusted in Account';
      for (const b of [ensure(dMap, dKey), ensure(mMap, mKey), ensure(yMap, yKey)]) {
        if (ok) b.incentives_confirmed += Number(inc.amount || 0);
        else b.incentives_pending += Number(inc.amount || 0);
      }
    }

    const compInvs = fInvoices.filter((i) => !i.delivery_method || i.delivery_method === 'Company Delivered');
    const siteInvs = fInvoices.filter((i) => i.delivery_method === 'Site Delivery');
    const selfInvs = fInvoices.filter((i) => i.delivery_method === 'Self Pickup');

    return {
      dailySeries: Array.from(dMap.values()).sort((a, b) => a.period.localeCompare(b.period)),
      monthlySeries: (dash?.charts?.monthlySeries as SupplierSeriesPoint[] | undefined) ??
        Array.from(mMap.values()).sort((a, b) => a.period.localeCompare(b.period)),
      yearlySeries: (dash?.charts?.yearlySeries as SupplierSeriesPoint[] | undefined) ??
        Array.from(yMap.values()).sort((a, b) => a.period.localeCompare(b.period)),
      deliveryBreakdown: (dash?.charts?.deliveryBreakdown as DeliveryBreakdown | undefined) ?? {
        company_delivered_count: compInvs.length,
        company_delivered_amount: compInvs.reduce((s, i) => s + Number(i.net_amount || 0), 0),
        site_delivery_count: siteInvs.length,
        site_delivery_amount: siteInvs.reduce((s, i) => s + Number(i.net_amount || 0), 0),
        self_pickup_count: selfInvs.length,
        self_pickup_amount: selfInvs.reduce((s, i) => s + Number(i.net_amount || 0), 0),
        total_delivery_charges: Number(k.total_delivery_charges || 0),
      },
      filteredInvoices: fInvoices,
      filteredPayments: fPayments,
    };
  }, [dash?.charts, invoices, payments, incentives, filterFrom, filterTo, k.total_delivery_charges]);

  const series = granularity === 'daily' ? dailySeries : granularity === 'monthly' ? monthlySeries : yearlySeries;
  const maxSeriesVal = Math.max(...series.flatMap((d) => [d.net_purchases, d.payments]), 1);

  // Category Mix Donut segments (Net amounts after discount)
  const upvcVal = Number(cat.upvc_pprc?.net_purchase_amount ?? cat.upvc_pprc?.gross_sales ?? 0);
  const tankVal = Number(cat.water_tanks?.net_purchase_amount ?? cat.water_tanks?.gross_sales ?? 0);
  const otherVal = Number(cat.other_items?.net_purchase_amount ?? cat.other_items?.gross_sales ?? 0);
  const totalMix = upvcVal + tankVal + otherVal;
  const mixSegments = [
    {
      label: 'uPVC & PPRC (Eligible)',
      shortLabel: 'uPVC & PPRC',
      value: upvcVal,
      color: '#10b981',
      gradId: 'url(#donutGradUpvc)',
      IconComp: PipeElbowIcon,
      badgeBg: 'from-emerald-500 to-teal-600',
    },
    {
      label: 'Water Tanks (Non-Eligible)',
      shortLabel: 'Water Tanks',
      value: tankVal,
      color: '#0ea5e9',
      gradId: 'url(#donutGradTank)',
      IconComp: WaterTankIcon,
      badgeBg: 'from-sky-500 to-cyan-600',
    },
    {
      label: 'Other Items (Non-Eligible)',
      shortLabel: 'Other Items',
      value: otherVal,
      color: '#8b5cf6',
      gradId: 'url(#donutGradOther)',
      IconComp: FlushTankIcon,
      badgeBg: 'from-violet-500 to-purple-600',
    },
  ];
  const activeSegmentsCount = mixSegments.filter((s) => s.value > 0).length;
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const segmentGap = activeSegmentsCount > 1 ? 4 : 0;
  let donutOffset = 0;

  // Settlement & Discount stats (including Opening / Previous Balance)
  const openBal = Number(k.opening_balance || 0);
  const totalObligation =
    Math.max(0, openBal) + Number(k.all_time_net_invoices || 0) + Number(k.all_time_adjustments_debit || 0);
  const totalSettled =
    Math.max(0, -openBal) + Number(k.all_time_payments || 0) + Number(k.all_time_adjustments_credit || 0);
  const settledPct = totalObligation > 0 ? Math.min(100, Math.round((totalSettled / totalObligation) * 1000) / 10) : 0;

  const fixedPct = Number(calc.fixed_discount_pct || 0);
  const incPct = Number(calc.additional_incentive_pct || 0);
  const actualPct = Number(calc.actual_discount_pct || 0);

  const invMatchedPct =
    Number(rec.invoices_total || 0) > 0 ? Math.round((Number(rec.invoices_matched || 0) / Number(rec.invoices_total)) * 100) : 0;
  const payMatchedPct =
    Number(rec.payments_total || 0) > 0 ? Math.round((Number(rec.payments_matched || 0) / Number(rec.payments_total)) * 100) : 0;
  const incMatchedPct =
    Number(rec.incentives_total || 0) > 0 ? Math.round((Number(rec.incentives_matched || 0) / Number(rec.incentives_total)) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Row 1: Trend Bar Graph + Category Share Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Purchases & Payments Timeline Graph (2 Series + Date-Wise Breakdown) */}
        <div className="lg:col-span-2 bg-white border border-blue-200/80 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#0b1f3a] to-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
                <BarChart3 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-[#0b1f3a]">Purchases &amp; Payments Timeline</h3>
                <p className="text-[11px] text-slate-500">When &amp; how much purchasing happened vs when &amp; how much payments were made</p>
              </div>
            </div>
            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setGranularity('daily')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition ${
                  granularity === 'daily' ? 'bg-[#0b1f3a] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                By Date
              </button>
              <button
                type="button"
                onClick={() => setGranularity('monthly')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition ${
                  granularity === 'monthly' ? 'bg-[#0b1f3a] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setGranularity('yearly')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition ${
                  granularity === 'yearly' ? 'bg-[#0b1f3a] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Yearly
              </button>
            </div>
          </div>

          {series.length === 0 ? (
            <div className="h-56 flex flex-col items-center justify-center text-xs text-slate-400 bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
              <TrendingUp className="w-6 h-6 text-slate-300 mb-1.5" />
              No purchases or payments recorded in this date range yet.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-5 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                  <span className="w-3 h-3 rounded-sm bg-gradient-to-t from-blue-600 to-sky-400 inline-block" /> Purchasing (After Discount)
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                  <span className="w-3 h-3 rounded-sm bg-gradient-to-t from-emerald-600 to-teal-400 inline-block" /> Payments Made
                </span>
              </div>

              <div className="relative h-48 flex items-end gap-3 sm:gap-5 px-2 pt-6 pb-2 border-b border-slate-200 bg-gradient-to-t from-slate-50/60 to-transparent rounded-t-xl overflow-x-auto">
                {series.map((pt, idx) => {
                  const purH = pt.net_purchases > 0 ? Math.max(8, Math.round((pt.net_purchases / maxSeriesVal) * 100)) : 0;
                  const payH = pt.payments > 0 ? Math.max(8, Math.round((pt.payments / maxSeriesVal) * 100)) : 0;

                  return (
                    <div
                      key={pt.period}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className="flex-1 min-w-[92px] h-full flex flex-col items-center justify-end relative group"
                    >
                      {hoveredIdx === idx && (
                        <div className="absolute -top-2 z-20 bg-[#0b1f3a] text-white text-[10px] rounded-xl px-2.5 py-2 shadow-lg whitespace-nowrap pointer-events-none">
                          <div className="font-bold text-blue-200 mb-0.5">{formatPeriodLabel(pt.period)}</div>
                          <div>Purchasing (Net): {formatCurrency(pt.net_purchases, currencySymbol)}</div>
                          <div>Payments Made: {formatCurrency(pt.payments, currencySymbol)}</div>
                        </div>
                      )}

                      <div className="w-full h-36 flex items-end justify-center gap-2 px-1">
                        <div className="flex flex-col items-center justify-end h-full flex-1 max-w-[30px]">
                          {pt.net_purchases > 0 && (
                            <span className="text-[10px] font-bold text-blue-700 mb-0.5">{compactAmount(pt.net_purchases)}</span>
                          )}
                          <div
                            style={{ height: `${purH}%` }}
                            className="w-full rounded-t-md bg-gradient-to-t from-blue-600 to-sky-400 transition-all duration-300 shadow-xs"
                          />
                        </div>
                        <div className="flex flex-col items-center justify-end h-full flex-1 max-w-[30px]">
                          {pt.payments > 0 && (
                            <span className="text-[10px] font-bold text-emerald-700 mb-0.5">{compactAmount(pt.payments)}</span>
                          )}
                          <div
                            style={{ height: `${payH}%` }}
                            className="w-full rounded-t-md bg-gradient-to-t from-emerald-600 to-teal-400 transition-all duration-300 shadow-xs"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex gap-3 sm:gap-5 px-2 overflow-x-auto">
                {series.map((pt) => (
                  <div key={pt.period} className="flex-1 min-w-[92px] text-center">
                    <div className="text-xs font-bold text-slate-800">{formatPeriodLabel(pt.period)}</div>
                    <div className="text-[10px] text-slate-500">
                      {pt.invoice_count} Inv • {pt.payment_count} Pay
                    </div>
                  </div>
                ))}
              </div>

              {/* Dated Breakdown: When & How Much Purchases + Payments */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div className="bg-blue-50/50 border border-blue-200/80 rounded-xl p-3">
                  <div className="flex items-center justify-between text-xs font-bold text-blue-950 mb-2">
                    <span>Purchases ({filteredInvoices.length})</span>
                    <span className="text-blue-700">{formatCurrency(k.total_net_invoices || 0, currencySymbol)}</span>
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1.5 pr-1 text-[11px]">
                    {filteredInvoices.map((inv) => (
                      <div key={inv.id} className="flex items-center justify-between bg-white/90 border border-blue-100 rounded-lg px-2.5 py-1.5">
                        <div>
                          <span className="font-bold text-slate-800">{formatPeriodLabel(String(inv.invoice_date || '').slice(0, 10))}</span>
                          <span className="text-slate-400 ml-1.5 font-mono">#{inv.invoice_number}</span>
                        </div>
                        <span className="font-bold text-blue-700">{formatCurrency(inv.net_amount || 0, currencySymbol)}</span>
                      </div>
                    ))}
                    {filteredInvoices.length === 0 && (
                      <div className="text-slate-400 text-center py-2">No purchase invoices yet.</div>
                    )}
                  </div>
                </div>

                <div className="bg-emerald-50/50 border border-emerald-200/80 rounded-xl p-3">
                  <div className="flex items-center justify-between text-xs font-bold text-emerald-950 mb-2">
                    <span>Payments Made ({filteredPayments.length})</span>
                    <span className="text-emerald-700">{formatCurrency(k.total_payments_made || 0, currencySymbol)}</span>
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1.5 pr-1 text-[11px]">
                    {filteredPayments.map((pay) => (
                      <div key={pay.id} className="flex items-center justify-between bg-white/90 border border-emerald-100 rounded-lg px-2.5 py-1.5">
                        <div>
                          <span className="font-bold text-slate-800">{formatPeriodLabel(String(pay.payment_date || '').slice(0, 10))}</span>
                          <span className="text-slate-400 ml-1.5">{pay.payment_method}</span>
                        </div>
                        <span className="font-bold text-emerald-700">{formatCurrency(pay.amount || 0, currencySymbol)}</span>
                      </div>
                    ))}
                    {filteredPayments.length === 0 && (
                      <div className="text-slate-400 text-center py-2">No payments recorded yet.</div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Category Sales Mix Donut Chart */}
        <div className="bg-white border border-emerald-200/80 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3 mb-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <PieChart className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-[#0b1f3a]">Category Mix &amp; Share</h3>
              <p className="text-[11px] text-slate-500">Net After-Discount Share Across Categories</p>
            </div>
          </div>

          <div className="flex flex-col items-center my-2">
            <div className="relative w-44 h-44 flex items-center justify-center">
              <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xs">
                <defs>
                  <linearGradient id="donutGradUpvc" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#34d399" />
                    <stop offset="100%" stopColor="#059669" />
                  </linearGradient>
                  <linearGradient id="donutGradTank" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#38bdf8" />
                    <stop offset="100%" stopColor="#0284c7" />
                  </linearGradient>
                  <linearGradient id="donutGradOther" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#a78bfa" />
                    <stop offset="100%" stopColor="#7c3aed" />
                  </linearGradient>
                </defs>

                {/* Soft outer halo track */}
                <circle cx="90" cy="90" r={radius} fill="none" stroke="#f1f5f9" strokeWidth="22" />
                {totalMix === 0 && (
                  <circle
                    cx="90"
                    cy="90"
                    r={radius}
                    fill="none"
                    stroke="#cbd5e1"
                    strokeWidth="18"
                    strokeDasharray="8 7"
                    strokeLinecap="round"
                  />
                )}

                <g transform="rotate(-90 90 90)">
                  {totalMix > 0 &&
                    mixSegments.map((seg, idx) => {
                      if (seg.value <= 0) return null;
                      const rawLen = (seg.value / totalMix) * circumference;
                      const drawLen = Math.max(2, rawLen - segmentGap);
                      const isActive = hoveredSeg === idx;
                      const el = (
                        <circle
                          key={seg.label}
                          cx="90"
                          cy="90"
                          r={radius}
                          fill="none"
                          stroke={seg.gradId}
                          strokeWidth={isActive ? 24 : 20}
                          strokeLinecap={activeSegmentsCount > 1 ? 'round' : 'butt'}
                          strokeDasharray={`${drawLen} ${circumference - drawLen}`}
                          strokeDashoffset={-(donutOffset + segmentGap / 2)}
                          className="transition-all duration-200 cursor-pointer"
                          onMouseEnter={() => setHoveredSeg(idx)}
                          onMouseLeave={() => setHoveredSeg(null)}
                        />
                      );
                      donutOffset += rawLen;
                      return el;
                    })}
                </g>

                {/* Clean center medallion */}
                <circle cx="90" cy="90" r="47" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-5 pointer-events-none">
                {hoveredSeg !== null && mixSegments[hoveredSeg] && totalMix > 0 ? (
                  <>
                    <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 truncate max-w-[92px]">
                      {mixSegments[hoveredSeg].shortLabel}
                    </span>
                    <span className="text-lg font-extrabold text-[#0b1f3a] leading-tight">
                      {Math.round((mixSegments[hoveredSeg].value / totalMix) * 1000) / 10}%
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500">
                      {formatCurrency(mixSegments[hoveredSeg].value, currencySymbol)}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400">Net Sales</span>
                    <span className="text-lg font-extrabold text-[#0b1f3a] leading-tight mt-0.5">
                      {totalMix > 0 ? compactAmount(totalMix) : 'Rs. 0'}
                    </span>
                    <span className="text-[10px] font-medium text-slate-400">
                      {totalMix > 0 ? 'Hover slice' : 'No invoices'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-2.5 mt-2">
            {mixSegments.map((seg, idx) => {
              const pct = totalMix > 0 ? Math.round((seg.value / totalMix) * 1000) / 10 : 0;
              const isHighlighted = hoveredSeg === idx;
              return (
                <div
                  key={seg.label}
                  onMouseEnter={() => setHoveredSeg(idx)}
                  onMouseLeave={() => setHoveredSeg(null)}
                  className={`space-y-1 p-1.5 rounded-xl transition cursor-pointer ${isHighlighted ? 'bg-slate-50' : ''}`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-2 font-semibold text-slate-700">
                      <span
                        className={`w-5 h-5 rounded-md bg-gradient-to-br ${seg.badgeBg} text-white flex items-center justify-center shrink-0`}
                      >
                        <seg.IconComp className="w-3 h-3" />
                      </span>
                      {seg.label}
                    </span>
                    <span className="font-bold text-slate-900">
                      {pct}% <span className="text-slate-400 font-normal">({compactAmount(seg.value)})</span>
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${pct}%`, backgroundColor: seg.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 2: Visual Stats & Progress Bars */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Discount Composition + Delivery Stats */}
        <div className="bg-white border border-violet-200/80 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 text-white flex items-center justify-center shadow-xs">
                <Award className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-[#0b1f3a]">Discount Composition &amp; Delivery Stats</h3>
                <p className="text-[11px] text-slate-500">Fixed Company Rate + Incentive Gain &amp; Dispatch Split</p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-xl bg-violet-50 border border-violet-200 text-violet-800 text-xs font-extrabold">
              {actualPct}% Total
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-slate-700">Effective Discount Breakdown (uPVC &amp; PPRC)</span>
              <span className="text-emerald-700">
                {fixedPct}% Fixed + {incPct}% Incentive
              </span>
            </div>
            <div className="h-4 w-full bg-slate-100 rounded-full overflow-hidden flex border border-slate-200/80">
              <div
                style={{ width: `${Math.min(100, fixedPct)}%` }}
                className="h-full bg-gradient-to-r from-blue-600 to-indigo-500"
                title={`Fixed Discount: ${fixedPct}%`}
              />
              <div
                style={{ width: `${Math.min(Math.max(0, 100 - fixedPct), incPct)}%` }}
                className="h-full bg-gradient-to-r from-emerald-500 to-teal-400"
                title={`Additional Incentive: ${incPct}%`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
            <div className="rounded-xl p-3 bg-gradient-to-br from-sky-50 to-white border border-sky-200 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-sky-500 text-white flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4" />
              </div>
              <div className="text-xs min-w-0">
                <div className="font-bold text-sky-950 truncate">Company Delivered</div>
                <div className="text-sky-700 font-semibold text-[11px]">
                  {deliveryBreakdown.company_delivered_count || 0} Inv •{' '}
                  {formatCurrency(deliveryBreakdown.company_delivered_amount || 0, currencySymbol)}
                </div>
              </div>
            </div>
            <div className="rounded-xl p-3 bg-gradient-to-br from-violet-50 to-white border border-violet-200 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0">
                <MapPin className="w-4 h-4" />
              </div>
              <div className="text-xs min-w-0">
                <div className="font-bold text-violet-950 truncate">Direct Site Delivery</div>
                <div className="text-violet-700 font-semibold text-[11px]">
                  {deliveryBreakdown.site_delivery_count || 0} Inv •{' '}
                  {formatCurrency(deliveryBreakdown.site_delivery_amount || 0, currencySymbol)}
                </div>
              </div>
            </div>
            <div className="rounded-xl p-3 bg-gradient-to-br from-amber-50 to-white border border-amber-200 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                <PackageCheck className="w-4 h-4" />
              </div>
              <div className="text-xs min-w-0">
                <div className="font-bold text-amber-950 truncate">Self Pickup</div>
                <div className="text-amber-800 font-semibold text-[11px]">
                  {deliveryBreakdown.self_pickup_count || 0} Inv •{' '}
                  {formatCurrency(deliveryBreakdown.self_pickup_amount || 0, currencySymbol)}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Settlement Ratio & Ledger Verification Stats */}
        <div className="bg-white border border-teal-200/80 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow-xs">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-[#0b1f3a]">Settlement &amp; Verification Health</h3>
                <p className="text-[11px] text-slate-500">Payable Settlement Progress &amp; Official Ledger Match Rate</p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-xl text-xs font-extrabold border ${
                rec.overall_status === 'Matched'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : rec.overall_status === 'Disputed'
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {rec.overall_status || 'Pending'}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-slate-700">Payable Settlement Progress (All-Time)</span>
              <span className="text-emerald-700">{settledPct}% Settled</span>
            </div>
            <div className="h-3.5 w-full bg-amber-100 rounded-full overflow-hidden border border-amber-200/70">
              <div
                style={{ width: `${settledPct}%` }}
                className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full transition-all duration-300"
              />
            </div>
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Settled: {formatCurrency(totalSettled, currencySymbol)}</span>
              <span>Remaining: {formatCurrency(k.remaining_outstanding_balance || 0, currencySymbol)}</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-xs pt-1">
            <div className="rounded-xl p-2.5 bg-blue-50/70 border border-blue-200/80 text-center">
              <div className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-900">
                <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" /> Invoices
              </div>
              <div className="text-base font-extrabold text-[#0b1f3a] mt-0.5">{invMatchedPct}%</div>
              <div className="text-[10px] text-blue-700">
                {rec.invoices_matched || 0}/{rec.invoices_total || 0} Matched
              </div>
            </div>
            <div className="rounded-xl p-2.5 bg-emerald-50/70 border border-emerald-200/80 text-center">
              <div className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-900">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Payments
              </div>
              <div className="text-base font-extrabold text-emerald-950 mt-0.5">{payMatchedPct}%</div>
              <div className="text-[10px] text-emerald-700">
                {rec.payments_matched || 0}/{rec.payments_total || 0} Deducted
              </div>
            </div>
            <div className="rounded-xl p-2.5 bg-violet-50/70 border border-violet-200/80 text-center">
              <div className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-900">
                <CheckCircle2 className="w-3.5 h-3.5 text-violet-600" /> Incentives
              </div>
              <div className="text-base font-extrabold text-violet-950 mt-0.5">{incMatchedPct}%</div>
              <div className="text-[10px] text-violet-700">
                {rec.incentives_matched || 0}/{rec.incentives_total || 0} Verified
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
