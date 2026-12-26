import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  Building2,
  Calculator,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Edit2,
  FileSpreadsheet,
  FileText,
  History,
  Layers,
  MapPin,
  Percent,
  Plus,
  Receipt,
  RefreshCw,
  Scale,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react';
import { apiFetch, downloadWithAuth, formatCurrency } from '../api';
import { exportReportPdf } from '../pdfExport';
import {
  SupplierAccountModal,
  SupplierAdjustmentModal,
  SupplierIncentiveModal,
  SupplierInvoiceModal,
  SupplierOpeningBalanceModal,
  SupplierPaymentModal,
} from '../components/SupplierModals';
import { SupplierDashboardCharts } from '../components/SupplierCharts';
import { FlushTankIcon, PipeElbowIcon, WaterTankIcon } from '../components/SupplierIcons';
import {
  CompanySettings,
  SupplierAccount,
  SupplierAdjustment,
  SupplierIncentive,
  SupplierInvoice,
  SupplierPayment,
  SupplierReconciliationStatus,
} from '../types';

interface Props {
  company: CompanySettings;
}

type TabId = 'dashboard' | 'invoices' | 'payments' | 'incentives' | 'ledger' | 'reconciliation' | 'reports';

const DATE_PRESETS = [
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'this_quarter', label: 'This Quarter' },
  { id: 'this_year', label: 'This Year' },
  { id: 'custom', label: 'Custom Range' },
  { id: 'all_time', label: 'All Time' },
];

const SUPPLIER_REPORTS = [
  { id: 'monthly-purchase', title: '1. Monthly Purchase Report' },
  { id: 'annual-purchase', title: '2. Annual Purchase Report' },
  { id: 'category-sales', title: '3. Category-wise Sales Report' },
  { id: 'upvc-incentive-eligibility', title: '4. uPVC/PPRC Incentive Eligibility Report' },
  { id: 'fixed-discount', title: '5. Fixed Discount Report' },
  { id: 'incentive-received', title: '6. Incentive Received Report' },
  { id: 'incentive-pending', title: '7. Pending Incentive Report' },
  { id: 'payment-history', title: '8. Payment History' },
  { id: 'outstanding-balance', title: '9. Outstanding Balance Report' },
  { id: 'ledger-reconciliation', title: '10. Ledger Reconciliation Report' },
  { id: 'delivery-method', title: '11. Delivery Method Report' },
];

export default function SupplierAccountPage({ company }: Props) {
  const sym = company.currency_symbol || 'Rs.';

  const [suppliers, setSuppliers] = useState<SupplierAccount[]>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState<number | null>(null);
  const [tab, setTab] = useState<TabId>('dashboard');

  const [preset, setPreset] = useState<string>('all_time');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const [dash, setDash] = useState<any>(null);
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [incentives, setIncentives] = useState<SupplierIncentive[]>([]);
  const [adjustments, setAdjustments] = useState<SupplierAdjustment[]>([]);

  // Invoice filters
  const [invSearch, setInvSearch] = useState('');
  const [invDeliveryFilter, setInvDeliveryFilter] = useState('All');
  const [invVerifFilter, setInvVerifFilter] = useState('All');

  // Payment filters
  const [payMethodFilter, setPayMethodFilter] = useState('All');
  const [payVerifFilter, setPayVerifFilter] = useState('All');

  // Reports
  const [reportType, setReportType] = useState('monthly-purchase');
  const [reportData, setReportData] = useState<{ title: string; rows: any[] } | null>(null);

  // Modals
  const [supplierModal, setSupplierModal] = useState<{ open: boolean; edit?: SupplierAccount | null }>({ open: false });
  const [invoiceModal, setInvoiceModal] = useState<{ open: boolean; edit?: SupplierInvoice | null; mode?: 'upvc_pprc' | 'water_tanks' | 'other_items' }>({ open: false });
  const [paymentModal, setPaymentModal] = useState<{ open: boolean; edit?: SupplierPayment | null }>({ open: false });
  const [incentiveModal, setIncentiveModal] = useState<{ open: boolean; edit?: SupplierIncentive | null }>({ open: false });
  const [adjustmentModalOpen, setAdjustmentModalOpen] = useState(false);
  const [openingBalanceModalOpen, setOpeningBalanceModalOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [suppliersLoading, setSuppliersLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const activeSupplier = useMemo(
    () => suppliers.find((s) => s.id === selectedSupplierId) || null,
    [suppliers, selectedSupplierId]
  );

  const loadSuppliers = useCallback(async (preferredId?: number, signal?: AbortSignal) => {
    setSuppliersLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ suppliers: SupplierAccount[] }>('/api/suppliers', { signal });
      if (signal?.aborted) return;
      const list = Array.isArray(res?.suppliers) ? res.suppliers : [];
      setSuppliers(list);
      if (preferredId && list.some((s) => s.id === preferredId)) {
        setSelectedSupplierId(preferredId);
      } else if (list.length > 0) {
        setSelectedSupplierId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0].id));
      }
    } catch (e: any) {
      if (e?.name !== 'AbortError') setError(e?.message || 'Failed to load supplier accounts');
    } finally {
      if (!signal?.aborted) setSuppliersLoading(false);
    }
  }, []);

  const filterQs = useMemo(() => {
    const qs = new URLSearchParams({ preset });
    if (preset === 'custom') {
      if (customFrom) qs.set('date_from', customFrom);
      if (customTo) qs.set('date_to', customTo);
    }
    return qs.toString();
  }, [preset, customFrom, customTo]);

  function buildFilterQs() {
    return filterQs;
  }

  const refreshSupplierData = useCallback(
    async (sId = selectedSupplierId, signal?: AbortSignal) => {
      if (!sId) return;
      setLoading(true);
      setError('');
      try {
        const invQs = new URLSearchParams();
        if (invSearch.trim()) invQs.set('q', invSearch.trim());
        if (invDeliveryFilter !== 'All') invQs.set('delivery_method', invDeliveryFilter);
        if (invVerifFilter !== 'All') invQs.set('verification', invVerifFilter);

        const payQs = new URLSearchParams();
        if (payMethodFilter !== 'All') payQs.set('method', payMethodFilter);
        if (payVerifFilter !== 'All') payQs.set('verification', payVerifFilter);

        const [dRes, iRes, pRes, incRes] = await Promise.all([
          apiFetch<any>(`/api/suppliers/${sId}/dashboard?${filterQs}`, { signal }),
          apiFetch<{ invoices: SupplierInvoice[] }>(`/api/suppliers/${sId}/invoices?${invQs.toString()}`, { signal }),
          apiFetch<{ payments: SupplierPayment[] }>(`/api/suppliers/${sId}/payments?${payQs.toString()}`, { signal }),
          apiFetch<{ incentives: SupplierIncentive[]; adjustments: SupplierAdjustment[] }>(`/api/suppliers/${sId}/incentives`, { signal }),
        ]);
        if (signal?.aborted) return;
        setDash(dRes);
        setInvoices(iRes.invoices);
        setPayments(pRes.payments);
        setIncentives(incRes.incentives);
        setAdjustments(incRes.adjustments);
      } catch (e: any) {
        if (e?.name !== 'AbortError') setError(e.message || 'Failed to load supplier account data');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [selectedSupplierId, filterQs, invSearch, invDeliveryFilter, invVerifFilter, payMethodFilter, payVerifFilter]
  );

  const loadReport = useCallback(
    async (sId = selectedSupplierId, rType = reportType, signal?: AbortSignal) => {
      if (!sId) return;
      try {
        const res = await apiFetch<{ title: string; rows: any[] }>(`/api/suppliers/${sId}/reports/${rType}?${filterQs}`, { signal });
        if (!signal?.aborted) setReportData(res);
      } catch (e: any) {
        if (e?.name !== 'AbortError') setError(e.message || 'Failed to load report');
      }
    },
    [selectedSupplierId, reportType, filterQs]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadSuppliers(undefined, controller.signal);
    return () => controller.abort();
  }, [loadSuppliers]);

  useEffect(() => {
    if (!selectedSupplierId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      refreshSupplierData(selectedSupplierId, controller.signal);
    }, invSearch.trim() ? 220 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [selectedSupplierId, refreshSupplierData, invSearch]);

  useEffect(() => {
    if (!selectedSupplierId || tab !== 'reports') return;
    const controller = new AbortController();
    loadReport(selectedSupplierId, reportType, controller.signal);
    return () => controller.abort();
  }, [selectedSupplierId, tab, reportType, loadReport]);

  async function handleDeleteInvoice(inv: SupplierInvoice) {
    if (!activeSupplier || !confirm(`Delete Invoice #${inv.invoice_number}?`)) return;
    setError('');
    try {
      await apiFetch(`/api/suppliers/${activeSupplier.id}/invoices/${inv.id}`, { method: 'DELETE' });
      setMsg(`Deleted Invoice #${inv.invoice_number}.`);
      await refreshSupplierData();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete invoice.');
    }
  }

  async function handleDeletePayment(p: SupplierPayment) {
    if (!activeSupplier || !confirm(`Delete ${p.payment_method} payment of ${formatCurrency(p.amount, sym)}?`)) return;
    setError('');
    try {
      await apiFetch(`/api/suppliers/${activeSupplier.id}/payments/${p.id}`, { method: 'DELETE' });
      setMsg('Payment deleted and audited.');
      await refreshSupplierData();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete payment.');
    }
  }

  async function handleDeleteIncentive(inc: SupplierIncentive) {
    if (!activeSupplier || !confirm(`Delete incentive record of ${formatCurrency(inc.amount, sym)}?`)) return;
    setError('');
    try {
      await apiFetch(`/api/suppliers/${activeSupplier.id}/incentives/${inc.id}`, { method: 'DELETE' });
      setMsg('Incentive deleted.');
      await refreshSupplierData();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete incentive.');
    }
  }

  async function handleReconcileToggle(
    itemType: 'invoice' | 'payment' | 'incentive',
    itemId: number,
    payload: { verified?: boolean; reconciliation_status?: SupplierReconciliationStatus; reconciliation_notes?: string }
  ) {
    if (!activeSupplier) return;
    setError('');
    try {
      await apiFetch(`/api/suppliers/${activeSupplier.id}/reconciliation/item`, {
        method: 'POST',
        body: JSON.stringify({ item_type: itemType, item_id: itemId, ...payload }),
      });
      setMsg('Ledger reconciliation updated.');
      await refreshSupplierData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update ledger reconciliation.');
    }
  }

  const k = useMemo(() => dash?.kpis || {}, [dash]);
  const calc = useMemo(() => dash?.actualDiscountCalculator || {}, [dash]);
  const cat = useMemo(() => dash?.categoryReports || {}, [dash]);
  const rec = useMemo(() => dash?.reconciliation || {}, [dash]);
  const ledger = useMemo(() => dash?.ledger || { opening_balance: 0, closing_balance: 0, rows: [] }, [dash]);

  const statusBadgeClass = (status: string) => {
    if (status === 'Matched' || status === 'Verified' || status === 'Received' || status === 'Clear') {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    if (status === 'Adjusted in Account') return 'bg-blue-50 text-blue-700 border-blue-200';
    if (status === 'Disputed' || status === 'Not Matched' || status === 'Issue Reported') {
      return 'bg-red-50 text-red-700 border-red-200';
    }
    return 'bg-amber-50 text-amber-800 border-amber-200';
  };

  return (
    <div className="space-y-5">
      {/* Header + Multi-Company Selector */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Building2 className="w-5 h-5 text-navy-900" />
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                {activeSupplier ? `${activeSupplier.name} Account Management` : 'Supplier Account Management'}
              </h2>
              {rec.overall_status && (
                <span className={`text-xs px-2.5 py-0.5 rounded-full border font-semibold ${statusBadgeClass(rec.overall_status)}`}>
                  Ledger: {rec.overall_status}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Purchases, category breakdown, uPVC/PPRC incentives, actual discount calculator, payments, ledger &amp; reconciliation.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedSupplierId || ''}
              onChange={(e) => setSelectedSupplierId(Number(e.target.value))}
              className="px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold bg-white text-slate-800"
            >
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setSupplierModal({ open: true })}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Company
            </button>
            {activeSupplier && (
              <button
                type="button"
                onClick={() => setSupplierModal({ open: true, edit: activeSupplier })}
                className="p-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-600 cursor-pointer"
                title="Supplier Account Settings"
              >
                <Settings2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Date Filter Bar + Quick Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {DATE_PRESETS.map((dp) => (
              <button
                key={dp.id}
                type="button"
                onClick={() => setPreset(dp.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  preset === dp.id ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {dp.label}
              </button>
            ))}
            {preset === 'custom' && (
              <div className="flex items-center gap-1.5 ml-1">
                <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="px-2 py-1 border border-slate-300 rounded text-xs" />
                <span className="text-xs text-slate-400">to</span>
                <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="px-2 py-1 border border-slate-300 rounded text-xs" />
              </div>
            )}
          </div>

          {activeSupplier && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setInvoiceModal({ open: true, mode: 'upvc_pprc' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold cursor-pointer"
                title="Add uPVC & PPRC items invoice"
              >
                <PipeElbowIcon className="w-3.5 h-3.5" /> + uPVC / PPRC Invoice
              </button>
              <button
                type="button"
                onClick={() => setInvoiceModal({ open: true, mode: 'water_tanks' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer"
                title="Add separate Water Tanks invoice"
              >
                <WaterTankIcon className="w-3.5 h-3.5" /> + Water Tank Invoice
              </button>
              <button
                type="button"
                onClick={() => setInvoiceModal({ open: true, mode: 'other_items' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold cursor-pointer"
                title="Add separate Other Items invoice (Flush Tanks, Manhole Covers, Garden Pipes)"
              >
                <FlushTankIcon className="w-3.5 h-3.5" /> + Other Items Invoice
              </button>
              <button
                type="button"
                onClick={() => setPaymentModal({ open: true })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                <CreditCard className="w-3.5 h-3.5" /> Add Payment
              </button>
              <button
                type="button"
                onClick={() => setIncentiveModal({ open: true })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Award className="w-3.5 h-3.5" /> Record Incentive
              </button>
              <button
                type="button"
                onClick={() => setOpeningBalanceModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                title="Set or edit previous / old balance (Purana Khata)"
              >
                <History className="w-3.5 h-3.5" /> Opening Balance
              </button>
              <button
                type="button"
                onClick={() => refreshSupplierData()}
                className="p-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-600 cursor-pointer"
                title="Refresh"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
          {[
            { id: 'dashboard', label: 'Dashboard Overview', icon: BarChart3 },
            { id: 'invoices', label: `Invoices (${invoices.length})`, icon: FileText },
            { id: 'payments', label: `Payments (${payments.length})`, icon: CreditCard },
            { id: 'incentives', label: `Incentives (${incentives.length})`, icon: Award },
            { id: 'ledger', label: 'Supplier Ledger', icon: BookOpen },
            { id: 'reconciliation', label: 'Ledger Reconciliation', icon: Scale },
            { id: 'reports', label: 'Reports (11)', icon: FileSpreadsheet },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as TabId)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer transition ${
                  tab === t.id ? 'bg-navy-900 text-white shadow-xs' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">{error}</div>}
      {msg && <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl text-sm">{msg}</div>}

      {suppliersLoading && !activeSupplier && (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          Loading Supplier Account Management...
        </div>
      )}

      {!suppliersLoading && !activeSupplier && (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
          <div className="text-sm font-semibold text-slate-800">No active supplier account loaded yet.</div>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={() => loadSuppliers()}
              className="px-4 py-2 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer"
            >
              Reload Supplier Account
            </button>
            <button
              type="button"
              onClick={() => setSupplierModal({ open: true })}
              className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              + Add Company
            </button>
          </div>
        </div>
      )}

      {/* ==================== TAB 1: DASHBOARD OVERVIEW ==================== */}
      {tab === 'dashboard' && activeSupplier && (
        <div className="space-y-6">
          {/* Sales Overview (5 Colorful Cards) */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <span className="p-1.5 rounded-lg bg-blue-100 text-blue-700">
                <BarChart3 className="w-3.5 h-3.5" />
              </span>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Sales Overview ({dash?.filter?.label || 'All Time'})
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
              <div className="relative overflow-hidden bg-gradient-to-br from-emerald-50 via-white to-teal-50 border border-emerald-200 rounded-2xl p-4 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-emerald-800 font-semibold">Total uPVC &amp; PPRC Sales</div>
                    <div className="text-xl font-extrabold text-emerald-950 mt-1.5">
                      {formatCurrency(cat.upvc_pprc?.net_purchase_amount ?? 0, sym)}
                    </div>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-sm shrink-0">
                    <PipeElbowIcon className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-[11px] text-emerald-700 mt-1.5 font-medium">
                  Gross: {formatCurrency(k.total_upvc_pprc_sales || 0, sym)}
                </div>
                <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                  <Sparkles className="w-3 h-3" /> Net After Discount • Eligible
                </div>
              </div>

              <div className="relative overflow-hidden bg-gradient-to-br from-sky-50 via-white to-cyan-50 border border-sky-200 rounded-2xl p-4 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-sky-900 font-semibold">Total Water Tanks Sales</div>
                    <div className="text-xl font-extrabold text-sky-950 mt-1.5">
                      {formatCurrency(cat.water_tanks?.net_purchase_amount ?? 0, sym)}
                    </div>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-cyan-600 text-white flex items-center justify-center shadow-sm shrink-0">
                    <WaterTankIcon className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-[11px] text-sky-700 mt-1.5 font-medium">
                  Gross: {formatCurrency(k.total_water_tanks_sales || 0, sym)}
                </div>
                <div className="text-[10px] text-sky-600 mt-0.5 font-medium">Net After Discount • Non-Eligible</div>
              </div>

              <div className="relative overflow-hidden bg-gradient-to-br from-violet-50 via-white to-purple-50 border border-violet-200 rounded-2xl p-4 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-violet-900 font-semibold">Total Other Items Sales</div>
                    <div className="text-xl font-extrabold text-violet-950 mt-1.5">
                      {formatCurrency(cat.other_items?.net_purchase_amount ?? 0, sym)}
                    </div>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 text-white flex items-center justify-center shadow-sm shrink-0">
                    <FlushTankIcon className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-[11px] text-violet-700 mt-1.5 font-medium">
                  Gross: {formatCurrency(k.total_other_items_sales || 0, sym)}
                </div>
                <div className="text-[10px] text-violet-600 mt-0.5 font-medium">Flush Tanks, Manhole, Garden Pipe</div>
              </div>

              <div className="relative overflow-hidden bg-gradient-to-br from-blue-50 via-white to-indigo-50 border border-blue-200 rounded-2xl p-4 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-blue-900 font-semibold">Total Purchase / Invoice Value</div>
                    <div className="text-xl font-extrabold text-[#0b1f3a] mt-1.5">{formatCurrency(k.total_net_invoices || 0, sym)}</div>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-sm shrink-0">
                    <Receipt className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-[11px] text-blue-700 mt-2 font-medium">
                  {k.invoice_count || 0} Invoice(s) • Gross {formatCurrency(k.total_purchase_invoice_value || 0, sym)}
                </div>
              </div>

              <div className="relative overflow-hidden bg-gradient-to-br from-[#0b1f3a] via-[#13325c] to-[#1d4ed8] text-white rounded-2xl p-4 shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-blue-100 font-semibold">Total Sales (After Discount)</div>
                    <div className="text-xl font-extrabold mt-1.5">{formatCurrency(k.total_net_invoices || 0, sym)}</div>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 text-cyan-200 flex items-center justify-center shrink-0">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-[11px] text-blue-200 mt-1.5">
                  Gross: {formatCurrency(k.total_sales_all_categories || 0, sym)}
                </div>
                <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-blue-100 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                  Verified Invoices: {k.verified_invoice_count || 0}/{k.invoice_count || 0}
                </div>
              </div>
            </div>
          </div>

          {/* Financial Overview (4 Colorful Cards) */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <span className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700">
                <Wallet className="w-3.5 h-3.5" />
              </span>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">Financial Overview</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="relative overflow-hidden bg-gradient-to-br from-teal-50 via-white to-emerald-50 border border-teal-200 rounded-2xl p-4 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-teal-900 font-semibold">Total Incentive Received</div>
                    <div className="text-xl font-extrabold text-emerald-700 mt-1.5">{formatCurrency(k.total_incentive_received || 0, sym)}</div>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow-sm shrink-0">
                    <Award className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-[11px] text-amber-700 mt-2 font-semibold">
                  Pending: {formatCurrency(k.total_incentive_pending || 0, sym)}
                </div>
              </div>

              <div className="relative overflow-hidden bg-gradient-to-br from-indigo-50 via-white to-blue-50 border border-indigo-200 rounded-2xl p-4 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-indigo-900 font-semibold">Total Payments Made</div>
                    <div className="text-xl font-extrabold text-indigo-950 mt-1.5">{formatCurrency(k.total_payments_made || 0, sym)}</div>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
                    <Wallet className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-[11px] text-indigo-700 mt-2 font-medium">
                  Verified: {formatCurrency(k.total_verified_payments || 0, sym)}
                </div>
              </div>

              <div className="relative overflow-hidden bg-gradient-to-br from-amber-50 via-orange-50/50 to-yellow-50 border border-amber-300 rounded-2xl p-4 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-amber-900 font-semibold">Remaining Outstanding Balance</div>
                    <div className="text-xl font-extrabold text-amber-950 mt-1.5">{formatCurrency(k.remaining_outstanding_balance || 0, sym)}</div>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shadow-sm shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-[11px] text-amber-800 mt-2 font-medium">All-time Payable Ledger</div>
              </div>

              <div className="relative overflow-hidden bg-gradient-to-br from-[#0b1f3a] via-[#153e75] to-[#2563eb] text-white rounded-2xl p-4 shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-cyan-100 font-semibold flex items-center gap-1">
                      Actual Discount Percentage
                    </div>
                    <div className="text-2xl font-extrabold mt-1.5">{calc.actual_discount_pct || 0}%</div>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 text-cyan-200 flex items-center justify-center shrink-0">
                    <Percent className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-[11px] text-blue-100 mt-2 font-medium">
                  Fixed {calc.fixed_discount_pct || 0}% + Incentive {calc.additional_incentive_pct || 0}%
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Stats & Visual Graphs */}
          <SupplierDashboardCharts
            dash={dash}
            invoices={invoices}
            payments={payments}
            incentives={incentives}
            currencySymbol={sym}
          />

          {/* Section 6: Actual Discount Calculator */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-blue-200/80 rounded-2xl p-5 space-y-3.5 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
                    <Calculator className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-[#0b1f3a]">Actual Discount Received Calculator</h3>
                    <p className="text-[11px] text-slate-500">Calculated strictly on Incentive-Eligible uPVC &amp; PPRC Sales</p>
                  </div>
                </div>
                <span className="text-lg font-extrabold text-white bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 py-1 rounded-xl shadow-xs">
                  {calc.actual_discount_pct || 0}%
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between items-center py-2 px-3 rounded-lg bg-slate-50 border border-slate-100">
                  <span className="text-slate-700 font-medium">Eligible uPVC / PPRC Invoice Sales:</span>
                  <span className="font-bold text-slate-900">{formatCurrency(calc.eligible_upvc_pprc_sales || 0, sym)}</span>
                </div>
                <div className="flex justify-between items-center py-2 px-3 rounded-lg bg-blue-50/70 border border-blue-100">
                  <span className="text-blue-900 font-medium">Fixed Discount on Eligible Sales ({calc.fixed_discount_pct || 0}%):</span>
                  <span className="font-bold text-blue-700">{formatCurrency(calc.fixed_discount_amount || 0, sym)}</span>
                </div>
                <div className="flex justify-between items-center py-2 px-3 rounded-lg bg-emerald-50/70 border border-emerald-100">
                  <span className="text-emerald-900 font-medium">Additional Confirmed Incentives ({calc.additional_incentive_pct || 0}%):</span>
                  <span className="font-bold text-emerald-700">{formatCurrency(calc.additional_incentives_received || 0, sym)}</span>
                </div>
                <div className="flex justify-between items-center py-2 px-3 rounded-lg bg-indigo-50/80 border border-indigo-200">
                  <span className="text-indigo-950 font-bold">Total Discount Benefit (uPVC/PPRC):</span>
                  <span className="font-extrabold text-[#0b1f3a]">{formatCurrency(calc.total_discount_benefit || 0, sym)}</span>
                </div>
                <div className="flex justify-between items-center py-2 px-3 rounded-lg bg-amber-50/80 border border-amber-200 text-amber-800">
                  <span className="font-medium">Pending Incentives (Excluded until received/adjusted):</span>
                  <span className="font-bold">{formatCurrency(calc.pending_incentives_excluded || 0, sym)}</span>
                </div>
              </div>
            </div>

            {/* Section 8: Overall Supplier Account Totals */}
            <div className="bg-white border border-indigo-200/80 rounded-2xl p-5 space-y-3.5 shadow-sm">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 text-white flex items-center justify-center shadow-xs shrink-0">
                    <Scale className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-[#0b1f3a]">Supplier Balance Summary (All-Time)</h3>
                    <p className="text-[11px] text-slate-500">Outstanding = Opening Balance + Net Invoices − Payments − Adjustments</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpeningBalanceModalOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-semibold cursor-pointer shrink-0"
                >
                  Edit Old Balance
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="bg-amber-50/60 border border-amber-200/80 p-2.5 rounded-xl flex justify-between items-center col-span-2">
                  <span className="text-amber-900 font-medium">Opening / Previous Balance (Purana Khata)</span>
                  <strong className="text-amber-950">{formatCurrency(k.opening_balance ?? activeSupplier.opening_balance ?? 0, sym)}</strong>
                </div>
                <div className="bg-slate-50 border border-slate-200/70 p-2.5 rounded-xl flex justify-between items-center">
                  <span className="text-slate-600">Gross Invoices</span>
                  <strong className="text-slate-900">{formatCurrency(k.all_time_gross_invoices || 0, sym)}</strong>
                </div>
                <div className="bg-blue-50/70 border border-blue-200/70 p-2.5 rounded-xl flex justify-between items-center">
                  <span className="text-blue-800">Fixed Discounts</span>
                  <strong className="text-blue-700">{formatCurrency(k.all_time_fixed_discounts || 0, sym)}</strong>
                </div>
                <div className="bg-indigo-50/70 border border-indigo-200/70 p-2.5 rounded-xl flex justify-between items-center">
                  <span className="text-indigo-900">Net Invoices</span>
                  <strong className="text-[#0b1f3a]">{formatCurrency(k.all_time_net_invoices || 0, sym)}</strong>
                </div>
                <div className="bg-emerald-50/70 border border-emerald-200/70 p-2.5 rounded-xl flex justify-between items-center">
                  <span className="text-emerald-800">Total Payments</span>
                  <strong className="text-emerald-700">{formatCurrency(k.all_time_payments || 0, sym)}</strong>
                </div>
                <div className="bg-teal-50/70 border border-teal-200/70 p-2.5 rounded-xl flex justify-between items-center">
                  <span className="text-teal-800">Incentives Confirmed</span>
                  <strong className="text-teal-700">{formatCurrency(k.total_incentive_received || 0, sym)}</strong>
                </div>
                <div className="bg-orange-50/70 border border-orange-200/70 p-2.5 rounded-xl flex justify-between items-center">
                  <span className="text-orange-800">Incentives Pending</span>
                  <strong className="text-orange-700">{formatCurrency(k.total_incentive_pending || 0, sym)}</strong>
                </div>
                <div className="bg-violet-50/70 border border-violet-200/70 p-2.5 rounded-xl flex justify-between items-center">
                  <span className="text-violet-900">Account Adjustments (Cr)</span>
                  <strong className="text-violet-700">{formatCurrency(k.all_time_adjustments_credit || 0, sym)}</strong>
                </div>
                <div className="bg-gradient-to-r from-amber-100 to-orange-100 border border-amber-300 p-2.5 rounded-xl flex justify-between items-center">
                  <span className="text-amber-950 font-bold">Remaining Payable</span>
                  <strong className="text-amber-950 font-extrabold">{formatCurrency(k.remaining_outstanding_balance || 0, sym)}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* Section 7: Sales Category Breakdown */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
            <div className="flex items-center gap-2.5 mb-3.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#0b1f3a] to-blue-700 text-white flex items-center justify-center shadow-xs">
                <Layers className="w-4 h-4" />
              </div>
              <h3 className="font-bold text-sm text-[#0b1f3a]">Sales Category Breakdown (Incentive Separation)</h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="border border-emerald-200 bg-gradient-to-br from-emerald-50/80 via-white to-teal-50/60 rounded-2xl p-4 space-y-2 shadow-xs">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-emerald-200/70">
                  <div className="font-bold text-emerald-950 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-xs">
                      <PipeElbowIcon className="w-3.5 h-3.5" />
                    </span>
                    Category 1: uPVC &amp; PPRC
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">Eligible</span>
                </div>
                <div className="flex justify-between"><span>Total Invoice Sales:</span><strong>{formatCurrency(cat.upvc_pprc?.gross_sales || 0, sym)}</strong></div>
                <div className="flex justify-between"><span>Fixed Discount:</span><strong className="text-blue-700">{formatCurrency(cat.upvc_pprc?.fixed_discount || 0, sym)}</strong></div>
                <div className="flex justify-between"><span>Net Purchase Amount:</span><strong>{formatCurrency(cat.upvc_pprc?.net_purchase_amount || 0, sym)}</strong></div>
                <div className="flex justify-between"><span>Incentives Received:</span><strong className="text-emerald-700">{formatCurrency(cat.upvc_pprc?.incentives_received || 0, sym)}</strong></div>
                <div className="flex justify-between pt-1.5 border-t border-emerald-200"><span>Effective Discount %:</span><strong className="text-emerald-800 text-sm">{cat.upvc_pprc?.effective_discount_pct || 0}%</strong></div>
              </div>

              <div className="border border-sky-200 bg-gradient-to-br from-sky-50/80 via-white to-cyan-50/60 rounded-2xl p-4 space-y-2 shadow-xs">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-sky-200/70">
                  <div className="font-bold text-sky-950 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-sky-500 to-cyan-600 text-white flex items-center justify-center shadow-xs">
                      <WaterTankIcon className="w-3.5 h-3.5" />
                    </span>
                    Category 2: Water Tanks
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-bold">Non-Eligible</span>
                </div>
                <div className="flex justify-between"><span>Total Water Tanks Sales:</span><strong>{formatCurrency(cat.water_tanks?.gross_sales || 0, sym)}</strong></div>
                <div className="flex justify-between"><span>Total Tanks Discount:</span><strong className="text-sky-700">{formatCurrency(cat.water_tanks?.total_discount || 0, sym)}</strong></div>
                <div className="flex justify-between pt-1.5 border-t border-sky-200"><span>Net Purchase Amount:</span><strong>{formatCurrency(cat.water_tanks?.net_purchase_amount || 0, sym)}</strong></div>
              </div>

              <div className="border border-violet-200 bg-gradient-to-br from-violet-50/80 via-white to-purple-50/60 rounded-2xl p-4 space-y-2 shadow-xs">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-violet-200/70">
                  <div className="font-bold text-violet-950 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 text-white flex items-center justify-center shadow-xs">
                      <FlushTankIcon className="w-3.5 h-3.5" />
                    </span>
                    Category 3: Other Items
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 text-[10px] font-bold">Non-Eligible</span>
                </div>
                <div className="text-[11px] text-violet-700">Flush Tanks, Manhole Covers, Garden Pipes, Other Products</div>
                <div className="flex justify-between"><span>Total Other Items Sales:</span><strong>{formatCurrency(cat.other_items?.gross_sales || 0, sym)}</strong></div>
                <div className="flex justify-between"><span>Applicable Discounts:</span><strong className="text-violet-700">{formatCurrency(cat.other_items?.total_discount || 0, sym)}</strong></div>
                <div className="flex justify-between pt-1.5 border-t border-violet-200"><span>Net Purchase Amount:</span><strong>{formatCurrency(cat.other_items?.net_purchase_amount || 0, sym)}</strong></div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: INVOICES ==================== */}
      {tab === 'invoices' && activeSupplier && (
        <div className="space-y-3">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-wrap gap-2.5 items-center">
            <input
              type="text"
              value={invSearch}
              onChange={(e) => setInvSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && refreshSupplierData()}
              placeholder="Search Invoice #, notes..."
              className="flex-1 min-w-[180px] px-3 py-1.5 border border-slate-300 rounded-lg text-xs"
            />
            <select value={invDeliveryFilter} onChange={(e) => setInvDeliveryFilter(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
              <option value="All">All Delivery Methods</option>
              <option value="Company Delivered">Company Delivered</option>
              <option value="Site Delivery">Direct Site Delivery</option>
              <option value="Self Pickup">Self Pickup</option>
            </select>
            <select value={invVerifFilter} onChange={(e) => setInvVerifFilter(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
              <option value="All">All Verification Status</option>
              <option value="verified">Ledger Matched</option>
              <option value="pending">Pending Verification</option>
            </select>
            <button type="button" onClick={() => refreshSupplierData()} className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold cursor-pointer">
              Search
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
            <table className="w-full text-xs">
              <thead className="bg-navy-900 text-white uppercase">
                <tr>
                  <th className="px-3 py-3 text-left">Invoice Date</th>
                  <th className="px-3 py-3 text-left">Invoice #</th>
                  <th className="px-3 py-3 text-right">Gross Amount</th>
                  <th className="px-3 py-3 text-right">Fixed Discount</th>
                  <th className="px-3 py-3 text-right">Net Amount</th>
                  <th className="px-3 py-3 text-right">uPVC/PPRC</th>
                  <th className="px-3 py-3 text-right">Water Tanks</th>
                  <th className="px-3 py-3 text-right">Other Items</th>
                  <th className="px-3 py-3 text-center">Delivery</th>
                  <th className="px-3 py-3 text-center">Verification</th>
                  <th className="px-3 py-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 whitespace-nowrap">{inv.invoice_date}</td>
                    <td className="px-3 py-2.5 font-mono font-bold text-navy-900">{inv.invoice_number}</td>
                    <td className="px-3 py-2.5 text-right">{formatCurrency(inv.gross_amount, sym)}</td>
                    <td className="px-3 py-2.5 text-right text-blue-700">
                      {formatCurrency(inv.fixed_discount_amount, sym)}
                      <div className="text-[10px] text-slate-400">({inv.fixed_discount_pct}%)</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold text-slate-900">{formatCurrency(inv.net_amount, sym)}</td>
                    <td className="px-3 py-2.5 text-right text-emerald-700 font-semibold">{formatCurrency(inv.upvc_pprc_amount, sym)}</td>
                    <td className="px-3 py-2.5 text-right">{formatCurrency(inv.water_tanks_amount, sym)}</td>
                    <td className="px-3 py-2.5 text-right">{formatCurrency(inv.other_items_amount, sym)}</td>
                    <td className="px-3 py-2.5 text-center">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                          inv.delivery_method === 'Site Delivery'
                            ? 'bg-violet-50 text-violet-700 border-violet-200'
                            : inv.delivery_method === 'Self Pickup'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-sky-50 text-sky-700 border-sky-200'
                        }`}
                      >
                        {inv.delivery_method === 'Site Delivery' ? (
                          <MapPin className="w-3 h-3" />
                        ) : (
                          <Truck className="w-3 h-3" />
                        )}
                        {inv.delivery_method === 'Site Delivery' ? 'Site Delivery' : inv.delivery_method}
                      </span>
                      {inv.delivery_method === 'Site Delivery' && inv.delivery_notes && (
                        <div className="text-[10px] text-violet-700 mt-0.5 max-w-[140px] truncate mx-auto" title={inv.delivery_notes}>
                          {inv.delivery_notes}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-semibold ${statusBadgeClass(inv.ledger_matched ? 'Matched' : inv.reconciliation_status)}`}>
                        {inv.ledger_matched ? 'Ledger Matched' : inv.reconciliation_status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center whitespace-nowrap">
                      <div className="inline-flex gap-1">
                        <button onClick={() => setInvoiceModal({ open: true, edit: inv })} className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 cursor-pointer" title="Edit Invoice">
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => handleDeleteInvoice(inv)} className="p-1.5 rounded bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer" title="Delete Invoice">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {invoices.length === 0 && (
                  <tr>
                    <td colSpan={11} className="px-4 py-10 text-center text-slate-400">
                      No purchase invoices recorded for {activeSupplier.name}. Click &ldquo;Add Invoice&rdquo; above to add the first invoice.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: PAYMENTS ==================== */}
      {tab === 'payments' && activeSupplier && (
        <div className="space-y-3">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-wrap gap-2.5 items-center justify-between">
            <div className="flex flex-wrap gap-2">
              <select value={payMethodFilter} onChange={(e) => setPayMethodFilter(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
                <option value="All">All Methods</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cash">Cash</option>
              </select>
              <select value={payVerifFilter} onChange={(e) => setPayVerifFilter(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
                <option value="All">All Verification Status</option>
                <option value="verified">Verified</option>
                <option value="pending">Pending Verification</option>
              </select>
            </div>
            <button onClick={() => setPaymentModal({ open: true })} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer">
              + Add Payment
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
            <table className="w-full text-xs">
              <thead className="bg-navy-900 text-white uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Payment Date</th>
                  <th className="px-4 py-3 text-left">Method</th>
                  <th className="px-4 py-3 text-left">Reference #</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-center">Verification Status</th>
                  <th className="px-4 py-3 text-left">Notes</th>
                  <th className="px-4 py-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 whitespace-nowrap">{p.payment_date}</td>
                    <td className="px-4 py-2.5 font-semibold">{p.payment_method}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{p.reference_number || '-'}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-emerald-700">{formatCurrency(p.amount, sym)}</td>
                    <td className="px-4 py-2.5 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-semibold ${statusBadgeClass(p.verification_status)}`}>
                        {p.verification_status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{p.notes || '-'}</td>
                    <td className="px-4 py-2.5 text-center whitespace-nowrap">
                      <div className="inline-flex gap-1">
                        <button onClick={() => setPaymentModal({ open: true, edit: p })} className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 cursor-pointer" title="Edit Payment">
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => handleDeletePayment(p)} className="p-1.5 rounded bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer" title="Delete Payment">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {payments.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                      No payments recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: INCENTIVES & ADJUSTMENTS ==================== */}
      {tab === 'incentives' && activeSupplier && (
        <div className="space-y-4">
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950">
            <div>
              <div className="font-bold">Incentive Eligibility Policy ({activeSupplier.name})</div>
              <div className="mt-0.5">
                <strong>Eligible:</strong> {activeSupplier.eligible_categories_label} • <strong>Non-Eligible:</strong> {activeSupplier.non_eligible_categories_label}
              </div>
              <div className="mt-1">
                Annual Confirmed Incentives ({k.annual_incentive_year}): <strong>{formatCurrency(k.annual_incentive_total || 0, sym)}</strong> •
                Pending: <strong className="text-amber-700">{formatCurrency(k.total_incentive_pending || 0, sym)}</strong>
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setIncentiveModal({ open: true })} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer">
                + Record Incentive
              </button>
              <button onClick={() => setAdjustmentModalOpen(true)} className="px-3 py-1.5 rounded-lg bg-slate-800 text-white font-semibold cursor-pointer">
                + Account Adjustment
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
            <table className="w-full text-xs">
              <thead className="bg-navy-900 text-white uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Incentive Date</th>
                  <th className="px-4 py-3 text-left">Period</th>
                  <th className="px-4 py-3 text-right">Eligible Sales Base</th>
                  <th className="px-4 py-3 text-right">Incentive Amount</th>
                  <th className="px-4 py-3 text-left">Ref # / Linked Invoice</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-left">Notes</th>
                  <th className="px-4 py-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {incentives.map((inc) => (
                  <tr key={inc.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 whitespace-nowrap">{inc.incentive_date}</td>
                    <td className="px-4 py-2.5 font-semibold">{inc.period_type} — {inc.period_label}</td>
                    <td className="px-4 py-2.5 text-right">{formatCurrency(inc.eligible_sales_snapshot, sym)}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-blue-700">{formatCurrency(inc.amount, sym)}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">
                      {inc.reference_number || '-'}
                      {inc.linked_invoice_number && <div className="text-[10px] text-slate-400">Inv: {inc.linked_invoice_number}</div>}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-semibold ${statusBadgeClass(inc.status)}`}>
                        {inc.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{inc.notes || '-'}</td>
                    <td className="px-4 py-2.5 text-center whitespace-nowrap">
                      <div className="inline-flex gap-1">
                        <button onClick={() => setIncentiveModal({ open: true, edit: inc })} className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 cursor-pointer" title="Edit Incentive">
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => handleDeleteIncentive(inc)} className="p-1.5 rounded bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer" title="Delete Incentive">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {incentives.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                      No incentives recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {adjustments.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase text-slate-700">
                Account Adjustment Entries
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-100 text-slate-600 uppercase">
                  <tr>
                    <th className="px-4 py-2 text-left">Date</th>
                    <th className="px-4 py-2 text-left">Type</th>
                    <th className="px-4 py-2 text-left">Description</th>
                    <th className="px-4 py-2 text-right">Amount</th>
                    <th className="px-4 py-2 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {adjustments.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2">{a.adjustment_date}</td>
                      <td className="px-4 py-2 font-semibold">{a.adjustment_type}</td>
                      <td className="px-4 py-2">{a.description}</td>
                      <td className="px-4 py-2 text-right font-bold">{formatCurrency(a.amount, sym)}</td>
                      <td className="px-4 py-2 text-center">
                        {!a.incentive_id && (
                          <button
                            onClick={async () => {
                              setError('');
                              try {
                                await apiFetch(`/api/suppliers/${activeSupplier.id}/adjustments/${a.id}`, { method: 'DELETE' });
                                setMsg('Account adjustment deleted.');
                                await refreshSupplierData();
                              } catch (err: any) {
                                setError(err?.message || 'Failed to delete adjustment.');
                              }
                            }}
                            className="p-1 rounded bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 5: SUPPLIER LEDGER ==================== */}
      {tab === 'ledger' && activeSupplier && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap justify-between items-center gap-3 text-xs">
            <div>
              <strong className="text-sm text-navy-900">{activeSupplier.name} Chronological Statement Ledger</strong>
              <div className="text-slate-500">Debit = Purchase Invoice Net / Debit Adj • Credit = Payment / Credit Adjustment</div>
            </div>
            <div className="flex gap-4">
              <span>Opening Balance: <strong>{formatCurrency(ledger.opening_balance || 0, sym)}</strong></span>
              <span className="text-navy-900">Closing Payable: <strong>{formatCurrency(ledger.closing_balance || 0, sym)}</strong></span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-navy-900 text-white uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Description</th>
                  <th className="px-4 py-3 text-left">Ref #</th>
                  <th className="px-4 py-3 text-right">Debit</th>
                  <th className="px-4 py-3 text-right">Credit</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {Number(ledger.opening_balance || activeSupplier.opening_balance || 0) !== 0 && (
                  <tr className="bg-amber-50/70">
                    <td className="px-4 py-2.5 whitespace-nowrap text-amber-900 font-semibold">Opening</td>
                    <td className="px-4 py-2.5 font-semibold text-amber-950">Previous Balance / Opening Khata (Purana Khata)</td>
                    <td className="px-4 py-2.5 font-mono text-amber-700">OPENING</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-amber-950">
                      {Number(ledger.opening_balance || activeSupplier.opening_balance || 0) > 0
                        ? formatCurrency(Number(ledger.opening_balance || activeSupplier.opening_balance || 0), sym)
                        : '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-emerald-700">
                      {Number(ledger.opening_balance || activeSupplier.opening_balance || 0) < 0
                        ? formatCurrency(Math.abs(Number(ledger.opening_balance || activeSupplier.opening_balance || 0)), sym)
                        : '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-[#0b1f3a]">
                      {formatCurrency(Number(ledger.opening_balance || activeSupplier.opening_balance || 0), sym)}
                    </td>
                  </tr>
                )}
                {ledger.rows.map((r: any, idx: number) => (
                  <tr key={`${r.sortKey}-${idx}`} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 whitespace-nowrap">{r.date}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{r.description}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{r.ref_no}</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-slate-900">{r.debit > 0 ? formatCurrency(r.debit, sym) : '-'}</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-emerald-700">{r.credit > 0 ? formatCurrency(r.credit, sym) : '-'}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-navy-900">{formatCurrency(r.balance, sym)}</td>
                  </tr>
                ))}
                {ledger.rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      No ledger entries in the selected date period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== TAB 6: LEDGER RECONCILIATION ==================== */}
      {tab === 'reconciliation' && activeSupplier && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-slate-500">Overall Status</div>
              <div className="mt-1 font-bold text-sm text-navy-900">{rec.overall_status}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-slate-500">Invoices Matched</div>
              <div className="mt-1 font-bold text-sm text-emerald-700">{rec.invoices_matched || 0} / {rec.invoices_total || 0}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-slate-500">Payments Deducted</div>
              <div className="mt-1 font-bold text-sm text-emerald-700">{rec.payments_matched || 0} / {rec.payments_total || 0}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-slate-500">Incentives Matched</div>
              <div className="mt-1 font-bold text-sm text-blue-700">{rec.incentives_matched || 0} / {rec.incentives_total || 0}</div>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5">
              <div className="text-amber-900">Outstanding Payable</div>
              <div className="mt-1 font-bold text-sm text-amber-950">{formatCurrency(rec.system_payable_balance || 0, sym)}</div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
            <table className="w-full text-xs">
              <thead className="bg-navy-900 text-white uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Record Type</th>
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Reference</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-center">Ledger Verified</th>
                  <th className="px-4 py-3 text-center">Reconciliation Status</th>
                  <th className="px-4 py-3 text-left">Discrepancy Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((i) => (
                  <tr key={`inv-${i.id}`}>
                    <td className="px-4 py-2.5 font-semibold text-navy-900">Invoice</td>
                    <td className="px-4 py-2.5">{i.invoice_date}</td>
                    <td className="px-4 py-2.5 font-mono">{i.invoice_number}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(i.net_amount, sym)}</td>
                    <td className="px-4 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={Boolean(i.ledger_matched)}
                        onChange={(e) =>
                          handleReconcileToggle('invoice', i.id, {
                            verified: e.target.checked,
                            reconciliation_status: e.target.checked ? 'Matched' : 'Pending Verification',
                          })
                        }
                      />
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <select
                        value={i.reconciliation_status}
                        onChange={(e) =>
                          handleReconcileToggle('invoice', i.id, { reconciliation_status: e.target.value as SupplierReconciliationStatus })
                        }
                        className="px-2 py-1 border border-slate-300 rounded text-xs bg-white"
                      >
                        <option value="Matched">Matched</option>
                        <option value="Pending Verification">Pending Verification</option>
                        <option value="Not Matched">Not Matched</option>
                        <option value="Disputed">Disputed</option>
                      </select>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{i.reconciliation_notes || i.notes || '-'}</td>
                  </tr>
                ))}

                {payments.map((p) => (
                  <tr key={`pay-${p.id}`}>
                    <td className="px-4 py-2.5 font-semibold text-emerald-700">Payment ({p.payment_method})</td>
                    <td className="px-4 py-2.5">{p.payment_date}</td>
                    <td className="px-4 py-2.5 font-mono">{p.reference_number || `PAY-${p.id}`}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(p.amount, sym)}</td>
                    <td className="px-4 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={Boolean(p.ledger_deducted)}
                        onChange={(e) =>
                          handleReconcileToggle('payment', p.id, {
                            verified: e.target.checked,
                            reconciliation_status: e.target.checked ? 'Matched' : 'Pending Verification',
                          })
                        }
                      />
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <select
                        value={p.reconciliation_status}
                        onChange={(e) =>
                          handleReconcileToggle('payment', p.id, { reconciliation_status: e.target.value as SupplierReconciliationStatus })
                        }
                        className="px-2 py-1 border border-slate-300 rounded text-xs bg-white"
                      >
                        <option value="Matched">Matched</option>
                        <option value="Pending Verification">Pending Verification</option>
                        <option value="Not Matched">Not Matched</option>
                        <option value="Disputed">Disputed</option>
                      </select>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{p.reconciliation_notes || p.notes || '-'}</td>
                  </tr>
                ))}

                {incentives.map((inc) => (
                  <tr key={`inc-${inc.id}`}>
                    <td className="px-4 py-2.5 font-semibold text-blue-700">Incentive ({inc.status})</td>
                    <td className="px-4 py-2.5">{inc.incentive_date}</td>
                    <td className="px-4 py-2.5 font-mono">{inc.reference_number || inc.period_label}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(inc.amount, sym)}</td>
                    <td className="px-4 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={Boolean(inc.reconciliation_matched)}
                        onChange={(e) => handleReconcileToggle('incentive', inc.id, { verified: e.target.checked })}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-semibold ${statusBadgeClass(inc.reconciliation_matched ? 'Matched' : 'Pending Verification')}`}>
                        {inc.reconciliation_matched ? 'Matched' : 'Pending Verification'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{inc.reconciliation_notes || inc.notes || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== TAB 7: 11 REPORTS & EXPORTS ==================== */}
      {tab === 'reports' && activeSupplier && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-semibold text-slate-700">Select Report:</label>
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold bg-white min-w-[270px]"
              >
                {SUPPLIER_REPORTS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadWithAuth(
                    `/api/suppliers/${activeSupplier.id}/reports/${reportType}?${buildFilterQs()}&format=excel`,
                    `${activeSupplier.code}_${reportType}.xlsx`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel
              </button>
              <button
                type="button"
                onClick={() =>
                  reportData && exportReportPdf(reportData.title, reportData.rows, company.company_name)
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export PDF
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex justify-between items-center text-xs">
              <strong className="text-navy-900 text-sm">{reportData?.title || 'Report'}</strong>
              <span className="text-slate-500">{reportData?.rows?.length || 0} row(s)</span>
            </div>
            {reportData && reportData.rows.length > 0 ? (
              <table className="w-full text-xs">
                <thead className="bg-navy-900 text-white uppercase">
                  <tr>
                    {Object.keys(reportData.rows[0]).map((col) => (
                      <th key={col} className="px-3 py-2.5 text-left whitespace-nowrap">
                        {col.replace(/_/g, ' ')}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reportData.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50">
                      {Object.keys(reportData.rows[0]).map((col) => (
                        <td key={col} className="px-3 py-2 whitespace-nowrap">
                          {typeof row[col] === 'number' && !/count|invoices/i.test(col)
                            ? formatCurrency(row[col], sym)
                            : String(row[col] ?? '-')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="px-4 py-10 text-center text-xs text-slate-400">No data records found for this report and date filter.</div>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODALS ==================== */}
      {supplierModal.open && (
        <SupplierAccountModal
          initial={supplierModal.edit}
          onClose={() => setSupplierModal({ open: false })}
          onSaved={async (id) => {
            setSupplierModal({ open: false });
            setMsg('Supplier account saved.');
            await loadSuppliers(id);
            await refreshSupplierData(id);
          }}
        />
      )}

      {invoiceModal.open && activeSupplier && (
        <SupplierInvoiceModal
          supplier={activeSupplier}
          initial={invoiceModal.edit}
          defaultMode={invoiceModal.mode || 'upvc_pprc'}
          currencySymbol={sym}
          onClose={() => setInvoiceModal({ open: false })}
          onSaved={async () => {
            setInvoiceModal({ open: false });
            setMsg('Supplier purchase invoice saved.');
            await refreshSupplierData();
          }}
        />
      )}

      {paymentModal.open && activeSupplier && (
        <SupplierPaymentModal
          supplier={activeSupplier}
          initial={paymentModal.edit}
          currencySymbol={sym}
          onClose={() => setPaymentModal({ open: false })}
          onSaved={async () => {
            setPaymentModal({ open: false });
            setMsg('Supplier payment recorded.');
            await refreshSupplierData();
          }}
        />
      )}

      {incentiveModal.open && activeSupplier && (
        <SupplierIncentiveModal
          supplier={activeSupplier}
          invoices={invoices}
          initial={incentiveModal.edit}
          currencySymbol={sym}
          onClose={() => setIncentiveModal({ open: false })}
          onSaved={async () => {
            setIncentiveModal({ open: false });
            setMsg('Incentive record saved.');
            await refreshSupplierData();
          }}
        />
      )}

      {adjustmentModalOpen && activeSupplier && (
        <SupplierAdjustmentModal
          supplier={activeSupplier}
          currencySymbol={sym}
          onClose={() => setAdjustmentModalOpen(false)}
          onSaved={async () => {
            setAdjustmentModalOpen(false);
            setMsg('Account adjustment posted to supplier ledger.');
            await refreshSupplierData();
          }}
        />
      )}

      {openingBalanceModalOpen && activeSupplier && (
        <SupplierOpeningBalanceModal
          supplier={activeSupplier}
          currencySymbol={sym}
          onClose={() => setOpeningBalanceModalOpen(false)}
          onSaved={async () => {
            setOpeningBalanceModalOpen(false);
            setMsg('Previous / Opening Balance (Purana Khata) updated.');
            await loadSuppliers(activeSupplier.id);
            await refreshSupplierData(activeSupplier.id);
          }}
        />
      )}
    </div>
  );
}
