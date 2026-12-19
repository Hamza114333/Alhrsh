import { getDb, logAudit, seedSupplierAccountsIfEmpty } from '../db.js';
import { getXlsx } from '../excelHelper.js';
import { roundMoney } from '../pricingHelper.js';

export function resolveDateBounds(preset = 'all_time', customFrom = '', customTo = '') {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth(); // 0-indexed
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;

  switch (preset) {
    case 'this_month': {
      const start = new Date(y, m, 1);
      const end = new Date(y, m + 1, 0);
      return { dateFrom: fmt(start), dateTo: fmt(end), label: 'This Month' };
    }
    case 'last_month': {
      const start = new Date(y, m - 1, 1);
      const end = new Date(y, m, 0);
      return { dateFrom: fmt(start), dateTo: fmt(end), label: 'Last Month' };
    }
    case 'this_quarter': {
      const qStartMonth = Math.floor(m / 3) * 3;
      const start = new Date(y, qStartMonth, 1);
      const end = new Date(y, qStartMonth + 3, 0);
      return { dateFrom: fmt(start), dateTo: fmt(end), label: `Q${Math.floor(m / 3) + 1} ${y}` };
    }
    case 'this_year': {
      return { dateFrom: `${y}-01-01`, dateTo: `${y}-12-31`, label: `Year ${y}` };
    }
    case 'custom': {
      return {
        dateFrom: String(customFrom || '').slice(0, 10),
        dateTo: String(customTo || '').slice(0, 10),
        label: 'Custom Range',
      };
    }
    default:
      return { dateFrom: '', dateTo: '', label: 'All Time' };
  }
}

function getSupplierOr404(db, supplierId, res) {
  const supplier = db
    .prepare(
      `SELECT sa.*, b.name AS linked_brand_name
       FROM supplier_accounts sa
       LEFT JOIN brands b ON b.id = sa.brand_id
       WHERE sa.id = ?`
    )
    .get(supplierId);
  if (!supplier) {
    res.status(404).json({ error: 'Supplier account not found' });
    return null;
  }
  return supplier;
}

function inRange(dateStr, dateFrom, dateTo) {
  const d = String(dateStr || '').slice(0, 10);
  if (dateFrom && d < dateFrom) return false;
  if (dateTo && d > dateTo) return false;
  return true;
}

function computeUpvcDiscountForInvoice(inv) {
  const upvcAmt = Number(inv.upvc_pprc_amount || 0);
  if (upvcAmt <= 0) return 0;
  const explicit = Number(inv.upvc_pprc_discount_amount || 0);
  if (explicit > 0) return explicit;
  // If user only set overall fixed discount and category discounts are all 0 while invoice is 100% uPVC/PPRC:
  const sumCatDisc =
    Number(inv.upvc_pprc_discount_amount || 0) +
    Number(inv.water_tanks_discount_amount || 0) +
    Number(inv.other_items_discount_amount || 0);
  if (
    sumCatDisc === 0 &&
    Number(inv.fixed_discount_amount || 0) > 0 &&
    Number(inv.water_tanks_amount || 0) === 0 &&
    Number(inv.other_items_amount || 0) === 0
  ) {
    return Number(inv.fixed_discount_amount || 0);
  }
  return 0;
}

function computeSupplierFinancials(db, supplier, { dateFrom = '', dateTo = '' } = {}) {
  const allInvoices = db
    .prepare('SELECT * FROM supplier_invoices WHERE supplier_id = ? ORDER BY invoice_date ASC, id ASC')
    .all(supplier.id);
  const allPayments = db
    .prepare('SELECT * FROM supplier_payments WHERE supplier_id = ? ORDER BY payment_date ASC, id ASC')
    .all(supplier.id);
  const allIncentives = db
    .prepare(
      `SELECT si.*, inv.invoice_number AS linked_invoice_number
       FROM supplier_incentives si
       LEFT JOIN supplier_invoices inv ON inv.id = si.linked_invoice_id
       WHERE si.supplier_id = ?
       ORDER BY si.incentive_date ASC, si.id ASC`
    )
    .all(supplier.id);
  const allAdjustments = db
    .prepare('SELECT * FROM supplier_adjustments WHERE supplier_id = ? ORDER BY adjustment_date ASC, id ASC')
    .all(supplier.id);

  // Filtered sets for selected period cards & calculator
  const invoices = allInvoices.filter((i) => inRange(i.invoice_date, dateFrom, dateTo));
  const payments = allPayments.filter((p) => inRange(p.payment_date, dateFrom, dateTo));
  const incentives = allIncentives.filter((inc) => inRange(inc.incentive_date, dateFrom, dateTo));
  const adjustments = allAdjustments.filter((a) => inRange(a.adjustment_date, dateFrom, dateTo));

  const totalUpvcPprcSales = roundMoney(invoices.reduce((s, i) => s + Number(i.upvc_pprc_amount || 0), 0));
  const totalWaterTanksSales = roundMoney(invoices.reduce((s, i) => s + Number(i.water_tanks_amount || 0), 0));
  const totalOtherItemsSales = roundMoney(invoices.reduce((s, i) => s + Number(i.other_items_amount || 0), 0));
  const totalGrossInvoices = roundMoney(invoices.reduce((s, i) => s + Number(i.gross_amount || 0), 0));
  const totalFixedDiscount = roundMoney(invoices.reduce((s, i) => s + Number(i.fixed_discount_amount || 0), 0));
  const totalNetInvoices = roundMoney(invoices.reduce((s, i) => s + Number(i.net_amount || 0), 0));
  const totalDeliveryCharges = roundMoney(invoices.reduce((s, i) => s + Number(i.delivery_charges || 0), 0));

  const upvcPprcFixedDiscount = roundMoney(invoices.reduce((s, i) => s + computeUpvcDiscountForInvoice(i), 0));
  const waterTanksFixedDiscount = roundMoney(invoices.reduce((s, i) => s + Number(i.water_tanks_discount_amount || 0), 0));
  const otherItemsFixedDiscount = roundMoney(invoices.reduce((s, i) => s + Number(i.other_items_discount_amount || 0), 0));

  const receivedDirectIncentives = roundMoney(
    incentives.filter((inc) => inc.status === 'Received').reduce((s, inc) => s + Number(inc.amount || 0), 0)
  );
  const adjustedIncentives = roundMoney(
    incentives.filter((inc) => inc.status === 'Adjusted in Account').reduce((s, inc) => s + Number(inc.amount || 0), 0)
  );
  const confirmedIncentives = roundMoney(receivedDirectIncentives + adjustedIncentives);
  const pendingIncentives = roundMoney(
    incentives.filter((inc) => inc.status === 'Pending').reduce((s, inc) => s + Number(inc.amount || 0), 0)
  );

  // Annual incentive total (for current year or selected bounds' year)
  const targetYear = String((dateTo || dateFrom || new Date().toISOString()).slice(0, 4));
  const annualConfirmedIncentives = roundMoney(
    allIncentives
      .filter(
        (inc) =>
          (inc.status === 'Received' || inc.status === 'Adjusted in Account') &&
          String(inc.incentive_date || '').startsWith(targetYear)
      )
      .reduce((s, inc) => s + Number(inc.amount || 0), 0)
  );

  const totalPaymentsMade = roundMoney(payments.reduce((s, p) => s + Number(p.amount || 0), 0));
  const totalVerifiedPayments = roundMoney(
    payments.filter((p) => Number(p.ledger_deducted) === 1).reduce((s, p) => s + Number(p.amount || 0), 0)
  );
  const totalCreditAdjustments = roundMoney(
    adjustments.filter((a) => a.adjustment_type === 'Credit').reduce((s, a) => s + Number(a.amount || 0), 0)
  );
  const totalDebitAdjustments = roundMoney(
    adjustments.filter((a) => a.adjustment_type === 'Debit').reduce((s, a) => s + Number(a.amount || 0), 0)
  );

  // All-time remaining payable balance (independent of short date slice, as supplier balance is cumulative)
  const allTimeNetInvoices = roundMoney(allInvoices.reduce((s, i) => s + Number(i.net_amount || 0), 0));
  const allTimeGrossInvoices = roundMoney(allInvoices.reduce((s, i) => s + Number(i.gross_amount || 0), 0));
  const allTimeFixedDiscount = roundMoney(allInvoices.reduce((s, i) => s + Number(i.fixed_discount_amount || 0), 0));
  const allTimePayments = roundMoney(allPayments.reduce((s, p) => s + Number(p.amount || 0), 0));
  const allTimeCreditAdj = roundMoney(
    allAdjustments.filter((a) => a.adjustment_type === 'Credit').reduce((s, a) => s + Number(a.amount || 0), 0)
  );
  const allTimeDebitAdj = roundMoney(
    allAdjustments.filter((a) => a.adjustment_type === 'Debit').reduce((s, a) => s + Number(a.amount || 0), 0)
  );
  const openingBal = roundMoney(Number(supplier.opening_balance || 0));
  const remainingPayableBalance = roundMoney(
    openingBal + allTimeNetInvoices + allTimeDebitAdj - allTimePayments - allTimeCreditAdj
  );

  // Actual Discount Calculator strictly on Eligible uPVC/PPRC Sales
  const totalDiscountBenefitUpvc = roundMoney(upvcPprcFixedDiscount + confirmedIncentives);
  const fixedDiscountPctOnUpvc =
    totalUpvcPprcSales > 0 ? Math.round((upvcPprcFixedDiscount / totalUpvcPprcSales) * 10000) / 100 : 0;
  const additionalIncentivePct =
    totalUpvcPprcSales > 0 ? Math.round((confirmedIncentives / totalUpvcPprcSales) * 10000) / 100 : 0;
  const actualDiscountPct =
    totalUpvcPprcSales > 0 ? Math.round((totalDiscountBenefitUpvc / totalUpvcPprcSales) * 10000) / 100 : 0;
  const effectiveCombinedBenefit = roundMoney(totalFixedDiscount + confirmedIncentives);

  // Chronological Supplier Ledger (Debit = Invoice Net / Debit Adj; Credit = Payment / Credit Adjustment)
  const rawEvents = [
    ...allInvoices.map((inv) => ({
      sortKey: `${inv.invoice_date}|1|${inv.id}`,
      date: inv.invoice_date,
      entry_type: 'Invoice',
      ref_id: inv.id,
      ref_no: inv.invoice_number,
      description: `Invoice #${inv.invoice_number} (Gross ${inv.gross_amount} - Disc ${inv.fixed_discount_amount})`,
      debit: roundMoney(inv.net_amount),
      credit: 0,
      verified: Boolean(inv.ledger_matched),
      reconciliation_status: inv.reconciliation_status,
    })),
    ...allPayments.map((pay) => ({
      sortKey: `${pay.payment_date}|2|${pay.id}`,
      date: pay.payment_date,
      entry_type: 'Payment',
      ref_id: pay.id,
      ref_no: pay.reference_number || `PAY-${pay.id}`,
      description: `${pay.payment_method} Payment${pay.reference_number ? ` (${pay.reference_number})` : ''}`,
      debit: 0,
      credit: roundMoney(pay.amount),
      verified: Boolean(pay.ledger_deducted),
      reconciliation_status: pay.reconciliation_status,
    })),
    ...allAdjustments.map((adj) => ({
      sortKey: `${adj.adjustment_date}|3|${adj.id}`,
      date: adj.adjustment_date,
      entry_type: 'Adjustment',
      ref_id: adj.id,
      ref_no: adj.reference_number || `ADJ-${adj.id}`,
      description: adj.description || `Account Adjustment (${adj.adjustment_type})`,
      debit: adj.adjustment_type === 'Debit' ? roundMoney(adj.amount) : 0,
      credit: adj.adjustment_type === 'Credit' ? roundMoney(adj.amount) : 0,
      verified: adj.reconciliation_status === 'Matched',
      reconciliation_status: adj.reconciliation_status,
    })),
  ].sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  let running = openingBal;
  let openingBeforeRange = openingBal;
  const ledgerRows = [];
  for (const ev of rawEvents) {
    running = roundMoney(running + ev.debit - ev.credit);
    if (dateFrom && ev.date < dateFrom) {
      openingBeforeRange = running;
      continue;
    }
    if (dateTo && ev.date > dateTo) {
      continue;
    }
    ledgerRows.push({ ...ev, balance: running });
  }

  // Reconciliation rollup
  const invMatchedCount = allInvoices.filter((i) => Number(i.ledger_matched) === 1 || i.reconciliation_status === 'Matched').length;
  const invDisputedCount = allInvoices.filter((i) => i.reconciliation_status === 'Disputed' || i.reconciliation_status === 'Not Matched').length;
  const payMatchedCount = allPayments.filter((p) => Number(p.ledger_deducted) === 1 || p.reconciliation_status === 'Matched').length;
  const payDisputedCount = allPayments.filter((p) => p.reconciliation_status === 'Disputed' || p.reconciliation_status === 'Not Matched').length;
  const incMatchedCount = allIncentives.filter((inc) => Number(inc.reconciliation_matched) === 1).length;

  let overallReconciliationStatus = 'Pending Verification';
  if (invDisputedCount > 0 || payDisputedCount > 0) {
    overallReconciliationStatus = 'Disputed';
  } else if (
    (allInvoices.length > 0 || allPayments.length > 0) &&
    invMatchedCount === allInvoices.length &&
    payMatchedCount === allPayments.length &&
    incMatchedCount === allIncentives.length
  ) {
    overallReconciliationStatus = 'Matched';
  }

  // Monthly & Yearly time-series charts (respecting active date filter)
  const monthlyMap = new Map();
  const yearlyMap = new Map();
  const ensurePeriod = (map, key) => {
    if (!map.has(key)) {
      map.set(key, {
        period: key,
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
    return map.get(key);
  };

  for (const inv of invoices) {
    const dt = String(inv.invoice_date || '');
    const mKey = dt.length >= 7 ? dt.slice(0, 7) : 'Unknown';
    const yKey = dt.length >= 4 ? dt.slice(0, 4) : 'Unknown';
    for (const bucket of [ensurePeriod(monthlyMap, mKey), ensurePeriod(yearlyMap, yKey)]) {
      bucket.gross_purchases = roundMoney(bucket.gross_purchases + Number(inv.gross_amount || 0));
      bucket.net_purchases = roundMoney(bucket.net_purchases + Number(inv.net_amount || 0));
      bucket.fixed_discount = roundMoney(bucket.fixed_discount + Number(inv.fixed_discount_amount || 0));
      bucket.upvc_pprc_sales = roundMoney(bucket.upvc_pprc_sales + Number(inv.upvc_pprc_amount || 0));
      bucket.water_tanks_sales = roundMoney(bucket.water_tanks_sales + Number(inv.water_tanks_amount || 0));
      bucket.other_items_sales = roundMoney(bucket.other_items_sales + Number(inv.other_items_amount || 0));
      bucket.invoice_count += 1;
    }
  }
  for (const pay of payments) {
    const dt = String(pay.payment_date || '');
    const mKey = dt.length >= 7 ? dt.slice(0, 7) : 'Unknown';
    const yKey = dt.length >= 4 ? dt.slice(0, 4) : 'Unknown';
    for (const bucket of [ensurePeriod(monthlyMap, mKey), ensurePeriod(yearlyMap, yKey)]) {
      bucket.payments = roundMoney(bucket.payments + Number(pay.amount || 0));
      bucket.payment_count += 1;
    }
  }
  for (const inc of incentives) {
    const dt = String(inc.incentive_date || '');
    const mKey = dt.length >= 7 ? dt.slice(0, 7) : 'Unknown';
    const yKey = dt.length >= 4 ? dt.slice(0, 4) : 'Unknown';
    const confirmed = inc.status === 'Received' || inc.status === 'Adjusted in Account';
    for (const bucket of [ensurePeriod(monthlyMap, mKey), ensurePeriod(yearlyMap, yKey)]) {
      if (confirmed) bucket.incentives_confirmed = roundMoney(bucket.incentives_confirmed + Number(inc.amount || 0));
      else bucket.incentives_pending = roundMoney(bucket.incentives_pending + Number(inc.amount || 0));
    }
  }

  const monthlySeries = Array.from(monthlyMap.values()).sort((a, b) => a.period.localeCompare(b.period));
  const yearlySeries = Array.from(yearlyMap.values()).sort((a, b) => a.period.localeCompare(b.period));

  const companyDeliveredInvs = invoices.filter((i) => !i.delivery_method || i.delivery_method === 'Company Delivered');
  const siteDeliveredInvs = invoices.filter((i) => i.delivery_method === 'Site Delivery');
  const selfPickupInvs = invoices.filter((i) => i.delivery_method === 'Self Pickup');
  const deliveryBreakdown = {
    company_delivered_count: companyDeliveredInvs.length,
    company_delivered_amount: roundMoney(companyDeliveredInvs.reduce((s, i) => s + Number(i.net_amount || 0), 0)),
    site_delivery_count: siteDeliveredInvs.length,
    site_delivery_amount: roundMoney(siteDeliveredInvs.reduce((s, i) => s + Number(i.net_amount || 0), 0)),
    self_pickup_count: selfPickupInvs.length,
    self_pickup_amount: roundMoney(selfPickupInvs.reduce((s, i) => s + Number(i.net_amount || 0), 0)),
    total_delivery_charges: totalDeliveryCharges,
  };

  return {
    kpis: {
      total_upvc_pprc_sales: totalUpvcPprcSales,
      total_water_tanks_sales: totalWaterTanksSales,
      total_other_items_sales: totalOtherItemsSales,
      total_purchase_invoice_value: totalGrossInvoices,
      total_sales_all_categories: roundMoney(totalUpvcPprcSales + totalWaterTanksSales + totalOtherItemsSales),
      total_fixed_discount_received: totalFixedDiscount,
      total_incentive_received: confirmedIncentives,
      total_incentive_direct_received: receivedDirectIncentives,
      total_incentive_adjusted: adjustedIncentives,
      total_incentive_pending: pendingIncentives,
      annual_incentive_total: annualConfirmedIncentives,
      annual_incentive_year: targetYear,
      total_payments_made: totalPaymentsMade,
      total_verified_payments: totalVerifiedPayments,
      total_credit_adjustments: totalCreditAdjustments,
      total_debit_adjustments: totalDebitAdjustments,
      total_net_invoices: totalNetInvoices,
      total_delivery_charges: totalDeliveryCharges,
      opening_balance: openingBal,
      remaining_outstanding_balance: remainingPayableBalance,
      all_time_gross_invoices: allTimeGrossInvoices,
      all_time_fixed_discounts: allTimeFixedDiscount,
      all_time_net_invoices: allTimeNetInvoices,
      all_time_payments: allTimePayments,
      all_time_adjustments_credit: allTimeCreditAdj,
      all_time_adjustments_debit: allTimeDebitAdj,
      actual_discount_pct: actualDiscountPct,
      fixed_discount_pct_on_eligible: fixedDiscountPctOnUpvc,
      additional_incentive_pct: additionalIncentivePct,
      invoice_count: invoices.length,
      verified_invoice_count: invoices.filter((i) => Number(i.ledger_matched) === 1).length,
      payment_count: payments.length,
    },
    actualDiscountCalculator: {
      eligible_upvc_pprc_sales: totalUpvcPprcSales,
      fixed_discount_amount: upvcPprcFixedDiscount,
      fixed_discount_pct: fixedDiscountPctOnUpvc,
      additional_incentives_received: confirmedIncentives,
      pending_incentives_excluded: pendingIncentives,
      additional_incentive_pct: additionalIncentivePct,
      total_discount_benefit: totalDiscountBenefitUpvc,
      effective_total_all_categories_benefit: effectiveCombinedBenefit,
      actual_discount_pct: actualDiscountPct,
    },
    categoryReports: {
      upvc_pprc: {
        gross_sales: totalUpvcPprcSales,
        fixed_discount: upvcPprcFixedDiscount,
        net_purchase_amount: roundMoney(totalUpvcPprcSales - upvcPprcFixedDiscount),
        incentives_received: confirmedIncentives,
        pending_incentives: pendingIncentives,
        effective_discount_pct: actualDiscountPct,
      },
      water_tanks: {
        gross_sales: totalWaterTanksSales,
        total_discount: waterTanksFixedDiscount,
        net_purchase_amount: roundMoney(totalWaterTanksSales - waterTanksFixedDiscount),
        incentive_eligible: false,
      },
      other_items: {
        gross_sales: totalOtherItemsSales,
        total_discount: otherItemsFixedDiscount,
        net_purchase_amount: roundMoney(totalOtherItemsSales - otherItemsFixedDiscount),
        incentive_eligible: false,
      },
    },
    ledger: {
      opening_balance: openingBeforeRange,
      closing_balance: ledgerRows.length > 0 ? ledgerRows[ledgerRows.length - 1].balance : openingBeforeRange,
      rows: ledgerRows,
    },
    reconciliation: {
      overall_status: overallReconciliationStatus,
      invoices_total: allInvoices.length,
      invoices_matched: invMatchedCount,
      invoices_disputed: invDisputedCount,
      payments_total: allPayments.length,
      payments_matched: payMatchedCount,
      payments_disputed: payDisputedCount,
      incentives_total: allIncentives.length,
      incentives_matched: incMatchedCount,
      system_payable_balance: remainingPayableBalance,
    },
    counts: {
      all_invoices: allInvoices.length,
      all_payments: allPayments.length,
      all_incentives: allIncentives.length,
      all_adjustments: allAdjustments.length,
    },
    charts: {
      monthlySeries,
      yearlySeries,
      deliveryBreakdown,
    },
  };
}

// ==================== SUPPLIER ACCOUNTS REGISTRY ====================
export function listSuppliers(_req, res) {
  let responseStatus = 200;
  try {
    const db = getDb();
    let suppliers = db
      .prepare(
        `SELECT sa.*, b.name AS linked_brand_name,
           (SELECT COUNT(*) FROM supplier_invoices si WHERE si.supplier_id = sa.id) AS invoice_count,
           (SELECT COALESCE(SUM(si.net_amount), 0) FROM supplier_invoices si WHERE si.supplier_id = sa.id) AS total_net_invoices,
           (SELECT COALESCE(SUM(sp.amount), 0) FROM supplier_payments sp WHERE sp.supplier_id = sa.id) AS total_payments
         FROM supplier_accounts sa
         LEFT JOIN brands b ON b.id = sa.brand_id
         WHERE sa.is_active = 1
         ORDER BY sa.id ASC`
      )
      .all();
    if (suppliers.length === 0) {
      seedSupplierAccountsIfEmpty();
      suppliers = db
        .prepare(
          `SELECT sa.*, b.name AS linked_brand_name,
             (SELECT COUNT(*) FROM supplier_invoices si WHERE si.supplier_id = sa.id) AS invoice_count,
             (SELECT COALESCE(SUM(si.net_amount), 0) FROM supplier_invoices si WHERE si.supplier_id = sa.id) AS total_net_invoices,
             (SELECT COALESCE(SUM(sp.amount), 0) FROM supplier_payments sp WHERE sp.supplier_id = sa.id) AS total_payments
           FROM supplier_accounts sa
           LEFT JOIN brands b ON b.id = sa.brand_id
           WHERE sa.is_active = 1
           ORDER BY sa.id ASC`
        )
        .all();
    }
    responseStatus = 200;
    return res.status(responseStatus).json({ suppliers });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to list suppliers' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function createSupplier(req, res) {
  let responseStatus = 201;
  try {
    const {
      name,
      code,
      brand_id,
      default_fixed_discount_pct,
      eligible_categories_label,
      non_eligible_categories_label,
      opening_balance,
      notes,
    } = req.body || {};

    const cleanName = String(name || '').trim();
    const cleanCode = String(code || cleanName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()).trim();
    if (!cleanName || !cleanCode) {
      responseStatus = 400;
      return res.status(responseStatus).json({ error: 'Supplier name and code are required' });
    }

    const db = getDb();
    const dup = db
      .prepare('SELECT id FROM supplier_accounts WHERE LOWER(name) = LOWER(?) OR UPPER(code) = UPPER(?)')
      .get(cleanName, cleanCode);
    if (dup) {
      responseStatus = 409;
      return res.status(responseStatus).json({ error: 'A supplier account with this name or code already exists' });
    }

    const info = db
      .prepare(
        `INSERT INTO supplier_accounts (
          brand_id, code, name, default_fixed_discount_pct,
          eligible_categories_label, non_eligible_categories_label, opening_balance, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        brand_id ? Number(brand_id) : null,
        cleanCode,
        cleanName,
        Number(default_fixed_discount_pct ?? 0),
        String(eligible_categories_label || 'uPVC & PPRC Items').trim(),
        String(non_eligible_categories_label || 'Water Tanks, Flush Tanks, Manhole Covers, Garden Pipes, Other Items').trim(),
        roundMoney(Number(opening_balance || 0)),
        String(notes || '').trim()
      );

    logAudit(req.user, 'CREATE_SUPPLIER_ACCOUNT', 'supplier_account', info.lastInsertRowid, `Created supplier account ${cleanName} (${cleanCode})`);
    responseStatus = 201;
    return res.status(responseStatus).json({ id: Number(info.lastInsertRowid) });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to create supplier' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function updateSupplier(req, res) {
  let responseStatus = 200;
  try {
    const { id } = req.params;
    const db = getDb();
    const existing = getSupplierOr404(db, id, res);
    if (!existing) {
      responseStatus = 404;
      return;
    }

    const { name, default_fixed_discount_pct, eligible_categories_label, non_eligible_categories_label, opening_balance, notes } = req.body || {};
    db.prepare(
      `UPDATE supplier_accounts
       SET name = ?, default_fixed_discount_pct = ?, eligible_categories_label = ?,
           non_eligible_categories_label = ?, opening_balance = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      name !== undefined ? String(name).trim() : existing.name,
      default_fixed_discount_pct !== undefined ? Number(default_fixed_discount_pct) : existing.default_fixed_discount_pct,
      eligible_categories_label !== undefined ? String(eligible_categories_label).trim() : existing.eligible_categories_label,
      non_eligible_categories_label !== undefined ? String(non_eligible_categories_label).trim() : existing.non_eligible_categories_label,
      opening_balance !== undefined ? roundMoney(Number(opening_balance)) : existing.opening_balance,
      notes !== undefined ? String(notes).trim() : existing.notes,
      id
    );
    logAudit(req.user, 'UPDATE_SUPPLIER_ACCOUNT', 'supplier_account', id, `Updated supplier account ${existing.name}`);
    responseStatus = 200;
    return res.status(responseStatus).json({ ok: true });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to update supplier' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

// ==================== DASHBOARD OVERVIEW ====================
export function getSupplierDashboard(req, res) {
  let responseStatus = 200;
  try {
    const { id } = req.params;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const { preset = 'all_time', date_from = '', date_to = '' } = req.query;
    const bounds = resolveDateBounds(String(preset), String(date_from), String(date_to));
    const summary = computeSupplierFinancials(db, supplier, bounds);

    responseStatus = 200;
    return res.status(responseStatus).json({
      supplier,
      filter: { preset: String(preset), ...bounds },
      ...summary,
    });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to load supplier dashboard' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

// ==================== SUPPLIER INVOICES ====================
function normalizeInvoicePayload(body) {
  const gross = roundMoney(Number(body.gross_amount || 0));
  const upvcAmt = roundMoney(Number(body.upvc_pprc_amount || 0));
  const tanksAmt = roundMoney(Number(body.water_tanks_amount || 0));
  const otherAmt = roundMoney(Number(body.other_items_amount || 0));

  if (gross <= 0) return { error: 'Invoice Total Amount (Gross) must be greater than 0' };
  if (upvcAmt < 0 || tanksAmt < 0 || otherAmt < 0) return { error: 'Category amounts cannot be negative' };

  const catSum = roundMoney(upvcAmt + tanksAmt + otherAmt);
  if (Math.abs(catSum - gross) > 1) {
    return {
      error: `Category breakdown total (${catSum}) must match Invoice Total Amount (${gross}). Difference: ${roundMoney(gross - catSum)}`,
    };
  }

  const calcCatDisc = (catAmt, pctVal, amtVal) => {
    const hasAmt = amtVal !== undefined && amtVal !== '' && amtVal !== null;
    const hasPct = pctVal !== undefined && pctVal !== '' && pctVal !== null;
    let dAmt = hasAmt ? roundMoney(Number(amtVal)) : 0;
    let dPct = hasPct ? Number(pctVal) : 0;
    if (!hasAmt && hasPct && catAmt > 0) {
      dAmt = roundMoney((catAmt * dPct) / 100);
    } else if (hasAmt && !hasPct && catAmt > 0) {
      dPct = Math.round((dAmt / catAmt) * 10000) / 100;
    }
    return { pct: Math.max(0, dPct), amt: Math.max(0, Math.min(catAmt, dAmt)) };
  };

  const dUpvc = calcCatDisc(upvcAmt, body.upvc_pprc_discount_pct, body.upvc_pprc_discount_amount);
  const dTanks = calcCatDisc(tanksAmt, body.water_tanks_discount_pct, body.water_tanks_discount_amount);
  const dOther = calcCatDisc(otherAmt, body.other_items_discount_pct, body.other_items_discount_amount);

  const catDiscSum = roundMoney(dUpvc.amt + dTanks.amt + dOther.amt);
  let fixedDiscAmt =
    body.fixed_discount_amount !== undefined && body.fixed_discount_amount !== '' && body.fixed_discount_amount !== null
      ? roundMoney(Number(body.fixed_discount_amount))
      : catDiscSum;
  let fixedDiscPct =
    body.fixed_discount_pct !== undefined && body.fixed_discount_pct !== '' && body.fixed_discount_pct !== null
      ? Number(body.fixed_discount_pct)
      : gross > 0
        ? Math.round((fixedDiscAmt / gross) * 10000) / 100
        : 0;

  if (fixedDiscAmt === 0 && catDiscSum > 0) {
    fixedDiscAmt = catDiscSum;
    fixedDiscPct = gross > 0 ? Math.round((fixedDiscAmt / gross) * 10000) / 100 : 0;
  } else if (
    (body.fixed_discount_amount === undefined || body.fixed_discount_amount === '') &&
    catDiscSum === 0 &&
    fixedDiscPct > 0
  ) {
    fixedDiscAmt = roundMoney((gross * fixedDiscPct) / 100);
  }

  fixedDiscAmt = Math.max(0, Math.min(gross, fixedDiscAmt));
  const netAmt = roundMoney(Math.max(0, gross - fixedDiscAmt));
  const ledgerMatched = body.ledger_matched ? 1 : 0;
  const validReconcil = ['Matched', 'Not Matched', 'Pending Verification', 'Disputed'];
  const reconcil = validReconcil.includes(body.reconciliation_status)
    ? body.reconciliation_status
    : ledgerMatched
      ? 'Matched'
      : 'Pending Verification';

  return {
    data: {
      invoice_date: String(body.invoice_date || new Date().toISOString().slice(0, 10)).slice(0, 10),
      invoice_number: String(body.invoice_number || '').trim(),
      gross_amount: gross,
      fixed_discount_pct: Math.max(0, Math.round(fixedDiscPct * 100) / 100),
      fixed_discount_amount: fixedDiscAmt,
      net_amount: netAmt,
      upvc_pprc_amount: upvcAmt,
      upvc_pprc_discount_pct: dUpvc.pct,
      upvc_pprc_discount_amount: dUpvc.amt,
      water_tanks_amount: tanksAmt,
      water_tanks_discount_pct: dTanks.pct,
      water_tanks_discount_amount: dTanks.amt,
      other_items_amount: otherAmt,
      other_items_discount_pct: dOther.pct,
      other_items_discount_amount: dOther.amt,
      other_items_subtype: String(body.other_items_subtype || '').trim(),
      delivery_method: ['Company Delivered', 'Self Pickup', 'Site Delivery'].includes(body.delivery_method)
        ? body.delivery_method
        : 'Company Delivered',
      delivery_date: String(body.delivery_date || '').slice(0, 10),
      delivery_charges: roundMoney(Number(body.delivery_charges || 0)),
      delivery_notes: String(body.delivery_notes || '').trim(),
      issue_status: String(body.issue_status || 'Clear').trim() || 'Clear',
      ledger_matched: ledgerMatched,
      reconciliation_status: reconcil,
      reconciliation_notes: String(body.reconciliation_notes || '').trim(),
      notes: String(body.notes || '').trim(),
    },
  };
}

export function listInvoices(req, res) {
  let responseStatus = 200;
  try {
    const { id } = req.params;
    const { q = '', delivery_method = '', verification = '', date_from = '', date_to = '' } = req.query;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    let sql = 'SELECT * FROM supplier_invoices WHERE supplier_id = ?';
    const params = [supplier.id];
    if (q && String(q).trim()) {
      const cleanQ = `%${String(q).trim().toLowerCase()}%`;
      sql += ' AND (LOWER(invoice_number) LIKE ? OR LOWER(notes) LIKE ? OR LOWER(other_items_subtype) LIKE ?)';
      params.push(cleanQ, cleanQ, cleanQ);
    }
    if (delivery_method && delivery_method !== 'All') {
      sql += ' AND delivery_method = ?';
      params.push(delivery_method);
    }
    if (verification === 'verified') {
      sql += ' AND ledger_matched = 1';
    } else if (verification === 'pending') {
      sql += ' AND ledger_matched = 0';
    }
    if (date_from) {
      sql += ' AND invoice_date >= ?';
      params.push(String(date_from).slice(0, 10));
    }
    if (date_to) {
      sql += ' AND invoice_date <= ?';
      params.push(String(date_to).slice(0, 10));
    }
    sql += ' ORDER BY invoice_date DESC, id DESC';

    responseStatus = 200;
    return res.status(responseStatus).json({ invoices: db.prepare(sql).all(...params) });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to list supplier invoices' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function createInvoice(req, res) {
  let responseStatus = 201;
  try {
    const { id } = req.params;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const parsed = normalizeInvoicePayload(req.body || {});
    if (parsed.error) {
      responseStatus = 400;
      return res.status(responseStatus).json({ error: parsed.error });
    }
    const d = parsed.data;
    if (!d.invoice_number) {
      responseStatus = 400;
      return res.status(responseStatus).json({ error: 'Invoice Number is required' });
    }

    const dup = db
      .prepare('SELECT id FROM supplier_invoices WHERE supplier_id = ? AND LOWER(invoice_number) = LOWER(?)')
      .get(supplier.id, d.invoice_number);
    if (dup) {
      responseStatus = 409;
      return res.status(responseStatus).json({ error: `Invoice #${d.invoice_number} already exists for ${supplier.name}` });
    }

    const info = db
      .prepare(
        `INSERT INTO supplier_invoices (
          supplier_id, invoice_date, invoice_number, gross_amount, fixed_discount_pct, fixed_discount_amount, net_amount,
          upvc_pprc_amount, upvc_pprc_discount_pct, upvc_pprc_discount_amount,
          water_tanks_amount, water_tanks_discount_pct, water_tanks_discount_amount,
          other_items_amount, other_items_discount_pct, other_items_discount_amount, other_items_subtype,
          delivery_method, delivery_date, delivery_charges, delivery_notes,
          issue_status, ledger_matched, reconciliation_status, reconciliation_notes, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        supplier.id,
        d.invoice_date,
        d.invoice_number,
        d.gross_amount,
        d.fixed_discount_pct,
        d.fixed_discount_amount,
        d.net_amount,
        d.upvc_pprc_amount,
        d.upvc_pprc_discount_pct,
        d.upvc_pprc_discount_amount,
        d.water_tanks_amount,
        d.water_tanks_discount_pct,
        d.water_tanks_discount_amount,
        d.other_items_amount,
        d.other_items_discount_pct,
        d.other_items_discount_amount,
        d.other_items_subtype,
        d.delivery_method,
        d.delivery_date,
        d.delivery_charges,
        d.delivery_notes,
        d.issue_status,
        d.ledger_matched,
        d.reconciliation_status,
        d.reconciliation_notes,
        d.notes,
        req.user.id
      );

    logAudit(
      req.user,
      'CREATE_SUPPLIER_INVOICE',
      'supplier_invoice',
      info.lastInsertRowid,
      `Added ${supplier.name} Invoice #${d.invoice_number} (Gross: ${d.gross_amount}, Net: ${d.net_amount})`
    );
    responseStatus = 201;
    return res.status(responseStatus).json({ id: Number(info.lastInsertRowid) });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to create supplier invoice' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function updateInvoice(req, res) {
  let responseStatus = 200;
  try {
    const { id, invoiceId } = req.params;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const existing = db.prepare('SELECT * FROM supplier_invoices WHERE id = ? AND supplier_id = ?').get(invoiceId, supplier.id);
    if (!existing) {
      responseStatus = 404;
      return res.status(responseStatus).json({ error: 'Supplier invoice not found' });
    }

    const parsed = normalizeInvoicePayload({ ...existing, ...(req.body || {}) });
    if (parsed.error) {
      responseStatus = 400;
      return res.status(responseStatus).json({ error: parsed.error });
    }
    const d = parsed.data;
    if (!d.invoice_number) {
      responseStatus = 400;
      return res.status(responseStatus).json({ error: 'Invoice Number is required' });
    }

    const dup = db
      .prepare('SELECT id FROM supplier_invoices WHERE supplier_id = ? AND LOWER(invoice_number) = LOWER(?) AND id != ?')
      .get(supplier.id, d.invoice_number, invoiceId);
    if (dup) {
      responseStatus = 409;
      return res.status(responseStatus).json({ error: `Another invoice #${d.invoice_number} already exists for ${supplier.name}` });
    }

    db.prepare(
      `UPDATE supplier_invoices
       SET invoice_date = ?, invoice_number = ?, gross_amount = ?, fixed_discount_pct = ?, fixed_discount_amount = ?, net_amount = ?,
           upvc_pprc_amount = ?, upvc_pprc_discount_pct = ?, upvc_pprc_discount_amount = ?,
           water_tanks_amount = ?, water_tanks_discount_pct = ?, water_tanks_discount_amount = ?,
           other_items_amount = ?, other_items_discount_pct = ?, other_items_discount_amount = ?, other_items_subtype = ?,
           delivery_method = ?, delivery_date = ?, delivery_charges = ?, delivery_notes = ?,
           issue_status = ?, ledger_matched = ?, reconciliation_status = ?, reconciliation_notes = ?, notes = ?,
           updated_at = datetime('now')
       WHERE id = ? AND supplier_id = ?`
    ).run(
      d.invoice_date,
      d.invoice_number,
      d.gross_amount,
      d.fixed_discount_pct,
      d.fixed_discount_amount,
      d.net_amount,
      d.upvc_pprc_amount,
      d.upvc_pprc_discount_pct,
      d.upvc_pprc_discount_amount,
      d.water_tanks_amount,
      d.water_tanks_discount_pct,
      d.water_tanks_discount_amount,
      d.other_items_amount,
      d.other_items_discount_pct,
      d.other_items_discount_amount,
      d.other_items_subtype,
      d.delivery_method,
      d.delivery_date,
      d.delivery_charges,
      d.delivery_notes,
      d.issue_status,
      d.ledger_matched,
      d.reconciliation_status,
      d.reconciliation_notes,
      d.notes,
      invoiceId,
      supplier.id
    );

    logAudit(req.user, 'UPDATE_SUPPLIER_INVOICE', 'supplier_invoice', invoiceId, `Updated ${supplier.name} Invoice #${d.invoice_number}`);
    responseStatus = 200;
    return res.status(responseStatus).json({ ok: true });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to update supplier invoice' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function deleteInvoice(req, res) {
  let responseStatus = 200;
  try {
    const { id, invoiceId } = req.params;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const existing = db.prepare('SELECT * FROM supplier_invoices WHERE id = ? AND supplier_id = ?').get(invoiceId, supplier.id);
    if (!existing) {
      responseStatus = 404;
      return res.status(responseStatus).json({ error: 'Supplier invoice not found' });
    }

    db.prepare('DELETE FROM supplier_invoices WHERE id = ? AND supplier_id = ?').run(invoiceId, supplier.id);
    logAudit(req.user, 'DELETE_SUPPLIER_INVOICE', 'supplier_invoice', invoiceId, `Deleted ${supplier.name} Invoice #${existing.invoice_number}`);
    responseStatus = 200;
    return res.status(responseStatus).json({ ok: true });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to delete supplier invoice' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

// ==================== SUPPLIER PAYMENTS ====================
export function listPayments(req, res) {
  let responseStatus = 200;
  try {
    const { id } = req.params;
    const { verification = '', method = '', date_from = '', date_to = '' } = req.query;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    let sql = 'SELECT * FROM supplier_payments WHERE supplier_id = ?';
    const params = [supplier.id];
    if (verification === 'verified') {
      sql += ' AND ledger_deducted = 1';
    } else if (verification === 'pending') {
      sql += ' AND ledger_deducted = 0';
    }
    if (method && method !== 'All') {
      sql += ' AND payment_method = ?';
      params.push(method);
    }
    if (date_from) {
      sql += ' AND payment_date >= ?';
      params.push(String(date_from).slice(0, 10));
    }
    if (date_to) {
      sql += ' AND payment_date <= ?';
      params.push(String(date_to).slice(0, 10));
    }
    sql += ' ORDER BY payment_date DESC, id DESC';

    responseStatus = 200;
    return res.status(responseStatus).json({ payments: db.prepare(sql).all(...params) });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to list payments' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function createPayment(req, res) {
  let responseStatus = 201;
  try {
    const { id } = req.params;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const { payment_date, amount, payment_method, reference_number, notes, ledger_deducted, reconciliation_status, reconciliation_notes } =
      req.body || {};
    const amt = roundMoney(Number(amount || 0));
    if (amt <= 0) {
      responseStatus = 400;
      return res.status(responseStatus).json({ error: 'Payment amount must be greater than 0' });
    }

    const method = payment_method === 'Cash' ? 'Cash' : 'Bank Transfer';
    const deducted = ledger_deducted ? 1 : 0;
    const verifStatus = deducted ? 'Verified' : 'Pending Verification';
    const validReconcil = ['Matched', 'Not Matched', 'Pending Verification', 'Disputed'];
    const reconcil = validReconcil.includes(reconciliation_status) ? reconciliation_status : deducted ? 'Matched' : 'Pending Verification';

    const info = db
      .prepare(
        `INSERT INTO supplier_payments (
          supplier_id, payment_date, amount, payment_method, reference_number, notes,
          ledger_deducted, verification_status, reconciliation_status, reconciliation_notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        supplier.id,
        String(payment_date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        amt,
        method,
        String(reference_number || '').trim(),
        String(notes || '').trim(),
        deducted,
        verifStatus,
        reconcil,
        String(reconciliation_notes || '').trim(),
        req.user.id
      );

    logAudit(req.user, 'CREATE_SUPPLIER_PAYMENT', 'supplier_payment', info.lastInsertRowid, `Recorded ${method} payment of ${amt} to ${supplier.name}`);
    responseStatus = 201;
    return res.status(responseStatus).json({ id: Number(info.lastInsertRowid) });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to record payment' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function updatePayment(req, res) {
  let responseStatus = 200;
  try {
    const { id, paymentId } = req.params;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const existing = db.prepare('SELECT * FROM supplier_payments WHERE id = ? AND supplier_id = ?').get(paymentId, supplier.id);
    if (!existing) {
      responseStatus = 404;
      return res.status(responseStatus).json({ error: 'Payment record not found' });
    }

    const b = req.body || {};
    const amt = b.amount !== undefined ? roundMoney(Number(b.amount)) : existing.amount;
    if (amt <= 0) {
      responseStatus = 400;
      return res.status(responseStatus).json({ error: 'Payment amount must be greater than 0' });
    }

    const method = b.payment_method !== undefined ? (b.payment_method === 'Cash' ? 'Cash' : 'Bank Transfer') : existing.payment_method;
    const deducted = b.ledger_deducted !== undefined ? (b.ledger_deducted ? 1 : 0) : existing.ledger_deducted;
    const verifStatus = deducted ? 'Verified' : 'Pending Verification';
    const validReconcil = ['Matched', 'Not Matched', 'Pending Verification', 'Disputed'];
    const reconcil = b.reconciliation_status && validReconcil.includes(b.reconciliation_status)
      ? b.reconciliation_status
      : deducted
        ? 'Matched'
        : 'Pending Verification';

    db.prepare(
      `UPDATE supplier_payments
       SET payment_date = ?, amount = ?, payment_method = ?, reference_number = ?, notes = ?,
           ledger_deducted = ?, verification_status = ?, reconciliation_status = ?, reconciliation_notes = ?,
           updated_at = datetime('now')
       WHERE id = ? AND supplier_id = ?`
    ).run(
      b.payment_date !== undefined ? String(b.payment_date).slice(0, 10) : existing.payment_date,
      amt,
      method,
      b.reference_number !== undefined ? String(b.reference_number).trim() : existing.reference_number,
      b.notes !== undefined ? String(b.notes).trim() : existing.notes,
      deducted,
      verifStatus,
      reconcil,
      b.reconciliation_notes !== undefined ? String(b.reconciliation_notes).trim() : existing.reconciliation_notes,
      paymentId,
      supplier.id
    );

    logAudit(req.user, 'UPDATE_SUPPLIER_PAYMENT', 'supplier_payment', paymentId, `Updated ${supplier.name} payment (${amt} ${method}, ${verifStatus})`);
    responseStatus = 200;
    return res.status(responseStatus).json({ ok: true });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to update payment' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function deletePayment(req, res) {
  let responseStatus = 200;
  try {
    const { id, paymentId } = req.params;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const existing = db.prepare('SELECT * FROM supplier_payments WHERE id = ? AND supplier_id = ?').get(paymentId, supplier.id);
    if (!existing) {
      responseStatus = 404;
      return res.status(responseStatus).json({ error: 'Payment record not found' });
    }

    db.prepare('DELETE FROM supplier_payments WHERE id = ? AND supplier_id = ?').run(paymentId, supplier.id);
    logAudit(
      req.user,
      'DELETE_SUPPLIER_PAYMENT',
      'supplier_payment',
      paymentId,
      `Deleted payment of ${existing.amount} (${existing.payment_date}) from ${supplier.name}`,
      existing
    );
    responseStatus = 200;
    return res.status(responseStatus).json({ ok: true });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to delete payment' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

// ==================== INCENTIVES & ADJUSTMENTS ====================
function syncIncentiveAccountAdjustment(db, supplierId, incentiveId, incData, userId) {
  const existingAdj = db.prepare('SELECT * FROM supplier_adjustments WHERE incentive_id = ?').get(incentiveId);
  if (incData.status === 'Adjusted in Account') {
    const desc = `Account Adjustment — ${incData.period_label || incData.period_type} Incentive${
      incData.reference_number ? ` (${incData.reference_number})` : ''
    }`;
    if (existingAdj) {
      db.prepare(
        `UPDATE supplier_adjustments
         SET adjustment_date = ?, amount = ?, reference_number = ?, description = ?,
             reconciliation_status = ?, notes = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        incData.incentive_date,
        incData.amount,
        incData.reference_number,
        desc,
        incData.reconciliation_matched ? 'Matched' : 'Pending Verification',
        incData.notes,
        existingAdj.id
      );
    } else {
      db.prepare(
        `INSERT INTO supplier_adjustments (
          supplier_id, adjustment_date, adjustment_type, amount, reference_number,
          description, incentive_id, reconciliation_status, notes, created_by
        ) VALUES (?, ?, 'Credit', ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        supplierId,
        incData.incentive_date,
        incData.amount,
        incData.reference_number,
        desc,
        incentiveId,
        incData.reconciliation_matched ? 'Matched' : 'Pending Verification',
        incData.notes,
        userId
      );
    }
  } else if (existingAdj) {
    db.prepare('DELETE FROM supplier_adjustments WHERE id = ?').run(existingAdj.id);
  }
}

export function previewEligiblePeriodSales(req, res) {
  let responseStatus = 200;
  try {
    const { id } = req.params;
    const { period_start = '', period_end = '' } = req.query;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    let sql = 'SELECT * FROM supplier_invoices WHERE supplier_id = ?';
    const params = [supplier.id];
    if (period_start) {
      sql += ' AND invoice_date >= ?';
      params.push(String(period_start).slice(0, 10));
    }
    if (period_end) {
      sql += ' AND invoice_date <= ?';
      params.push(String(period_end).slice(0, 10));
    }
    const rows = db.prepare(sql).all(...params);
    const eligibleSales = roundMoney(rows.reduce((s, r) => s + Number(r.upvc_pprc_amount || 0), 0));
    const fixedDiscount = roundMoney(rows.reduce((s, r) => s + computeUpvcDiscountForInvoice(r), 0));

    responseStatus = 200;
    return res.status(responseStatus).json({
      invoice_count: rows.length,
      eligible_upvc_pprc_sales: eligibleSales,
      upvc_pprc_fixed_discount: fixedDiscount,
    });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to preview eligible period sales' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function listIncentives(req, res) {
  let responseStatus = 200;
  try {
    const { id } = req.params;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const incentives = db
      .prepare(
        `SELECT si.*, inv.invoice_number AS linked_invoice_number
         FROM supplier_incentives si
         LEFT JOIN supplier_invoices inv ON inv.id = si.linked_invoice_id
         WHERE si.supplier_id = ?
         ORDER BY si.incentive_date DESC, si.id DESC`
      )
      .all(supplier.id);
    const adjustments = db
      .prepare('SELECT * FROM supplier_adjustments WHERE supplier_id = ? ORDER BY adjustment_date DESC, id DESC')
      .all(supplier.id);

    responseStatus = 200;
    return res.status(responseStatus).json({ incentives, adjustments });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to list incentives' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function createIncentive(req, res) {
  let responseStatus = 201;
  let inTx = false;
  let db = null;
  try {
    const { id } = req.params;
    db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const b = req.body || {};
    const amt = roundMoney(Number(b.amount || 0));
    if (amt <= 0) {
      responseStatus = 400;
      return res.status(responseStatus).json({ error: 'Incentive amount must be greater than 0' });
    }

    const periodType = ['Month', 'Quarter', 'Year'].includes(b.period_type) ? b.period_type : 'Month';
    const status = ['Received', 'Pending', 'Adjusted in Account'].includes(b.status) ? b.status : 'Pending';
    const periodStart = b.period_start ? String(b.period_start).slice(0, 10) : '';
    const periodEnd = b.period_end ? String(b.period_end).slice(0, 10) : '';

    let eligibleSnapshot = roundMoney(Number(b.eligible_sales_snapshot || 0));
    if (eligibleSnapshot === 0 && (periodStart || periodEnd || b.linked_invoice_id)) {
      if (b.linked_invoice_id) {
        const inv = db.prepare('SELECT upvc_pprc_amount FROM supplier_invoices WHERE id = ? AND supplier_id = ?').get(b.linked_invoice_id, supplier.id);
        eligibleSnapshot = roundMoney(Number(inv?.upvc_pprc_amount || 0));
      } else {
        let sql = 'SELECT COALESCE(SUM(upvc_pprc_amount), 0) AS s FROM supplier_invoices WHERE supplier_id = ?';
        const p = [supplier.id];
        if (periodStart) {
          sql += ' AND invoice_date >= ?';
          p.push(periodStart);
        }
        if (periodEnd) {
          sql += ' AND invoice_date <= ?';
          p.push(periodEnd);
        }
        eligibleSnapshot = roundMoney(Number(db.prepare(sql).get(...p).s || 0));
      }
    }

    const incData = {
      incentive_date: String(b.incentive_date || new Date().toISOString().slice(0, 10)).slice(0, 10),
      period_type: periodType,
      period_label: String(b.period_label || periodType).trim(),
      period_start: periodStart,
      period_end: periodEnd,
      eligible_sales_snapshot: eligibleSnapshot,
      amount: amt,
      reference_number: String(b.reference_number || '').trim(),
      status,
      linked_invoice_id: b.linked_invoice_id ? Number(b.linked_invoice_id) : null,
      reconciliation_matched: b.reconciliation_matched ? 1 : status === 'Received' || status === 'Adjusted in Account' ? 1 : 0,
      reconciliation_notes: String(b.reconciliation_notes || '').trim(),
      notes: String(b.notes || '').trim(),
    };

    db.exec('BEGIN');
    inTx = true;
    const info = db
      .prepare(
        `INSERT INTO supplier_incentives (
          supplier_id, incentive_date, period_type, period_label, period_start, period_end,
          eligible_sales_snapshot, amount, reference_number, status, linked_invoice_id,
          reconciliation_matched, reconciliation_notes, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        supplier.id,
        incData.incentive_date,
        incData.period_type,
        incData.period_label,
        incData.period_start,
        incData.period_end,
        incData.eligible_sales_snapshot,
        incData.amount,
        incData.reference_number,
        incData.status,
        incData.linked_invoice_id,
        incData.reconciliation_matched,
        incData.reconciliation_notes,
        incData.notes,
        req.user.id
      );

    const incId = Number(info.lastInsertRowid);
    syncIncentiveAccountAdjustment(db, supplier.id, incId, incData, req.user.id);
    logAudit(req.user, 'CREATE_SUPPLIER_INCENTIVE', 'supplier_incentive', incId, `Recorded ${supplier.name} incentive ${amt} (${status})`);
    db.exec('COMMIT');
    inTx = false;
    responseStatus = 201;
    return res.status(responseStatus).json({ id: incId });
  } catch (err) {
    if (inTx && db) {
      try { db.exec('ROLLBACK'); } catch {}
    }
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to record incentive' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function updateIncentive(req, res) {
  let responseStatus = 200;
  let inTx = false;
  let db = null;
  try {
    const { id, incentiveId } = req.params;
    db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const existing = db.prepare('SELECT * FROM supplier_incentives WHERE id = ? AND supplier_id = ?').get(incentiveId, supplier.id);
    if (!existing) {
      responseStatus = 404;
      return res.status(responseStatus).json({ error: 'Incentive record not found' });
    }

    const b = req.body || {};
    const amt = b.amount !== undefined ? roundMoney(Number(b.amount)) : existing.amount;
    if (amt <= 0) {
      responseStatus = 400;
      return res.status(responseStatus).json({ error: 'Incentive amount must be greater than 0' });
    }

    const incData = {
      incentive_date: b.incentive_date !== undefined ? String(b.incentive_date).slice(0, 10) : existing.incentive_date,
      period_type: ['Month', 'Quarter', 'Year'].includes(b.period_type) ? b.period_type : existing.period_type,
      period_label: b.period_label !== undefined ? String(b.period_label).trim() : existing.period_label,
      period_start: b.period_start !== undefined ? String(b.period_start).slice(0, 10) : existing.period_start,
      period_end: b.period_end !== undefined ? String(b.period_end).slice(0, 10) : existing.period_end,
      eligible_sales_snapshot:
        b.eligible_sales_snapshot !== undefined ? roundMoney(Number(b.eligible_sales_snapshot)) : existing.eligible_sales_snapshot,
      amount: amt,
      reference_number: b.reference_number !== undefined ? String(b.reference_number).trim() : existing.reference_number,
      status: ['Received', 'Pending', 'Adjusted in Account'].includes(b.status) ? b.status : existing.status,
      linked_invoice_id: b.linked_invoice_id !== undefined ? (b.linked_invoice_id ? Number(b.linked_invoice_id) : null) : existing.linked_invoice_id,
      reconciliation_matched: b.reconciliation_matched !== undefined ? (b.reconciliation_matched ? 1 : 0) : existing.reconciliation_matched,
      reconciliation_notes: b.reconciliation_notes !== undefined ? String(b.reconciliation_notes).trim() : existing.reconciliation_notes,
      notes: b.notes !== undefined ? String(b.notes).trim() : existing.notes,
    };

    db.exec('BEGIN');
    inTx = true;
    db.prepare(
      `UPDATE supplier_incentives
       SET incentive_date = ?, period_type = ?, period_label = ?, period_start = ?, period_end = ?,
           eligible_sales_snapshot = ?, amount = ?, reference_number = ?, status = ?, linked_invoice_id = ?,
           reconciliation_matched = ?, reconciliation_notes = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ? AND supplier_id = ?`
    ).run(
      incData.incentive_date,
      incData.period_type,
      incData.period_label,
      incData.period_start,
      incData.period_end,
      incData.eligible_sales_snapshot,
      incData.amount,
      incData.reference_number,
      incData.status,
      incData.linked_invoice_id,
      incData.reconciliation_matched,
      incData.reconciliation_notes,
      incData.notes,
      incentiveId,
      supplier.id
    );

    syncIncentiveAccountAdjustment(db, supplier.id, Number(incentiveId), incData, req.user.id);
    logAudit(req.user, 'UPDATE_SUPPLIER_INCENTIVE', 'supplier_incentive', incentiveId, `Updated ${supplier.name} incentive (${incData.status})`);
    db.exec('COMMIT');
    inTx = false;
    responseStatus = 200;
    return res.status(responseStatus).json({ ok: true });
  } catch (err) {
    if (inTx && db) {
      try { db.exec('ROLLBACK'); } catch {}
    }
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to update incentive' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function deleteIncentive(req, res) {
  let responseStatus = 200;
  let inTx = false;
  let db = null;
  try {
    const { id, incentiveId } = req.params;
    db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const existing = db.prepare('SELECT * FROM supplier_incentives WHERE id = ? AND supplier_id = ?').get(incentiveId, supplier.id);
    if (!existing) {
      responseStatus = 404;
      return res.status(responseStatus).json({ error: 'Incentive record not found' });
    }

    db.exec('BEGIN');
    inTx = true;
    db.prepare('DELETE FROM supplier_adjustments WHERE incentive_id = ?').run(incentiveId);
    db.prepare('DELETE FROM supplier_incentives WHERE id = ? AND supplier_id = ?').run(incentiveId, supplier.id);
    logAudit(req.user, 'DELETE_SUPPLIER_INCENTIVE', 'supplier_incentive', incentiveId, `Deleted ${supplier.name} incentive ${existing.amount}`);
    db.exec('COMMIT');
    inTx = false;
    responseStatus = 200;
    return res.status(responseStatus).json({ ok: true });
  } catch (err) {
    if (inTx && db) {
      try { db.exec('ROLLBACK'); } catch {}
    }
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to delete incentive' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

// Explicit Account Adjustment Entry (separate from automatic incentive payouts)
export function createAdjustment(req, res) {
  let responseStatus = 201;
  try {
    const { id } = req.params;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const { adjustment_date, adjustment_type, amount, reference_number, description, notes } = req.body || {};
    const amt = roundMoney(Number(amount || 0));
    if (amt <= 0 || !description) {
      responseStatus = 400;
      return res.status(responseStatus).json({ error: 'Adjustment amount (> 0) and description are required' });
    }
    const type = adjustment_type === 'Debit' ? 'Debit' : 'Credit';

    const info = db
      .prepare(
        `INSERT INTO supplier_adjustments (
          supplier_id, adjustment_date, adjustment_type, amount, reference_number, description, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        supplier.id,
        String(adjustment_date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        type,
        amt,
        String(reference_number || '').trim(),
        String(description).trim(),
        String(notes || '').trim(),
        req.user.id
      );

    logAudit(req.user, 'CREATE_SUPPLIER_ADJUSTMENT', 'supplier_adjustment', info.lastInsertRowid, `${supplier.name} ${type} adjustment of ${amt}: ${description}`);
    responseStatus = 201;
    return res.status(responseStatus).json({ id: Number(info.lastInsertRowid) });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to create adjustment' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

export function deleteAdjustment(req, res) {
  let responseStatus = 200;
  try {
    const { id, adjustmentId } = req.params;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const existing = db.prepare('SELECT * FROM supplier_adjustments WHERE id = ? AND supplier_id = ?').get(adjustmentId, supplier.id);
    if (!existing) {
      responseStatus = 404;
      return res.status(responseStatus).json({ error: 'Adjustment not found' });
    }

    db.prepare('DELETE FROM supplier_adjustments WHERE id = ? AND supplier_id = ?').run(adjustmentId, supplier.id);
    logAudit(req.user, 'DELETE_SUPPLIER_ADJUSTMENT', 'supplier_adjustment', adjustmentId, `Deleted ${supplier.name} adjustment ${existing.amount}`);
    responseStatus = 200;
    return res.status(responseStatus).json({ ok: true });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to delete adjustment' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

// ==================== LEDGER & RECONCILIATION ====================
export function updateReconciliationItem(req, res) {
  let responseStatus = 200;
  try {
    const { id } = req.params;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const { item_type, item_id, verified, reconciliation_status, reconciliation_notes } = req.body || {};
    const validStatuses = ['Matched', 'Not Matched', 'Pending Verification', 'Disputed'];
    const statusVal = validStatuses.includes(reconciliation_status) ? reconciliation_status : verified ? 'Matched' : 'Pending Verification';
    const notesVal = reconciliation_notes !== undefined ? String(reconciliation_notes).trim() : null;

    if (item_type === 'invoice') {
      const cur = db.prepare('SELECT * FROM supplier_invoices WHERE id = ? AND supplier_id = ?').get(item_id, supplier.id);
      if (!cur) {
        responseStatus = 404;
        return res.status(responseStatus).json({ error: 'Invoice not found' });
      }
      const nextMatched = verified !== undefined ? (verified ? 1 : 0) : statusVal === 'Matched' ? 1 : 0;
      db.prepare(
        `UPDATE supplier_invoices SET ledger_matched = ?, reconciliation_status = ?, reconciliation_notes = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(nextMatched, statusVal, notesVal !== null ? notesVal : cur.reconciliation_notes, item_id);
    } else if (item_type === 'payment') {
      const cur = db.prepare('SELECT * FROM supplier_payments WHERE id = ? AND supplier_id = ?').get(item_id, supplier.id);
      if (!cur) {
        responseStatus = 404;
        return res.status(responseStatus).json({ error: 'Payment not found' });
      }
      const nextDeducted = verified !== undefined ? (verified ? 1 : 0) : statusVal === 'Matched' ? 1 : 0;
      db.prepare(
        `UPDATE supplier_payments SET ledger_deducted = ?, verification_status = ?, reconciliation_status = ?, reconciliation_notes = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(
        nextDeducted,
        nextDeducted ? 'Verified' : 'Pending Verification',
        statusVal,
        notesVal !== null ? notesVal : cur.reconciliation_notes,
        item_id
      );
    } else if (item_type === 'incentive') {
      const cur = db.prepare('SELECT * FROM supplier_incentives WHERE id = ? AND supplier_id = ?').get(item_id, supplier.id);
      if (!cur) {
        responseStatus = 404;
        return res.status(responseStatus).json({ error: 'Incentive not found' });
      }
      const nextMatched = verified !== undefined ? (verified ? 1 : 0) : statusVal === 'Matched' ? 1 : 0;
      db.prepare(
        `UPDATE supplier_incentives SET reconciliation_matched = ?, reconciliation_notes = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(nextMatched, notesVal !== null ? notesVal : cur.reconciliation_notes, item_id);
    } else {
      responseStatus = 400;
      return res.status(responseStatus).json({ error: 'item_type must be invoice, payment, or incentive' });
    }

    logAudit(req.user, 'RECONCILE_SUPPLIER_ITEM', `supplier_${item_type}`, item_id, `Reconciled ${item_type} #${item_id} (${statusVal})`);
    responseStatus = 200;
    return res.status(responseStatus).json({ ok: true });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to update reconciliation item' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}

// ==================== 11 SUPPLIER REPORTS + EXCEL EXPORT ====================
function buildSupplierReport(db, supplier, reportType, bounds) {
  const { dateFrom, dateTo } = bounds;
  const allInvoices = db
    .prepare('SELECT * FROM supplier_invoices WHERE supplier_id = ? ORDER BY invoice_date DESC, id DESC')
    .all(supplier.id)
    .filter((i) => inRange(i.invoice_date, dateFrom, dateTo));
  const allPayments = db
    .prepare('SELECT * FROM supplier_payments WHERE supplier_id = ? ORDER BY payment_date DESC, id DESC')
    .all(supplier.id)
    .filter((p) => inRange(p.payment_date, dateFrom, dateTo));
  const allIncentives = db
    .prepare('SELECT * FROM supplier_incentives WHERE supplier_id = ? ORDER BY incentive_date DESC, id DESC')
    .all(supplier.id)
    .filter((inc) => inRange(inc.incentive_date, dateFrom, dateTo));

  switch (reportType) {
    case 'monthly-purchase': {
      const byMonth = new Map();
      for (const i of allInvoices) {
        const m = String(i.invoice_date).slice(0, 7);
        if (!byMonth.has(m)) {
          byMonth.set(m, { month: m, invoices: 0, gross_amount: 0, fixed_discount: 0, net_amount: 0, upvc_pprc: 0, water_tanks: 0, other_items: 0 });
        }
        const rec = byMonth.get(m);
        rec.invoices += 1;
        rec.gross_amount = roundMoney(rec.gross_amount + i.gross_amount);
        rec.fixed_discount = roundMoney(rec.fixed_discount + i.fixed_discount_amount);
        rec.net_amount = roundMoney(rec.net_amount + i.net_amount);
        rec.upvc_pprc = roundMoney(rec.upvc_pprc + i.upvc_pprc_amount);
        rec.water_tanks = roundMoney(rec.water_tanks + i.water_tanks_amount);
        rec.other_items = roundMoney(rec.other_items + i.other_items_amount);
      }
      return { title: `${supplier.name} Monthly Purchase Report`, rows: [...byMonth.values()].sort((a, b) => b.month.localeCompare(a.month)) };
    }

    case 'annual-purchase': {
      const byYear = new Map();
      for (const i of allInvoices) {
        const yr = String(i.invoice_date).slice(0, 4);
        if (!byYear.has(yr)) {
          byYear.set(yr, { year: yr, invoices: 0, gross_amount: 0, fixed_discount: 0, net_amount: 0, upvc_pprc: 0, water_tanks: 0, other_items: 0 });
        }
        const rec = byYear.get(yr);
        rec.invoices += 1;
        rec.gross_amount = roundMoney(rec.gross_amount + i.gross_amount);
        rec.fixed_discount = roundMoney(rec.fixed_discount + i.fixed_discount_amount);
        rec.net_amount = roundMoney(rec.net_amount + i.net_amount);
        rec.upvc_pprc = roundMoney(rec.upvc_pprc + i.upvc_pprc_amount);
        rec.water_tanks = roundMoney(rec.water_tanks + i.water_tanks_amount);
        rec.other_items = roundMoney(rec.other_items + i.other_items_amount);
      }
      return { title: `${supplier.name} Annual Purchase Report`, rows: [...byYear.values()].sort((a, b) => b.year.localeCompare(a.year)) };
    }

    case 'category-sales': {
      const fin = computeSupplierFinancials(db, supplier, bounds);
      const cr = fin.categoryReports;
      return {
        title: `${supplier.name} Category-wise Sales Report`,
        rows: [
          {
            category: 'uPVC & PPRC Items (Incentive Eligible)',
            gross_sales: cr.upvc_pprc.gross_sales,
            fixed_discount: cr.upvc_pprc.fixed_discount,
            net_purchase_amount: cr.upvc_pprc.net_purchase_amount,
            incentives_received: cr.upvc_pprc.incentives_received,
            effective_discount_pct: `${cr.upvc_pprc.effective_discount_pct}%`,
            incentive_eligible: 'Yes',
          },
          {
            category: 'Water Tanks',
            gross_sales: cr.water_tanks.gross_sales,
            fixed_discount: cr.water_tanks.total_discount,
            net_purchase_amount: cr.water_tanks.net_purchase_amount,
            incentives_received: 0,
            effective_discount_pct:
              cr.water_tanks.gross_sales > 0
                ? `${Math.round((cr.water_tanks.total_discount / cr.water_tanks.gross_sales) * 10000) / 100}%`
                : '0%',
            incentive_eligible: 'No',
          },
          {
            category: 'Other Items (Flush Tanks, Manhole, Garden Pipe, Etc.)',
            gross_sales: cr.other_items.gross_sales,
            fixed_discount: cr.other_items.total_discount,
            net_purchase_amount: cr.other_items.net_purchase_amount,
            incentives_received: 0,
            effective_discount_pct:
              cr.other_items.gross_sales > 0
                ? `${Math.round((cr.other_items.total_discount / cr.other_items.gross_sales) * 10000) / 100}%`
                : '0%',
            incentive_eligible: 'No',
          },
        ],
      };
    }

    case 'upvc-incentive-eligibility': {
      return {
        title: `${supplier.name} uPVC & PPRC Incentive Eligibility Report`,
        rows: allInvoices.map((i) => ({
          invoice_date: i.invoice_date,
          invoice_number: i.invoice_number,
          gross_invoice: i.gross_amount,
          eligible_upvc_pprc: i.upvc_pprc_amount,
          non_eligible_water_tanks: i.water_tanks_amount,
          non_eligible_other_items: i.other_items_amount,
          upvc_fixed_discount: computeUpvcDiscountForInvoice(i),
          ledger_matched: i.ledger_matched ? 'Yes' : 'No',
        })),
      };
    }

    case 'fixed-discount': {
      return {
        title: `${supplier.name} Fixed Discount Report`,
        rows: allInvoices.map((i) => ({
          invoice_date: i.invoice_date,
          invoice_number: i.invoice_number,
          gross_amount: i.gross_amount,
          fixed_discount_pct: `${i.fixed_discount_pct}%`,
          fixed_discount_amount: i.fixed_discount_amount,
          upvc_discount: i.upvc_pprc_discount_amount,
          water_tanks_discount: i.water_tanks_discount_amount,
          other_discount: i.other_items_discount_amount,
          net_amount: i.net_amount,
        })),
      };
    }

    case 'incentive-received': {
      return {
        title: `${supplier.name} Incentive Received & Adjusted Report`,
        rows: allIncentives
          .filter((inc) => inc.status === 'Received' || inc.status === 'Adjusted in Account')
          .map((inc) => ({
            incentive_date: inc.incentive_date,
            period: `${inc.period_type} (${inc.period_label})`,
            eligible_sales: inc.eligible_sales_snapshot,
            incentive_amount: inc.amount,
            reference_number: inc.reference_number || '-',
            status: inc.status,
            notes: inc.notes || '-',
          })),
      };
    }

    case 'incentive-pending': {
      return {
        title: `${supplier.name} Pending Incentive Report`,
        rows: allIncentives
          .filter((inc) => inc.status === 'Pending')
          .map((inc) => ({
            incentive_date: inc.incentive_date,
            period: `${inc.period_type} (${inc.period_label})`,
            eligible_sales: inc.eligible_sales_snapshot,
            expected_amount: inc.amount,
            reference_number: inc.reference_number || '-',
            status: inc.status,
            notes: inc.notes || '-',
          })),
      };
    }

    case 'payment-history': {
      return {
        title: `${supplier.name} Payment History Report`,
        rows: allPayments.map((p) => ({
          payment_date: p.payment_date,
          amount: p.amount,
          payment_method: p.payment_method,
          reference_number: p.reference_number || '-',
          verification_status: p.verification_status,
          reconciliation_status: p.reconciliation_status,
          notes: p.notes || '-',
        })),
      };
    }

    case 'outstanding-balance': {
      const fin = computeSupplierFinancials(db, supplier, bounds);
      return {
        title: `${supplier.name} Outstanding Balance Ledger`,
        rows: fin.ledger.rows.map((r) => ({
          date: r.date,
          type: r.entry_type,
          reference: r.ref_no,
          description: r.description,
          debit: r.debit,
          credit: r.credit,
          balance: r.balance,
        })),
      };
    }

    case 'ledger-reconciliation': {
      const rows = [
        ...allInvoices.map((i) => ({
          record_type: 'Invoice',
          date: i.invoice_date,
          reference: i.invoice_number,
          amount: i.net_amount,
          ledger_verified: i.ledger_matched ? 'Matched' : 'Unverified',
          reconciliation_status: i.reconciliation_status,
          notes: i.reconciliation_notes || i.notes || '-',
        })),
        ...allPayments.map((p) => ({
          record_type: 'Payment',
          date: p.payment_date,
          reference: p.reference_number || `PAY-${p.id}`,
          amount: p.amount,
          ledger_verified: p.ledger_deducted ? 'Deducted' : 'Pending',
          reconciliation_status: p.reconciliation_status,
          notes: p.reconciliation_notes || p.notes || '-',
        })),
        ...allIncentives.map((inc) => ({
          record_type: 'Incentive',
          date: inc.incentive_date,
          reference: inc.reference_number || inc.period_label,
          amount: inc.amount,
          ledger_verified: inc.reconciliation_matched ? 'Matched' : 'Pending',
          reconciliation_status: inc.reconciliation_matched ? 'Matched' : 'Pending Verification',
          notes: inc.reconciliation_notes || inc.notes || '-',
        })),
      ].sort((a, b) => b.date.localeCompare(a.date));
      return { title: `${supplier.name} Ledger Reconciliation Report`, rows };
    }

    case 'delivery-method': {
      return {
        title: `${supplier.name} Delivery Method Report`,
        rows: allInvoices.map((i) => ({
          invoice_date: i.invoice_date,
          invoice_number: i.invoice_number,
          delivery_method: i.delivery_method,
          delivery_date: i.delivery_date || '-',
          delivery_charges: i.delivery_charges || 0,
          net_invoice_amount: i.net_amount,
          delivery_notes: i.delivery_notes || '-',
        })),
      };
    }

    default:
      return null;
  }
}

export async function getSupplierReport(req, res) {
  let responseStatus = 200;
  try {
    const { id, reportType } = req.params;
    const db = getDb();
    const supplier = getSupplierOr404(db, id, res);
    if (!supplier) {
      responseStatus = 404;
      return;
    }

    const { preset = 'all_time', date_from = '', date_to = '', format = 'json' } = req.query;
    const bounds = resolveDateBounds(String(preset), String(date_from), String(date_to));
    const report = buildSupplierReport(db, supplier, reportType, bounds);
    if (!report) {
      responseStatus = 404;
      return res.status(responseStatus).json({ error: 'Unknown supplier report type' });
    }

    if (format === 'excel') {
      const XLSX = await getXlsx();
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(report.rows.length ? report.rows : [{ Message: 'No records found' }]);
      XLSX.utils.book_append_sheet(wb, ws, 'Report');
      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${supplier.code}_${reportType}_${new Date().toISOString().slice(0, 10)}.xlsx"`
      );
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      responseStatus = 200;
      return res.status(responseStatus).send(buf);
    }

    responseStatus = 200;
    return res.status(responseStatus).json({ ...report, supplier_name: supplier.name, filter: { preset: String(preset), ...bounds } });
  } catch (err) {
    responseStatus = 500;
    return res.status(responseStatus).json({ error: err?.message || 'Failed to generate supplier report' });
  } finally {
    res.locals.statusCode = responseStatus;
  }
}
