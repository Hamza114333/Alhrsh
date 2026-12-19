import React, { useEffect, useMemo, useState } from 'react';
import {
  Building,
  Package,
  Users,
  FileText,
  Receipt,
  GitCompareArrows,
  PlusCircle,
  FileSpreadsheet,
  ArrowRight,
  Clock,
  Camera,
  Award,
} from 'lucide-react';
import { apiFetch, formatCurrency } from '../api';
import { hasAnyPermission, hasPermission } from '../permissions';
import { User } from '../types';

interface Props {
  user: User;
  currencySymbol: string;
  onNavigate: (page: string) => void;
  onOpenScanner?: () => void;
}

export default function DashboardPage({ user, currencySymbol, onNavigate, onOpenScanner }: Props) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch('/api/billing/dashboard', { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setData(res);
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setData(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const kpis = useMemo(() => data?.kpis || {}, [data]);
  const cards = useMemo(
    () => [
      { label: 'Total Brands', value: kpis.totalBrands ?? 0, icon: Building, color: 'text-blue-700 bg-blue-50 border-blue-200', page: 'brands' },
      { label: 'Universal & Brand Products', value: `${kpis.totalUniversalProducts ?? 0} / ${kpis.totalBrandProducts ?? 0}`, icon: Package, color: 'text-indigo-700 bg-indigo-50 border-indigo-200', page: 'universal-catalog' },
      { label: 'Total Customers', value: kpis.totalCustomers ?? 0, icon: Users, color: 'text-emerald-700 bg-emerald-50 border-emerald-200', page: 'customers' },
      { label: 'Total Quotations', value: kpis.totalQuotations ?? 0, icon: FileText, color: 'text-amber-700 bg-amber-50 border-amber-200', page: 'quotations' },
      { label: 'Total Invoices', value: kpis.totalInvoices ?? 0, icon: Receipt, color: 'text-slate-700 bg-slate-100 border-slate-300', page: 'billing' },
    ],
    [kpis]
  );

  if (loading) {
    return <div className="p-6 text-slate-500 text-sm">Loading ALHRSH dashboard...</div>;
  }

  return (
    <div className="space-y-6">
      {/* Header & Quick Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Executive Dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Sanitary &amp; Electrical Billing, Multi-Brand Comparison &amp; Historical Rate Intelligence
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {hasPermission(user, 'create_invoices') && (
            <button
              onClick={() => onNavigate('billing')}
              className="inline-flex items-center gap-2 bg-navy-800 hover:bg-navy-900 text-white px-4 py-2.5 rounded-lg text-sm font-medium shadow-sm transition cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              Quick Billing
            </button>
          )}
          {hasPermission(user, 'manage_quotations') && (
            <button
              onClick={() => onNavigate('quotations')}
              className="inline-flex items-center gap-2 bg-white hover:bg-slate-50 text-navy-900 border border-slate-300 px-4 py-2.5 rounded-lg text-sm font-medium shadow-sm transition cursor-pointer"
            >
              <FileText className="w-4 h-4 text-blue-700" />
              Quick Quotation
            </button>
          )}
          {hasPermission(user, 'compare_rates') && (
            <button
              onClick={() => onNavigate('brand-comparison')}
              className="inline-flex items-center gap-2 bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200 px-4 py-2.5 rounded-lg text-sm font-medium transition cursor-pointer"
            >
              <GitCompareArrows className="w-4 h-4 text-blue-700" />
              Brand Price Comparison
            </button>
          )}
          {hasPermission(user, 'manage_loyalty') && (
            <button
              onClick={() => onNavigate('loyalty')}
              className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-lg text-sm font-medium shadow-sm transition cursor-pointer"
            >
              <Award className="w-4 h-4" />
              Plumber Loyalty
            </button>
          )}
          {onOpenScanner && hasAnyPermission(user, ['create_invoices', 'manage_quotations']) && (
            <button
              onClick={onOpenScanner}
              className="inline-flex items-center gap-2 bg-indigo-700 hover:bg-indigo-800 text-white px-4 py-2.5 rounded-lg text-sm font-medium shadow-sm transition cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              Scan Paper List (Photo)
            </button>
          )}
        </div>
      </div>

      {/* Dashboard HD Banner above KPI Cards */}
      <div className="rounded-xl overflow-hidden border border-slate-200 shadow-sm bg-[#0b1f3a]">
        <img
          src="/banner.png"
          alt="ALHRSH Billing System"
          className="w-full h-auto block object-cover"
        />
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <button
              key={c.label}
              onClick={() => onNavigate(c.page)}
              className="text-left bg-white p-5 rounded-xl border border-slate-200 shadow-xs hover:border-blue-300 hover:shadow-sm transition cursor-pointer"
            >
              <div className="flex items-center justify-between mb-3">
                <span className={`w-10 h-10 rounded-lg border flex items-center justify-center ${c.color}`}>
                  <Icon className="w-5 h-5" />
                </span>
                <ArrowRight className="w-4 h-4 text-slate-300" />
              </div>
              <div className="text-2xl font-bold text-slate-900">{c.value}</div>
              <div className="text-xs font-medium text-slate-500 mt-1">{c.label}</div>
            </button>
          );
        })}
      </div>

      {/* Main Content Two Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Transactions */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-semibold text-slate-900">Recent Transactions</h2>
            <button onClick={() => onNavigate('billing')} className="text-xs text-blue-700 hover:underline font-medium cursor-pointer">
              All Invoices
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-2.5 text-left">Invoice #</th>
                  <th className="px-4 py-2.5 text-left">Customer</th>
                  <th className="px-4 py-2.5 text-left">Brand</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.recentTransactions || []).map((tx: any) => (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-navy-800">{tx.ref_no}</td>
                    <td className="px-4 py-2.5 text-slate-700">{tx.customer_name}</td>
                    <td className="px-4 py-2.5 text-slate-500">{tx.brand_name}</td>
                    <td className="px-4 py-2.5 text-right font-medium">{formatCurrency(tx.amount, currencySymbol)}</td>
                    <td className="px-4 py-2.5 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                          tx.status === 'Paid'
                            ? 'bg-emerald-50 text-emerald-700'
                            : tx.status === 'Partial'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {tx.status}
                      </span>
                    </td>
                  </tr>
                ))}
                {(!data?.recentTransactions || data.recentTransactions.length === 0) && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                      No transactions yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Latest Imported Price Lists */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-semibold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-blue-700" />
              Latest Imported Price Lists
            </h2>
            <button onClick={() => onNavigate('pricelists')} className="text-xs text-blue-700 hover:underline font-medium cursor-pointer">
              Import / Manage
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.latestPriceLists || []).map((pl: any) => (
              <div key={pl.id} className="px-5 py-3 flex items-center justify-between hover:bg-slate-50">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-slate-900 text-sm">{pl.name}</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-medium">{pl.brand_name}</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-3">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Effective: {pl.effective_date}
                    </span>
                    <span>{pl.item_count} products</span>
                    <span>Default Disc: {pl.default_discount_pct_snapshot}%</span>
                  </div>
                </div>
                <button
                  onClick={() => onNavigate('historical-comparison')}
                  className="text-xs text-blue-700 hover:bg-blue-50 px-2.5 py-1 rounded border border-blue-200 cursor-pointer"
                >
                  Compare Rates
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
