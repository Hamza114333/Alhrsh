import express from 'express';
import { getDb, logAudit } from '../db.js';
import { hashPassword } from '../auth.js';
import { requireAuth, requirePermission, requireRole } from '../middleware.js';
import { roundMoney } from '../pricingHelper.js';
import { getMembershipTierInfo, MEMBERSHIP_TIERS, recalculatePlumberLoyalty } from '../loyaltyEngine.js';

const router = express.Router();

// Lookup active plumbers for Billing / Invoice referral attribution
router.get('/plumbers/lookup', requireAuth, requirePermission('create_invoices', 'manage_loyalty'), (req, res) => {
  try {
    const db = getDb();
    const q = (req.query.q || '').trim().toLowerCase();
    let sql = `
      SELECT id, plumber_code, referral_code, full_name, mobile_number, membership_level, account_status
      FROM plumbers
      WHERE account_status = 'Active'
    `;
    const params = [];
    if (q) {
      sql += ` AND (LOWER(plumber_code) LIKE ? OR LOWER(referral_code) LIKE ? OR LOWER(full_name) LIKE ? OR LOWER(mobile_number) LIKE ?)`;
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY plumber_code ASC';
    return res.status(200).json({ plumbers: db.prepare(sql).all(...params) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to lookup plumbers' });
  } finally {
    // Plumber lookup finalized
  }
});

// Admin Dashboard Overview & Charts
router.get('/dashboard', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  try {
    const db = getDb();
    const { date_from, date_to, month, year, membership_level } = req.query;

    const plumberWhere = [];
    const plumberParams = [];
    if (membership_level && membership_level !== 'All') {
      plumberWhere.push('p.membership_level = ?');
      plumberParams.push(membership_level);
    }
    const plumberFilterSql = plumberWhere.length ? `WHERE ${plumberWhere.join(' AND ')}` : '';

    const allPlumbers = db.prepare(`SELECT * FROM plumbers p ${plumberFilterSql}`).all(...plumberParams);
    const filteredPlumberIds = new Set(allPlumbers.map((p) => p.id));

    const totalRegisteredPlumbers = allPlumbers.length;
    const activePlumbers = allPlumbers.filter((p) => p.account_status === 'Active').length;
    const totalPointsRedeemed = allPlumbers.reduce((s, p) => s + Number(p.redeemed_points || 0), 0);
    const totalOutstandingPoints = allPlumbers.reduce((s, p) => s + Math.max(0, Number(p.available_points || 0)), 0);

    // Build sale filter SQL
    const saleWhere = [];
    const saleParams = [];
    if (date_from) {
      saleWhere.push('rs.invoice_date >= ?');
      saleParams.push(date_from);
    }
    if (date_to) {
      saleWhere.push('rs.invoice_date <= ?');
      saleParams.push(date_to);
    }
    if (year) {
      saleWhere.push("strftime('%Y', rs.invoice_date) = ?");
      saleParams.push(String(year));
    }
    if (month) {
      const mStr = String(month).padStart(2, '0');
      saleWhere.push("strftime('%m', rs.invoice_date) = ?");
      saleParams.push(mStr);
    }
    if (membership_level && membership_level !== 'All') {
      saleWhere.push('p.membership_level = ?');
      saleParams.push(membership_level);
    }

    const saleFilterSql = saleWhere.length ? `WHERE ${saleWhere.join(' AND ')}` : '';
    const salesRows = db
      .prepare(
        `SELECT rs.*, p.full_name AS plumber_name, p.membership_level
         FROM referred_sales rs
         JOIN plumbers p ON p.id = rs.plumber_id
         ${saleFilterSql}
         ORDER BY rs.invoice_date ASC, rs.id ASC`
      )
      .all(...saleParams);

    const qualifyingSales = salesRows.filter((s) => s.transaction_status === 'Verified' && s.payment_status === 'Paid');
    const totalReferredSales = roundMoney(qualifyingSales.reduce((s, r) => s + Number(r.eligible_sales_amount || 0), 0));
    const totalPointsIssued = qualifyingSales.reduce((s, r) => s + Number(r.points_earned || 0), 0);

    const distinctCustomers = new Set();
    for (const s of qualifyingSales) {
      const key = (s.customer_mobile || '').trim() || (s.customer_name || '').trim().toLowerCase();
      if (key) distinctCustomers.add(key);
    }

    // Redemptions filtered by membership level & dates
    const redWhere = ["rr.status = 'Approved'"];
    const redParams = [];
    if (membership_level && membership_level !== 'All') {
      redWhere.push('p.membership_level = ?');
      redParams.push(membership_level);
    }
    if (date_from) {
      redWhere.push('date(rr.reviewed_at) >= ?');
      redParams.push(date_from);
    }
    if (date_to) {
      redWhere.push('date(rr.reviewed_at) <= ?');
      redParams.push(date_to);
    }
    if (year) {
      redWhere.push("strftime('%Y', COALESCE(rr.reviewed_at, rr.requested_at)) = ?");
      redParams.push(String(year));
    }
    if (month) {
      redWhere.push("strftime('%m', COALESCE(rr.reviewed_at, rr.requested_at)) = ?");
      redParams.push(String(month).padStart(2, '0'));
    }

    const approvedRedemptions = db
      .prepare(
        `SELECT rr.*, p.full_name AS plumber_name
         FROM reward_redemptions rr
         JOIN plumbers p ON p.id = rr.plumber_id
         WHERE ${redWhere.join(' AND ')}`
      )
      .all(...redParams);

    const totalRewardsRedeemedCount = approvedRedemptions.length;
    const totalRewardsRedeemedValue = roundMoney(approvedRedemptions.reduce((s, r) => s + Number(r.reward_value || 0), 0));

    const pendingVerificationsCount = db
      .prepare("SELECT COUNT(*) AS c FROM referred_sales WHERE transaction_status = 'Pending'")
      .get().c;
    const pendingRedemptionsCount = db
      .prepare("SELECT COUNT(*) AS c FROM reward_redemptions WHERE status = 'Pending'")
      .get().c;

    // Chart 1 & 2: Monthly Referred Sales & Monthly Points Distribution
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
      bucket.earned_points += Number(s.points_earned || 0);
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

    // Chart 3: New Plumber Registrations by Month
    const regMap = new Map();
    for (const p of allPlumbers) {
      if (year && !String(p.registration_date || '').startsWith(String(year))) continue;
      if (month && String(p.registration_date || '').slice(5, 7) !== String(month).padStart(2, '0')) continue;
      const ym = (p.registration_date || '').slice(0, 7);
      if (!ym) continue;
      regMap.set(ym, (regMap.get(ym) || 0) + 1);
    }
    const newPlumberRegistrations = Array.from(regMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([m, count]) => ({ month: m, count }));

    // Chart 4: Top Performing Plumbers (respecting sales filter when applied, or lifetime)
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
      entry.points += Number(s.points_earned || 0);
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

    // Chart 5: Membership Level Distribution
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
router.get('/plumbers', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  try {
    const db = getDb();
    const q = (req.query.q || '').trim().toLowerCase();
    const level = req.query.level || '';
    const status = req.query.status || '';
    const sort = req.query.sort || 'sales_desc';

    let sql = `
      SELECT p.*, u.username,
        (SELECT COUNT(*) FROM reward_redemptions rr WHERE rr.plumber_id = p.id AND rr.status = 'Pending') AS pending_redemptions
      FROM plumbers p
      LEFT JOIN users u ON u.id = p.user_id
      WHERE 1=1
    `;
    const params = [];

    if (q) {
      sql += ` AND (LOWER(p.full_name) LIKE ? OR LOWER(p.mobile_number) LIKE ? OR LOWER(p.plumber_code) LIKE ? OR LOWER(p.referral_code) LIKE ?)`;
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (level && level !== 'All') {
      sql += ' AND p.membership_level = ?';
      params.push(level);
    }
    if (status && status !== 'All') {
      sql += ' AND p.account_status = ?';
      params.push(status);
    }

    const sortSqlMap = {
      sales_desc: 'p.lifetime_referred_sales DESC, p.id DESC',
      points_desc: 'p.available_points DESC, p.total_earned_points DESC',
      earned_desc: 'p.total_earned_points DESC',
      newest: 'p.registration_date DESC, p.id DESC',
      code_asc: 'p.plumber_code ASC',
    };
    sql += ` ORDER BY ${sortSqlMap[sort] || sortSqlMap.sales_desc}`;

    const plumbers = db.prepare(sql).all(...params);
    return res.status(200).json({ plumbers });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load plumbers' });
  } finally {
    // List plumbers finalized
  }
});

// Create new plumber + portal login account
router.post('/plumbers', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  const db = getDb();
  let inTx = false;
  try {
    const {
      full_name,
      mobile_number,
      address,
      profile_picture,
      registration_date,
      account_status,
      username,
      password,
      plumber_code,
      referral_code,
      notes,
    } = req.body || {};

    if (!full_name || !mobile_number || !username || !password) {
      return res.status(400).json({ error: 'Full name, mobile number, login username, and password are required' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Plumber account password must be at least 6 characters' });
    }

    const cleanUsername = String(username).trim().toLowerCase();
    if (db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(cleanUsername)) {
      return res.status(409).json({ error: 'Login username already exists' });
    }

    // Auto-generate unique PLB-10XX and REF-10XX if omitted
    const maxRow = db.prepare("SELECT COUNT(*) AS c FROM plumbers").get();
    let seq = 1001 + Number(maxRow.c || 0);
    let nextCode = (plumber_code || '').trim().toUpperCase();
    if (!nextCode) {
      while (db.prepare('SELECT id FROM plumbers WHERE UPPER(plumber_code) = ?').get(`PLB-${seq}`)) {
        seq++;
      }
      nextCode = `PLB-${seq}`;
    } else if (db.prepare('SELECT id FROM plumbers WHERE UPPER(plumber_code) = ?').get(nextCode)) {
      return res.status(409).json({ error: `Plumber ID ${nextCode} already exists` });
    }

    let nextRef = (referral_code || '').trim().toUpperCase();
    if (!nextRef) {
      const suffix = nextCode.replace(/^PLB-?/i, '') || String(seq);
      nextRef = `REF-${suffix}`;
      while (db.prepare('SELECT id FROM plumbers WHERE UPPER(referral_code) = ?').get(nextRef)) {
        nextRef = `${nextRef}-${Math.floor(Math.random() * 90 + 10)}`;
      }
    } else if (db.prepare('SELECT id FROM plumbers WHERE UPPER(referral_code) = ?').get(nextRef)) {
      return res.status(409).json({ error: `Referral code ${nextRef} already exists` });
    }

    const finalStatus = ['Active', 'Inactive', 'Suspended'].includes(account_status) ? account_status : 'Active';

    db.exec('BEGIN');
    inTx = true;
    const userInfo = db
      .prepare(
        `INSERT INTO users (username, full_name, email, password_hash, role, is_active)
         VALUES (?, ?, ?, ?, 'Plumber', ?)`
      )
      .run(
        cleanUsername,
        full_name.trim(),
        `${cleanUsername}@plumber.alhrsh.pk`,
        hashPassword(password),
        finalStatus === 'Active' ? 1 : 0
      );

    const plumberInfo = db
      .prepare(
        `INSERT INTO plumbers (
          user_id, plumber_code, referral_code, full_name, mobile_number, address,
          profile_picture, registration_date, account_status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userInfo.lastInsertRowid,
        nextCode,
        nextRef,
        full_name.trim(),
        mobile_number.trim(),
        (address || '').trim(),
        (profile_picture || '').trim(),
        registration_date || new Date().toISOString().slice(0, 10),
        finalStatus,
        (notes || '').trim()
      );

    logAudit(
      req.user,
      'CREATE_PLUMBER',
      'plumber',
      plumberInfo.lastInsertRowid,
      `Registered plumber ${full_name.trim()} (${nextCode} / ${nextRef})`
    );
    db.exec('COMMIT');
    inTx = false;
    return res.status(201).json({
      id: Number(plumberInfo.lastInsertRowid),
      plumber_code: nextCode,
      referral_code: nextRef,
    });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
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
      mRec.earned_points += pts;
      yRec.earned_points += pts;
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
router.get('/plumbers/:id', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const plumber = db
      .prepare(
        `SELECT p.*, u.username
         FROM plumbers p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE p.id = ?`
      )
      .get(id);
    if (!plumber) return res.status(404).json({ error: 'Plumber not found' });

    const transactions = db
      .prepare(
        `SELECT rs.*, u.full_name AS verified_by_name
         FROM referred_sales rs
         LEFT JOIN users u ON u.id = rs.verified_by
         WHERE rs.plumber_id = ?
         ORDER BY rs.invoice_date DESC, rs.id DESC`
      )
      .all(id);

    const redemptions = db
      .prepare(
        `SELECT rr.*, rm.title AS milestone_title, u.full_name AS reviewed_by_name
         FROM reward_redemptions rr
         JOIN reward_milestones rm ON rm.id = rr.milestone_id
         LEFT JOIN users u ON u.id = rr.reviewed_by
         WHERE rr.plumber_id = ?
         ORDER BY rr.requested_at DESC, rr.id DESC`
      )
      .all(id);

    const ledger = db
      .prepare(
        `SELECT * FROM points_ledger
         WHERE plumber_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 100`
      )
      .all(id);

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

    const tierInfo = getMembershipTierInfo(plumber.lifetime_referred_sales);
    const analytics = req.user.role === 'Admin' ? buildPlumberAnalytics(transactions, redemptions) : null;

    return res.status(200).json({
      plumber,
      tierInfo,
      stats: {
        total_referred_sales: plumber.lifetime_referred_sales,
        total_customers: plumber.referred_customers_count,
        total_earned_points: plumber.total_earned_points,
        available_points: plumber.available_points,
        redeemed_points: plumber.redeemed_points,
        total_reward_value: totalRewardValue,
        current_month_sales: currentMonthSales,
        current_month_earned_points: currentMonthPoints,
        carry_forward_sales: plumber.carry_forward_sales,
      },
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
router.get('/plumbers/:id/analytics', requireAuth, requireRole('Admin'), (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const plumber = db.prepare('SELECT id, plumber_code, full_name FROM plumbers WHERE id = ?').get(id);
    if (!plumber) return res.status(404).json({ error: 'Plumber not found' });

    const transactions = db
      .prepare('SELECT * FROM referred_sales WHERE plumber_id = ? ORDER BY invoice_date DESC, id DESC')
      .all(id);
    const redemptions = db
      .prepare('SELECT * FROM reward_redemptions WHERE plumber_id = ? ORDER BY requested_at DESC, id DESC')
      .all(id);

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
router.put('/plumbers/:id', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  const { id } = req.params;
  const { full_name, mobile_number, address, profile_picture, account_status, notes, new_password } = req.body || {};
  const db = getDb();
  let inTx = false;
  try {
    const existing = db.prepare('SELECT * FROM plumbers WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Plumber not found' });

    const nextStatus = account_status && ['Active', 'Inactive', 'Suspended'].includes(account_status)
      ? account_status
      : existing.account_status;

    if (new_password && String(new_password).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    db.exec('BEGIN');
    inTx = true;
    db.prepare(
      `UPDATE plumbers
       SET full_name = ?, mobile_number = ?, address = ?, profile_picture = ?, account_status = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      full_name !== undefined ? full_name.trim() : existing.full_name,
      mobile_number !== undefined ? mobile_number.trim() : existing.mobile_number,
      address !== undefined ? address.trim() : existing.address,
      profile_picture !== undefined ? profile_picture : existing.profile_picture,
      nextStatus,
      notes !== undefined ? notes : existing.notes,
      id
    );

    if (existing.user_id) {
      if (new_password) {
        db.prepare('UPDATE users SET full_name = ?, is_active = ?, password_hash = ? WHERE id = ?').run(
          full_name !== undefined ? full_name.trim() : existing.full_name,
          nextStatus === 'Active' ? 1 : 0,
          hashPassword(new_password),
          existing.user_id
        );
      } else {
        db.prepare('UPDATE users SET full_name = ?, is_active = ? WHERE id = ?').run(
          full_name !== undefined ? full_name.trim() : existing.full_name,
          nextStatus === 'Active' ? 1 : 0,
          existing.user_id
        );
      }
    }

    logAudit(req.user, 'UPDATE_PLUMBER', 'plumber', id, `Updated plumber ${existing.plumber_code} (${nextStatus})`);
    db.exec('COMMIT');
    inTx = false;
    return res.status(200).json({ ok: true });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to update plumber' });
  } finally {
    // Update plumber finalized
  }
});

// Quick activate / suspend / deactivate plumber account
router.patch('/plumbers/:id/status', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  const { id } = req.params;
  const { account_status } = req.body || {};
  const db = getDb();
  let inTx = false;
  try {
    if (!['Active', 'Inactive', 'Suspended'].includes(account_status)) {
      return res.status(400).json({ error: 'Valid account_status (Active, Inactive, Suspended) is required' });
    }
    const existing = db.prepare('SELECT * FROM plumbers WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Plumber not found' });

    db.exec('BEGIN');
    inTx = true;
    db.prepare("UPDATE plumbers SET account_status = ?, updated_at = datetime('now') WHERE id = ?").run(account_status, id);
    if (existing.user_id) {
      db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(account_status === 'Active' ? 1 : 0, existing.user_id);
    }
    logAudit(req.user, 'STATUS_PLUMBER', 'plumber', id, `Changed status of ${existing.plumber_code} to ${account_status}`);
    db.exec('COMMIT');
    inTx = false;
    return res.status(200).json({ ok: true, account_status });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to update plumber status' });
  } finally {
    // Plumber status update finalized
  }
});

// ==================== REFERRED SALES & INVOICES ====================
router.get('/sales', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  try {
    const db = getDb();
    const q = (req.query.q || '').trim().toLowerCase();
    const plumberId = req.query.plumber_id || '';
    const paymentStatus = req.query.payment_status || '';
    const txStatus = req.query.transaction_status || '';
    const dateFrom = req.query.date_from || '';
    const dateTo = req.query.date_to || '';

    let sql = `
      SELECT rs.*, p.full_name AS plumber_name, p.membership_level, u.full_name AS verified_by_name
      FROM referred_sales rs
      JOIN plumbers p ON p.id = rs.plumber_id
      LEFT JOIN users u ON u.id = rs.verified_by
      WHERE 1=1
    `;
    const params = [];

    if (q) {
      sql += ` AND (LOWER(rs.invoice_number) LIKE ? OR LOWER(rs.customer_name) LIKE ? OR LOWER(rs.customer_mobile) LIKE ? OR LOWER(rs.plumber_code_snapshot) LIKE ? OR LOWER(p.full_name) LIKE ?)`;
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (plumberId) {
      sql += ' AND rs.plumber_id = ?';
      params.push(Number(plumberId));
    }
    if (paymentStatus && paymentStatus !== 'All') {
      sql += ' AND rs.payment_status = ?';
      params.push(paymentStatus);
    }
    if (txStatus && txStatus !== 'All') {
      sql += ' AND rs.transaction_status = ?';
      params.push(txStatus);
    }
    if (dateFrom) {
      sql += ' AND rs.invoice_date >= ?';
      params.push(dateFrom);
    }
    if (dateTo) {
      sql += ' AND rs.invoice_date <= ?';
      params.push(dateTo);
    }

    sql += ' ORDER BY rs.invoice_date DESC, rs.id DESC';
    return res.status(200).json({ sales: db.prepare(sql).all(...params) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load referred sales' });
  } finally {
    // List referred sales finalized
  }
});

router.post('/sales', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  const db = getDb();
  let inTx = false;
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
      plumber = db.prepare('SELECT * FROM plumbers WHERE id = ?').get(plumber_id);
    } else if (plumber_code) {
      const cleanCode = String(plumber_code).trim().toUpperCase();
      plumber = db
        .prepare('SELECT * FROM plumbers WHERE UPPER(plumber_code) = ? OR UPPER(referral_code) = ?')
        .get(cleanCode, cleanCode);
    }

    if (!plumber) return res.status(404).json({ error: 'Selected plumber / referral code not found' });
    if (plumber.account_status !== 'Active') {
      return res.status(400).json({ error: `Plumber ${plumber.plumber_code} is ${plumber.account_status} and cannot receive new referrals` });
    }

    const cleanInv = String(invoice_number).trim();
    if (db.prepare('SELECT id FROM referred_sales WHERE LOWER(invoice_number) = LOWER(?)').get(cleanInv)) {
      return res.status(409).json({ error: `Invoice ${cleanInv} already has a referral recorded. One invoice can only be assigned to one plumber.` });
    }

    const totalAmt = roundMoney(Number(total_invoice_amount || 0));
    const eligibleAmt = roundMoney(eligible_sales_amount !== undefined && eligible_sales_amount !== '' ? Number(eligible_sales_amount) : totalAmt);
    if (totalAmt <= 0 || eligibleAmt < 0 || eligibleAmt > totalAmt) {
      return res.status(400).json({ error: 'Total amount must be > 0 and eligible sales amount must be between 0 and total invoice amount' });
    }

    const payStatus = ['Unpaid', 'Partial', 'Paid'].includes(payment_status) ? payment_status : 'Unpaid';
    const txStatus = verify_now ? 'Verified' : 'Pending';

    db.exec('BEGIN');
    inTx = true;
    const info = db
      .prepare(
        `INSERT INTO referred_sales (
          invoice_number, invoice_date, customer_name, customer_mobile, is_genuine_referral,
          plumber_id, plumber_code_snapshot, referral_code_snapshot,
          total_invoice_amount, eligible_sales_amount, payment_status, transaction_status,
          notes, verified_by, verified_at, created_by
        ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        cleanInv,
        invoice_date || new Date().toISOString().slice(0, 10),
        customer_name.trim(),
        (customer_mobile || '').trim(),
        plumber.id,
        plumber.plumber_code,
        plumber.referral_code,
        totalAmt,
        eligibleAmt,
        payStatus,
        txStatus,
        (notes || '').trim(),
        verify_now ? req.user.id : null,
        verify_now ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null,
        req.user.id
      );

    const updatedPlumber = recalculatePlumberLoyalty(db, plumber.id, req.user);
    logAudit(
      req.user,
      'CREATE_REFERRED_SALE',
      'referred_sale',
      info.lastInsertRowid,
      `Recorded referred sale ${cleanInv} for ${plumber.plumber_code} (Eligible: Rs. ${eligibleAmt}, ${payStatus}, ${txStatus})`
    );
    db.exec('COMMIT');
    inTx = false;
    return res.status(201).json({ id: Number(info.lastInsertRowid), plumber: updatedPlumber });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to record referred sale' });
  } finally {
    // Create referred sale finalized
  }
});

router.put('/sales/:id', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  const { id } = req.params;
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

  const db = getDb();
  let inTx = false;
  try {
    const existing = db.prepare('SELECT * FROM referred_sales WHERE id = ?').get(id);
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

    db.exec('BEGIN');
    inTx = true;
    db.prepare(
      `UPDATE referred_sales
       SET customer_name = ?, customer_mobile = ?, invoice_date = ?,
           total_invoice_amount = ?, eligible_sales_amount = ?,
           payment_status = ?, transaction_status = ?, notes = ?,
           verified_by = CASE WHEN ? = 'Verified' AND verified_by IS NULL THEN ? ELSE verified_by END,
           verified_at = CASE WHEN ? = 'Verified' AND verified_at IS NULL THEN datetime('now') ELSE verified_at END,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      customer_name !== undefined ? customer_name.trim() : existing.customer_name,
      customer_mobile !== undefined ? customer_mobile.trim() : existing.customer_mobile,
      invoice_date || existing.invoice_date,
      nextTotal,
      nextEligible,
      nextPay,
      nextTx,
      notes !== undefined ? notes : existing.notes,
      nextTx,
      req.user.id,
      nextTx,
      id
    );

    // Sync payment status back to linked ALHRSH invoice if linked
    if (existing.invoice_id && nextPay !== existing.payment_status) {
      const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(existing.invoice_id);
      if (inv) {
        const nextPaidAmt = nextPay === 'Paid' ? inv.grand_total : nextPay === 'Unpaid' ? 0 : inv.paid_amount;
        db.prepare('UPDATE invoices SET payment_status = ?, paid_amount = ?, referral_verified = ? WHERE id = ?').run(
          nextPay,
          nextPaidAmt,
          nextTx === 'Verified' ? 1 : 0,
          existing.invoice_id
        );
      }
    } else if (existing.invoice_id) {
      db.prepare('UPDATE invoices SET referral_verified = ?, eligible_sales_amount = ? WHERE id = ?').run(
        nextTx === 'Verified' ? 1 : 0,
        nextEligible,
        existing.invoice_id
      );
    }

    const updatedPlumber = recalculatePlumberLoyalty(db, existing.plumber_id, req.user);
    logAudit(req.user, 'UPDATE_REFERRED_SALE', 'referred_sale', id, `Updated ${existing.invoice_number} (${nextPay} / ${nextTx})`);
    db.exec('COMMIT');
    inTx = false;
    return res.status(200).json({ ok: true, plumber: updatedPlumber });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to update referred sale' });
  } finally {
    // Update referred sale finalized
  }
});

router.post('/sales/:id/verify', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  const { id } = req.params;
  const db = getDb();
  let inTx = false;
  try {
    const existing = db.prepare('SELECT * FROM referred_sales WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Referred sale not found' });

    db.exec('BEGIN');
    inTx = true;
    db.prepare(
      `UPDATE referred_sales
       SET transaction_status = 'Verified', verified_by = ?, verified_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    ).run(req.user.id, id);

    if (existing.invoice_id) {
      db.prepare('UPDATE invoices SET referral_verified = 1 WHERE id = ?').run(existing.invoice_id);
    }

    const updatedPlumber = recalculatePlumberLoyalty(db, existing.plumber_id, req.user);
    logAudit(req.user, 'VERIFY_REFERRAL', 'referred_sale', id, `Verified referral on ${existing.invoice_number}`);
    db.exec('COMMIT');
    inTx = false;
    return res.status(200).json({ ok: true, plumber: updatedPlumber });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to verify referral' });
  } finally {
    // Verify referral finalized
  }
});

router.post('/sales/:id/partial-return', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  const { id } = req.params;
  const { return_amount, reason, return_date } = req.body || {};
  const db = getDb();
  let inTx = false;
  try {
    const amt = roundMoney(Number(return_amount || 0));
    if (!Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ error: 'Return amount must be greater than 0' });
    }

    const existing = db.prepare('SELECT * FROM referred_sales WHERE id = ?').get(id);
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
    const dateLabel = return_date ? String(return_date).slice(0, 10) : new Date().toISOString().slice(0, 10);
    const noteTag = `[Return ${dateLabel}: -${amt}${reason ? ` (${String(reason).trim()})` : ''}]`;
    const nextNotes = existing.notes ? `${existing.notes} | ${noteTag}` : noteTag;

    db.exec('BEGIN');
    inTx = true;
    db.prepare(
      `UPDATE referred_sales
       SET eligible_sales_amount = ?,
           returned_amount = ?,
           transaction_status = ?,
           notes = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextEligible, nextReturnedTotal, nextStatus, nextNotes, id);

    if (existing.invoice_id) {
      db.prepare('UPDATE invoices SET eligible_sales_amount = ?, referral_verified = ? WHERE id = ?').run(
        nextEligible,
        nextEligible > 0 && nextStatus === 'Verified' ? 1 : 0,
        existing.invoice_id
      );
    }

    const updatedPlumber = recalculatePlumberLoyalty(db, existing.plumber_id, req.user);
    logAudit(
      req.user,
      'PARTIAL_GOODS_RETURN',
      'referred_sale',
      id,
      `Deducted Rs. ${amt} leftover goods return on ${existing.invoice_number} (Net eligible: Rs. ${nextEligible})`,
      { return_amount: amt, prev_eligible: curEligible, net_eligible: nextEligible, reason: reason || '' }
    );
    db.exec('COMMIT');
    inTx = false;
    return res.status(200).json({
      ok: true,
      returned_amount: amt,
      total_returned_amount: nextReturnedTotal,
      net_eligible_sales: nextEligible,
      transaction_status: nextStatus,
      plumber: updatedPlumber,
    });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to record partial return' });
  } finally {
    // Partial return finalized
  }
});

router.post('/sales/:id/reverse', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  const { id } = req.params;
  const { status, reason } = req.body || {};
  const nextStatus = status === 'Cancelled' ? 'Cancelled' : 'Returned';

  const db = getDb();
  let inTx = false;
  try {
    const existing = db.prepare('SELECT * FROM referred_sales WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Referred sale not found' });

    db.exec('BEGIN');
    inTx = true;
    db.prepare(
      `UPDATE referred_sales
       SET transaction_status = ?, notes = CASE WHEN ? != '' THEN ? ELSE notes END, updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextStatus, reason || '', reason ? `${existing.notes ? `${existing.notes} | ` : ''}${nextStatus}: ${reason}` : existing.notes, id);

    if (existing.invoice_id) {
      db.prepare('UPDATE invoices SET referral_verified = 0 WHERE id = ?').run(existing.invoice_id);
    }

    const updatedPlumber = recalculatePlumberLoyalty(db, existing.plumber_id, req.user);
    logAudit(req.user, 'REVERSE_REFERRAL_POINTS', 'referred_sale', id, `Marked ${existing.invoice_number} as ${nextStatus} and reversed points`);
    db.exec('COMMIT');
    inTx = false;
    return res.status(200).json({ ok: true, plumber: updatedPlumber });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to reverse referral points' });
  } finally {
    // Reverse referral finalized
  }
});

// ==================== MILESTONES & REDEMPTION APPROVALS ====================
router.get('/milestones', requireAuth, requirePermission('manage_loyalty'), (_req, res) => {
  try {
    const db = getDb();
    return res.status(200).json({ milestones: db.prepare('SELECT * FROM reward_milestones ORDER BY required_points ASC').all() });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load reward milestones' });
  } finally {
    // Milestones query finalized
  }
});

router.get('/redemptions', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  try {
    const db = getDb();
    const status = req.query.status || '';
    let sql = `
      SELECT rr.*, rm.title AS milestone_title,
        p.plumber_code, p.full_name AS plumber_name, p.mobile_number, p.membership_level, p.available_points,
        u.full_name AS reviewed_by_name
      FROM reward_redemptions rr
      JOIN reward_milestones rm ON rm.id = rr.milestone_id
      JOIN plumbers p ON p.id = rr.plumber_id
      LEFT JOIN users u ON u.id = rr.reviewed_by
      WHERE 1=1
    `;
    const params = [];
    if (status && status !== 'All') {
      sql += ' AND rr.status = ?';
      params.push(status);
    }
    sql += ` ORDER BY CASE rr.status WHEN 'Pending' THEN 0 WHEN 'Approved' THEN 1 ELSE 2 END, rr.requested_at DESC`;
    return res.status(200).json({ redemptions: db.prepare(sql).all(...params) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load redemptions' });
  } finally {
    // Redemptions query finalized
  }
});

router.post('/redemptions/:id/review', requireAuth, requirePermission('manage_loyalty'), (req, res) => {
  const { id } = req.params;
  const { action, admin_notes } = req.body || {};
  const db = getDb();
  let inTx = false;
  try {
    if (!['Approve', 'Reject'].includes(action)) {
      return res.status(400).json({ error: 'Action must be Approve or Reject' });
    }

    const redemption = db.prepare('SELECT * FROM reward_redemptions WHERE id = ?').get(id);
    if (!redemption) return res.status(404).json({ error: 'Redemption request not found' });
    if (redemption.status !== 'Pending') {
      return res.status(400).json({ error: `This redemption request is already ${redemption.status}` });
    }

    const plumber = db.prepare('SELECT * FROM plumbers WHERE id = ?').get(redemption.plumber_id);
    if (!plumber) return res.status(404).json({ error: 'Plumber not found' });

    if (action === 'Approve' && Number(plumber.available_points) < Number(redemption.required_points)) {
      return res.status(400).json({
        error: `Insufficient available points (${plumber.available_points} pts available, ${redemption.required_points} pts required)`,
      });
    }

    db.exec('BEGIN');
    inTx = true;
    const nextStatus = action === 'Approve' ? 'Approved' : 'Rejected';
    db.prepare(
      `UPDATE reward_redemptions
       SET status = ?, admin_notes = ?, reviewed_by = ?, reviewed_at = datetime('now')
       WHERE id = ?`
    ).run(nextStatus, (admin_notes || '').trim(), req.user.id, id);

    if (action === 'Approve') {
      db.prepare(
        `INSERT INTO points_ledger (plumber_id, redemption_id, entry_type, points, eligible_amount, description, created_by)
         VALUES (?, ?, 'REDEEM', ?, 0, ?, ?)`
      ).run(
        plumber.id,
        id,
        -Math.abs(Number(redemption.required_points)),
        `Approved Rs. ${redemption.reward_value} shopping credit (${redemption.required_points} pts)`,
        req.user.id
      );
    }

    const updatedPlumber = recalculatePlumberLoyalty(db, plumber.id, req.user);
    logAudit(
      req.user,
      action === 'Approve' ? 'APPROVE_REDEMPTION' : 'REJECT_REDEMPTION',
      'reward_redemption',
      id,
      `${nextStatus} redemption of ${redemption.required_points} pts (Rs. ${redemption.reward_value}) for ${plumber.plumber_code}`
    );
    db.exec('COMMIT');
    inTx = false;
    return res.status(200).json({ ok: true, status: nextStatus, plumber: updatedPlumber });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to review redemption' });
  } finally {
    // Review redemption finalized
  }
});

export default router;
