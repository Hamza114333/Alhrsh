import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  Crown,
  Gift,
  Lock,
  Receipt,
  Sparkles,
  TrendingUp,
  Unlock,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../api';
import {
  MembershipBadge,
  PlumberAvatar,
  PlumberMonthlySalesChart,
  PlumberPeriodPoint,
  PointsSlabSimulator,
  TIER_SLABS,
  TIER_STYLES,
  TierRateCardsStrip,
  formatNumber,
  formatRs,
  resizeImageToDataUrl,
} from '../components/LoyaltyHelpers';
import {
  MembershipLevel,
  MembershipTierInfo,
  PlumberSummary,
  PointsLedgerEntry,
  RecruitSummary,
  ReferredSale,
  RewardMilestone,
  RewardRedemption,
} from '../types';

interface Props {
  activeSection: 'dashboard' | 'rewards' | 'membership' | 'referrals';
  currencySymbol?: string;
  onNavigateSection: (sec: 'dashboard' | 'rewards' | 'membership' | 'referrals') => void;
}

interface TierDefinition {
  level: MembershipLevel;
  label: string;
  minSales: number;
  maxSales: number | null;
  ratePer100?: number;
  nextLevel: MembershipLevel | null;
  nextThreshold: number | null;
  benefits: string[];
}

interface PortalPayload {
  plumber: PlumberSummary;
  referredBy?: {
    id: number;
    plumber_code: string;
    referral_code: string;
    full_name: string;
    partner_type?: 'Plumber' | 'Electrician';
  } | null;
  recruits?: RecruitSummary[];
  tierInfo: MembershipTierInfo;
  allTiers: TierDefinition[];
  stats: {
    available_points: number;
    shopping_credit_value: number;
    total_earned_points: number;
    redeemed_points: number;
    pending_redemption_points: number;
    lifetime_referred_sales: number;
    tier_qualification_sales?: number;
    carry_forward_sales: number;
    referred_customers_count: number;
    current_month_sales: number;
    current_month_points: number;
    recruit_bonus_points_earned?: number;
    recruits_count?: number;
    recruits_unlocked_count?: number;
  };
  progress: {
    next_reward_points: number;
    next_reward_credit: number;
    next_reward_title: string;
    progress_pct: number;
    points_remaining: number;
    has_next_locked: boolean;
    highlight_unlocked: RewardMilestone | null;
  };
  milestones: RewardMilestone[];
  redemptions: RewardRedemption[];
  sales: ReferredSale[];
  ledger: PointsLedgerEntry[];
}

export default function PlumberPortalPage({ activeSection, currencySymbol = 'Rs.', onNavigateSection }: Props) {
  const [data, setData] = useState<PortalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [redeemTarget, setRedeemTarget] = useState<RewardMilestone | null>(null);
  const [redeemNotes, setRedeemNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [portalChartMetric, setPortalChartMetric] = useState<'sales' | 'points'>('sales');

  const portalMonthlySeries = useMemo<PlumberPeriodPoint[]>(() => {
    const map = new Map<string, PlumberPeriodPoint>();
    for (const s of data?.sales || []) {
      const ym = String(s.invoice_date || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(ym) || s.transaction_status === 'Cancelled' || s.transaction_status === 'Returned') continue;
      if (!map.has(ym)) {
        map.set(ym, {
          month: ym,
          sales: 0,
          pending_sales: 0,
          earned_points: 0,
          redeemed_points: 0,
          invoices: 0,
          verified_invoices: 0,
        });
      }
      const b = map.get(ym)!;
      b.invoices += 1;
      if (s.transaction_status === 'Verified' && s.payment_status === 'Paid') {
        b.sales += Number(s.eligible_sales_amount || 0);
        b.earned_points = Math.round((b.earned_points + Number(s.points_earned || 0)) * 100) / 100;
        b.verified_invoices += 1;
      } else {
        b.pending_sales += Number(s.eligible_sales_amount || 0);
      }
    }
    return Array.from(map.values()).sort((a, b) => (a.month || '').localeCompare(b.month || '')).slice(-12);
  }, [data?.sales]);

  async function loadPortal() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<PortalPayload>('/api/plumber/dashboard');
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Unable to load your loyalty portal');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPortal();
  }, []);

  function copyCode(text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleOwnPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccessMsg('');
    try {
      const dataUrl = await resizeImageToDataUrl(file, 320);
      await apiFetch('/api/plumber/photo', {
        method: 'PUT',
        body: JSON.stringify({ profile_picture: dataUrl }),
      });
      setSuccessMsg('Profile photo updated successfully!');
      await loadPortal();
    } catch (err: any) {
      setError(err.message || 'Failed to upload profile photo');
    }
  }

  async function handleSubmitRedemption(e: React.FormEvent) {
    e.preventDefault();
    if (!redeemTarget) return;
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await apiFetch<{ message: string }>('/api/plumber/redeem', {
        method: 'POST',
        body: JSON.stringify({
          milestone_id: redeemTarget.id,
          plumber_notes: redeemNotes,
        }),
      });
      setSuccessMsg(res.message);
      setRedeemTarget(null);
      setRedeemNotes('');
      await loadPortal();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) {
    return <div className="p-8 text-center text-slate-500 text-sm">Loading your Plumber Loyalty Dashboard...</div>;
  }

  if (!data) {
    return (
      <div className="p-6 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
        {error || 'Plumber profile unavailable.'}
      </div>
    );
  }

  const { plumber, tierInfo, allTiers, stats, progress, milestones, redemptions, sales, ledger } = data;
  const firstName = (plumber.full_name || 'Partner').split(/\s+/)[0];
  const tierStyle = TIER_STYLES[plumber.membership_level] || TIER_STYLES.Bronze;

  return (
    <div className="space-y-6">
      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">{error}</div>}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl text-sm flex items-center justify-between">
          <span className="font-medium">{successMsg}</span>
          <button onClick={() => setSuccessMsg('')} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ==================== PERSONALIZED WELCOME HEADER ==================== */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0b1f3a] via-[#122d52] to-[#1e4682] text-white p-6 shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <PlumberAvatar name={plumber.full_name} src={plumber.profile_picture} size="lg" />
              <label
                title="Upload / Change Your Photo"
                className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-white text-navy-900 shadow-md border border-slate-200 flex items-center justify-center cursor-pointer hover:bg-blue-50 transition"
              >
                <Camera className="w-3.5 h-3.5" />
                <input type="file" accept="image/*" onChange={handleOwnPhotoUpload} className="hidden" />
              </label>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <MembershipBadge level={plumber.membership_level} size="md" />
                <span className="inline-flex items-center gap-1 text-xs font-bold bg-amber-400/20 text-amber-200 border border-amber-300/40 px-2.5 py-0.5 rounded-full">
                  <Zap className="w-3 h-3" /> {tierInfo.ratePer100 ?? 1} pts / Rs. 100
                </span>
                <span className="text-xs font-mono bg-white/15 px-2.5 py-0.5 rounded-full">
                  ID: {plumber.plumber_code}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Welcome Back, {firstName}!</h1>
              <p className="text-sm text-blue-100 mt-1">
                Your active category earns <strong>{tierInfo.ratePer100 ?? 1}</strong> {tierInfo.ratePer100 === 1 ? 'point' : 'points'} per Rs. 100 sale!
              </p>
            </div>
          </div>

          <div className="bg-white/10 backdrop-blur-xs border border-white/20 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-blue-200 font-semibold">Your Referral Code</div>
              <div className="text-lg font-mono font-bold tracking-wider">{plumber.plumber_code}</div>
              <div className="text-[11px] text-blue-200">Alt Code: {plumber.referral_code}</div>
            </div>
            <button
              onClick={() => copyCode(plumber.plumber_code)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white text-navy-900 hover:bg-blue-50 text-xs font-bold cursor-pointer transition"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied!' : 'Copy ID'}
            </button>
          </div>
        </div>
      </div>

      {/* ==================== SECTION: DASHBOARD ==================== */}
      {activeSection === 'dashboard' && (
        <div className="space-y-6">
          {/* Prominent Available Points & Next Reward Progress Card (Section 6) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-2xl bg-gradient-to-br from-emerald-600 via-teal-600 to-navy-900 text-white p-6 sm:p-7 shadow-lg relative overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div>
                  <div className="text-xs font-bold uppercase tracking-widest text-emerald-100 flex items-center gap-1.5">
                    <Coins className="w-4 h-4" />
                    YOUR AVAILABLE POINTS
                  </div>
                  <div className="text-4xl sm:text-5xl font-extrabold tracking-tight mt-2">
                    {formatNumber(stats.available_points)} <span className="text-xl sm:text-2xl font-bold text-emerald-200">POINTS</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-2 bg-white/15 border border-white/20 px-3.5 py-1.5 rounded-full text-sm font-semibold">
                      Shopping Credit: {formatRs(stats.shopping_credit_value, currencySymbol)}
                    </div>
                    <div className="inline-flex items-center gap-1.5 bg-indigo-500/30 border border-indigo-300/40 px-3 py-1.5 rounded-full text-xs font-semibold text-indigo-100">
                      <UserPlus className="w-3.5 h-3.5 text-amber-300" />
                      Registered Partners: {formatNumber(stats.recruits_count ?? (data.recruits || []).length)} (+{formatNumber(stats.recruit_bonus_points_earned || 0)} bonus pts)
                    </div>
                  </div>
                </div>

                <div className="bg-black/20 rounded-xl p-3.5 text-right shrink-0">
                  <div className="text-[11px] uppercase tracking-wider text-emerald-100">Next Reward Target</div>
                  <div className="text-lg font-bold">{formatNumber(progress.next_reward_points)} Points</div>
                  <div className="text-xs text-emerald-200">
                    Credit: {formatRs(progress.next_reward_credit, currencySymbol)}
                  </div>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="mt-6 space-y-2">
                <div className="flex items-center justify-between text-xs sm:text-sm font-semibold">
                  <span>Progress to Next Reward</span>
                  <span>{progress.progress_pct}%</span>
                </div>
                <div className="w-full h-4 bg-black/25 rounded-full overflow-hidden p-0.5">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-300 via-yellow-300 to-white transition-all duration-500"
                    style={{ width: `${progress.progress_pct}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-100 pt-1">
                  <span className="font-medium">
                    {progress.has_next_locked
                      ? `Only ${formatNumber(progress.points_remaining)} more points to unlock your next reward!`
                      : 'Congratulations! You have unlocked the highest reward milestone!'}
                  </span>
                  <span className="text-white/80">
                    Active Rate: <strong>{tierInfo.ratePer100 ?? 1} pts / Rs. 100</strong>
                  </span>
                </div>
              </div>

              {progress.highlight_unlocked && (
                <div className="mt-5 bg-amber-400/20 border border-amber-300/50 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-medium text-amber-50">
                    <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
                    <span>
                      Congratulations! You have unlocked {formatNumber(progress.highlight_unlocked.required_points)} points. Your{' '}
                      {formatRs(progress.highlight_unlocked.shopping_credit, currencySymbol)} shopping credit is ready to redeem.
                    </span>
                  </div>
                  <button
                    onClick={() => onNavigateSection('rewards')}
                    className="px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-amber-950 text-xs font-bold cursor-pointer shrink-0"
                  >
                    Redeem Now
                  </button>
                </div>
              )}
            </div>

            {/* Current Membership Card */}
            <div className={`rounded-2xl bg-gradient-to-br ${tierStyle.card} p-6 shadow-lg flex flex-col justify-between`}>
              <div>
                <div className="text-xs uppercase tracking-widest text-white/75 font-bold">Current Level</div>
                <div className="text-2xl font-extrabold mt-1 flex items-center gap-2">
                  <Crown className="w-6 h-6" />
                  {plumber.membership_level.toUpperCase()}
                </div>
                <div className="text-sm text-white/90 mt-2">
                  Active Category Sales: <strong>{formatRs(tierInfo.lifetimeSales, currencySymbol)}</strong>
                </div>
                {tierInfo.grossLifetimeSales !== undefined && tierInfo.grossLifetimeSales > tierInfo.lifetimeSales && (
                  <div className="text-[11px] text-white/75 mt-0.5">
                    Total Lifetime Sales: {formatRs(tierInfo.grossLifetimeSales, currencySymbol)} (adjusted after reward withdrawal)
                  </div>
                )}
              </div>

              <div className="mt-5 space-y-2">
                {tierInfo.nextLevel ? (
                  <>
                    <div className="flex justify-between text-xs text-white/90 font-semibold">
                      <span>Next Level: {tierInfo.nextLevel.toUpperCase()}</span>
                      <span>{formatRs(tierInfo.nextThreshold, currencySymbol)}</span>
                    </div>
                    <div className="w-full h-2.5 bg-black/25 rounded-full overflow-hidden">
                      <div className="h-full bg-white rounded-full transition-all" style={{ width: `${tierInfo.progressPct}%` }} />
                    </div>
                    <p className="text-xs text-white/90">
                      Only {formatRs(tierInfo.remainingToNext, currencySymbol)} more sales to achieve {tierInfo.nextLevel.toUpperCase()} membership!
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-white/90 font-medium">
                    You have reached our highest PLATINUM tier with priority support and exclusive rewards!
                  </p>
                )}
              </div>

              <button
                onClick={() => onNavigateSection('membership')}
                className="mt-5 w-full py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold border border-white/25 cursor-pointer transition"
              >
                View Membership Benefits
              </button>
            </div>
          </div>

          {/* Interactive 4-Tier Earning Rate Ladder */}
          <TierRateCardsStrip activeLevel={plumber.membership_level} />

          {/* Main Statistics Grid (Includes Registered Plumbers & Bonus Points Breakdown) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => onNavigateSection('rewards')}
              className="text-left bg-gradient-to-br from-emerald-50 to-teal-50 border-2 border-emerald-300 rounded-2xl p-4 shadow-xs hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer flex items-start justify-between gap-2"
            >
              <div>
                <div className="text-xs font-bold text-emerald-800">Available Points</div>
                <div className="text-2xl font-extrabold text-emerald-950 mt-1">{formatNumber(stats.available_points)}</div>
                <div className="text-[11px] text-emerald-700 mt-0.5">Credit: {formatRs(stats.shopping_credit_value, currencySymbol)}</div>
              </div>
              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Coins className="w-4 h-4" />
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('referrals')}
              className="text-left bg-white border border-slate-200 hover:border-blue-300 rounded-2xl p-4 shadow-xs hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer flex items-start justify-between gap-2"
            >
              <div>
                <div className="text-xs font-semibold text-slate-500">Total Earned Points</div>
                <div className="text-2xl font-extrabold text-blue-700 mt-1">{formatNumber(stats.total_earned_points)}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Sales: {formatNumber(Math.max(0, Number(stats.total_earned_points || 0) - Number(stats.recruit_bonus_points_earned || 0)))} + Bonus: {formatNumber(stats.recruit_bonus_points_earned || 0)}
                </div>
              </div>
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('rewards')}
              className="text-left bg-white border border-slate-200 hover:border-amber-300 rounded-2xl p-4 shadow-xs hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer flex items-start justify-between gap-2"
            >
              <div>
                <div className="text-xs font-semibold text-slate-500">Redeemed Points</div>
                <div className="text-2xl font-extrabold text-amber-700 mt-1">{formatNumber(stats.redeemed_points)}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {stats.pending_redemption_points > 0 ? `${formatNumber(stats.pending_redemption_points)} pending` : 'Approved claims'}
                </div>
              </div>
              <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                <Gift className="w-4 h-4" />
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('referrals')}
              className="text-left bg-white border border-slate-200 hover:border-navy-400 rounded-2xl p-4 shadow-xs hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer flex items-start justify-between gap-2"
            >
              <div>
                <div className="text-xs font-semibold text-slate-500">Lifetime Sales</div>
                <div className="text-2xl font-extrabold text-navy-900 mt-1">{formatRs(stats.lifetime_referred_sales, currencySymbol)}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">This month: {formatRs(stats.current_month_sales, currencySymbol)}</div>
              </div>
              <div className="w-9 h-9 rounded-xl bg-navy-800 text-white flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('referrals')}
              className="text-left bg-white border border-slate-200 hover:border-indigo-300 rounded-2xl p-4 shadow-xs hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer flex items-start justify-between gap-2"
            >
              <div>
                <div className="text-xs font-semibold text-slate-500">Customers Referred</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">{formatNumber(stats.referred_customers_count)}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Verified referrals</div>
              </div>
              <div className="w-9 h-9 rounded-xl bg-slate-700 text-white flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('referrals')}
              className="text-left bg-gradient-to-br from-indigo-50 to-blue-50 border border-indigo-200 hover:border-indigo-400 rounded-2xl p-4 shadow-xs hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer flex items-start justify-between gap-2"
            >
              <div>
                <div className="text-xs font-bold text-indigo-800">Plumbers Registered By Me</div>
                <div className="text-2xl font-extrabold text-indigo-950 mt-1">
                  {formatNumber(stats.recruits_count ?? (data.recruits || []).length)}
                </div>
                <div className="text-[11px] text-indigo-700 mt-0.5">
                  {formatNumber(stats.recruits_unlocked_count ?? (data.recruits || []).filter((r) => r.bonus_credited).length)} reached Rs. 30,000
                </div>
              </div>
              <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <UserPlus className="w-4 h-4" />
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('referrals')}
              className="sm:col-span-2 text-left bg-gradient-to-r from-indigo-50 via-white to-emerald-50 border-2 border-emerald-200 hover:border-emerald-400 rounded-2xl p-4 shadow-xs hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer flex items-center justify-between gap-3"
            >
              <div>
                <div className="text-xs font-bold text-emerald-800">Points Earned From New Plumbers / Electricians Registered By Me</div>
                <div className="text-2xl font-extrabold text-emerald-900 mt-1">
                  +{formatNumber(stats.recruit_bonus_points_earned || 0)} Points
                  <span className="text-sm font-bold text-emerald-700 ml-2">
                    ({formatRs(stats.recruit_bonus_points_earned || 0, currencySymbol)} Credit)
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 mt-0.5">
                  +500 pts bonus unlocks when each invited partner reaches Rs. 30,000 verified paid sales
                </div>
              </div>
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Award className="w-5 h-5" />
              </div>
            </button>
          </div>

          {/* Dedicated Dashboard Panel: My Registered Plumbers & Points Source Breakdown */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-indigo-600" />
                  Plumbers &amp; Electricians Registered Under My ID ({(data.recruits || []).length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Shows every new Plumber/Electrician you referred and the <strong>+500 bonus points</strong> earned from their Rs. 30,000 verified paid shop sales.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-800 font-bold">
                  From Sales: {formatNumber(Math.max(0, Number(stats.total_earned_points || 0) - Number(stats.recruit_bonus_points_earned || 0)))} pts
                </span>
                <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                  From Registered Plumbers: +{formatNumber(stats.recruit_bonus_points_earned || 0)} pts
                </span>
              </div>
            </div>

            {(data.recruits || []).length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {(data.recruits || []).map((rec) => (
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
                          +{rec.bonus_points} Pts Added
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold shrink-0">
                          {rec.progress_pct}% of 30k
                        </span>
                      )}
                    </div>
                    <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${rec.bonus_credited ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                        style={{ width: `${rec.progress_pct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-600">
                      <span>Paid Sales: {formatRs(rec.lifetime_referred_sales, currencySymbol)}</span>
                      <span>
                        {rec.bonus_credited
                          ? `Credited ${rec.bonus_credited_at || ''}`
                          : `${formatRs(rec.remaining_to_threshold, currencySymbol)} left for +500 pts`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-indigo-200 bg-indigo-50/50 px-4 py-3.5 text-xs text-indigo-900">
                You have registered <strong>0 Plumbers/Electricians</strong> so far. Share your ID <strong className="font-mono">{plumber.plumber_code}</strong> when a new Plumber or Electrician registers at the shop — once they complete <strong>Rs. 30,000</strong> paid sales, you will earn <strong>+500 Points</strong>!
              </div>
            )}
          </div>

          {/* Interactive Monthly Performance Chart + Live Points Calculator */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                    <BarChart3 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">My Monthly Performance</h3>
                    <p className="text-[11px] text-slate-400">Your referred sales &amp; points trend</p>
                  </div>
                </div>
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setPortalChartMetric('sales')}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      portalChartMetric === 'sales' ? 'bg-white text-navy-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    Sales
                  </button>
                  <button
                    type="button"
                    onClick={() => setPortalChartMetric('points')}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      portalChartMetric === 'points' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    Points
                  </button>
                </div>
              </div>
              <PlumberMonthlySalesChart
                data={portalMonthlySeries}
                metric={portalChartMetric}
                currencySymbol={currencySymbol}
              />
            </div>

            <PointsSlabSimulator
              startingTierSales={stats.tier_qualification_sales ?? tierInfo.lifetimeSales}
              currencySymbol={currencySymbol}
              title="Estimate Points for Your Next Sale"
            />
          </div>

          {/* Quick Preview: Reward Milestones + Recent Referrals */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-bold text-slate-900 flex items-center gap-2">
                  <Gift className="w-4 h-4 text-blue-700" />
                  Reward Milestones
                </h3>
                <button
                  onClick={() => onNavigateSection('rewards')}
                  className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  Open Rewards Center
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {milestones.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl p-3 border text-center ${
                      m.state === 'Unlocked'
                        ? 'bg-emerald-50 border-emerald-300'
                        : m.state === 'Redeemed'
                          ? 'bg-blue-50 border-blue-200'
                          : m.state === 'Pending'
                            ? 'bg-amber-50 border-amber-200'
                            : 'bg-slate-50 border-slate-200 opacity-80'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">{formatNumber(m.required_points)} pts</div>
                    <div className="text-sm font-extrabold text-navy-900 mt-0.5">
                      {formatRs(m.shopping_credit, currencySymbol)}
                    </div>
                    <div className="mt-1.5 text-[10px] font-bold uppercase tracking-wide">
                      {m.state === 'Unlocked' && <span className="text-emerald-700">Unlocked</span>}
                      {m.state === 'Redeemed' && <span className="text-blue-700">Redeemed</span>}
                      {m.state === 'Pending' && <span className="text-amber-700">Pending</span>}
                      {m.state === 'Locked' && <span className="text-slate-400">Locked</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-bold text-slate-900 flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-blue-700" />
                  Recent Referred Invoices
                </h3>
                <button
                  onClick={() => onNavigateSection('referrals')}
                  className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  View All ({sales.length})
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {sales.slice(0, 5).map((s) => (
                  <div key={s.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {s.invoice_number} — <span className="font-normal text-slate-600">{s.customer_name}</span>
                      </div>
                      <div className="text-xs text-slate-400">
                        {s.invoice_date} • {s.payment_status} • {s.transaction_status}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold text-slate-900">{formatRs(s.eligible_sales_amount, currencySymbol)}</div>
                      <div className="text-xs font-bold text-blue-700">
                        {s.points_earned > 0
                          ? `+${formatNumber(s.points_earned)} pts`
                          : s.payment_status !== 'Paid'
                            ? '0 pts (Unpaid)'
                            : '0 pts'}
                      </div>
                    </div>
                  </div>
                ))}
                {sales.length === 0 && (
                  <div className="py-6 text-center text-xs text-slate-400">No referred invoices recorded yet.</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SECTION: REWARD MILESTONES (Section 7) ==================== */}
      {activeSection === 'rewards' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Reward Milestones &amp; Shopping Credits</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Every 1 Point = Rs. 1 Shopping Credit. Submit a redemption request once you unlock a milestone (Admin approval required).
              </p>
            </div>
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 text-right">
              <div className="text-[11px] font-semibold text-emerald-800">Available Points</div>
              <div className="text-xl font-extrabold text-emerald-950">{formatNumber(stats.available_points)} pts</div>
            </div>
          </div>

          {progress.highlight_unlocked && (
            <div className="rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 text-amber-950 p-5 shadow-md flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-white/30 flex items-center justify-center shrink-0">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div>
                  <div className="font-extrabold text-base">
                    Congratulations! You have unlocked {formatNumber(progress.highlight_unlocked.required_points)} points!
                  </div>
                  <div className="text-sm font-medium">
                    Your {formatRs(progress.highlight_unlocked.shopping_credit, currencySymbol)} shopping credit is ready to redeem.
                  </div>
                </div>
              </div>
              <button
                disabled={!progress.highlight_unlocked.can_request_now}
                onClick={() => setRedeemTarget(progress.highlight_unlocked)}
                className="px-5 py-2.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-sm font-bold cursor-pointer disabled:opacity-50"
              >
                Request Redemption
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {milestones.map((m) => {
              const isNextTarget = progress.has_next_locked && progress.next_reward_points === m.required_points;
              return (
                <div
                  key={m.id}
                  className={`rounded-2xl p-5 border-2 flex flex-col justify-between transition ${
                    m.state === 'Unlocked'
                      ? 'bg-emerald-50/70 border-emerald-400 shadow-sm'
                      : m.state === 'Redeemed'
                        ? 'bg-blue-50/70 border-blue-300'
                        : m.state === 'Pending'
                          ? 'bg-amber-50/70 border-amber-300'
                          : isNextTarget
                            ? 'bg-white border-indigo-400 shadow-sm ring-2 ring-indigo-100'
                            : 'bg-white border-slate-200'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{m.title}</span>
                      {m.state === 'Locked' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600">
                          <Lock className="w-3 h-3" /> {isNextTarget ? 'Next Goal' : 'Locked'}
                        </span>
                      )}
                      {m.state === 'Unlocked' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-600 text-white">
                          <Unlock className="w-3 h-3" /> Unlocked
                        </span>
                      )}
                      {m.state === 'Pending' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500 text-white">
                          <Clock className="w-3 h-3" /> Pending Approval
                        </span>
                      )}
                      {m.state === 'Redeemed' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-600 text-white">
                          <CheckCircle2 className="w-3 h-3" /> Redeemed
                        </span>
                      )}
                    </div>

                    <div className="text-3xl font-extrabold text-navy-900">
                      {formatRs(m.shopping_credit, currencySymbol)}
                    </div>
                    <div className="text-xs font-semibold text-slate-600 mt-0.5">
                      Required: {formatNumber(m.required_points)} Points
                    </div>
                    <p className="text-xs text-slate-500 mt-2">{m.description}</p>
                  </div>

                  <div className="mt-5 pt-4 border-t border-slate-200/70">
                    {m.state === 'Locked' && (
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-[11px] font-semibold text-slate-600">
                          <span>{m.progress_pct}% achieved</span>
                          <span>{formatNumber(m.points_needed)} pts left</span>
                        </div>
                        <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                          <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${m.progress_pct}%` }} />
                        </div>
                      </div>
                    )}

                    {m.state === 'Unlocked' && (
                      <button
                        disabled={!m.can_request_now}
                        onClick={() => setRedeemTarget(m)}
                        className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {m.can_request_now ? 'Request Redemption (Admin Approval)' : 'Reserved by Pending Request'}
                      </button>
                    )}

                    {m.state === 'Pending' && (
                      <div className="text-center text-xs font-semibold text-amber-800 py-1.5">
                        Waiting for Store Admin approval...
                      </div>
                    )}

                    {m.state === 'Redeemed' && (
                      <div className="text-center text-xs font-semibold text-blue-800 py-1.5">
                        Shopping Credit Claimed
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Redemption History */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-slate-200 font-bold text-slate-900 text-sm">
              Your Redemption Request History
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Requested At</th>
                    <th className="px-4 py-3 text-left">Milestone</th>
                    <th className="px-4 py-3 text-right">Points</th>
                    <th className="px-4 py-3 text-right">Credit Value</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-left">Admin Response</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {redemptions.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3 text-xs text-slate-500">{r.requested_at}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{r.milestone_title}</td>
                      <td className="px-4 py-3 text-right font-semibold">{formatNumber(r.required_points)} pts</td>
                      <td className="px-4 py-3 text-right font-bold text-emerald-700">{formatRs(r.reward_value, currencySymbol)}</td>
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
                      <td className="px-4 py-3 text-xs text-slate-600">{r.admin_notes || '-'}</td>
                    </tr>
                  ))}
                  {redemptions.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        You have not submitted any reward redemption requests yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SECTION: MEMBERSHIP LEVELS (Section 8) ==================== */}
      {activeSection === 'membership' && (
        <div className="space-y-6">
          <div className={`rounded-2xl bg-gradient-to-r ${tierStyle.card} p-6 sm:p-8 shadow-lg`}>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-white/75">CURRENT LEVEL</div>
                <div className="text-3xl sm:text-4xl font-extrabold mt-1">{plumber.membership_level.toUpperCase()}</div>
                <div className="text-lg font-semibold mt-2 text-white/95">
                  Lifetime Sales: {formatRs(tierInfo.lifetimeSales, currencySymbol)}
                </div>
              </div>

              <div className="bg-black/20 rounded-xl p-5 space-y-2.5">
                {tierInfo.nextLevel ? (
                  <>
                    <div className="flex justify-between text-sm font-bold">
                      <span>Next Level: {tierInfo.nextLevel.toUpperCase()}</span>
                      <span>Required Sales: {formatRs(tierInfo.nextThreshold, currencySymbol)}</span>
                    </div>
                    <div className="w-full h-3.5 bg-black/30 rounded-full overflow-hidden">
                      <div className="h-full bg-white rounded-full transition-all" style={{ width: `${tierInfo.progressPct}%` }} />
                    </div>
                    <div className="text-sm font-medium text-white/95">
                      Only {formatRs(tierInfo.remainingToNext, currencySymbol)} more sales to achieve {tierInfo.nextLevel.toUpperCase()} membership!
                    </div>
                  </>
                ) : (
                  <div className="text-sm font-semibold">
                    Maximum Platinum Membership Achieved! Enjoy all exclusive benefits and priority support.
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
            {allTiers.map((t) => {
              const isCurrent = t.level === plumber.membership_level;
              const style = TIER_STYLES[t.level];
              const Icon = style.icon;
              return (
                <div
                  key={t.level}
                  className={`rounded-2xl border-2 overflow-hidden flex flex-col justify-between bg-white ${
                    isCurrent ? 'border-navy-800 shadow-md ring-2 ring-blue-100' : 'border-slate-200'
                  }`}
                >
                  <div>
                    <div className={`bg-gradient-to-br ${style.card} p-5`}>
                      <div className="flex items-center justify-between">
                        <Icon className="w-7 h-7" />
                        {isCurrent && (
                          <span className="text-[10px] font-bold uppercase bg-white text-navy-900 px-2.5 py-0.5 rounded-full">
                            Current Tier
                          </span>
                        )}
                      </div>
                      <div className="text-lg font-extrabold mt-3">{t.label}</div>
                      <div className="text-xs text-white/90 mt-1 font-medium">
                        {t.maxSales !== null
                          ? `${formatRs(t.minSales, currencySymbol)} – ${formatRs(t.maxSales, currencySymbol)}`
                          : `${formatRs(t.minSales, currencySymbol)} and above`}
                      </div>
                    </div>

                    <div className="p-5 space-y-2.5">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Membership Benefits</div>
                      {t.benefits.map((b) => (
                        <div key={b} className="flex items-start gap-2 text-sm text-slate-700">
                          <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${style.accent}`} />
                          <span>{b}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== SECTION: MY REFERRALS & LEDGER ==================== */}
      {activeSection === 'referrals' && (
        <div className="space-y-6">
          <div className="bg-gradient-to-r from-indigo-50 via-blue-50 to-emerald-50 border border-indigo-200 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-slate-900 text-base flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-indigo-600" />
                  Refer New Plumber / Electrician — Earn 500 Bonus Points!
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Share your ID <strong className="font-mono text-navy-900">{plumber.plumber_code}</strong> when a new Plumber or Electrician registers at the shop. Once their verified &amp; fully paid shop sales reach <strong>Rs. 30,000</strong>, you automatically earn <strong>+500 Points</strong>!
                </p>
              </div>
              <div className="bg-white border border-indigo-200 rounded-xl px-4 py-2 text-right shadow-2xs">
                <div className="text-[11px] font-semibold text-indigo-700">Recruit Bonus Earned</div>
                <div className="text-lg font-extrabold text-indigo-950">
                  +{formatNumber(stats.recruit_bonus_points_earned || 0)} pts
                </div>
              </div>
            </div>

            {(data.recruits || []).length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
                {(data.recruits || []).map((rec) => (
                  <div key={rec.id} className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2 shadow-2xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900 text-sm">{rec.full_name}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {rec.plumber_code} • {rec.partner_type}
                        </div>
                      </div>
                      {rec.bonus_credited ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                          +{rec.bonus_points} Pts Credited
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                          {rec.progress_pct}% to 30k
                        </span>
                      )}
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${rec.bonus_credited ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                        style={{ width: `${rec.progress_pct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-600">
                      <span>Sales: {formatRs(rec.lifetime_referred_sales, currencySymbol)}</span>
                      <span>
                        {rec.bonus_credited
                          ? `Credited ${rec.bonus_credited_at || ''}`
                          : `${formatRs(rec.remaining_to_threshold, currencySymbol)} left`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="bg-white/80 rounded-xl border border-indigo-100 px-4 py-3 text-xs text-slate-600">
                No invited plumbers or electricians registered under your ID yet. Ask new partners to enter <strong>{plumber.plumber_code}</strong> when registering!
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-slate-900 text-base">My Referred Sales &amp; Invoices</h2>
                <p className="text-xs text-slate-500">
                  Points credit only when full customer payment is received (Paid) &amp; verified, using slab rates ({TIER_SLABS.map((s) => `${s.level}: ${s.ratePer100}`).join(' • ')} pts per Rs. 100).
                </p>
              </div>
              <div className="text-xs font-semibold text-navy-900 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg">
                Current Rate: {tierInfo.ratePer100 ?? 1} pts / Rs. 100
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Invoice #</th>
                    <th className="px-4 py-3 text-left">Date</th>
                    <th className="px-4 py-3 text-left">Customer Name</th>
                    <th className="px-4 py-3 text-right">Invoice Amount</th>
                    <th className="px-4 py-3 text-right">Eligible Amount</th>
                    <th className="px-4 py-3 text-center">Payment</th>
                    <th className="px-4 py-3 text-center">Verification</th>
                    <th className="px-4 py-3 text-right">Points Earned</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sales.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-semibold text-navy-900">{s.invoice_number}</td>
                      <td className="px-4 py-3 text-slate-600">{s.invoice_date}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{s.customer_name}</td>
                      <td className="px-4 py-3 text-right">{formatRs(s.total_invoice_amount, currencySymbol)}</td>
                      <td className="px-4 py-3 text-right font-semibold">{formatRs(s.eligible_sales_amount, currencySymbol)}</td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${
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
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${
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
                      <td className="px-4 py-3 text-right font-bold text-blue-700">
                        <div>{s.points_earned > 0 ? `+${formatNumber(s.points_earned)}` : '0'}</div>
                        {s.payment_status !== 'Paid' && (s.transaction_status === 'Verified' || s.transaction_status === 'Pending') && (
                          <div className="text-[10px] font-medium text-amber-700">Waiting full customer payment</div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {sales.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        No referred invoices yet. Share your Plumber ID ({plumber.plumber_code}) when bringing customers to the store!
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-slate-200 font-bold text-slate-900 text-sm">
              Points Statement &amp; Activity Ledger
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Date</th>
                    <th className="px-4 py-3 text-left">Activity</th>
                    <th className="px-4 py-3 text-right">Points</th>
                    <th className="px-4 py-3 text-left">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledger.map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-2.5 text-xs text-slate-500">{l.created_at}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-xs font-semibold ${
                            l.entry_type === 'EARN'
                              ? 'bg-emerald-50 text-emerald-700'
                              : l.entry_type === 'RECRUIT_BONUS'
                                ? 'bg-indigo-50 text-indigo-700'
                                : l.entry_type === 'REDEEM'
                                  ? 'bg-blue-50 text-blue-700'
                                  : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {l.entry_type}
                        </span>
                      </td>
                      <td className={`px-4 py-2.5 text-right font-bold ${l.points >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                        {l.points >= 0 ? `+${formatNumber(l.points)}` : formatNumber(l.points)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{l.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Redemption Request Modal */}
      {redeemTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-xl overflow-hidden">
            <div className="bg-navy-900 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Award className="w-5 h-5 text-amber-300" />
                Request Reward Redemption
              </h3>
              <button onClick={() => setRedeemTarget(null)} className="text-slate-300 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitRedemption} className="p-6 space-y-4">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-1">
                <div className="text-xs font-bold uppercase text-emerald-800">{redeemTarget.title}</div>
                <div className="text-2xl font-extrabold text-emerald-950">
                  {formatRs(redeemTarget.shopping_credit, currencySymbol)} Shopping Credit
                </div>
                <div className="text-xs text-emerald-800">
                  Points to redeem: <strong>{formatNumber(redeemTarget.required_points)} Points</strong>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Optional Note for Store Admin</label>
                <textarea
                  rows={3}
                  value={redeemNotes}
                  onChange={(e) => setRedeemNotes(e.target.value)}
                  placeholder="e.g. Visiting store tomorrow to claim shopping credit..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <p className="text-xs text-slate-500">
                Your points will be deducted once Store Admin approves your redemption request.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRedeemTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
