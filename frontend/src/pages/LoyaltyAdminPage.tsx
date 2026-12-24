import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  Calculator,
  Camera,
  CheckCircle2,
  Coins,
  CreditCard,
  Crown,
  Edit3,
  Eye,
  Filter,
  Flame,
  Gift,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../api';
import { useAppStore } from '../store/appStore';
import {
  DeletePlumberWarningModal,
  MembershipBadge,
  MembershipDonutChart,
  MonthlyPointsChart,
  MonthlySalesBarChart,
  PartialReturnModal,
  PlumberAvatar,
  PointsSlabSimulator,
  RegistrationsTrendChart,
  TierRateCardsStrip,
  formatNumber,
  formatRs,
  resizeImageToDataUrl,
} from '../components/LoyaltyHelpers';
import {
  MembershipLevel,
  PartnerType,
  PlumberAccountStatus,
  PlumberSummary,
  ReferredSale,
  RewardRedemption,
} from '../types';
import PlumberProfilePage from './PlumberProfilePage';

interface Props {
  currencySymbol?: string;
}

type AdminTab = 'overview' | 'plumbers' | 'sales' | 'redemptions';

export default function LoyaltyAdminPage({ currencySymbol = 'Rs.' }: Props) {
  const { user } = useAppStore();
  const isAdmin = user?.role === 'Admin';
  const [tab, setTab] = useState<AdminTab>('overview');
  const [selectedPlumberId, setSelectedPlumberId] = useState<number | null>(null);
  const [focusAnalyticsOnOpen, setFocusAnalyticsOnOpen] = useState(false);

  // Overview state & filters
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [filterMonth, setFilterMonth] = useState('');
  const [filterYear, setFilterYear] = useState('');
  const [filterLevel, setFilterLevel] = useState('All');
  const [dashData, setDashData] = useState<any>(null);
  const [loadingDash, setLoadingDash] = useState(false);
  const [showSimulator, setShowSimulator] = useState(false);

  // Plumbers directory state
  const [plumbers, setPlumbers] = useState<PlumberSummary[]>([]);
  const [plumberSearch, setPlumberSearch] = useState('');
  const [plumberLevelFilter, setPlumberLevelFilter] = useState('All');
  const [plumberStatusFilter, setPlumberStatusFilter] = useState('All');
  const [plumberSort, setPlumberSort] = useState('sales_desc');

  // Referred Sales state
  const [sales, setSales] = useState<ReferredSale[]>([]);
  const [salesSearch, setSalesSearch] = useState('');
  const [salesPayFilter, setSalesPayFilter] = useState('All');
  const [salesTxFilter, setSalesTxFilter] = useState('All');

  // Redemptions state
  const [redemptions, setRedemptions] = useState<RewardRedemption[]>([]);
  const [redFilter, setRedFilter] = useState('All');

  // Modals
  const [plumberModalOpen, setPlumberModalOpen] = useState(false);
  const [editingPlumber, setEditingPlumber] = useState<PlumberSummary | null>(null);
  const [deletingPlumber, setDeletingPlumber] = useState<PlumberSummary | null>(null);
  const [pForm, setPForm] = useState({
    full_name: '',
    partner_type: 'Plumber' as PartnerType,
    mobile_number: '',
    address: '',
    profile_picture: '',
    registration_date: new Date().toISOString().slice(0, 10),
    account_status: 'Active' as PlumberAccountStatus,
    username: '',
    password: '',
    plumber_code: '',
    referral_code: '',
    referred_by_plumber_id: '',
    referred_by_code: '',
    notes: '',
  });

  const [saleModalOpen, setSaleModalOpen] = useState(false);
  const [editingSale, setEditingSale] = useState<ReferredSale | null>(null);
  const [returningSale, setReturningSale] = useState<ReferredSale | null>(null);
  const [sForm, setSForm] = useState({
    invoice_number: '',
    invoice_date: new Date().toISOString().slice(0, 10),
    customer_name: '',
    customer_mobile: '',
    plumber_id: '',
    total_invoice_amount: '',
    eligible_sales_amount: '',
    payment_status: 'Paid' as 'Unpaid' | 'Partial' | 'Paid',
    transaction_status: 'Verified' as 'Pending' | 'Verified' | 'Cancelled' | 'Returned',
    verify_now: true,
    is_genuine_referral: true,
    notes: '',
  });

  const [reviewModal, setReviewModal] = useState<{ item: RewardRedemption; action: 'Approve' | 'Reject' } | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const loadDashboard = useCallback(async (signal?: AbortSignal) => {
    setLoadingDash(true);
    try {
      const qs = new URLSearchParams();
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);
      if (filterMonth) qs.set('month', filterMonth);
      if (filterYear) qs.set('year', filterYear);
      if (filterLevel && filterLevel !== 'All') qs.set('membership_level', filterLevel);
      const res = await apiFetch(`/api/loyalty/dashboard?${qs.toString()}`, { signal });
      if (!signal?.aborted) setDashData(res);
    } catch (err: any) {
      if (err?.name !== 'AbortError') setError(err.message);
    } finally {
      if (!signal?.aborted) setLoadingDash(false);
    }
  }, [dateFrom, dateTo, filterMonth, filterYear, filterLevel]);

  const loadPlumbers = useCallback(async (signal?: AbortSignal) => {
    try {
      const qs = new URLSearchParams();
      if (plumberSearch.trim()) qs.set('q', plumberSearch.trim());
      if (plumberLevelFilter !== 'All') qs.set('level', plumberLevelFilter);
      if (plumberStatusFilter !== 'All') qs.set('status', plumberStatusFilter);
      if (plumberSort) qs.set('sort', plumberSort);
      const res = await apiFetch<{ plumbers: PlumberSummary[] }>(`/api/loyalty/plumbers?${qs.toString()}`, { signal });
      if (!signal?.aborted) setPlumbers(res.plumbers);
    } catch (err: any) {
      if (err?.name !== 'AbortError') setError(err.message);
    }
  }, [plumberSearch, plumberLevelFilter, plumberStatusFilter, plumberSort]);

  const loadSales = useCallback(async (signal?: AbortSignal) => {
    try {
      const qs = new URLSearchParams();
      if (salesSearch.trim()) qs.set('q', salesSearch.trim());
      if (salesPayFilter !== 'All') qs.set('payment_status', salesPayFilter);
      if (salesTxFilter !== 'All') qs.set('transaction_status', salesTxFilter);
      const res = await apiFetch<{ sales: ReferredSale[] }>(`/api/loyalty/sales?${qs.toString()}`, { signal });
      if (!signal?.aborted) setSales(res.sales);
    } catch (err: any) {
      if (err?.name !== 'AbortError') setError(err.message);
    }
  }, [salesSearch, salesPayFilter, salesTxFilter]);

  const loadRedemptions = useCallback(async (signal?: AbortSignal) => {
    try {
      const qs = new URLSearchParams();
      if (redFilter !== 'All') qs.set('status', redFilter);
      const res = await apiFetch<{ redemptions: RewardRedemption[] }>(`/api/loyalty/redemptions?${qs.toString()}`, { signal });
      if (!signal?.aborted) setRedemptions(res.redemptions);
    } catch (err: any) {
      if (err?.name !== 'AbortError') setError(err.message);
    }
  }, [redFilter]);

  useEffect(() => {
    const controller = new AbortController();
    loadDashboard(controller.signal);
    return () => controller.abort();
  }, [loadDashboard]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      loadPlumbers(controller.signal);
    }, plumberSearch.trim() ? 220 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadPlumbers, plumberSearch]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      loadSales(controller.signal);
    }, salesSearch.trim() ? 220 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadSales, salesSearch]);

  useEffect(() => {
    const controller = new AbortController();
    loadRedemptions(controller.signal);
    return () => controller.abort();
  }, [loadRedemptions]);

  async function refreshAll() {
    await Promise.all([loadDashboard(), loadPlumbers(), loadSales(), loadRedemptions()]);
  }

  function openNewPlumberModal() {
    setEditingPlumber(null);
    setPForm({
      full_name: '',
      partner_type: 'Plumber',
      mobile_number: '',
      address: '',
      profile_picture: '',
      registration_date: new Date().toISOString().slice(0, 10),
      account_status: 'Active',
      username: '',
      password: '',
      plumber_code: '',
      referral_code: '',
      referred_by_plumber_id: '',
      referred_by_code: '',
      notes: '',
    });
    setPlumberModalOpen(true);
  }

  function openEditPlumberModal(p: PlumberSummary) {
    setEditingPlumber(p);
    setPForm({
      full_name: p.full_name,
      partner_type: (p.partner_type || 'Plumber') as PartnerType,
      mobile_number: p.mobile_number,
      address: p.address || '',
      profile_picture: p.profile_picture || '',
      registration_date: p.registration_date,
      account_status: p.account_status,
      username: p.username || '',
      password: '',
      plumber_code: p.plumber_code,
      referral_code: p.referral_code,
      referred_by_plumber_id: p.referred_by_plumber_id ? String(p.referred_by_plumber_id) : '',
      referred_by_code: p.referred_by_code || '',
      notes: p.notes || '',
    });
    setPlumberModalOpen(true);
  }

  async function handleSavePlumber(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      if (editingPlumber) {
        await apiFetch(`/api/loyalty/plumbers/${editingPlumber.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            full_name: pForm.full_name,
            partner_type: pForm.partner_type,
            mobile_number: pForm.mobile_number,
            address: pForm.address,
            profile_picture: pForm.profile_picture,
            account_status: pForm.account_status,
            referred_by_plumber_id: pForm.referred_by_plumber_id ? Number(pForm.referred_by_plumber_id) : null,
            referred_by_code: !pForm.referred_by_plumber_id ? pForm.referred_by_code : undefined,
            notes: pForm.notes,
            new_password: pForm.password || undefined,
          }),
        });
        setSuccessMsg(`Updated ${pForm.partner_type} ${editingPlumber.plumber_code}.`);
      } else {
        const res = await apiFetch<{ plumber_code: string; referral_code: string; partner_type?: string }>('/api/loyalty/plumbers', {
          method: 'POST',
          body: JSON.stringify({
            ...pForm,
            referred_by_plumber_id: pForm.referred_by_plumber_id ? Number(pForm.referred_by_plumber_id) : undefined,
            referred_by_code: !pForm.referred_by_plumber_id && pForm.referred_by_code.trim() ? pForm.referred_by_code.trim() : undefined,
          }),
        });
        setSuccessMsg(`Registered ${res.partner_type || pForm.partner_type} ${res.plumber_code} (Referral: ${res.referral_code}).`);
      }
      setPlumberModalOpen(false);
      await refreshAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePlumberStatus(p: PlumberSummary) {
    const nextStatus = p.account_status === 'Active' ? 'Suspended' : 'Active';
    setError('');
    setSuccessMsg('');
    try {
      await apiFetch(`/api/loyalty/plumbers/${p.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ account_status: nextStatus }),
      });
      setSuccessMsg(`${p.plumber_code} account is now ${nextStatus}.`);
      await refreshAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleConfirmDeletePlumber() {
    if (!deletingPlumber) return;
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      await apiFetch(`/api/loyalty/plumbers/${deletingPlumber.id}`, { method: 'DELETE' });
      setSuccessMsg(`Deleted ${deletingPlumber.partner_type || 'Plumber'} ${deletingPlumber.full_name} (${deletingPlumber.plumber_code}).`);
      setDeletingPlumber(null);
      await refreshAll();
    } catch (err: any) {
      setError(err.message || 'Failed to delete plumber');
    } finally {
      setBusy(false);
    }
  }

  function openNewSaleModal() {
    setEditingSale(null);
    const activeFirst = plumbers.find((p) => p.account_status === 'Active');
    setSForm({
      invoice_number: `LOY-${Math.floor(2020 + Math.random() * 800)}`,
      invoice_date: new Date().toISOString().slice(0, 10),
      customer_name: '',
      customer_mobile: '',
      plumber_id: activeFirst ? String(activeFirst.id) : '',
      total_invoice_amount: '',
      eligible_sales_amount: '',
      payment_status: 'Paid',
      transaction_status: 'Verified',
      verify_now: true,
      is_genuine_referral: false,
      notes: '',
    });
    setSaleModalOpen(true);
  }

  function openEditSaleModal(s: ReferredSale) {
    setEditingSale(s);
    setSForm({
      invoice_number: s.invoice_number,
      invoice_date: s.invoice_date,
      customer_name: s.customer_name,
      customer_mobile: s.customer_mobile || '',
      plumber_id: String(s.plumber_id),
      total_invoice_amount: String(s.total_invoice_amount),
      eligible_sales_amount: String(s.eligible_sales_amount),
      payment_status: s.payment_status,
      transaction_status: s.transaction_status,
      verify_now: s.transaction_status === 'Verified',
      is_genuine_referral: true,
      notes: s.notes || '',
    });
    setSaleModalOpen(true);
  }

  async function handleSaveSale(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      if (editingSale) {
        await apiFetch(`/api/loyalty/sales/${editingSale.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            customer_name: sForm.customer_name,
            customer_mobile: sForm.customer_mobile,
            invoice_date: sForm.invoice_date,
            total_invoice_amount: Number(sForm.total_invoice_amount),
            eligible_sales_amount: Number(sForm.eligible_sales_amount),
            payment_status: sForm.payment_status,
            transaction_status: sForm.transaction_status,
            notes: sForm.notes,
          }),
        });
        setSuccessMsg(`Updated invoice ${editingSale.invoice_number} and recalculated plumber points.`);
      } else {
        await apiFetch('/api/loyalty/sales', {
          method: 'POST',
          body: JSON.stringify({
            invoice_number: sForm.invoice_number,
            invoice_date: sForm.invoice_date,
            customer_name: sForm.customer_name,
            customer_mobile: sForm.customer_mobile,
            plumber_id: Number(sForm.plumber_id),
            total_invoice_amount: Number(sForm.total_invoice_amount),
            eligible_sales_amount:
              sForm.eligible_sales_amount !== '' ? Number(sForm.eligible_sales_amount) : Number(sForm.total_invoice_amount),
            payment_status: sForm.payment_status,
            verify_now: sForm.verify_now,
            is_genuine_referral: sForm.is_genuine_referral,
            notes: sForm.notes,
          }),
        });
        setSuccessMsg(`Recorded referred sale ${sForm.invoice_number}.`);
      }
      setSaleModalOpen(false);
      await refreshAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifySale(saleId: number) {
    setError('');
    setSuccessMsg('');
    try {
      await apiFetch(`/api/loyalty/sales/${saleId}/verify`, { method: 'POST' });
      setSuccessMsg('Referral verified. Points credit automatically once full customer payment is received.');
      await refreshAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleMarkSalePaid(s: ReferredSale) {
    setError('');
    setSuccessMsg('');
    try {
      await apiFetch(`/api/loyalty/sales/${s.id}/mark-paid`, {
        method: 'POST',
        body: JSON.stringify({ payment_method: 'Cash' }),
      });
      setSuccessMsg(`Full customer payment marked Paid for ${s.invoice_number} — points & eligible referral bonus updated.`);
      await refreshAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleReverseSale(saleId: number, status: 'Cancelled' | 'Returned') {
    setError('');
    setSuccessMsg('');
    try {
      await apiFetch(`/api/loyalty/sales/${saleId}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      setSuccessMsg(`Invoice marked ${status} and associated points reversed.`);
      await refreshAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleReviewRedemption(e: React.FormEvent) {
    e.preventDefault();
    if (!reviewModal) return;
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      await apiFetch(`/api/loyalty/redemptions/${reviewModal.item.id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          action: reviewModal.action,
          admin_notes: reviewNotes,
        }),
      });
      setSuccessMsg(
        `${reviewModal.action === 'Approve' ? 'Approved' : 'Rejected'} ${reviewModal.item.plumber_code} reward request.`
      );
      setReviewModal(null);
      setReviewNotes('');
      await refreshAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAvatarFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const dataUrl = await resizeImageToDataUrl(file, 320);
      setPForm((prev) => ({ ...prev, profile_picture: dataUrl }));
    } catch (err: any) {
      setError(err.message || 'Failed to process image');
    }
  }

  if (selectedPlumberId !== null) {
    return (
      <>
        <PlumberProfilePage
          plumberId={selectedPlumberId}
          currencySymbol={currencySymbol}
          scrollToAnalytics={focusAnalyticsOnOpen}
          onBack={() => {
            setSelectedPlumberId(null);
            setFocusAnalyticsOnOpen(false);
            refreshAll();
          }}
          onEditPlumber={(p) => openEditPlumberModal(p)}
        />
        {plumberModalOpen && (
          <PlumberFormModal
            editingPlumber={editingPlumber}
            existingPartners={plumbers}
            pForm={pForm}
            setPForm={setPForm}
            busy={busy}
            onClose={() => setPlumberModalOpen(false)}
            onSubmit={handleSavePlumber}
            onFileUpload={handleAvatarFileUpload}
          />
        )}
      </>
    );
  }

  const kpis = dashData?.kpis || {};
  const charts = dashData?.charts || {};

  return (
    <div className="space-y-6">
      {/* Vibrant Gradient Hero Header */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0b1f3a] via-[#13325c] to-[#1e3a8a] text-white p-5 sm:p-6 shadow-lg border border-blue-900/40">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-amber-950 flex items-center justify-center shadow-md shrink-0">
              <Trophy className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                  Plumber Loyalty &amp; Rewards Hub
                </h1>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/15 text-amber-200 border border-white/20">
                  <Sparkles className="w-3 h-3" /> Slab Points Active
                </span>
              </div>
              <p className="text-xs sm:text-sm text-blue-100 mt-1">
                Bronze (1 pt) • Silver (1.2 pts) • Gold (1.5 pts) • Platinum (2 pts) per Rs. 100 within each bracket — withdrawals adjust active tier.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              onClick={() => setShowSimulator((s) => !s)}
              className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white border border-white/25 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer transition"
            >
              <Calculator className="w-4 h-4 text-amber-300" />
              {showSimulator ? 'Hide Calculator' : 'Slab Calculator'}
            </button>
            <button
              onClick={openNewSaleModal}
              className="inline-flex items-center gap-1.5 bg-white/95 hover:bg-white text-navy-900 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold shadow-sm cursor-pointer transition"
            >
              <Receipt className="w-4 h-4 text-blue-700" />
              Record Sale
            </button>
            <button
              onClick={openNewPlumberModal}
              className="inline-flex items-center gap-1.5 bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-300 hover:to-yellow-300 text-amber-950 px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold shadow-sm cursor-pointer transition"
            >
              <UserPlus className="w-4 h-4" />
              Register Plumber
            </button>
          </div>
        </div>
      </div>

      {showSimulator && <PointsSlabSimulator currencySymbol={currencySymbol} />}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { id: 'overview', label: 'Overview & Analytics', icon: BarChart3 },
          { id: 'plumbers', label: `All Plumbers (${plumbers.length})`, icon: Users },
          {
            id: 'sales',
            label: `Referred Sales & Verification (${sales.length})`,
            icon: Receipt,
            badge: kpis.pendingVerificationsCount || 0,
          },
          {
            id: 'redemptions',
            label: `Reward Redemptions (${redemptions.length})`,
            icon: Gift,
            badge: kpis.pendingRedemptionsCount || 0,
          },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id as AdminTab)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                active ? 'bg-navy-900 text-white shadow-xs' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
              {Boolean(item.badge) && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-400 text-amber-950">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">{error}</div>}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl text-sm flex items-center justify-between">
          <span>{successMsg}</span>
          <button onClick={() => setSuccessMsg('')} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ==================== TAB 1: OVERVIEW & ANALYTICS ==================== */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* Interactive Tier & Slab Earning Strip (Click any tier to filter) */}
          <TierRateCardsStrip
            activeLevel={filterLevel as MembershipLevel | 'All'}
            onSelectLevel={(lvl) => setFilterLevel(lvl)}
            showFilterHint
          />

          {/* Filters Bar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mr-1 self-center">
                <Filter className="w-4 h-4 text-blue-700" />
                Filters:
              </div>
              <div className="flex items-center gap-1.5 self-center">
                {[
                  {
                    label: 'All Time',
                    active: !dateFrom && !dateTo && !filterMonth && !filterYear,
                    apply: () => {
                      setDateFrom('');
                      setDateTo('');
                      setFilterMonth('');
                      setFilterYear('');
                    },
                  },
                  {
                    label: 'This Month',
                    active: filterMonth === String(new Date().getMonth() + 1).padStart(2, '0') && filterYear === String(new Date().getFullYear()),
                    apply: () => {
                      const now = new Date();
                      setDateFrom('');
                      setDateTo('');
                      setFilterYear(String(now.getFullYear()));
                      setFilterMonth(String(now.getMonth() + 1).padStart(2, '0'));
                    },
                  },
                  {
                    label: 'This Year',
                    active: !filterMonth && filterYear === String(new Date().getFullYear()),
                    apply: () => {
                      setDateFrom('');
                      setDateTo('');
                      setFilterMonth('');
                      setFilterYear(String(new Date().getFullYear()));
                    },
                  },
                ].map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={p.apply}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                      p.active ? 'bg-navy-900 text-white shadow-2xs' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">From</label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">To</label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Month</label>
                <select
                  value={filterMonth}
                  onChange={(e) => setFilterMonth(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                >
                  <option value="">All Months</option>
                  {[
                    ['01', 'January'], ['02', 'February'], ['03', 'March'], ['04', 'April'],
                    ['05', 'May'], ['06', 'June'], ['07', 'July'], ['08', 'August'],
                    ['09', 'September'], ['10', 'October'], ['11', 'November'], ['12', 'December'],
                  ].map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Year</label>
                <select
                  value={filterYear}
                  onChange={(e) => setFilterYear(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                >
                  <option value="">All Years</option>
                  <option value="2025">2025</option>
                  <option value="2026">2026</option>
                  <option value="2027">2027</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Membership</label>
                <select
                  value={filterLevel}
                  onChange={(e) => setFilterLevel(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                >
                  <option value="All">All Levels</option>
                  <option value="Bronze">Bronze</option>
                  <option value="Silver">Silver</option>
                  <option value="Gold">Gold</option>
                  <option value="Platinum">Platinum</option>
                </select>
              </div>
              {(dateFrom || dateTo || filterMonth || filterYear || filterLevel !== 'All') && (
                <button
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                    setFilterMonth('');
                    setFilterYear('');
                    setFilterLevel('All');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Pending Actions Alert */}
          {(kpis.pendingVerificationsCount > 0 || kpis.pendingRedemptionsCount > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {kpis.pendingVerificationsCount > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex items-center justify-between">
                  <div className="text-xs text-amber-900">
                    <span className="font-bold">{kpis.pendingVerificationsCount} referred invoice(s)</span> pending Admin verification
                  </div>
                  <button
                    onClick={() => {
                      setSalesTxFilter('Pending');
                      setTab('sales');
                    }}
                    className="text-xs font-semibold text-amber-900 bg-amber-200/70 hover:bg-amber-200 px-3 py-1 rounded-lg cursor-pointer"
                  >
                    Review Sales
                  </button>
                </div>
              )}
              {kpis.pendingRedemptionsCount > 0 && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex items-center justify-between">
                  <div className="text-xs text-blue-900">
                    <span className="font-bold">{kpis.pendingRedemptionsCount} reward redemption request(s)</span> awaiting approval
                  </div>
                  <button
                    onClick={() => {
                      setRedFilter('Pending');
                      setTab('redemptions');
                    }}
                    className="text-xs font-semibold text-blue-900 bg-blue-200/70 hover:bg-blue-200 px-3 py-1 rounded-lg cursor-pointer"
                  >
                    Approve Requests
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 8 Interactive KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                label: 'Total Registered Plumbers',
                value: formatNumber(kpis.totalRegisteredPlumbers),
                sub: 'Click to view all plumbers',
                icon: Users,
                iconBg: 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white',
                border: 'border-blue-200/80 hover:border-blue-400',
                onClick: () => setTab('plumbers'),
              },
              {
                label: 'Active Plumbers',
                value: formatNumber(kpis.activePlumbers),
                sub: `${Math.max(0, (kpis.totalRegisteredPlumbers || 0) - (kpis.activePlumbers || 0))} inactive / suspended`,
                icon: UserCheck,
                iconBg: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white',
                border: 'border-emerald-200/80 hover:border-emerald-400',
                onClick: () => {
                  setPlumberStatusFilter('Active');
                  setTab('plumbers');
                },
              },
              {
                label: 'Total Referred Sales',
                value: formatRs(kpis.totalReferredSales, currencySymbol),
                sub: 'Verified & paid eligible sales',
                icon: TrendingUp,
                iconBg: 'bg-gradient-to-br from-navy-800 to-blue-700 text-white',
                border: 'border-slate-300 hover:border-navy-600',
                onClick: () => setTab('sales'),
              },
              {
                label: 'Total Points Issued',
                value: `${formatNumber(kpis.totalPointsIssued)} pts`,
                sub: `Worth ${formatRs(kpis.totalPointsIssued, currencySymbol)}`,
                icon: Coins,
                iconBg: 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white',
                border: 'border-indigo-200/80 hover:border-indigo-400',
                onClick: () => setTab('sales'),
              },
              {
                label: 'Total Points Redeemed',
                value: `${formatNumber(kpis.totalPointsRedeemed)} pts`,
                sub: 'Approved reward claims',
                icon: Gift,
                iconBg: 'bg-gradient-to-br from-amber-500 to-orange-600 text-white',
                border: 'border-amber-200/80 hover:border-amber-400',
                onClick: () => setTab('redemptions'),
              },
              {
                label: 'Outstanding Points',
                value: `${formatNumber(kpis.totalOutstandingPoints)} pts`,
                sub: `Credit Liability: ${formatRs(kpis.totalOutstandingPoints, currencySymbol)}`,
                icon: Award,
                iconBg: 'bg-gradient-to-br from-cyan-500 to-sky-600 text-white',
                border: 'border-cyan-200/80 hover:border-cyan-400',
                onClick: () => setTab('plumbers'),
              },
              {
                label: 'Customers Referred',
                value: formatNumber(kpis.totalCustomersReferred),
                sub: 'Unique verified customers',
                icon: ShieldCheck,
                iconBg: 'bg-gradient-to-br from-purple-500 to-fuchsia-600 text-white',
                border: 'border-purple-200/80 hover:border-purple-400',
                onClick: () => setTab('sales'),
              },
              {
                label: 'Rewards Claimed Value',
                value: formatRs(kpis.totalRewardsRedeemedValue, currencySymbol),
                sub: `${formatNumber(kpis.totalRewardsRedeemedCount)} reward(s) approved`,
                icon: CheckCircle2,
                iconBg: 'bg-gradient-to-br from-teal-500 to-emerald-600 text-white',
                border: 'border-teal-200/80 hover:border-teal-400',
                onClick: () => setTab('redemptions'),
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <button
                  type="button"
                  key={card.label}
                  onClick={card.onClick}
                  className={`text-left bg-white rounded-2xl border ${card.border} p-4 shadow-xs hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 flex items-start justify-between gap-3 cursor-pointer`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-500">{card.label}</div>
                    <div className="text-2xl font-extrabold text-slate-900 mt-1 truncate">{loadingDash ? '...' : card.value}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{card.sub}</div>
                  </div>
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-sm ${card.iconBg}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                </button>
              );
            })}
          </div>

          {/* 5 Interactive Graphical Representations */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Monthly Referred Sales</h3>
                    <p className="text-xs text-slate-400">Verified paid eligible sales by month</p>
                  </div>
                </div>
              </div>
              <MonthlySalesBarChart data={charts.monthlySeries || []} currencySymbol={currencySymbol} />
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="flex items-center gap-2.5 mb-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                  <Coins className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Monthly Points Distribution</h3>
                  <p className="text-xs text-slate-400">Slab points issued vs redeemed across months</p>
                </div>
              </div>
              <MonthlyPointsChart data={charts.monthlySeries || []} />
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="flex items-center gap-2.5 mb-2">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">New Plumber Registrations</h3>
                  <p className="text-xs text-slate-400">Monthly onboarding growth</p>
                </div>
              </div>
              <RegistrationsTrendChart data={charts.newPlumberRegistrations || []} />
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
                    <Crown className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Membership Level Distribution</h3>
                    <p className="text-xs text-slate-400">Click any tier to filter dashboard</p>
                  </div>
                </div>
              </div>
              <MembershipDonutChart
                data={charts.membershipDistribution || []}
                activeLevel={filterLevel as MembershipLevel | 'All'}
                onSelectLevel={(lvl) => setFilterLevel(lvl)}
              />
            </div>
          </div>

          {/* 5. Top Performing Plumbers Leaderboard */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shadow-xs">
                  <Flame className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Top Performing Plumbers Leaderboard</h3>
                  <p className="text-xs text-slate-400">Click any plumber to open their full performance profile &amp; graphs</p>
                </div>
              </div>
              <button onClick={() => setTab('plumbers')} className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer">
                View All Plumbers →
              </button>
            </div>
            <div className="space-y-3">
              {(charts.topPerformingPlumbers || []).map((tp: any, idx: number) => {
                const topMax = Math.max(...(charts.topPerformingPlumbers || []).map((x: any) => x.sales), 1);
                const barPct = Math.max(4, Math.round((tp.sales / topMax) * 100));
                const rankBadge =
                  idx === 0
                    ? 'bg-gradient-to-br from-yellow-400 to-amber-500 text-amber-950 ring-2 ring-yellow-200'
                    : idx === 1
                      ? 'bg-gradient-to-br from-slate-300 to-slate-400 text-slate-900'
                      : idx === 2
                        ? 'bg-gradient-to-br from-amber-700 to-orange-800 text-white'
                        : 'bg-navy-900 text-white';
                return (
                  <button
                    key={tp.id}
                    onClick={() => setSelectedPlumberId(tp.id)}
                    className="w-full text-left p-3.5 rounded-xl border border-slate-100 hover:border-blue-300 hover:bg-blue-50/30 transition-all cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2.5">
                        <span className={`w-7 h-7 rounded-full text-xs font-extrabold flex items-center justify-center shadow-2xs ${rankBadge}`}>
                          {idx + 1}
                        </span>
                        <PlumberAvatar name={tp.full_name} src={tp.profile_picture} size="sm" />
                        <span className="font-bold text-slate-900 text-sm">{tp.full_name}</span>
                        <span className="text-xs font-mono text-slate-500">{tp.plumber_code}</span>
                        <MembershipBadge level={tp.membership_level} />
                      </div>
                      <div className="text-xs font-semibold text-slate-700 flex items-center gap-4">
                        <span className="font-bold text-navy-900">{formatRs(tp.sales, currencySymbol)}</span>
                        <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full font-bold">
                          +{formatNumber(tp.points)} pts
                        </span>
                        <span className="text-slate-500">{tp.customers_count} customers</span>
                      </div>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-navy-800 via-blue-600 to-cyan-500 rounded-full transition-all duration-500" style={{ width: `${barPct}%` }} />
                    </div>
                  </button>
                );
              })}
              {(!charts.topPerformingPlumbers || charts.topPerformingPlumbers.length === 0) && (
                <div className="text-center py-6 text-xs text-slate-400">No plumber performance data matches the current filters</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: ALL PLUMBERS MANAGEMENT ==================== */}
      {tab === 'plumbers' && (
        <div className="space-y-4">
          {/* Search & Filter Bar */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={plumberSearch}
                onChange={(e) => setPlumberSearch(e.target.value)}
                placeholder="Search by name, mobile, Plumber ID or referral code..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <select
              value={plumberLevelFilter}
              onChange={(e) => setPlumberLevelFilter(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="All">All Membership Levels</option>
              <option value="Bronze">Bronze</option>
              <option value="Silver">Silver</option>
              <option value="Gold">Gold</option>
              <option value="Platinum">Platinum</option>
            </select>
            <select
              value={plumberStatusFilter}
              onChange={(e) => setPlumberStatusFilter(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="All">All Account Statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
              <option value="Suspended">Suspended</option>
            </select>
            <select
              value={plumberSort}
              onChange={(e) => setPlumberSort(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="sales_desc">Sort: Highest Sales</option>
              <option value="points_desc">Sort: Highest Available Points</option>
              <option value="earned_desc">Sort: Highest Earned Points</option>
              <option value="newest">Sort: Newest Registered</option>
              <option value="code_asc">Sort: Plumber ID (A-Z)</option>
            </select>
          </div>

          {/* All Plumbers Data Table (All 12 Required Columns + Actions) */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead className="bg-navy-900 text-white text-[11px] uppercase">
                  <tr>
                    <th className="px-3 py-3 text-left">Plumber ID</th>
                    <th className="px-3 py-3 text-center">Photo</th>
                    <th className="px-3 py-3 text-left">Full Name</th>
                    <th className="px-3 py-3 text-left">Mobile Number</th>
                    <th className="px-3 py-3 text-left">Reg. Date</th>
                    <th className="px-3 py-3 text-center">Membership</th>
                    <th className="px-3 py-3 text-right">Referred Sales</th>
                    <th className="px-3 py-3 text-right">Earned Pts</th>
                    <th className="px-3 py-3 text-right">Available Pts</th>
                    <th className="px-3 py-3 text-right">Redeemed Pts</th>
                    <th className="px-3 py-3 text-center">Customers</th>
                    <th className="px-3 py-3 text-center">Partners Invited</th>
                    <th className="px-3 py-3 text-center">Status</th>
                    <th className="px-3 py-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {plumbers.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-3 py-3 font-mono font-bold text-navy-900 whitespace-nowrap">
                        <button
                          onClick={() => setSelectedPlumberId(p.id)}
                          className="hover:underline text-left cursor-pointer"
                        >
                          {p.plumber_code}
                        </button>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5 font-sans">
                          <span className="text-[10px] font-mono text-slate-400">{p.referral_code}</span>
                          <span
                            className={`text-[9px] px-1.5 py-0.2 rounded font-bold uppercase ${
                              p.partner_type === 'Electrician'
                                ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                : 'bg-sky-50 text-sky-700 border border-sky-200'
                            }`}
                          >
                            {p.partner_type || 'Plumber'}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <div className="flex justify-center">
                          <PlumberAvatar name={p.full_name} src={p.profile_picture} size="sm" />
                        </div>
                      </td>
                      <td className="px-3 py-3 font-semibold text-slate-900">
                        <button
                          onClick={() => setSelectedPlumberId(p.id)}
                          className="hover:text-blue-700 hover:underline text-left cursor-pointer"
                        >
                          {p.full_name}
                        </button>
                        {p.referred_by_code && (
                          <div className="text-[10px] font-normal text-indigo-700 mt-0.5">
                            Referred by {p.referred_by_name ? `${p.referred_by_name} (${p.referred_by_code})` : p.referred_by_code}
                            {p.referral_bonus_credited ? ' • +500 Bonus Unlocked' : ` • ${formatRs(Math.max(0, 30000 - Number(p.lifetime_referred_sales || 0)), currencySymbol)} to bonus`}
                          </div>
                        )}
                        {Number(p.recruits_count || 0) > 0 && (
                          <div className="text-[10px] font-normal text-emerald-700 mt-0.5">
                            Invited: {p.recruits_count} partner(s) ({p.recruits_unlocked_count || 0} unlocked 500 pts)
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{p.mobile_number}</td>
                      <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{p.registration_date}</td>
                      <td className="px-3 py-3 text-center">
                        <MembershipBadge level={p.membership_level} />
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-slate-900 whitespace-nowrap">
                        {formatRs(p.lifetime_referred_sales, currencySymbol)}
                      </td>
                      <td className="px-3 py-3 text-right font-medium text-blue-700">{formatNumber(p.total_earned_points)}</td>
                      <td className="px-3 py-3 text-right font-bold text-emerald-700">{formatNumber(p.available_points)}</td>
                      <td className="px-3 py-3 text-right text-amber-700">{formatNumber(p.redeemed_points)}</td>
                      <td className="px-3 py-3 text-center font-semibold">{formatNumber(p.referred_customers_count)}</td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <div className="font-bold text-indigo-800">{formatNumber(p.recruits_count || 0)}</div>
                        <div className="text-[10px] font-semibold text-emerald-700">
                          +{formatNumber(p.recruit_bonus_points_earned ?? (p.recruits_unlocked_count || 0) * 500)} pts
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            p.account_status === 'Active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : p.account_status === 'Suspended'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {p.account_status}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => {
                              setFocusAnalyticsOnOpen(false);
                              setSelectedPlumberId(p.id);
                            }}
                            title="View Full Profile"
                            className="p-1.5 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {isAdmin && (
                            <button
                              onClick={() => {
                                setFocusAnalyticsOnOpen(true);
                                setSelectedPlumberId(p.id);
                              }}
                              title="Admin Only: Monthly & Yearly Sales Graphs"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-navy-900 text-white hover:bg-navy-800 text-[11px] font-semibold cursor-pointer"
                            >
                              <BarChart3 className="w-3 h-3" /> Graphs
                            </button>
                          )}
                          <button
                            onClick={() => openEditPlumberModal(p)}
                            title="Edit Plumber Details"
                            className="p-1.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleTogglePlumberStatus(p)}
                            title={p.account_status === 'Active' ? 'Suspend Account' : 'Activate Account'}
                            className={`p-1.5 rounded cursor-pointer ${
                              p.account_status === 'Active'
                                ? 'bg-red-50 text-red-700 hover:bg-red-100'
                                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            {p.account_status === 'Active' ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            onClick={() => setDeletingPlumber(p)}
                            title="Delete Plumber Permanently"
                            className="p-1.5 rounded bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {plumbers.length === 0 && (
                    <tr>
                      <td colSpan={14} className="px-4 py-10 text-center text-slate-400">
                        No plumbers match your search or filter criteria.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: REFERRED SALES & VERIFICATION ==================== */}
      {tab === 'sales' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={salesSearch}
                onChange={(e) => setSalesSearch(e.target.value)}
                placeholder="Search invoice #, customer, mobile, or plumber ID..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <select
              value={salesPayFilter}
              onChange={(e) => setSalesPayFilter(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="All">All Payment Statuses</option>
              <option value="Paid">Paid</option>
              <option value="Partial">Partial</option>
              <option value="Unpaid">Unpaid</option>
            </select>
            <select
              value={salesTxFilter}
              onChange={(e) => setSalesTxFilter(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="All">All Verification Statuses</option>
              <option value="Pending">Pending Verification</option>
              <option value="Verified">Verified</option>
              <option value="Returned">Returned</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Points &amp; Full-Payment Rule:</strong> Slab rates (Bronze 1.0, Silver 1.2, Gold 1.5, Platinum 2.0 per Rs. 100) credit <strong>ONLY after the shop receives full customer payment (Paid)</strong> &amp; verification. Referring partner also earns <strong>+500 bonus pts</strong> when a new Plumber/Electrician crosses Rs. 30,000 verified paid sales.
            </span>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead className="bg-navy-900 text-white text-[11px] uppercase">
                  <tr>
                    <th className="px-3 py-3 text-left">Invoice #</th>
                    <th className="px-3 py-3 text-left">Date</th>
                    <th className="px-3 py-3 text-left">Customer</th>
                    <th className="px-3 py-3 text-left">Plumber / Ref Code</th>
                    <th className="px-3 py-3 text-right">Invoice Total</th>
                    <th className="px-3 py-3 text-right">Eligible Sales</th>
                    <th className="px-3 py-3 text-center">Payment</th>
                    <th className="px-3 py-3 text-center">Referral Status</th>
                    <th className="px-3 py-3 text-right">Points</th>
                    <th className="px-3 py-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sales.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-3 py-3 font-semibold text-navy-900 whitespace-nowrap">{s.invoice_number}</td>
                      <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{s.invoice_date}</td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-900">{s.customer_name}</div>
                        <div className="text-[11px] text-slate-400">{s.customer_mobile || '-'}</div>
                      </td>
                      <td className="px-3 py-3">
                        <button
                          onClick={() => setSelectedPlumberId(s.plumber_id)}
                          className="font-medium text-blue-700 hover:underline text-left cursor-pointer"
                        >
                          {s.plumber_name}
                        </button>
                        <div className="text-[11px] font-mono text-slate-500">
                          {s.plumber_code_snapshot} • {s.referral_code_snapshot}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">{formatRs(s.total_invoice_amount, currencySymbol)}</td>
                      <td className="px-3 py-3 text-right font-semibold text-slate-900 whitespace-nowrap">
                        <div>{formatRs(s.eligible_sales_amount, currencySymbol)}</div>
                        {Number(s.returned_amount || 0) > 0 && (
                          <div className="text-[10px] font-semibold text-red-600">
                            Returned: -{formatRs(s.returned_amount, currencySymbol)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            s.payment_status === 'Paid'
                              ? 'bg-emerald-50 text-emerald-700'
                              : s.payment_status === 'Partial'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {s.payment_status}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            s.transaction_status === 'Verified'
                              ? 'bg-emerald-50 text-emerald-700'
                              : s.transaction_status === 'Pending'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {s.transaction_status}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-bold text-blue-700">
                        <div>{s.points_earned > 0 ? `+${formatNumber(s.points_earned)}` : '0'}</div>
                        {s.payment_status !== 'Paid' && (s.transaction_status === 'Verified' || s.transaction_status === 'Pending') && (
                          <div className="text-[10px] font-medium text-amber-700 whitespace-nowrap">
                            Awaiting full pay
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {s.payment_status !== 'Paid' && (s.transaction_status === 'Verified' || s.transaction_status === 'Pending') && (
                            <button
                              onClick={() => handleMarkSalePaid(s)}
                              title="Mark Full Customer Payment Received & Release Points"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 text-[11px] font-semibold cursor-pointer"
                            >
                              <CreditCard className="w-3 h-3" /> Mark Paid
                            </button>
                          )}
                          <button
                            onClick={() => openEditSaleModal(s)}
                            title="Edit Sale / Payment / Status"
                            className="p-1.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {s.transaction_status === 'Pending' && (
                            <button
                              onClick={() => handleVerifySale(s.id)}
                              title="Verify Referral"
                              className="p-1.5 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {(s.transaction_status === 'Verified' || s.transaction_status === 'Pending') && (
                            <>
                              {Number(s.eligible_sales_amount || 0) > 0 && (
                                <button
                                  onClick={() => setReturningSale(s)}
                                  title="Partial / Leftover Goods Return (Deduct from Plumber Account)"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100 text-[11px] font-semibold cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" /> Return
                                </button>
                              )}
                              <button
                                onClick={() => handleReverseSale(s.id, 'Returned')}
                                title="Full Return & Reverse All Points"
                                className="p-1.5 rounded bg-amber-50 text-amber-700 hover:bg-amber-100 cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleReverseSale(s.id, 'Cancelled')}
                                title="Mark Cancelled & Reverse Points"
                                className="p-1.5 rounded bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {sales.length === 0 && (
                    <tr>
                      <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                        No referred sales found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: REWARD REDEMPTIONS ==================== */}
      {tab === 'redemptions' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
            <div className="text-sm font-semibold text-slate-800">Plumber Reward Redemption Queue</div>
            <select
              value={redFilter}
              onChange={(e) => setRedFilter(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="All">All Requests</option>
              <option value="Pending">Pending Approval</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Requested</th>
                    <th className="px-4 py-3 text-left">Plumber</th>
                    <th className="px-4 py-3 text-left">Reward Milestone</th>
                    <th className="px-4 py-3 text-right">Points Required</th>
                    <th className="px-4 py-3 text-right">Available Balance</th>
                    <th className="px-4 py-3 text-right">Shopping Credit</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {redemptions.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-xs text-slate-600">{r.requested_at}</td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => setSelectedPlumberId(r.plumber_id)}
                          className="font-semibold text-navy-900 hover:underline cursor-pointer"
                        >
                          {r.plumber_name}
                        </button>
                        <div className="text-xs text-slate-500">
                          {r.plumber_code} • {r.mobile_number}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{r.milestone_title}</div>
                        {r.plumber_notes && <div className="text-xs text-slate-400">"{r.plumber_notes}"</div>}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">{formatNumber(r.required_points)} pts</td>
                      <td className="px-4 py-3 text-right font-medium text-blue-700">
                        {formatNumber(r.available_points)} pts
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-emerald-700">
                        {formatRs(r.reward_value, currencySymbol)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            r.status === 'Approved'
                              ? 'bg-emerald-50 text-emerald-700'
                              : r.status === 'Pending'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        {r.status === 'Pending' ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => {
                                setReviewModal({ item: r, action: 'Approve' });
                                setReviewNotes('Approved and credited at store counter');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => {
                                setReviewModal({ item: r, action: 'Reject' });
                                setReviewNotes('');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-semibold cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {r.reviewed_by_name ? `By ${r.reviewed_by_name}` : 'Reviewed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {redemptions.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                        No redemption requests found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Register / Edit Plumber Modal */}
        {plumberModalOpen && (
        <PlumberFormModal
          editingPlumber={editingPlumber}
          existingPartners={plumbers}
          pForm={pForm}
          setPForm={setPForm}
          busy={busy}
          onClose={() => setPlumberModalOpen(false)}
          onSubmit={handleSavePlumber}
          onFileUpload={handleAvatarFileUpload}
        />
      )}

      {/* Add / Edit Referred Sale Modal */}
      {returningSale && (
        <PartialReturnModal
          sale={returningSale}
          currencySymbol={currencySymbol}
          onClose={() => setReturningSale(null)}
          onSubmitted={async (res) => {
            setReturningSale(null);
            setSuccessMsg(
              `Deducted ${formatRs(res.returned_amount, currencySymbol)} returned goods from plumber account (Net eligible: ${formatRs(
                res.net_eligible_sales,
                currencySymbol
              )}).`
            );
            await refreshAll();
          }}
        />
      )}

      {saleModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-xl overflow-hidden">
            <div className="bg-navy-900 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base">
                {editingSale ? `Edit Referred Sale (${editingSale.invoice_number})` : 'Record Referred Sale Invoice'}
              </h3>
              <button onClick={() => setSaleModalOpen(false)} className="text-slate-300 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveSale} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Number *</label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingSale)}
                    value={sForm.invoice_number}
                    onChange={(e) => setSForm({ ...sForm, invoice_number: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Date *</label>
                  <input
                    type="date"
                    required
                    value={sForm.invoice_date}
                    onChange={(e) => setSForm({ ...sForm, invoice_date: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              {!editingSale && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Referring Plumber *</label>
                  <select
                    required
                    value={sForm.plumber_id}
                    onChange={(e) => setSForm({ ...sForm, plumber_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="">Select Active Plumber</option>
                    {plumbers
                      .filter((p) => p.account_status === 'Active')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.plumber_code} ({p.referral_code}) — {p.full_name}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name *</label>
                  <input
                    type="text"
                    required
                    value={sForm.customer_name}
                    onChange={(e) => setSForm({ ...sForm, customer_name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Customer Mobile</label>
                  <input
                    type="text"
                    value={sForm.customer_mobile}
                    onChange={(e) => setSForm({ ...sForm, customer_mobile: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Total Invoice Amount *</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={sForm.total_invoice_amount}
                    onChange={(e) => setSForm({ ...sForm, total_invoice_amount: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Eligible Sales Amount *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={sForm.eligible_sales_amount}
                    onChange={(e) => setSForm({ ...sForm, eligible_sales_amount: e.target.value })}
                    placeholder="Defaults to total amount"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Payment Status</label>
                  <select
                    value={sForm.payment_status}
                    onChange={(e) => setSForm({ ...sForm, payment_status: e.target.value as any })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="Paid">Paid</option>
                    <option value="Partial">Partial</option>
                    <option value="Unpaid">Unpaid</option>
                  </select>
                </div>
                {editingSale ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Transaction Status</label>
                    <select
                      value={sForm.transaction_status}
                      onChange={(e) => setSForm({ ...sForm, transaction_status: e.target.value as any })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                    >
                      <option value="Pending">Pending</option>
                      <option value="Verified">Verified</option>
                      <option value="Returned">Returned</option>
                      <option value="Cancelled">Cancelled</option>
                    </select>
                  </div>
                ) : (
                  <div className="flex items-end pb-2">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-emerald-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sForm.verify_now}
                        onChange={(e) => setSForm({ ...sForm, verify_now: e.target.checked })}
                      />
                      Verify Referral Immediately
                    </label>
                  </div>
                )}
              </div>

              {!editingSale && (
                <label className="flex items-start gap-2 bg-indigo-50 border border-indigo-200 rounded-lg p-3 text-xs text-indigo-950 cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={sForm.is_genuine_referral}
                    onChange={(e) => setSForm({ ...sForm, is_genuine_referral: e.target.checked })}
                    className="mt-0.5"
                  />
                  <span>
                    I confirm this customer was genuinely referred by the selected plumber (not an independent walk-in or unassigned shop customer).
                  </span>
                </label>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={sForm.notes}
                  onChange={(e) => setSForm({ ...sForm, notes: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSaleModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 rounded-lg bg-navy-800 hover:bg-navy-900 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Saving...' : editingSale ? 'Update Sale' : 'Save Referred Sale'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Approve / Reject Redemption Modal */}
      {reviewModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-xl overflow-hidden">
            <div className="bg-navy-900 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base">
                {reviewModal.action} Reward Redemption
              </h3>
              <button onClick={() => setReviewModal(null)} className="text-slate-300 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleReviewRedemption} className="p-6 space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-sm space-y-1">
                <div className="font-bold text-slate-900">
                  {reviewModal.item.plumber_name} ({reviewModal.item.plumber_code})
                </div>
                <div className="text-xs text-slate-600">
                  Milestone: <strong>{reviewModal.item.milestone_title}</strong>
                </div>
                <div className="text-xs text-slate-600">
                  Points: <strong>{formatNumber(reviewModal.item.required_points)} pts</strong> • Shopping Credit:{' '}
                  <strong className="text-emerald-700">{formatRs(reviewModal.item.reward_value, currencySymbol)}</strong>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Admin Notes</label>
                <textarea
                  rows={3}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder="Enter approval/payout details or rejection reason..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewModal(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className={`px-5 py-2 rounded-lg text-white text-sm font-semibold cursor-pointer ${
                    reviewModal.action === 'Approve' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {busy ? 'Processing...' : `Confirm ${reviewModal.action}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deletingPlumber && (
        <DeletePlumberWarningModal
          plumber={deletingPlumber}
          currencySymbol={currencySymbol}
          busy={busy}
          onClose={() => setDeletingPlumber(null)}
          onConfirm={handleConfirmDeletePlumber}
        />
      )}
    </div>
  );
}

function PlumberFormModal({
  editingPlumber,
  existingPartners,
  pForm,
  setPForm,
  busy,
  onClose,
  onSubmit,
  onFileUpload,
}: {
  editingPlumber: PlumberSummary | null;
  existingPartners: PlumberSummary[];
  pForm: any;
  setPForm: React.Dispatch<React.SetStateAction<any>>;
  busy: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  const selectableReferrers = existingPartners.filter((x) => !editingPlumber || x.id !== editingPlumber.id);
  return (
    <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-xl w-full shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="bg-navy-900 text-white px-6 py-4 flex items-center justify-between">
          <h3 className="font-bold text-base">
            {editingPlumber ? `Edit ${pForm.partner_type || 'Plumber'} (${editingPlumber.plumber_code})` : 'Register New Plumber / Electrician'}
          </h3>
          <button onClick={onClose} className="text-slate-300 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={onSubmit} className="p-6 space-y-4 overflow-y-auto">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center gap-4">
            <PlumberAvatar name={pForm.full_name || 'Plumber'} src={pForm.profile_picture} size="lg" />
            <div className="flex-1 space-y-2">
              <label className="block text-xs font-semibold text-slate-700">Plumber Profile Photo (Upload or Image URL)</label>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-navy-800 hover:bg-navy-900 text-white text-xs font-semibold cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  Upload Photo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={onFileUpload}
                    className="hidden"
                  />
                </label>
                {pForm.profile_picture && (
                  <button
                    type="button"
                    onClick={() => setPForm((prev: any) => ({ ...prev, profile_picture: '' }))}
                    className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer"
                  >
                    Remove Photo
                  </button>
                )}
              </div>
              <input
                type="text"
                value={pForm.profile_picture.startsWith('data:') ? '' : pForm.profile_picture}
                onChange={(e) => setPForm((prev: any) => ({ ...prev, profile_picture: e.target.value }))}
                placeholder="Or paste image URL (https://...)"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Partner Type *</label>
              <select
                value={pForm.partner_type || 'Plumber'}
                onChange={(e) => setPForm({ ...pForm, partner_type: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-semibold"
              >
                <option value="Plumber">Plumber</option>
                <option value="Electrician">Electrician</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={pForm.full_name}
                onChange={(e) => setPForm({ ...pForm, full_name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number *</label>
              <input
                type="text"
                required
                value={pForm.mobile_number}
                onChange={(e) => setPForm({ ...pForm, mobile_number: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-bold text-indigo-950">
                Referred By Existing Plumber / Electrician (Optional • 500 Bonus Pts)
              </label>
              <span className="text-[10px] font-semibold bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-full">
                Unlocks after Rs. 30,000 paid sales
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                value={pForm.referred_by_plumber_id}
                onChange={(e) => {
                  const idVal = e.target.value;
                  const match = selectableReferrers.find((x) => String(x.id) === idVal);
                  setPForm({
                    ...pForm,
                    referred_by_plumber_id: idVal,
                    referred_by_code: match ? match.plumber_code : '',
                  });
                }}
                className="w-full px-3 py-2 border border-indigo-200 rounded-lg text-xs bg-white"
              >
                <option value="">No Referrer (Direct Registration)</option>
                {selectableReferrers.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.plumber_code} — {x.full_name} ({x.partner_type || 'Plumber'})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={pForm.referred_by_code}
                onChange={(e) => {
                  const codeVal = e.target.value;
                  const match = selectableReferrers.find(
                    (x) =>
                      x.plumber_code.toLowerCase() === codeVal.trim().toLowerCase() ||
                      x.referral_code.toLowerCase() === codeVal.trim().toLowerCase()
                  );
                  setPForm({
                    ...pForm,
                    referred_by_code: codeVal,
                    referred_by_plumber_id: match ? String(match.id) : '',
                  });
                }}
                placeholder="Or enter Referrer ID / Ref Code (e.g. PLB-1001)"
                className="w-full px-3 py-2 border border-indigo-200 rounded-lg text-xs font-mono bg-white"
              />
            </div>
            <p className="text-[11px] text-indigo-800">
              When this new Plumber / Electrician achieves <strong>Rs. 30,000</strong> in verified &amp; fully paid shop sales, <strong>500 bonus points</strong> automatically credit to the referrer&apos;s account.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
            <input
              type="text"
              value={pForm.address}
              onChange={(e) => setPForm({ ...pForm, address: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          {!editingPlumber && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Plumber ID (auto if blank)</label>
                <input
                  type="text"
                  value={pForm.plumber_code}
                  onChange={(e) => setPForm({ ...pForm, plumber_code: e.target.value })}
                  placeholder="e.g. PLB-1007"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Referral Code (auto if blank)</label>
                <input
                  type="text"
                  value={pForm.referral_code}
                  onChange={(e) => setPForm({ ...pForm, referral_code: e.target.value })}
                  placeholder="e.g. REF-1007"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Account Status</label>
              <select
                value={pForm.account_status}
                onChange={(e) => setPForm({ ...pForm, account_status: e.target.value as PlumberAccountStatus })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="Suspended">Suspended</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Registration Date</label>
              <input
                type="date"
                disabled={Boolean(editingPlumber)}
                value={pForm.registration_date}
                onChange={(e) => setPForm({ ...pForm, registration_date: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-100"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Portal Username {!editingPlumber && '*'}
              </label>
              <input
                type="text"
                required={!editingPlumber}
                disabled={Boolean(editingPlumber)}
                value={pForm.username}
                onChange={(e) => setPForm({ ...pForm, username: e.target.value })}
                placeholder="e.g. bilal"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {editingPlumber ? 'Reset Password (optional)' : 'Portal Password *'}
              </label>
              <input
                type="password"
                required={!editingPlumber}
                minLength={6}
                value={pForm.password}
                onChange={(e) => setPForm({ ...pForm, password: e.target.value })}
                placeholder={editingPlumber ? 'Leave blank to keep unchanged' : 'Min 6 characters'}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
            <input
              type="text"
              value={pForm.notes}
              onChange={(e) => setPForm({ ...pForm, notes: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 rounded-lg bg-navy-800 hover:bg-navy-900 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Saving...' : editingPlumber ? 'Save Changes' : 'Register Plumber'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
