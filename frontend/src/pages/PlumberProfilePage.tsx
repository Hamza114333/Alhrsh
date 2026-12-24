import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Calendar,
  Camera,
  CheckCircle2,
  CreditCard,
  Edit3,
  Gift,
  Lock,
  MapPin,
  Phone,
  RotateCcw,
  ShieldCheck,
  Trash2,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../api';
import { useAppStore } from '../store/appStore';
import {
  DeletePlumberWarningModal,
  MembershipBadge,
  PartialReturnModal,
  PlumberAvatar,
  PlumberMonthlySalesChart,
  PlumberPeriodPoint,
  PlumberYearlySalesChart,
  TIER_STYLES,
  formatMonthLabel,
  formatNumber,
  formatRs,
  resizeImageToDataUrl,
} from '../components/LoyaltyHelpers';
import { MembershipTierInfo, PlumberSummary, PointsLedgerEntry, RecruitSummary, ReferredSale, RewardRedemption } from '../types';

interface Props {
  plumberId: number;
  currencySymbol?: string;
  scrollToAnalytics?: boolean;
  onBack: () => void;
  onEditPlumber?: (p: PlumberSummary) => void;
}

interface PlumberAnalytics {
  yearlySeries: PlumberPeriodPoint[];
  availableYears: string[];
  monthlyByYear: Record<string, PlumberPeriodPoint[]>;
  allActiveMonths: PlumberPeriodPoint[];
  summary: {
    best_month: PlumberPeriodPoint | null;
    best_year: PlumberPeriodPoint | null;
    avg_monthly_sales: number;
    avg_invoice_value: number;
    active_months_count: number;
    total_valid_invoices: number;
    total_pending_invoices: number;
    total_reversed_invoices: number;
    first_sale_date: string | null;
    last_sale_date: string | null;
    top_customers: Array<{
      customer_name: string;
      customer_mobile: string;
      invoices: number;
      verified_sales: number;
      last_date: string;
    }>;
  };
}

interface ProfileResponse {
  plumber: PlumberSummary;
  referredBy?: {
    id: number;
    plumber_code: string;
    referral_code: string;
    full_name: string;
    partner_type?: 'Plumber' | 'Electrician';
    mobile_number?: string;
  } | null;
  recruits?: RecruitSummary[];
  tierInfo: MembershipTierInfo;
  stats: {
    total_referred_sales: number;
    total_customers: number;
    total_earned_points: number;
    available_points: number;
    redeemed_points: number;
    total_reward_value: number;
    current_month_sales: number;
    current_month_earned_points: number;
    carry_forward_sales: number;
    recruit_bonus_points_earned?: number;
    recruits_count?: number;
    recruits_unlocked_count?: number;
  };
  analytics?: PlumberAnalytics | null;
  transactions: ReferredSale[];
  redemptions: RewardRedemption[];
  ledger: PointsLedgerEntry[];
}

export default function PlumberProfilePage({
  plumberId,
  currencySymbol = 'Rs.',
  scrollToAnalytics = false,
  onBack,
  onEditPlumber,
}: Props) {
  const { user } = useAppStore();
  const isAdmin = user?.role === 'Admin';
  const analyticsSectionRef = useRef<HTMLDivElement | null>(null);
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [activeSubTab, setActiveSubTab] = useState<'transactions' | 'redemptions' | 'ledger'>('transactions');
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [chartMetric, setChartMetric] = useState<'sales' | 'points'>('sales');
  const [focusedMonth, setFocusedMonth] = useState<string | null>(null);
  const [returningSale, setReturningSale] = useState<ReferredSale | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingBusy, setDeletingBusy] = useState(false);

  async function loadProfile() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<ProfileResponse>(`/api/loyalty/plumbers/${plumberId}`);
      setData(res);
      if (res.analytics?.availableYears?.length) {
        setSelectedYear((prev) => (prev && (prev === 'ALL' || res.analytics!.availableYears.includes(prev)) ? prev : res.analytics!.availableYears[0]));
      }
      setFocusedMonth(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load plumber profile');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
  }, [plumberId]);

  useEffect(() => {
    if (scrollToAnalytics && isAdmin && data?.analytics && analyticsSectionRef.current) {
      analyticsSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [scrollToAnalytics, isAdmin, data?.analytics]);

  async function handleStatusToggle(nextStatus: 'Active' | 'Suspended' | 'Inactive') {
    setError('');
    setMsg('');
    try {
      await apiFetch(`/api/loyalty/plumbers/${plumberId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ account_status: nextStatus }),
      });
      setMsg(`Account status updated to ${nextStatus}`);
      await loadProfile();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleVerifySale(saleId: number) {
    setBusyId(saleId);
    setError('');
    setMsg('');
    try {
      await apiFetch(`/api/loyalty/sales/${saleId}/verify`, { method: 'POST' });
      setMsg('Referral verified and points recalculated.');
      await loadProfile();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleReverseSale(saleId: number, status: 'Cancelled' | 'Returned') {
    setBusyId(saleId);
    setError('');
    setMsg('');
    try {
      await apiFetch(`/api/loyalty/sales/${saleId}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      setMsg(`Invoice marked as ${status} and points reversed.`);
      await loadProfile();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkSalePaid(tx: ReferredSale) {
    setBusyId(tx.id);
    setError('');
    setMsg('');
    try {
      await apiFetch(`/api/loyalty/sales/${tx.id}/mark-paid`, {
        method: 'POST',
        body: JSON.stringify({ payment_method: 'Cash' }),
      });
      setMsg(`Full customer payment marked Paid for ${tx.invoice_number} — points updated.`);
      await loadProfile();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteOwnProfile() {
    setDeletingBusy(true);
    setError('');
    try {
      await apiFetch(`/api/loyalty/plumbers/${plumberId}`, { method: 'DELETE' });
      setConfirmDeleteOpen(false);
      onBack();
    } catch (err: any) {
      setError(err.message || 'Failed to delete plumber');
    } finally {
      setDeletingBusy(false);
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setMsg('');
    try {
      const dataUrl = await resizeImageToDataUrl(file, 320);
      await apiFetch(`/api/loyalty/plumbers/${plumberId}`, {
        method: 'PUT',
        body: JSON.stringify({ profile_picture: dataUrl }),
      });
      setMsg('Plumber profile photo updated.');
      await loadProfile();
    } catch (err: any) {
      setError(err.message || 'Failed to update photo');
    }
  }

  if (loading && !data) {
    return <div className="p-6 text-sm text-slate-500">Loading plumber profile...</div>;
  }

  if (!data) {
    return (
      <div className="space-y-4">
        <button onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-blue-700 hover:underline cursor-pointer">
          <ArrowLeft className="w-4 h-4" /> Back to All Plumbers
        </button>
        <div className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl text-sm">{error || 'Profile not found'}</div>
      </div>
    );
  }

  const { plumber, referredBy, recruits = [], tierInfo, stats, transactions, redemptions, ledger } = data;
  const tierStyle = TIER_STYLES[plumber.membership_level] || TIER_STYLES.Bronze;

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to All Plumbers
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {onEditPlumber && (
            <button
              onClick={() => onEditPlumber(plumber)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Profile
            </button>
          )}
          {plumber.account_status === 'Active' ? (
            <button
              onClick={() => handleStatusToggle('Suspended')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-semibold cursor-pointer"
            >
              <UserX className="w-3.5 h-3.5" />
              Suspend Account
            </button>
          ) : (
            <button
              onClick={() => handleStatusToggle('Active')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              Activate Account
            </button>
          )}
          <button
            onClick={() => setConfirmDeleteOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer shadow-2xs"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">{error}</div>}
      {msg && <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl text-sm">{msg}</div>}

      {/* Hero Profile + Personal Information */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className={`rounded-2xl bg-gradient-to-br ${tierStyle.card} p-6 shadow-md flex flex-col justify-between`}>
          <div className="flex items-start gap-4">
            <div className="relative group shrink-0">
              <PlumberAvatar name={plumber.full_name} src={plumber.profile_picture} size="lg" />
              <label
                title="Upload / Change Photo"
                className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-white text-navy-900 shadow-md border border-slate-200 flex items-center justify-center cursor-pointer hover:bg-blue-50 transition"
              >
                <Camera className="w-3.5 h-3.5" />
                <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
              </label>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono bg-white/15 px-2 py-0.5 rounded">{plumber.plumber_code}</span>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                    plumber.account_status === 'Active'
                      ? 'bg-emerald-400/20 text-emerald-100 border border-emerald-300/40'
                      : 'bg-red-400/20 text-red-100 border border-red-300/40'
                  }`}
                >
                  {plumber.account_status}
                </span>
              </div>
              <h2 className="text-xl font-bold mt-1.5 truncate">{plumber.full_name}</h2>
              <p className="text-xs text-white/80 mt-0.5 flex items-center gap-1">
                <Phone className="w-3 h-3" /> {plumber.mobile_number}
              </p>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-white/15 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-white/80 uppercase tracking-wide font-semibold">Current Level</span>
              <span className="font-bold text-sm">{plumber.membership_level.toUpperCase()} MEMBER</span>
            </div>
            {tierInfo.nextLevel ? (
              <>
                <div className="w-full bg-black/25 h-2 rounded-full overflow-hidden">
                  <div className="bg-white h-full rounded-full transition-all" style={{ width: `${tierInfo.progressPct}%` }} />
                </div>
                <div className="text-[11px] text-white/85 flex justify-between">
                  <span>{formatRs(tierInfo.lifetimeSales, currencySymbol)}</span>
                  <span>
                    {formatRs(tierInfo.remainingToNext, currencySymbol)} to {tierInfo.nextLevel}
                  </span>
                </div>
              </>
            ) : (
              <div className="text-xs text-white/90 font-medium">Top Platinum Tier Achieved</div>
            )}
          </div>
        </div>

        {/* Personal Info Grid */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-xs">
          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-4">Personal Information</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
            <div>
              <div className="text-xs text-slate-400">Full Name</div>
              <div className="font-semibold text-slate-900 mt-0.5">{plumber.full_name}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Mobile Number</div>
              <div className="font-semibold text-slate-900 mt-0.5">{plumber.mobile_number}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Plumber ID</div>
              <div className="font-mono font-bold text-navy-900 mt-0.5">{plumber.plumber_code}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Referral Code</div>
              <div className="font-mono font-bold text-blue-700 mt-0.5">{plumber.referral_code}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Registration Date</div>
              <div className="font-medium text-slate-800 mt-0.5">{plumber.registration_date}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Membership Level</div>
              <div className="mt-1">
                <MembershipBadge level={plumber.membership_level} size="md" />
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Account Status</div>
              <div className="mt-1">
                <span
                  className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                    plumber.account_status === 'Active'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : plumber.account_status === 'Suspended'
                        ? 'bg-red-50 text-red-700 border border-red-200'
                        : 'bg-slate-100 text-slate-700 border border-slate-300'
                  }`}
                >
                  {plumber.account_status}
                </span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Portal Username</div>
              <div className="font-mono text-slate-700 mt-0.5">{plumber.username || '-'}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Partner Category</div>
              <div className="font-semibold text-indigo-800 mt-0.5">{plumber.partner_type || 'Plumber'}</div>
            </div>
            {referredBy && (
              <div className="sm:col-span-2 lg:col-span-3 bg-indigo-50/70 border border-indigo-200 rounded-xl px-3.5 py-2.5">
                <div className="text-[11px] font-bold text-indigo-900 uppercase tracking-wide flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5 text-indigo-600" />
                  Referred / Introduced By Existing Partner
                </div>
                <div className="text-xs text-indigo-950 mt-1 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>{referredBy.full_name}</strong> ({referredBy.plumber_code} • {referredBy.partner_type || 'Plumber'})
                  </span>
                  {plumber.referral_bonus_credited ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                      +500 Pts Bonus Unlocked ({plumber.referral_bonus_credited_at || 'Credited'})
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold text-[11px]">
                      {formatRs(Math.max(0, 30000 - Number(stats.total_referred_sales || 0)), currencySymbol)} more sales to unlock 500 pts for {referredBy.plumber_code}
                    </span>
                  )}
                </div>
              </div>
            )}
            <div className="sm:col-span-2 lg:col-span-4">
              <div className="text-xs text-slate-400 flex items-center gap-1">
                <MapPin className="w-3 h-3" /> Address
              </div>
              <div className="font-medium text-slate-800 mt-0.5">{plumber.address || 'No address recorded'}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Performance Statistics (All Required Metrics + Partner Referral Bonus) */}
      <div>
        <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-3">Performance Statistics</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500">Total Referred Sales</div>
            <div className="text-xl font-bold text-navy-900 mt-1">{formatRs(stats.total_referred_sales, currencySymbol)}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Active tier sales: {formatRs(tierInfo.lifetimeSales, currencySymbol)}
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500">Total Customers</div>
            <div className="text-xl font-bold text-slate-900 mt-1">{formatNumber(stats.total_customers)}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">Verified referrals</div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500">Total Earned Points</div>
            <div className="text-xl font-bold text-blue-700 mt-1">{formatNumber(stats.total_earned_points)} pts</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Sales: {formatNumber(Math.max(0, Number(stats.total_earned_points || 0) - Number(stats.recruit_bonus_points_earned || 0)))} + Bonus: {formatNumber(stats.recruit_bonus_points_earned || 0)}
            </div>
          </div>
          <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-200">
            <div className="text-xs text-emerald-800 font-medium">Available Points</div>
            <div className="text-xl font-bold text-emerald-900 mt-1">{formatNumber(stats.available_points)} pts</div>
            <div className="text-[11px] text-emerald-700 mt-0.5">Credit: {formatRs(stats.available_points, currencySymbol)}</div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500">Redeemed Points</div>
            <div className="text-xl font-bold text-amber-700 mt-1">{formatNumber(stats.redeemed_points)} pts</div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500">Total Reward Value</div>
            <div className="text-xl font-bold text-slate-900 mt-1">{formatRs(stats.total_reward_value, currencySymbol)}</div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500 flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-blue-600" /> Current Month Sales
            </div>
            <div className="text-xl font-bold text-slate-900 mt-1">{formatRs(stats.current_month_sales, currencySymbol)}</div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-500 flex items-center gap-1">
              <Wallet className="w-3.5 h-3.5 text-indigo-600" /> Current Month Points
            </div>
            <div className="text-xl font-bold text-indigo-700 mt-1">{formatNumber(stats.current_month_earned_points)} pts</div>
          </div>
          <div className="bg-indigo-50 p-4 rounded-xl border border-indigo-200">
            <div className="text-xs text-indigo-800 font-semibold flex items-center gap-1">
              <UserPlus className="w-3.5 h-3.5 text-indigo-600" /> Plumbers Registered
            </div>
            <div className="text-xl font-extrabold text-indigo-950 mt-1">
              {formatNumber(stats.recruits_count ?? recruits.length)}
            </div>
            <div className="text-[11px] text-indigo-700 mt-0.5">
              {formatNumber(stats.recruits_unlocked_count ?? recruits.filter((r) => r.bonus_credited).length)} completed Rs. 30,000
            </div>
          </div>
          <div className="bg-gradient-to-br from-indigo-50 to-emerald-50 p-4 rounded-xl border border-emerald-200">
            <div className="text-xs text-emerald-800 font-semibold flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-emerald-600" /> Recruit Bonus Points
            </div>
            <div className="text-xl font-extrabold text-emerald-800 mt-1">
              +{formatNumber(stats.recruit_bonus_points_earned || 0)} pts
            </div>
            <div className="text-[11px] text-emerald-700 mt-0.5">
              From registered Plumbers/Electricians
            </div>
          </div>
        </div>
      </div>

      {/* Partner Recruitment / Referral Bonus (Always visible on profile: 500 Pts per Rs. 30,000 recruit) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-600" />
              Plumbers &amp; Electricians Registered By {plumber.full_name} ({recruits.length})
            </h3>
            <p className="text-xs text-slate-500">
              500 bonus points credit automatically when a registered partner reaches Rs. 30,000 in verified &amp; fully paid shop sales.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-bold">
              Registered: {formatNumber(recruits.length)} Partner(s)
            </span>
            <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
              Points From Registrations: +{formatNumber(stats.recruit_bonus_points_earned || 0)} pts
            </span>
          </div>
        </div>
        {recruits.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {recruits.map((rec) => (
              <div key={rec.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 text-sm">{rec.full_name}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {rec.plumber_code} • {rec.partner_type} • Reg: {rec.registration_date}
                    </div>
                  </div>
                  {rec.bonus_credited ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold shrink-0">
                      +{rec.bonus_points} Pts Credited
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold shrink-0">
                      {rec.progress_pct}% to 30k
                    </span>
                  )}
                </div>
                <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${rec.bonus_credited ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                    style={{ width: `${rec.progress_pct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-600">
                  <span>{formatRs(rec.lifetime_referred_sales, currencySymbol)} verified paid</span>
                  <span>
                    {rec.bonus_credited
                      ? `Unlocked ${rec.bonus_credited_at || ''}`
                      : `${formatRs(rec.remaining_to_threshold, currencySymbol)} to 30k`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-xs text-slate-500">
            No new Plumbers or Electricians have been registered under <strong>{plumber.plumber_code}</strong> yet. When registering a new partner, select <strong>{plumber.plumber_code}</strong> in &ldquo;Referred By Existing Plumber / Electrician&rdquo; so they appear here.
          </div>
        )}
      </div>

      {/* Strictly Admin-Only Sales Analytics (Month-wise & Year-wise Graphs) */}
      {isAdmin && data.analytics && (() => {
        const analytics = data.analytics;
        const activeYear = selectedYear || analytics.availableYears[0] || String(new Date().getFullYear());
        const monthlySeries =
          activeYear === 'ALL' ? analytics.allActiveMonths : analytics.monthlyByYear[activeYear] || [];
        const focusedTransactions = focusedMonth
          ? transactions.filter((t) => String(t.invoice_date || '').startsWith(focusedMonth))
          : [];

        return (
          <div ref={analyticsSectionRef} className="space-y-4 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-navy-800" />
                  Plumber Sales History &amp; Performance Graphs
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-navy-900 text-white normal-case">
                    <Lock className="w-2.5 h-2.5" /> Admin Only
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Month-wise and year-wise referred sales volume, points earned, and exact sale dates for {plumber.full_name}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setChartMetric('sales')}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      chartMetric === 'sales' ? 'bg-navy-800 text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Sales ({currencySymbol})
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMetric('points')}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      chartMetric === 'points' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Points Earned
                  </button>
                </div>
                <select
                  value={activeYear}
                  onChange={(e) => {
                    setSelectedYear(e.target.value);
                    setFocusedMonth(null);
                  }}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold bg-white text-slate-800"
                >
                  {analytics.availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      Year {yr} (12 Months)
                    </option>
                  ))}
                  <option value="ALL">All Months Timeline</option>
                </select>
              </div>
            </div>

            {/* Admin Executive Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <div className="text-[11px] text-slate-500">Best Month</div>
                <div className="text-sm font-bold text-navy-900 mt-0.5">
                  {analytics.summary.best_month ? formatMonthLabel(analytics.summary.best_month.month || '') : 'N/A'}
                </div>
                <div className="text-[11px] text-emerald-700 font-semibold">
                  {analytics.summary.best_month ? formatRs(analytics.summary.best_month.sales, currencySymbol) : '-'}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <div className="text-[11px] text-slate-500">Best Year</div>
                <div className="text-sm font-bold text-navy-900 mt-0.5">
                  {analytics.summary.best_year ? analytics.summary.best_year.year : 'N/A'}
                </div>
                <div className="text-[11px] text-blue-700 font-semibold">
                  {analytics.summary.best_year ? formatRs(analytics.summary.best_year.sales, currencySymbol) : '-'}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <div className="text-[11px] text-slate-500">Avg Monthly Sale</div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {formatRs(analytics.summary.avg_monthly_sales, currencySymbol)}
                </div>
                <div className="text-[11px] text-slate-400">{analytics.summary.active_months_count} active month(s)</div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <div className="text-[11px] text-slate-500">Avg Per Invoice</div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {formatRs(analytics.summary.avg_invoice_value, currencySymbol)}
                </div>
                <div className="text-[11px] text-slate-400">{analytics.summary.total_valid_invoices} valid invoice(s)</div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 col-span-2 sm:col-span-1">
                <div className="text-[11px] text-slate-500 flex items-center gap-1">
                  <Calendar className="w-3 h-3" /> Active Date Span
                </div>
                <div className="text-xs font-bold text-slate-900 mt-1">
                  {analytics.summary.first_sale_date || 'N/A'}
                </div>
                <div className="text-[11px] text-slate-500">to {analytics.summary.last_sale_date || 'N/A'}</div>
              </div>
            </div>

            {/* Dual Graphs: Month-Wise & Year-Wise */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="lg:col-span-2 rounded-xl border border-slate-200 p-4 bg-slate-50/40">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                      Month-Wise Sales Graph ({activeYear === 'ALL' ? 'All Months' : activeYear})
                    </h4>
                    <p className="text-[11px] text-slate-400">Click any month bar to inspect sales from that month</p>
                  </div>
                  {focusedMonth && (
                    <button
                      type="button"
                      onClick={() => setFocusedMonth(null)}
                      className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      Clear filter ({formatMonthLabel(focusedMonth)})
                    </button>
                  )}
                </div>
                <PlumberMonthlySalesChart
                  data={monthlySeries}
                  metric={chartMetric}
                  currencySymbol={currencySymbol}
                  onSelectPeriod={(p) => p.month && setFocusedMonth(p.month)}
                />
              </div>

              <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/40">
                <div className="mb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-800">Year-Wise Sales Graph</h4>
                  <p className="text-[11px] text-slate-400">Annual verified &amp; pending referred sales</p>
                </div>
                <PlumberYearlySalesChart data={analytics.yearlySeries} currencySymbol={currencySymbol} />
              </div>
            </div>

            {/* Focused Month Drill-down (shows exact sales & dates when a bar is clicked) */}
            {focusedMonth && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4">
                <div className="text-xs font-bold text-navy-900 mb-2">
                  Sales Recorded in {formatMonthLabel(focusedMonth)} ({focusedTransactions.length} invoice(s))
                </div>
                {focusedTransactions.length === 0 ? (
                  <div className="text-xs text-slate-500">No invoices recorded in {formatMonthLabel(focusedMonth)}.</div>
                ) : (
                  <div className="overflow-x-auto bg-white rounded-lg border border-blue-100">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-100 text-slate-600 uppercase">
                        <tr>
                          <th className="px-3 py-2 text-left">Date</th>
                          <th className="px-3 py-2 text-left">Invoice #</th>
                          <th className="px-3 py-2 text-left">Customer</th>
                          <th className="px-3 py-2 text-right">Eligible Sale</th>
                          <th className="px-3 py-2 text-right">Points</th>
                          <th className="px-3 py-2 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {focusedTransactions.map((ft) => (
                          <tr key={ft.id}>
                            <td className="px-3 py-2 font-medium text-slate-700">{ft.invoice_date}</td>
                            <td className="px-3 py-2 font-semibold text-navy-900">{ft.invoice_number}</td>
                            <td className="px-3 py-2 text-slate-700">{ft.customer_name}</td>
                            <td className="px-3 py-2 text-right font-semibold">{formatRs(ft.eligible_sales_amount, currencySymbol)}</td>
                            <td className="px-3 py-2 text-right font-bold text-blue-700">+{formatNumber(ft.points_earned)}</td>
                            <td className="px-3 py-2 text-center">{ft.transaction_status} / {ft.payment_status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Year-wise Summary Table & Top Customers */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase text-slate-700">
                  Year-Wise Sales Summary
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-100 text-slate-600 uppercase">
                      <tr>
                        <th className="px-3 py-2 text-left">Year</th>
                        <th className="px-3 py-2 text-right">Invoices</th>
                        <th className="px-3 py-2 text-right">Verified Sales</th>
                        <th className="px-3 py-2 text-right">Pending</th>
                        <th className="px-3 py-2 text-right">Points</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {analytics.yearlySeries.map((y) => (
                        <tr key={y.year} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-bold text-navy-900">{y.year}</td>
                          <td className="px-3 py-2 text-right">{y.invoices}</td>
                          <td className="px-3 py-2 text-right font-semibold text-emerald-700">{formatRs(y.sales, currencySymbol)}</td>
                          <td className="px-3 py-2 text-right text-amber-700">{formatRs(y.pending_sales, currencySymbol)}</td>
                          <td className="px-3 py-2 text-right font-bold text-blue-700">+{formatNumber(y.earned_points)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase text-slate-700">
                  Top Referred Customers
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-100 text-slate-600 uppercase">
                      <tr>
                        <th className="px-3 py-2 text-left">Customer</th>
                        <th className="px-3 py-2 text-right">Bills</th>
                        <th className="px-3 py-2 text-right">Verified Sales</th>
                        <th className="px-3 py-2 text-right">Last Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {analytics.summary.top_customers.map((c, idx) => (
                        <tr key={`${c.customer_name}-${idx}`} className="hover:bg-slate-50">
                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-900">{c.customer_name}</div>
                            {c.customer_mobile && <div className="text-[10px] text-slate-400">{c.customer_mobile}</div>}
                          </td>
                          <td className="px-3 py-2 text-right">{c.invoices}</td>
                          <td className="px-3 py-2 text-right font-semibold text-navy-900">{formatRs(c.verified_sales, currencySymbol)}</td>
                          <td className="px-3 py-2 text-right text-slate-500">{c.last_date}</td>
                        </tr>
                      ))}
                      {analytics.summary.top_customers.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-3 py-4 text-center text-slate-400">
                            No referred customer sales yet
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Sub-tabs: Transaction History, Redemptions, Points Ledger */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
          <div className="flex gap-2">
            <button
              onClick={() => setActiveSubTab('transactions')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                activeSubTab === 'transactions' ? 'bg-navy-800 text-white' : 'text-slate-600 hover:bg-slate-200'
              }`}
            >
              Transaction History ({transactions.length})
            </button>
            <button
              onClick={() => setActiveSubTab('redemptions')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                activeSubTab === 'redemptions' ? 'bg-navy-800 text-white' : 'text-slate-600 hover:bg-slate-200'
              }`}
            >
              Reward Redemptions ({redemptions.length})
            </button>
            <button
              onClick={() => setActiveSubTab('ledger')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                activeSubTab === 'ledger' ? 'bg-navy-800 text-white' : 'text-slate-600 hover:bg-slate-200'
              }`}
            >
              Points Audit Ledger ({ledger.length})
            </button>
          </div>
        </div>

        {activeSubTab === 'transactions' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-navy-900 text-white text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Invoice #</th>
                  <th className="px-4 py-3 text-left">Customer Name</th>
                  <th className="px-4 py-3 text-left">Invoice Date</th>
                  <th className="px-4 py-3 text-right">Invoice Amount</th>
                  <th className="px-4 py-3 text-right">Eligible Sales</th>
                  <th className="px-4 py-3 text-right">Points Earned</th>
                  <th className="px-4 py-3 text-center">Transaction Status</th>
                  <th className="px-4 py-3 text-center">Payment Status</th>
                  <th className="px-4 py-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-semibold text-navy-900">{tx.invoice_number}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{tx.customer_name}</div>
                      {tx.customer_mobile && <div className="text-xs text-slate-400">{tx.customer_mobile}</div>}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{tx.invoice_date}</td>
                    <td className="px-4 py-3 text-right">{formatRs(tx.total_invoice_amount, currencySymbol)}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900">
                      <div>{formatRs(tx.eligible_sales_amount, currencySymbol)}</div>
                      {Number(tx.returned_amount || 0) > 0 && (
                        <div className="text-[11px] font-semibold text-red-600">
                          Returned: -{formatRs(tx.returned_amount, currencySymbol)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-blue-700">
                      <div>{tx.points_earned > 0 ? `+${formatNumber(tx.points_earned)}` : '0'}</div>
                      {tx.payment_status !== 'Paid' && (tx.transaction_status === 'Verified' || tx.transaction_status === 'Pending') && (
                        <div className="text-[10px] font-medium text-amber-700">Awaiting full payment</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${
                          tx.transaction_status === 'Verified'
                            ? 'bg-emerald-50 text-emerald-700'
                            : tx.transaction_status === 'Pending'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {tx.transaction_status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${
                          tx.payment_status === 'Paid'
                            ? 'bg-emerald-50 text-emerald-700'
                            : tx.payment_status === 'Partial'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {tx.payment_status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <div className="inline-flex items-center gap-1">
                        {tx.payment_status !== 'Paid' && (tx.transaction_status === 'Verified' || tx.transaction_status === 'Pending') && (
                          <button
                            disabled={busyId === tx.id}
                            onClick={() => handleMarkSalePaid(tx)}
                            title="Mark Full Customer Payment Received & Credit Points"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 text-[11px] font-semibold cursor-pointer"
                          >
                            <CreditCard className="w-3 h-3" /> Paid
                          </button>
                        )}
                        {tx.transaction_status === 'Pending' && (
                          <button
                            disabled={busyId === tx.id}
                            onClick={() => handleVerifySale(tx.id)}
                            title="Verify Referral"
                            className="p-1.5 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {(tx.transaction_status === 'Verified' || tx.transaction_status === 'Pending') && (
                          <>
                            {Number(tx.eligible_sales_amount || 0) > 0 && (
                              <button
                                disabled={busyId === tx.id}
                                onClick={() => setReturningSale(tx)}
                                title="Partial / Leftover Goods Return (Deduct from Plumber Account)"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100 text-[11px] font-semibold cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" /> Return
                              </button>
                            )}
                            <button
                              disabled={busyId === tx.id}
                              onClick={() => handleReverseSale(tx.id, 'Returned')}
                              title="Full Return & Reverse All Points"
                              className="p-1.5 rounded bg-amber-50 text-amber-700 hover:bg-amber-100 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              disabled={busyId === tx.id}
                              onClick={() => handleReverseSale(tx.id, 'Cancelled')}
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
                {transactions.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                      No referred transactions recorded for this plumber yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeSubTab === 'redemptions' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-100 text-slate-700 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Requested At</th>
                  <th className="px-4 py-3 text-left">Milestone</th>
                  <th className="px-4 py-3 text-right">Points</th>
                  <th className="px-4 py-3 text-right">Reward Value</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-left">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {redemptions.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 text-slate-600">{r.requested_at}</td>
                    <td className="px-4 py-3 font-medium text-slate-900 flex items-center gap-1.5">
                      <Gift className="w-4 h-4 text-blue-600" />
                      {r.milestone_title}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">{formatNumber(r.required_points)} pts</td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700">{formatRs(r.reward_value, currencySymbol)}</td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${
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
                    <td className="px-4 py-3 text-xs text-slate-600">{r.admin_notes || r.plumber_notes || '-'}</td>
                  </tr>
                ))}
                {redemptions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No reward redemption requests yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeSubTab === 'ledger' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-100 text-slate-700 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Date / Time</th>
                  <th className="px-4 py-3 text-left">Type</th>
                  <th className="px-4 py-3 text-right">Points</th>
                  <th className="px-4 py-3 text-left">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledger.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2.5 text-xs text-slate-500">{l.created_at}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold ${
                          l.entry_type === 'EARN'
                            ? 'bg-emerald-50 text-emerald-700'
                            : l.entry_type === 'RECRUIT_BONUS'
                              ? 'bg-indigo-50 text-indigo-700'
                              : l.entry_type === 'REDEEM'
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-red-50 text-red-700'
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {l.entry_type}
                      </span>
                    </td>
                    <td className={`px-4 py-2.5 text-right font-bold ${l.points >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                      {l.points >= 0 ? `+${formatNumber(l.points)}` : formatNumber(l.points)}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{l.description}</td>
                  </tr>
                ))}
                {ledger.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                      No ledger entries recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {returningSale && (
        <PartialReturnModal
          sale={returningSale}
          currencySymbol={currencySymbol}
          onClose={() => setReturningSale(null)}
          onSubmitted={async (res) => {
            setReturningSale(null);
            setMsg(
              `Deducted ${formatRs(res.returned_amount, currencySymbol)} leftover return from ${plumber.full_name}'s account (Net sale: ${formatRs(
                res.net_eligible_sales,
                currencySymbol
              )}).`
            );
            await loadProfile();
          }}
        />
      )}

      {confirmDeleteOpen && (
        <DeletePlumberWarningModal
          plumber={plumber}
          currencySymbol={currencySymbol}
          busy={deletingBusy}
          onClose={() => setConfirmDeleteOpen(false)}
          onConfirm={handleDeleteOwnProfile}
        />
      )}
    </div>
  );
}
