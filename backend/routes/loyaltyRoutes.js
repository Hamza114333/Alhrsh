import express from 'express';
import { col, deleteDocs, insertDoc, logAudit, nowSqlDate, todayDate, updateDoc, updateManyDocs } from '../db.js';
import { hashPassword } from '../auth.js';
import { requireAuth, requirePermission, requireRole } from '../middleware.js';
import { roundMoney } from '../pricingHelper.js';
import { getMembershipTierInfo, MEMBERSHIP_TIERS, recalculatePlumberLoyalty, RECRUIT_BONUS_POINTS, RECRUIT_MIN_SALES, roundPts } from '../loyaltyEngine.js';

const router = express.Router();

const PARTNER_TYPES = ['Plumber', 'Electrician'];

async function resolveReferrerPartner({ referred_by_plumber_id, referred_by_code, excludePlumberId = null }) {
  const cleanId = referred_by_plumber_id !== undefined && referred_by_plumber_id !== null && referred_by_plumber_id !== '' ? Number(referred_by_plumber_id) : null;
  const cleanCode = (referred_by_code || '').trim().toUpperCase();
  if (!cleanId && !cleanCode) return null;

  let ref = null;
  if (cleanId) {
    ref = await col('plumbers').findOne({ id: cleanId }, { projection: { _id: 0 } });
  } else if (cleanCode) {
    ref = await col('plumbers').findOne(
      { $or: [{ plumber_code: cleanCode }, { referral_code: cleanCode }] },
      { projection: { _id: 0 } }
    );
  }
  if (!ref) {
    const err = new Error('Referring Plumber / Electrician ID or code not found');
    err.status = 404;
    throw err;
  }
  if (excludePlumberId && Number(ref.id) === Number(excludePlumberId)) {
    const err = new Error('A plumber / electrician cannot refer themselves');
    err.status = 400;
    throw err;
  }
  if (excludePlumberId) {
    // Walk up the referrer chain to forbid circular referrals
    let cur = ref;
    const seen = new Set([Number(excludePlumberId)]);
    while (cur && cur.referred_by_plumber_id) {
      if (seen.has(Number(cur.referred_by_plumber_id))) {
        const err = new Error('Circular referral chain is not allowed');
        err.status = 400;
        throw err;
      }
      seen.add(Number(cur.id));
      cur = await col('plumbers').findOne({ id: Number(cur.referred_by_plumber_id) }, { projection: { _id: 0, id: 1, referred_by_plumber_id: 1 } });
    }
  }
  return ref;
}

function formatRecruitRow(rec) {
  const sales = roundMoney(Number(rec.lifetime_referred_sales || 0));
  const threshold = Number(rec.referral_bonus_threshold || RECRUIT_MIN_SALES);
  const progressPct = threshold > 0 ? Math.min(100, Math.round((sales / threshold) * 1000) / 10) : 100;
  return {
    id: rec.id,
    plumber_code: rec.plumber_code,
    referral_code: rec.referral_code,
    full_name: rec.full_name,
    partner_type: rec.partner_type || 'Plumber',
    mobile_number: rec.mobile_number,
    registration_date: rec.registration_date,
    account_status: rec.account_status,
    membership_level: rec.membership_level,
    lifetime_referred_sales: sales,
    threshold_sales: threshold,
    remaining_to_threshold: Math.max(0, roundMoney(threshold - sales)),
    progress_pct: progressPct,
    bonus_points: Number(rec.referral_bonus_points || RECRUIT_BONUS_POINTS),
    bonus_credited: Boolean(rec.referral_bonus_credited),
    bonus_credited_at: rec.referral_bonus_credited_at || null,
  };
}

// Lookup active plumbers for Billing / Invoice referral attribution
router.get('/plumbers/lookup', requireAuth, requirePermission('create_invoices', 'manage_loyalty'), async (req, res) => {
  try {
    const q = (req.query.q || '').trim().toLowerCase();
    let rows = await col('plumbers')
      .find(
        { account_status: 'Active' },
        {
          projection: {
            _id: 0,
            id: 1,
            plumber_code: 1,
            referral_code: 1,
            full_name: 1,
            partner_type: 1,
            mobile_number: 1,
            membership_level: 1,
            account_status: 1,
          },
        }
      )
      .sort({ plumber_code: 1 })
      .toArray();

    if (q) {
      rows = rows.filter(
        (p) =>
          (p.plumber_code || '').toLowerCase().includes(q) ||
          (p.referral_code || '').toLowerCase().includes(q) ||
          (p.full_name || '').toLowerCase().includes(q) ||
          (p.mobile_number || '').toLowerCase().includes(q)
      );
    }
    return res.status(200).json({ plumbers: rows });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to lookup plumbers' });
  } finally {
    // Plumber lookup finalized
  }
});

// Admin Dashboard Overview & Charts
router.get('/dashboard', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  try {
    const { date_from, date_to, month, year, membership_level } = req.query;
    const plumberFilter = membership_level && membership_level !== 'All' ? { membership_level } : {};

    const [allPlumbers, allSales, allRedemptions] = await Promise.all([
      col('plumbers').find(plumberFilter, { projection: { _id: 0 } }).toArray(),
      col('referred_sales').find({}, { projection: { _id: 0 } }).sort({ invoice_date: 1, id: 1 }).toArray(),
      col('reward_redemptions').find({}, { projection: { _id: 0 } }).toArray(),
    ]);

    const plumberMap = new Map(allPlumbers.map((p) => [p.id, p]));
    const filteredPlumberIds = new Set(allPlumbers.map((p) => p.id));

    const totalRegisteredPlumbers = allPlumbers.length;
    const activePlumbers = allPlumbers.filter((p) => p.account_status === 'Active').length;
    const totalPointsRedeemed = allPlumbers.reduce((s, p) => s + Number(p.redeemed_points || 0), 0);
    const totalOutstandingPoints = allPlumbers.reduce((s, p) => s + Math.max(0, Number(p.available_points || 0)), 0);

    const mStr = month ? String(month).padStart(2, '0') : '';
    const yStr = year ? String(year) : '';

    const salesRows = allSales
      .filter((rs) => {
        const p = plumberMap.get(rs.plumber_id);
        if (!p) return false;
        const d = String(rs.invoice_date || '');
        if (date_from && d < String(date_from)) return false;
        if (date_to && d > String(date_to)) return false;
        if (yStr && !d.startsWith(yStr)) return false;
        if (mStr && d.slice(5, 7) !== mStr) return false;
        return true;
      })
      .map((rs) => {
        const p = plumberMap.get(rs.plumber_id);
        return { ...rs, plumber_name: p?.full_name || '', membership_level: p?.membership_level || 'Bronze' };
      });

    const qualifyingSales = salesRows.filter((s) => s.transaction_status === 'Verified' && s.payment_status === 'Paid');
    const totalReferredSales = roundMoney(qualifyingSales.reduce((s, r) => s + Number(r.eligible_sales_amount || 0), 0));
    const totalPointsIssued = roundPts(qualifyingSales.reduce((s, r) => s + Number(r.points_earned || 0), 0));

    const distinctCustomers = new Set();
    for (const s of qualifyingSales) {
      const key = (s.customer_mobile || '').trim() || (s.customer_name || '').trim().toLowerCase();
      if (key) distinctCustomers.add(key);
    }

    const approvedRedemptions = allRedemptions
      .filter((rr) => {
        if (rr.status !== 'Approved') return false;
        const p = plumberMap.get(rr.plumber_id);
        if (!p) return false;
        const revDate = String(rr.reviewed_at || '').slice(0, 10);
        const effDate = String(rr.reviewed_at || rr.requested_at || '');
        if (date_from && (!revDate || revDate < String(date_from))) return false;
        if (date_to && (!revDate || revDate > String(date_to))) return false;
        if (yStr && !effDate.startsWith(yStr)) return false;
        if (mStr && effDate.slice(5, 7) !== mStr) return false;
        return true;
      })
      .map((rr) => ({ ...rr, plumber_name: plumberMap.get(rr.plumber_id)?.full_name || '' }));

    const totalRewardsRedeemedCount = approvedRedemptions.length;
    const totalRewardsRedeemedValue = roundMoney(approvedRedemptions.reduce((s, r) => s + Number(r.reward_value || 0), 0));

    const pendingVerificationsCount = allSales.filter((s) => s.transaction_status === 'Pending').length;
    const pendingRedemptionsCount = allRedemptions.filter((r) => r.status === 'Pending').length;

    const monthlyMap = new Map();
    for (const s of qualifyingSales) {
      const ym = (s.invoice_date || '').slice(0, 7);
      if (!ym) continue;
      if (!monthlyMap.has(ym)) {
        monthlyMap.set(ym, { month: ym, sales: 0, invoices: 0, earned_points: 0, redeemed_points: 0 });
      }
      const bucket = monthlyMap.get(ym);
      bucket.sales = roundMoney(bucket.sales + Number(s.eligible_sales_amount || 0));
      bucket.invoices += 1;
      bucket.earned_points = roundPts(bucket.earned_points + Number(s.points_earned || 0));
    }
    for (const r of approvedRedemptions) {
      const ym = (r.reviewed_at || r.requested_at || '').slice(0, 7);
      if (!ym) continue;
      if (!monthlyMap.has(ym)) {
        monthlyMap.set(ym, { month: ym, sales: 0, invoices: 0, earned_points: 0, redeemed_points: 0 });
      }
      monthlyMap.get(ym).redeemed_points += Number(r.required_points || 0);
    }
    const monthlySeries = Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month));

    const regMap = new Map();
    for (const p of allPlumbers) {
      if (yStr && !String(p.registration_date || '').startsWith(yStr)) continue;
      if (mStr && String(p.registration_date || '').slice(5, 7) !== mStr) continue;
      const ym = (p.registration_date || '').slice(0, 7);
      if (!ym) continue;
      regMap.set(ym, (regMap.get(ym) || 0) + 1);
    }
    const newPlumberRegistrations = Array.from(regMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([m, count]) => ({ month: m, count }));

    const topMap = new Map();
    for (const p of allPlumbers) {
      topMap.set(p.id, {
        id: p.id,
        plumber_code: p.plumber_code,
        full_name: p.full_name,
        profile_picture: p.profile_picture || '',
        membership_level: p.membership_level,
        sales: 0,
        points: 0,
        customers: new Set(),
      });
    }
    for (const s of qualifyingSales) {
      if (!filteredPlumberIds.has(s.plumber_id)) continue;
      const entry = topMap.get(s.plumber_id);
      if (!entry) continue;
      entry.sales = roundMoney(entry.sales + Number(s.eligible_sales_amount || 0));
      entry.points = roundPts(entry.points + Number(s.points_earned || 0));
      const ck = (s.customer_mobile || '').trim() || (s.customer_name || '').trim().toLowerCase();
      if (ck) entry.customers.add(ck);
    }
    const topPerformingPlumbers = Array.from(topMap.values())
      .map((t) => ({
        id: t.id,
        plumber_code: t.plumber_code,
        full_name: t.full_name,
        profile_picture: t.profile_picture,
        membership_level: t.membership_level,
        sales: t.sales,
        points: t.points,
        customers_count: t.customers.size,
      }))
      .sort((a, b) => b.sales - a.sales)
      .slice(0, 6);

    const tierCounts = { Bronze: 0, Silver: 0, Gold: 0, Platinum: 0 };
    for (const p of allPlumbers) {
      if (tierCounts[p.membership_level] !== undefined) tierCounts[p.membership_level] += 1;
    }
    const membershipDistribution = MEMBERSHIP_TIERS.map((t) => ({
      level: t.level,
      count: tierCounts[t.level] || 0,
      percentage: totalRegisteredPlumbers > 0 ? Math.round(((tierCounts[t.level] || 0) / totalRegisteredPlumbers) * 1000) / 10 : 0,
    }));

    return res.status(200).json({
      kpis: {
        totalRegisteredPlumbers,
        activePlumbers,
        totalReferredSales,
        totalPointsIssued,
        totalPointsRedeemed,
        totalOutstandingPoints,
        totalCustomersReferred: distinctCustomers.size,
        totalRewardsRedeemedCount,
        totalRewardsRedeemedValue,
        pendingVerificationsCount,
        pendingRedemptionsCount,
      },
      charts: {
        monthlySeries,
        newPlumberRegistrations,
        topPerformingPlumbers,
        membershipDistribution,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load loyalty dashboard' });
  } finally {
    // Loyalty dashboard finalized
  }
});

// List all plumbers with search, filters, and sorting
router.get('/plumbers', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  try {
    const q = (req.query.q || '').trim().toLowerCase();
    const level = req.query.level || '';
    const status = req.query.status || '';
    const sort = req.query.sort || 'sales_desc';

    const filter = {};
    if (level && level !== 'All') filter.membership_level = level;
    if (status && status !== 'All') filter.account_status = status;

    const [rawPlumbers, allForMap, users, pendingReds] = await Promise.all([
      col('plumbers').find(filter, { projection: { _id: 0 } }).toArray(),
      col('plumbers').find({}, { projection: { _id: 0, id: 1, full_name: 1, plumber_code: 1, partner_type: 1, referred_by_plumber_id: 1, referral_bonus_credited: 1, referral_bonus_points: 1 } }).toArray(),
      col('users').find({}, { projection: { _id: 0, id: 1, username: 1 } }).toArray(),
      col('reward_redemptions').find({ status: 'Pending' }, { projection: { _id: 0, plumber_id: 1 } }).toArray(),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u.username]));
    const partnerMap = new Map(allForMap.map((x) => [x.id, x]));
    const recruitsCountMap = new Map();
    const recruitsUnlockedMap = new Map();
    for (const x of allForMap) {
      if (x.referred_by_plumber_id) {
        recruitsCountMap.set(x.referred_by_plumber_id, (recruitsCountMap.get(x.referred_by_plumber_id) || 0) + 1);
        if (x.referral_bonus_credited) {
          recruitsUnlockedMap.set(x.referred_by_plumber_id, (recruitsUnlockedMap.get(x.referred_by_plumber_id) || 0) + 1);
        }
      }
    }
    const pendMap = new Map();
    for (const rr of pendingReds) {
      pendMap.set(rr.plumber_id, (pendMap.get(rr.plumber_id) || 0) + 1);
    }

    let plumbers = rawPlumbers.map((p) => {
      const refPartner = p.referred_by_plumber_id ? partnerMap.get(p.referred_by_plumber_id) : null;
      return {
        ...p,
        partner_type: p.partner_type || 'Plumber',
        username: p.user_id ? userMap.get(p.user_id) || null : null,
        pending_redemptions: pendMap.get(p.id) || 0,
        referred_by_name: refPartner?.full_name || null,
        referred_by_code: refPartner?.plumber_code || p.referred_by_code_snapshot || null,
        recruits_count: recruitsCountMap.get(p.id) || 0,
        recruits_unlocked_count: recruitsUnlockedMap.get(p.id) || 0,
      };
    });

    if (q) {
      plumbers = plumbers.filter(
        (p) =>
          (p.full_name || '').toLowerCase().includes(q) ||
          (p.mobile_number || '').toLowerCase().includes(q) ||
          (p.plumber_code || '').toLowerCase().includes(q) ||
          (p.referral_code || '').toLowerCase().includes(q)
      );
    }

    const sorters = {
      sales_desc: (a, b) => Number(b.lifetime_referred_sales || 0) - Number(a.lifetime_referred_sales || 0) || b.id - a.id,
      points_desc: (a, b) => Number(b.available_points || 0) - Number(a.available_points || 0) || Number(b.total_earned_points || 0) - Number(a.total_earned_points || 0),
      earned_desc: (a, b) => Number(b.total_earned_points || 0) - Number(a.total_earned_points || 0),
      newest: (a, b) => String(b.registration_date || '').localeCompare(String(a.registration_date || '')) || b.id - a.id,
      code_asc: (a, b) => String(a.plumber_code || '').localeCompare(String(b.plumber_code || '')),
    };
    plumbers.sort(sorters[sort] || sorters.sales_desc);

    return res.status(200).json({ plumbers });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load plumbers' });
  } finally {
    // List plumbers finalized
  }
});

// Create new plumber + portal login account
router.post('/plumbers', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  try {
    const {
      full_name,
      mobile_number,
      partner_type,
      address,
      profile_picture,
      registration_date,
      account_status,
      username,
      password,
      plumber_code,
      referral_code,
      referred_by_plumber_id,
      referred_by_code,
      notes,
    } = req.body || {};

    if (!full_name || !mobile_number || !username || !password) {
      return res.status(400).json({ error: 'Full name, mobile number, login username, and password are required' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Plumber account password must be at least 6 characters' });
    }

    let referrer = null;
    try {
      referrer = await resolveReferrerPartner({ referred_by_plumber_id, referred_by_code });
    } catch (refErr) {
      return res.status(refErr.status || 400).json({ error: refErr.message });
    }
    const cleanPartnerType = PARTNER_TYPES.includes(partner_type) ? partner_type : 'Plumber';

    const cleanUsername = String(username).trim().toLowerCase();
    const allUsers = await col('users').find({}, { projection: { _id: 0, id: 1, username: 1 } }).toArray();
    if (allUsers.some((u) => String(u.username || '').toLowerCase() === cleanUsername)) {
      return res.status(409).json({ error: 'Login username already exists' });
    }

    const allPlumbers = await col('plumbers').find({}, { projection: { _id: 0, id: 1, plumber_code: 1, referral_code: 1 } }).toArray();
    const existingCodes = new Set(allPlumbers.map((p) => String(p.plumber_code || '').toUpperCase()));
    const existingRefs = new Set(allPlumbers.map((p) => String(p.referral_code || '').toUpperCase()));

    let seq = 1001 + allPlumbers.length;
    let nextCode = (plumber_code || '').trim().toUpperCase();
    if (!nextCode) {
      while (existingCodes.has(`PLB-${seq}`)) {
        seq++;
      }
      nextCode = `PLB-${seq}`;
    } else if (existingCodes.has(nextCode)) {
      return res.status(409).json({ error: `Plumber ID ${nextCode} already exists` });
    }

    let nextRef = (referral_code || '').trim().toUpperCase();
    if (!nextRef) {
      const suffix = nextCode.replace(/^PLB-?/i, '') || String(seq);
      nextRef = `REF-${suffix}`;
      while (existingRefs.has(nextRef)) {
        nextRef = `${nextRef}-${Math.floor(Math.random() * 90 + 10)}`;
      }
    } else if (existingRefs.has(nextRef)) {
      return res.status(409).json({ error: `Referral code ${nextRef} already exists` });
    }

    const finalStatus = ['Active', 'Inactive', 'Suspended'].includes(account_status) ? account_status : 'Active';
    const now = nowSqlDate();

    const { id: userId } = await insertDoc('users', {
      username: cleanUsername,
      full_name: full_name.trim(),
      email: `${cleanUsername}@plumber.alhrsh.pk`,
      password_hash: hashPassword(password),
      role: 'Plumber',
      is_active: finalStatus === 'Active' ? 1 : 0,
      created_at: now,
    });

    const { id: plumberId } = await insertDoc('plumbers', {
      user_id: userId,
      plumber_code: nextCode,
      referral_code: nextRef,
      partner_type: cleanPartnerType,
      full_name: full_name.trim(),
      mobile_number: mobile_number.trim(),
      address: (address || '').trim(),
      profile_picture: (profile_picture || '').trim(),
      registration_date: registration_date || todayDate(),
      account_status: finalStatus,
      membership_level: 'Bronze',
      lifetime_referred_sales: 0,
      tier_qualification_sales: 0,
      total_earned_points: 0,
      available_points: 0,
      redeemed_points: 0,
      recruit_bonus_points_earned: 0,
      carry_forward_sales: 0,
      referred_customers_count: 0,
      referred_by_plumber_id: referrer ? referrer.id : null,
      referred_by_code_snapshot: referrer ? referrer.plumber_code : null,
      referral_bonus_points: RECRUIT_BONUS_POINTS,
      referral_bonus_threshold: RECRUIT_MIN_SALES,
      referral_bonus_credited: 0,
      referral_bonus_credited_at: null,
      notes: (notes || '').trim(),
      created_at: now,
      updated_at: now,
    });

    await logAudit(
      req.user,
      'CREATE_PLUMBER',
      'plumber',
      plumberId,
      `Registered ${cleanPartnerType} ${full_name.trim()} (${nextCode} / ${nextRef})${referrer ? ` • Referred by ${referrer.plumber_code}` : ''}`
    );
    return res.status(201).json({
      id: Number(plumberId),
      plumber_code: nextCode,
      referral_code: nextRef,
      partner_type: cleanPartnerType,
      referred_by_plumber_id: referrer ? referrer.id : null,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to register plumber' });
  } finally {
    // Create plumber finalized
  }
});

function buildPlumberAnalytics(transactions, redemptions) {
  const monthMap = new Map();
  const yearMap = new Map();
  const customerMap = new Map();

  const ensureMonth = (ym) => {
    if (!monthMap.has(ym)) {
      monthMap.set(ym, {
        month: ym,
        sales: 0,
        invoice_total: 0,
        pending_sales: 0,
        earned_points: 0,
        redeemed_points: 0,
        invoices: 0,
        verified_invoices: 0,
      });
    }
    return monthMap.get(ym);
  };

  const ensureYear = (yr) => {
    if (!yearMap.has(yr)) {
      yearMap.set(yr, {
        year: yr,
        sales: 0,
        invoice_total: 0,
        pending_sales: 0,
        earned_points: 0,
        redeemed_points: 0,
        invoices: 0,
        verified_invoices: 0,
      });
    }
    return yearMap.get(yr);
  };

  let totalValidInvoices = 0;
  let totalPendingInvoices = 0;
  let totalReversedInvoices = 0;
  let firstSaleDate = null;
  let lastSaleDate = null;

  for (const t of transactions) {
    const dateStr = String(t.invoice_date || t.created_at || '').slice(0, 10);
    if (!/^\d{4}-\d{2}/.test(dateStr)) continue;
    const ym = dateStr.slice(0, 7);
    const yr = dateStr.slice(0, 4);

    if (t.transaction_status === 'Cancelled' || t.transaction_status === 'Returned') {
      totalReversedInvoices += 1;
      continue;
    }

    const mRec = ensureMonth(ym);
    const yRec = ensureYear(yr);
    const eligible = Number(t.eligible_sales_amount || 0);
    const invAmt = Number(t.total_invoice_amount || eligible || 0);
    const pts = Number(t.points_earned || 0);
    const isVerifiedPaid = t.transaction_status === 'Verified' && t.payment_status === 'Paid';

    totalValidInvoices += 1;
    mRec.invoices += 1;
    yRec.invoices += 1;
    mRec.invoice_total = roundMoney(mRec.invoice_total + invAmt);
    yRec.invoice_total = roundMoney(yRec.invoice_total + invAmt);

    if (!firstSaleDate || dateStr < firstSaleDate) firstSaleDate = dateStr;
    if (!lastSaleDate || dateStr > lastSaleDate) lastSaleDate = dateStr;

    if (isVerifiedPaid) {
      mRec.sales = roundMoney(mRec.sales + eligible);
      yRec.sales = roundMoney(yRec.sales + eligible);
      mRec.earned_points = roundPts(mRec.earned_points + pts);
      yRec.earned_points = roundPts(yRec.earned_points + pts);
      mRec.verified_invoices += 1;
      yRec.verified_invoices += 1;
    } else {
      totalPendingInvoices += 1;
      mRec.pending_sales = roundMoney(mRec.pending_sales + eligible);
      yRec.pending_sales = roundMoney(yRec.pending_sales + eligible);
    }

    const custKey = `${t.customer_name || 'Walk-in Customer'}||${t.customer_mobile || ''}`;
    if (!customerMap.has(custKey)) {
      customerMap.set(custKey, {
        customer_name: t.customer_name || 'Walk-in Customer',
        customer_mobile: t.customer_mobile || '',
        invoices: 0,
        verified_sales: 0,
        last_date: dateStr,
      });
    }
    const cRec = customerMap.get(custKey);
    cRec.invoices += 1;
    if (isVerifiedPaid) {
      cRec.verified_sales = roundMoney(cRec.verified_sales + eligible);
    }
    if (dateStr > cRec.last_date) cRec.last_date = dateStr;
  }

  for (const r of redemptions) {
    if (r.status !== 'Approved') continue;
    const dateStr = String(r.reviewed_at || r.requested_at || '').slice(0, 10);
    if (!/^\d{4}-\d{2}/.test(dateStr)) continue;
    const ym = dateStr.slice(0, 7);
    const yr = dateStr.slice(0, 4);
    const pts = Number(r.required_points || 0);
    ensureMonth(ym).redeemed_points += pts;
    ensureYear(yr).redeemed_points += pts;
  }

  const currentYear = String(new Date().getFullYear());
  if (!yearMap.has(currentYear)) {
    ensureYear(currentYear);
  }

  const yearlySeries = [...yearMap.values()].sort((a, b) => a.year.localeCompare(b.year));
  const availableYears = yearlySeries.map((y) => y.year).sort((a, b) => b.localeCompare(a));

  const monthlyByYear = {};
  for (const yr of availableYears) {
    const months = [];
    for (let m = 1; m <= 12; m += 1) {
      const ym = `${yr}-${String(m).padStart(2, '0')}`;
      const existing = monthMap.get(ym);
      months.push(
        existing || {
          month: ym,
          sales: 0,
          invoice_total: 0,
          pending_sales: 0,
          earned_points: 0,
          redeemed_points: 0,
          invoices: 0,
          verified_invoices: 0,
        }
      );
    }
    monthlyByYear[yr] = months;
  }

  const allActiveMonths = [...monthMap.values()].sort((a, b) => a.month.localeCompare(b.month));
  const activeSalesMonths = allActiveMonths.filter((m) => m.sales > 0);
  const bestMonth = activeSalesMonths.reduce((best, cur) => (!best || cur.sales > best.sales ? cur : best), null);
  const bestYear = yearlySeries.filter((y) => y.sales > 0).reduce((best, cur) => (!best || cur.sales > best.sales ? cur : best), null);

  const totalVerifiedSales = roundMoney(yearlySeries.reduce((s, y) => s + y.sales, 0));
  const totalVerifiedCount = yearlySeries.reduce((s, y) => s + y.verified_invoices, 0);

  return {
    yearlySeries,
    availableYears,
    monthlyByYear,
    allActiveMonths,
    summary: {
      best_month: bestMonth,
      best_year: bestYear,
      avg_monthly_sales: activeSalesMonths.length > 0 ? roundMoney(totalVerifiedSales / activeSalesMonths.length) : 0,
      avg_invoice_value: totalVerifiedCount > 0 ? roundMoney(totalVerifiedSales / totalVerifiedCount) : 0,
      active_months_count: activeSalesMonths.length,
      total_valid_invoices: totalValidInvoices,
      total_pending_invoices: totalPendingInvoices,
      total_reversed_invoices: totalReversedInvoices,
      first_sale_date: firstSaleDate,
      last_sale_date: lastSaleDate,
      top_customers: [...customerMap.values()]
        .sort((a, b) => b.verified_sales - a.verified_sales || b.invoices - a.invoices)
        .slice(0, 8),
    },
  };
}

// Individual plumber profile
router.get('/plumbers/:id', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rawPlumber = await col('plumbers').findOne({ id }, { projection: { _id: 0 } });
    if (!rawPlumber) return res.status(404).json({ error: 'Plumber not found' });

    const [userRow, rawTransactions, rawRedemptions, ledger, users, milestones, referrerRow, recruitRows] = await Promise.all([
      rawPlumber.user_id ? col('users').findOne({ id: rawPlumber.user_id }, { projection: { _id: 0, username: 1 } }) : null,
      col('referred_sales').find({ plumber_id: id }, { projection: { _id: 0 } }).sort({ invoice_date: -1, id: -1 }).toArray(),
      col('reward_redemptions').find({ plumber_id: id }, { projection: { _id: 0 } }).sort({ requested_at: -1, id: -1 }).toArray(),
      col('points_ledger').find({ plumber_id: id }, { projection: { _id: 0 } }).sort({ created_at: -1, id: -1 }).limit(100).toArray(),
      col('users').find({}, { projection: { _id: 0, id: 1, full_name: 1 } }).toArray(),
      col('reward_milestones').find({}, { projection: { _id: 0, id: 1, title: 1 } }).toArray(),
      rawPlumber.referred_by_plumber_id
        ? col('plumbers').findOne({ id: rawPlumber.referred_by_plumber_id }, { projection: { _id: 0, id: 1, plumber_code: 1, referral_code: 1, full_name: 1, partner_type: 1, mobile_number: 1 } })
        : null,
      col('plumbers').find({ referred_by_plumber_id: id }, { projection: { _id: 0 } }).sort({ registration_date: -1, id: -1 }).toArray(),
    ]);

    const plumber = {
      ...rawPlumber,
      partner_type: rawPlumber.partner_type || 'Plumber',
      username: userRow?.username || null,
      referred_by_name: referrerRow?.full_name || null,
      referred_by_code: referrerRow?.plumber_code || rawPlumber.referred_by_code_snapshot || null,
    };
    const referredBy = referrerRow ? { ...referrerRow, partner_type: referrerRow.partner_type || 'Plumber' } : null;
    const recruits = recruitRows.map(formatRecruitRow);
    const userMap = new Map(users.map((u) => [u.id, u.full_name]));
    const milestoneMap = new Map(milestones.map((m) => [m.id, m.title]));

    const transactions = rawTransactions.map((t) => ({
      ...t,
      verified_by_name: t.verified_by ? userMap.get(t.verified_by) || null : null,
    }));

    const redemptions = rawRedemptions.map((r) => ({
      ...r,
      milestone_title: milestoneMap.get(r.milestone_id) || '',
      reviewed_by_name: r.reviewed_by ? userMap.get(r.reviewed_by) || null : null,
    }));

    const nowMonth = new Date().toISOString().slice(0, 7);
    const currentMonthSales = roundMoney(
      transactions
        .filter((t) => t.transaction_status === 'Verified' && t.payment_status === 'Paid' && String(t.invoice_date || '').startsWith(nowMonth))
        .reduce((s, t) => s + Number(t.eligible_sales_amount || 0), 0)
    );
    const currentMonthPoints = transactions
      .filter((t) => t.transaction_status === 'Verified' && t.payment_status === 'Paid' && String(t.invoice_date || '').startsWith(nowMonth))
      .reduce((s, t) => s + Number(t.points_earned || 0), 0);

    const totalRewardValue = roundMoney(
      redemptions
        .filter((r) => r.status === 'Approved')
        .reduce((s, r) => s + Number(r.reward_value || 0), 0)
    );

    const activeTierSales = plumber.tier_qualification_sales ?? plumber.lifetime_referred_sales;
    const tierInfo = getMembershipTierInfo(activeTierSales, plumber.lifetime_referred_sales);
    const analytics = req.user.role === 'Admin' ? buildPlumberAnalytics(transactions, redemptions) : null;

    return res.status(200).json({
      plumber,
      tierInfo,
      stats: {
        total_referred_sales: plumber.lifetime_referred_sales,
        tier_qualification_sales: activeTierSales,
        total_customers: plumber.referred_customers_count,
        total_earned_points: plumber.total_earned_points,
        available_points: plumber.available_points,
        redeemed_points: plumber.redeemed_points,
        total_reward_value: totalRewardValue,
        current_month_sales: currentMonthSales,
        current_month_earned_points: currentMonthPoints,
        carry_forward_sales: plumber.carry_forward_sales,
        recruit_bonus_points_earned: Number(plumber.recruit_bonus_points_earned || 0),
        recruits_count: recruits.length,
        recruits_unlocked_count: recruits.filter((r) => r.bonus_credited).length,
      },
      referredBy,
      recruits,
      analytics,
      transactions,
      redemptions,
      ledger,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load plumber profile' });
  } finally {
    // Plumber profile finalized
  }
});

// Strict Admin-only endpoint for plumber sales analytics (month-wise & year-wise)
router.get('/plumbers/:id/analytics', requireAuth, requireRole('Admin'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const plumber = await col('plumbers').findOne({ id }, { projection: { _id: 0, id: 1, plumber_code: 1, full_name: 1 } });
    if (!plumber) return res.status(404).json({ error: 'Plumber not found' });

    const [transactions, redemptions] = await Promise.all([
      col('referred_sales').find({ plumber_id: id }, { projection: { _id: 0 } }).sort({ invoice_date: -1, id: -1 }).toArray(),
      col('reward_redemptions').find({ plumber_id: id }, { projection: { _id: 0 } }).sort({ requested_at: -1, id: -1 }).toArray(),
    ]);

    return res.status(200).json({
      plumber,
      analytics: buildPlumberAnalytics(transactions, redemptions),
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load plumber analytics' });
  } finally {
    // Plumber analytics finalized
  }
});

// Edit plumber details
router.put('/plumbers/:id', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  const id = Number(req.params.id);
  const {
    full_name,
    partner_type,
    mobile_number,
    address,
    profile_picture,
    account_status,
    referred_by_plumber_id,
    referred_by_code,
    notes,
    new_password,
  } = req.body || {};
  try {
    const existing = await col('plumbers').findOne({ id }, { projection: { _id: 0 } });
    if (!existing) return res.status(404).json({ error: 'Plumber not found' });

    const nextStatus = account_status && ['Active', 'Inactive', 'Suspended'].includes(account_status)
      ? account_status
      : existing.account_status;

    if (new_password && String(new_password).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    const referrerSpecified = referred_by_plumber_id !== undefined || referred_by_code !== undefined;
    let nextReferrer = null;
    if (referrerSpecified) {
      try {
        nextReferrer = await resolveReferrerPartner({
          referred_by_plumber_id,
          referred_by_code,
          excludePlumberId: id,
        });
      } catch (refErr) {
        return res.status(refErr.status || 400).json({ error: refErr.message });
      }
    }

    const nextFullName = full_name !== undefined ? full_name.trim() : existing.full_name;
    const nextPartnerType = partner_type && PARTNER_TYPES.includes(partner_type) ? partner_type : existing.partner_type || 'Plumber';
    const prevReferrerId = existing.referred_by_plumber_id ? Number(existing.referred_by_plumber_id) : null;
    const newReferrerId = referrerSpecified ? (nextReferrer ? nextReferrer.id : null) : prevReferrerId;

    await updateDoc(
      'plumbers',
      { id },
      {
        full_name: nextFullName,
        partner_type: nextPartnerType,
        mobile_number: mobile_number !== undefined ? mobile_number.trim() : existing.mobile_number,
        address: address !== undefined ? address.trim() : existing.address,
        profile_picture: profile_picture !== undefined ? profile_picture : existing.profile_picture,
        account_status: nextStatus,
        referred_by_plumber_id: newReferrerId,
        referred_by_code_snapshot: referrerSpecified
          ? (nextReferrer ? nextReferrer.plumber_code : null)
          : (existing.referred_by_code_snapshot || null),
        referral_bonus_points: existing.referral_bonus_points || RECRUIT_BONUS_POINTS,
        referral_bonus_threshold: existing.referral_bonus_threshold || RECRUIT_MIN_SALES,
        notes: notes !== undefined ? notes : existing.notes,
        updated_at: nowSqlDate(),
      }
    );

    if (referrerSpecified && prevReferrerId !== newReferrerId) {
      await recalculatePlumberLoyalty(null, id, req.user);
      if (prevReferrerId) await recalculatePlumberLoyalty(null, prevReferrerId, req.user);
    }

    if (existing.user_id) {
      const userPatch = {
        full_name: nextFullName,
        is_active: nextStatus === 'Active' ? 1 : 0,
      };
      if (new_password) userPatch.password_hash = hashPassword(new_password);
      await updateDoc('users', { id: existing.user_id }, userPatch);
    }

    await logAudit(req.user, 'UPDATE_PLUMBER', 'plumber', id, `Updated ${nextPartnerType} ${existing.plumber_code} (${nextStatus})`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update plumber' });
  } finally {
    // Update plumber finalized
  }
});

// Quick activate / suspend / deactivate plumber account
router.patch('/plumbers/:id/status', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  const id = Number(req.params.id);
  const { account_status } = req.body || {};
  try {
    if (!['Active', 'Inactive', 'Suspended'].includes(account_status)) {
      return res.status(400).json({ error: 'Valid account_status (Active, Inactive, Suspended) is required' });
    }
    const existing = await col('plumbers').findOne({ id }, { projection: { _id: 0 } });
    if (!existing) return res.status(404).json({ error: 'Plumber not found' });

    await updateDoc('plumbers', { id }, { account_status, updated_at: nowSqlDate() });
    if (existing.user_id) {
      await updateDoc('users', { id: existing.user_id }, { is_active: account_status === 'Active' ? 1 : 0 });
    }
    await logAudit(req.user, 'STATUS_PLUMBER', 'plumber', id, `Changed status of ${existing.plumber_code} to ${account_status}`);
    return res.status(200).json({ ok: true, account_status });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update plumber status' });
  } finally {
    // Plumber status update finalized
  }
});

// Permanently delete plumber/electrician account (keeps billing invoices safe)
router.delete('/plumbers/:id', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  const id = Number(req.params.id);
  try {
    const existing = await col('plumbers').findOne({ id }, { projection: { _id: 0 } });
    if (!existing) return res.status(404).json({ error: 'Plumber / Electrician not found' });

    await Promise.all([
      updateManyDocs(
        'invoices',
        { plumber_id: id },
        { plumber_id: null, referral_code: null, eligible_sales_amount: null, referral_verified: 0 }
      ),
      updateManyDocs(
        'plumbers',
        { referred_by_plumber_id: id },
        { referred_by_plumber_id: null, referred_by_code_snapshot: null }
      ),
      deleteDocs('referred_sales', { plumber_id: id }),
      deleteDocs('reward_redemptions', { plumber_id: id }),
      deleteDocs('points_ledger', { plumber_id: id }),
    ]);

    if (existing.user_id) {
      await deleteDocs('users', { id: existing.user_id, role: 'Plumber' });
    }
    await deleteDocs('plumbers', { id });

    if (existing.referred_by_plumber_id) {
      await recalculatePlumberLoyalty(null, Number(existing.referred_by_plumber_id), req.user);
    }

    await logAudit(
      req.user,
      'DELETE_PLUMBER',
      'plumber',
      id,
      `Deleted ${existing.partner_type || 'Plumber'} ${existing.full_name} (${existing.plumber_code})`
    );
    return res.status(200).json({ ok: true, deleted_plumber_code: existing.plumber_code });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to delete plumber' });
  } finally {
    // Delete plumber finalized
  }
});

// ==================== REFERRED SALES & INVOICES ====================
router.get('/sales', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  try {
    const q = (req.query.q || '').trim().toLowerCase();
    const plumberId = req.query.plumber_id || '';
    const paymentStatus = req.query.payment_status || '';
    const txStatus = req.query.transaction_status || '';
    const dateFrom = req.query.date_from || '';
    const dateTo = req.query.date_to || '';

    const filter = {};
    if (plumberId) filter.plumber_id = Number(plumberId);
    if (paymentStatus && paymentStatus !== 'All') filter.payment_status = paymentStatus;
    if (txStatus && txStatus !== 'All') filter.transaction_status = txStatus;

    const [rawSales, plumbers, users] = await Promise.all([
      col('referred_sales').find(filter, { projection: { _id: 0 } }).sort({ invoice_date: -1, id: -1 }).toArray(),
      col('plumbers').find({}, { projection: { _id: 0, id: 1, full_name: 1, membership_level: 1 } }).toArray(),
      col('users').find({}, { projection: { _id: 0, id: 1, full_name: 1 } }).toArray(),
    ]);

    const plumberMap = new Map(plumbers.map((p) => [p.id, p]));
    const userMap = new Map(users.map((u) => [u.id, u.full_name]));

    let sales = rawSales.map((rs) => {
      const p = plumberMap.get(rs.plumber_id);
      return {
        ...rs,
        plumber_name: p?.full_name || '',
        membership_level: p?.membership_level || 'Bronze',
        verified_by_name: rs.verified_by ? userMap.get(rs.verified_by) || null : null,
      };
    });

    if (dateFrom) sales = sales.filter((s) => String(s.invoice_date || '') >= String(dateFrom));
    if (dateTo) sales = sales.filter((s) => String(s.invoice_date || '') <= String(dateTo));
    if (q) {
      sales = sales.filter(
        (s) =>
          (s.invoice_number || '').toLowerCase().includes(q) ||
          (s.customer_name || '').toLowerCase().includes(q) ||
          (s.customer_mobile || '').toLowerCase().includes(q) ||
          (s.plumber_code_snapshot || '').toLowerCase().includes(q) ||
          (s.plumber_name || '').toLowerCase().includes(q)
      );
    }

    return res.status(200).json({ sales });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load referred sales' });
  } finally {
    // List referred sales finalized
  }
});

router.post('/sales', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  try {
    const {
      invoice_number,
      invoice_date,
      customer_name,
      customer_mobile,
      plumber_id,
      plumber_code,
      total_invoice_amount,
      eligible_sales_amount,
      payment_status,
      verify_now,
      is_genuine_referral,
      notes,
    } = req.body || {};

    if (!invoice_number || !customer_name) {
      return res.status(400).json({ error: 'Invoice number and customer name are required' });
    }
    if (!is_genuine_referral) {
      return res.status(400).json({ error: 'Please confirm that this is a genuine plumber-referred customer (not an independent walk-in)' });
    }

    let plumber = null;
    if (plumber_id) {
      plumber = await col('plumbers').findOne({ id: Number(plumber_id) }, { projection: { _id: 0 } });
    } else if (plumber_code) {
      const cleanCode = String(plumber_code).trim().toUpperCase();
      plumber = await col('plumbers').findOne(
        { $or: [{ plumber_code: cleanCode }, { referral_code: cleanCode }] },
        { projection: { _id: 0 } }
      );
    }

    if (!plumber) return res.status(404).json({ error: 'Selected plumber / referral code not found' });
    if (plumber.account_status !== 'Active') {
      return res.status(400).json({ error: `Plumber ${plumber.plumber_code} is ${plumber.account_status} and cannot receive new referrals` });
    }

    const cleanInv = String(invoice_number).trim();
    const existingAll = await col('referred_sales').find({}, { projection: { _id: 0, id: 1, invoice_number: 1 } }).toArray();
    if (existingAll.some((r) => String(r.invoice_number || '').toLowerCase() === cleanInv.toLowerCase())) {
      return res.status(409).json({ error: `Invoice ${cleanInv} already has a referral recorded. One invoice can only be assigned to one plumber.` });
    }

    const totalAmt = roundMoney(Number(total_invoice_amount || 0));
    const eligibleAmt = roundMoney(eligible_sales_amount !== undefined && eligible_sales_amount !== '' ? Number(eligible_sales_amount) : totalAmt);
    if (totalAmt <= 0 || eligibleAmt < 0 || eligibleAmt > totalAmt) {
      return res.status(400).json({ error: 'Total amount must be > 0 and eligible sales amount must be between 0 and total invoice amount' });
    }

    const payStatus = ['Unpaid', 'Partial', 'Paid'].includes(payment_status) ? payment_status : 'Unpaid';
    const txStatus = verify_now ? 'Verified' : 'Pending';
    const now = nowSqlDate();

    const { id: saleId } = await insertDoc('referred_sales', {
      invoice_id: null,
      invoice_number: cleanInv,
      invoice_date: invoice_date || todayDate(),
      customer_id: null,
      customer_name: customer_name.trim(),
      customer_mobile: (customer_mobile || '').trim(),
      is_genuine_referral: 1,
      plumber_id: plumber.id,
      plumber_code_snapshot: plumber.plumber_code,
      referral_code_snapshot: plumber.referral_code,
      total_invoice_amount: totalAmt,
      eligible_sales_amount: eligibleAmt,
      returned_amount: 0,
      return_notes: '',
      returned_at: null,
      payment_status: payStatus,
      transaction_status: txStatus,
      points_earned: 0,
      notes: (notes || '').trim(),
      verified_by: verify_now ? req.user.id : null,
      verified_at: verify_now ? now : null,
      created_by: req.user.id,
      created_at: now,
      updated_at: now,
    });

    const updatedPlumber = await recalculatePlumberLoyalty(null, plumber.id, req.user);
    await logAudit(
      req.user,
      'CREATE_REFERRED_SALE',
      'referred_sale',
      saleId,
      `Recorded referred sale ${cleanInv} for ${plumber.plumber_code} (Eligible: Rs. ${eligibleAmt}, ${payStatus}, ${txStatus})`
    );
    return res.status(201).json({ id: Number(saleId), plumber: updatedPlumber });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to record referred sale' });
  } finally {
    // Create referred sale finalized
  }
});

router.put('/sales/:id', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  const id = Number(req.params.id);
  const {
    customer_name,
    customer_mobile,
    invoice_date,
    total_invoice_amount,
    eligible_sales_amount,
    payment_status,
    transaction_status,
    notes,
  } = req.body || {};

  try {
    const existing = await col('referred_sales').findOne({ id }, { projection: { _id: 0 } });
    if (!existing) return res.status(404).json({ error: 'Referred sale record not found' });

    const nextTotal = total_invoice_amount !== undefined ? roundMoney(Number(total_invoice_amount)) : existing.total_invoice_amount;
    const nextEligible = eligible_sales_amount !== undefined ? roundMoney(Number(eligible_sales_amount)) : existing.eligible_sales_amount;
    if (nextTotal < 0 || nextEligible < 0 || nextEligible > nextTotal) {
      return res.status(400).json({ error: 'Eligible sales amount must be between 0 and total invoice amount' });
    }

    const nextPay = payment_status && ['Unpaid', 'Partial', 'Paid'].includes(payment_status) ? payment_status : existing.payment_status;
    const nextTx = transaction_status && ['Pending', 'Verified', 'Cancelled', 'Returned'].includes(transaction_status)
      ? transaction_status
      : existing.transaction_status;
    const now = nowSqlDate();

    await updateDoc(
      'referred_sales',
      { id },
      {
        customer_name: customer_name !== undefined ? customer_name.trim() : existing.customer_name,
        customer_mobile: customer_mobile !== undefined ? customer_mobile.trim() : existing.customer_mobile,
        invoice_date: invoice_date || existing.invoice_date,
        total_invoice_amount: nextTotal,
        eligible_sales_amount: nextEligible,
        payment_status: nextPay,
        transaction_status: nextTx,
        notes: notes !== undefined ? notes : existing.notes,
        verified_by: nextTx === 'Verified' && !existing.verified_by ? req.user.id : existing.verified_by,
        verified_at: nextTx === 'Verified' && !existing.verified_at ? now : existing.verified_at,
        updated_at: now,
      }
    );

    if (existing.invoice_id && nextPay !== existing.payment_status) {
      const inv = await col('invoices').findOne({ id: existing.invoice_id }, { projection: { _id: 0 } });
      if (inv) {
        const nextPaidAmt = nextPay === 'Paid' ? inv.grand_total : nextPay === 'Unpaid' ? 0 : inv.paid_amount;
        await updateDoc(
          'invoices',
          { id: existing.invoice_id },
          {
            payment_status: nextPay,
            paid_amount: nextPaidAmt,
            referral_verified: nextTx === 'Verified' ? 1 : 0,
          }
        );
      }
    } else if (existing.invoice_id) {
      await updateDoc(
        'invoices',
        { id: existing.invoice_id },
        {
          referral_verified: nextTx === 'Verified' ? 1 : 0,
          eligible_sales_amount: nextEligible,
        }
      );
    }

    const updatedPlumber = await recalculatePlumberLoyalty(null, existing.plumber_id, req.user);
    await logAudit(req.user, 'UPDATE_REFERRED_SALE', 'referred_sale', id, `Updated ${existing.invoice_number} (${nextPay} / ${nextTx})`);
    return res.status(200).json({ ok: true, plumber: updatedPlumber });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update referred sale' });
  } finally {
    // Update referred sale finalized
  }
});

router.post('/sales/:id/verify', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  const id = Number(req.params.id);
  try {
    const existing = await col('referred_sales').findOne({ id }, { projection: { _id: 0 } });
    if (!existing) return res.status(404).json({ error: 'Referred sale not found' });

    const now = nowSqlDate();
    await updateDoc(
      'referred_sales',
      { id },
      {
        transaction_status: 'Verified',
        verified_by: req.user.id,
        verified_at: now,
        updated_at: now,
      }
    );

    if (existing.invoice_id) {
      await updateDoc('invoices', { id: existing.invoice_id }, { referral_verified: 1 });
    }

    const updatedPlumber = await recalculatePlumberLoyalty(null, existing.plumber_id, req.user);
    await logAudit(req.user, 'VERIFY_REFERRAL', 'referred_sale', id, `Verified referral on ${existing.invoice_number}`);
    return res.status(200).json({ ok: true, plumber: updatedPlumber });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to verify referral' });
  } finally {
    // Verify referral finalized
  }
});

// Mark full customer payment received on a referred sale (syncs linked invoice + triggers points credit)
router.post('/sales/:id/mark-paid', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  const id = Number(req.params.id);
  const { payment_method, payment_date, notes } = req.body || {};
  try {
    const existing = await col('referred_sales').findOne({ id }, { projection: { _id: 0 } });
    if (!existing) return res.status(404).json({ error: 'Referred sale not found' });
    if (existing.transaction_status === 'Cancelled' || existing.transaction_status === 'Returned') {
      return res.status(400).json({ error: `Cannot mark ${existing.transaction_status} sale as Paid` });
    }

    const now = nowSqlDate();
    if (existing.invoice_id) {
      const inv = await col('invoices').findOne({ id: existing.invoice_id }, { projection: { _id: 0 } });
      if (inv) {
        const balance = roundMoney(Math.max(0, Number(inv.grand_total || 0) - Number(inv.paid_amount || 0)));
        if (balance > 0 && inv.customer_id) {
          await insertDoc('payments', {
            customer_id: inv.customer_id,
            invoice_id: inv.id,
            amount: balance,
            payment_date: payment_date || todayDate(),
            method: payment_method || 'Cash',
            reference: 'LOYALTY-FULL-PAY',
            notes: notes || `Full customer payment recorded on ${inv.invoice_number}`,
            created_by: req.user.id,
          });
        }
        await updateDoc('invoices', { id: inv.id }, { paid_amount: roundMoney(inv.grand_total || 0), payment_status: 'Paid' });
      }
    }

    await updateDoc('referred_sales', { id }, { payment_status: 'Paid', updated_at: now });
    const updatedPlumber = await recalculatePlumberLoyalty(null, existing.plumber_id, req.user);
    await logAudit(
      req.user,
      'MARK_SALE_PAID',
      'referred_sale',
      id,
      `Marked full customer payment received on ${existing.invoice_number} for ${existing.plumber_code_snapshot}`
    );
    return res.status(200).json({ ok: true, plumber: updatedPlumber });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to mark customer payment received' });
  } finally {
    // Mark sale paid finalized
  }
});

router.post('/sales/:id/partial-return', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  const id = Number(req.params.id);
  const { return_amount, reason, return_date } = req.body || {};
  try {
    const amt = roundMoney(Number(return_amount || 0));
    if (!Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ error: 'Return amount must be greater than 0' });
    }

    const existing = await col('referred_sales').findOne({ id }, { projection: { _id: 0 } });
    if (!existing) return res.status(404).json({ error: 'Referred sale not found' });
    if (existing.transaction_status === 'Cancelled') {
      return res.status(400).json({ error: 'Cannot record return on a cancelled invoice' });
    }

    const curEligible = roundMoney(Number(existing.eligible_sales_amount || 0));
    if (curEligible <= 0) {
      return res.status(400).json({ error: 'No remaining eligible sale amount to return on this invoice' });
    }
    if (amt > curEligible) {
      return res.status(400).json({
        error: `Return amount (${amt}) cannot exceed remaining eligible sale amount (${curEligible})`,
      });
    }

    const nextEligible = roundMoney(Math.max(0, curEligible - amt));
    const nextReturnedTotal = roundMoney(Number(existing.returned_amount || 0) + amt);
    const nextStatus = nextEligible === 0 ? 'Returned' : existing.transaction_status;
    const dateLabel = return_date ? String(return_date).slice(0, 10) : todayDate();
    const noteTag = `[Return ${dateLabel}: -${amt}${reason ? ` (${String(reason).trim()})` : ''}]`;
    const nextNotes = existing.notes ? `${existing.notes} | ${noteTag}` : noteTag;
    const now = nowSqlDate();

    await updateDoc(
      'referred_sales',
      { id },
      {
        eligible_sales_amount: nextEligible,
        returned_amount: nextReturnedTotal,
        transaction_status: nextStatus,
        notes: nextNotes,
        updated_at: now,
      }
    );

    if (existing.invoice_id) {
      await updateDoc(
        'invoices',
        { id: existing.invoice_id },
        {
          eligible_sales_amount: nextEligible,
          referral_verified: nextEligible > 0 && nextStatus === 'Verified' ? 1 : 0,
        }
      );
    }

    const updatedPlumber = await recalculatePlumberLoyalty(null, existing.plumber_id, req.user);
    await logAudit(
      req.user,
      'PARTIAL_GOODS_RETURN',
      'referred_sale',
      id,
      `Deducted Rs. ${amt} leftover goods return on ${existing.invoice_number} (Net eligible: Rs. ${nextEligible})`,
      { return_amount: amt, prev_eligible: curEligible, net_eligible: nextEligible, reason: reason || '' }
    );
    return res.status(200).json({
      ok: true,
      returned_amount: amt,
      total_returned_amount: nextReturnedTotal,
      net_eligible_sales: nextEligible,
      transaction_status: nextStatus,
      plumber: updatedPlumber,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to record partial return' });
  } finally {
    // Partial return finalized
  }
});

router.post('/sales/:id/reverse', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  const id = Number(req.params.id);
  const { status, reason } = req.body || {};
  const nextStatus = status === 'Cancelled' ? 'Cancelled' : 'Returned';

  try {
    const existing = await col('referred_sales').findOne({ id }, { projection: { _id: 0 } });
    if (!existing) return res.status(404).json({ error: 'Referred sale not found' });

    const nextNotes = reason ? `${existing.notes ? `${existing.notes} | ` : ''}${nextStatus}: ${reason}` : existing.notes;
    await updateDoc(
      'referred_sales',
      { id },
      {
        transaction_status: nextStatus,
        notes: nextNotes,
        updated_at: nowSqlDate(),
      }
    );

    if (existing.invoice_id) {
      await updateDoc('invoices', { id: existing.invoice_id }, { referral_verified: 0 });
    }

    const updatedPlumber = await recalculatePlumberLoyalty(null, existing.plumber_id, req.user);
    await logAudit(req.user, 'REVERSE_REFERRAL_POINTS', 'referred_sale', id, `Marked ${existing.invoice_number} as ${nextStatus} and reversed points`);
    return res.status(200).json({ ok: true, plumber: updatedPlumber });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to reverse referral points' });
  } finally {
    // Reverse referral finalized
  }
});

// ==================== MILESTONES & REDEMPTION APPROVALS ====================
router.get('/milestones', requireAuth, requirePermission('manage_loyalty'), async (_req, res) => {
  try {
    const milestones = await col('reward_milestones').find({}, { projection: { _id: 0 } }).sort({ required_points: 1 }).toArray();
    return res.status(200).json({ milestones });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load reward milestones' });
  } finally {
    // Milestones query finalized
  }
});

router.get('/redemptions', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  try {
    const status = req.query.status || '';
    const filter = status && status !== 'All' ? { status } : {};

    const [rawReds, milestones, plumbers, users] = await Promise.all([
      col('reward_redemptions').find(filter, { projection: { _id: 0 } }).toArray(),
      col('reward_milestones').find({}, { projection: { _id: 0, id: 1, title: 1 } }).toArray(),
      col('plumbers').find({}, { projection: { _id: 0, id: 1, plumber_code: 1, full_name: 1, mobile_number: 1, membership_level: 1, available_points: 1 } }).toArray(),
      col('users').find({}, { projection: { _id: 0, id: 1, full_name: 1 } }).toArray(),
    ]);

    const mMap = new Map(milestones.map((m) => [m.id, m.title]));
    const pMap = new Map(plumbers.map((p) => [p.id, p]));
    const uMap = new Map(users.map((u) => [u.id, u.full_name]));

    const statusRank = { Pending: 0, Approved: 1, Rejected: 2 };
    const redemptions = rawReds
      .map((rr) => {
        const p = pMap.get(rr.plumber_id);
        return {
          ...rr,
          milestone_title: mMap.get(rr.milestone_id) || '',
          plumber_code: p?.plumber_code || '',
          plumber_name: p?.full_name || '',
          mobile_number: p?.mobile_number || '',
          membership_level: p?.membership_level || 'Bronze',
          available_points: p?.available_points || 0,
          reviewed_by_name: rr.reviewed_by ? uMap.get(rr.reviewed_by) || null : null,
        };
      })
      .sort((a, b) => {
        const rA = statusRank[a.status] ?? 2;
        const rB = statusRank[b.status] ?? 2;
        if (rA !== rB) return rA - rB;
        return String(b.requested_at || '').localeCompare(String(a.requested_at || ''));
      });

    return res.status(200).json({ redemptions });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load redemptions' });
  } finally {
    // Redemptions query finalized
  }
});

router.post('/redemptions/:id/review', requireAuth, requirePermission('manage_loyalty'), async (req, res) => {
  const id = Number(req.params.id);
  const { action, admin_notes } = req.body || {};
  try {
    if (!['Approve', 'Reject'].includes(action)) {
      return res.status(400).json({ error: 'Action must be Approve or Reject' });
    }

    const redemption = await col('reward_redemptions').findOne({ id }, { projection: { _id: 0 } });
    if (!redemption) return res.status(404).json({ error: 'Redemption request not found' });
    if (redemption.status !== 'Pending') {
      return res.status(400).json({ error: `This redemption request is already ${redemption.status}` });
    }

    const plumber = await col('plumbers').findOne({ id: redemption.plumber_id }, { projection: { _id: 0 } });
    if (!plumber) return res.status(404).json({ error: 'Plumber not found' });

    if (action === 'Approve' && Number(plumber.available_points) < Number(redemption.required_points)) {
      return res.status(400).json({
        error: `Insufficient available points (${plumber.available_points} pts available, ${redemption.required_points} pts required)`,
      });
    }

    const nextStatus = action === 'Approve' ? 'Approved' : 'Rejected';
    const now = nowSqlDate();
    await updateDoc(
      'reward_redemptions',
      { id },
      {
        status: nextStatus,
        admin_notes: (admin_notes || '').trim(),
        reviewed_by: req.user.id,
        reviewed_at: now,
      }
    );

    if (action === 'Approve') {
      await insertDoc('points_ledger', {
        plumber_id: plumber.id,
        redemption_id: id,
        referred_sale_id: null,
        entry_type: 'REDEEM',
        points: -Math.abs(Number(redemption.required_points)),
        eligible_amount: 0,
        description: `Approved Rs. ${redemption.reward_value} shopping credit (${redemption.required_points} pts)`,
        created_by: req.user.id,
        created_at: now,
      });
    }

    const updatedPlumber = await recalculatePlumberLoyalty(null, plumber.id, req.user);
    await logAudit(
      req.user,
      action === 'Approve' ? 'APPROVE_REDEMPTION' : 'REJECT_REDEMPTION',
      'reward_redemption',
      id,
      `${nextStatus} redemption of ${redemption.required_points} pts (Rs. ${redemption.reward_value}) for ${plumber.plumber_code}`
    );
    return res.status(200).json({ ok: true, status: nextStatus, plumber: updatedPlumber });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to review redemption' });
  } finally {
    // Review redemption finalized
  }
});

export default router;
