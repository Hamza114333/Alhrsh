import { roundMoney } from './pricingHelper.js';

export const MEMBERSHIP_TIERS = [
  {
    level: 'Bronze',
    label: 'BRONZE MEMBER',
    minSales: 0,
    maxSales: 199999.99,
    nextLevel: 'Silver',
    nextThreshold: 200000,
    benefits: ['Standard points (Rs. 100 = 1 Point)', 'Basic rewards access', 'Bronze membership badge'],
  },
  {
    level: 'Silver',
    label: 'SILVER MEMBER',
    minSales: 200000,
    maxSales: 499999.99,
    nextLevel: 'Gold',
    nextThreshold: 500000,
    benefits: ['Special gifts', 'Silver membership badge', 'All Bronze benefits'],
  },
  {
    level: 'Gold',
    label: 'GOLD MEMBER',
    minSales: 500000,
    maxSales: 999999.99,
    nextLevel: 'Platinum',
    nextThreshold: 1000000,
    benefits: ['Priority service', 'Exclusive gifts', 'Gold membership badge'],
  },
  {
    level: 'Platinum',
    label: 'PLATINUM MEMBER',
    minSales: 1000000,
    maxSales: null,
    nextLevel: null,
    nextThreshold: null,
    benefits: ['Premium rewards', 'Exclusive benefits', 'Priority support', 'Platinum membership badge'],
  },
];

export const REWARD_MILESTONES_DEFAULTS = [
  { title: 'Starter Shopping Credit', required_points: 1000, shopping_credit: 1000, description: 'Redeem 1,000 points for Rs. 1,000 store shopping credit', sort_order: 1 },
  { title: 'Bronze Plus Credit', required_points: 2500, shopping_credit: 2500, description: 'Redeem 2,500 points for Rs. 2,500 store shopping credit', sort_order: 2 },
  { title: 'Silver Milestone Credit', required_points: 5000, shopping_credit: 5000, description: 'Redeem 5,000 points for Rs. 5,000 store shopping credit', sort_order: 3 },
  { title: 'Gold Milestone Credit', required_points: 10000, shopping_credit: 10000, description: 'Redeem 10,000 points for Rs. 10,000 store shopping credit', sort_order: 4 },
  { title: 'Master Plumber Credit', required_points: 15000, shopping_credit: 15000, description: 'Redeem 15,000 points for Rs. 15,000 store shopping credit', sort_order: 5 },
  { title: 'Platinum Elite Credit', required_points: 25000, shopping_credit: 25000, description: 'Redeem 25,000 points for Rs. 25,000 store shopping credit', sort_order: 6 },
];

export function getMembershipTierInfo(lifetimeVerifiedSales) {
  const sales = Math.max(0, Number(lifetimeVerifiedSales || 0));
  let current = MEMBERSHIP_TIERS[0];
  for (const tier of MEMBERSHIP_TIERS) {
    if (sales >= tier.minSales) {
      current = tier;
    }
  }
  const remainingToNext = current.nextThreshold !== null ? Math.max(0, roundMoney(current.nextThreshold - sales)) : 0;
  let progressPct = 100;
  if (current.nextThreshold !== null) {
    const span = current.nextThreshold - current.minSales;
    const progressed = sales - current.minSales;
    progressPct = span > 0 ? Math.min(100, Math.max(0, Math.round((progressed / span) * 1000) / 10)) : 100;
  }
  return {
    ...current,
    lifetimeSales: roundMoney(sales),
    remainingToNext,
    progressPct,
  };
}

/**
 * Recomputes a plumber's verified referred sales, carry-forward amount,
 * per-invoice earned points (Rs. 100 = 1 complete point with remainder carry-forward),
 * automatic reversals on Cancelled/Returned/Unpaid sales, available points,
 * and automatic membership tier upgrade.
 */
export function recalculatePlumberLoyalty(db, plumberId, actor = null) {
  const plumber = db.prepare('SELECT * FROM plumbers WHERE id = ?').get(plumberId);
  if (!plumber) return null;

  const sales = db
    .prepare(
      `SELECT * FROM referred_sales
       WHERE plumber_id = ?
       ORDER BY invoice_date ASC, id ASC`
    )
    .all(plumberId);

  let runningVerifiedSales = 0;
  const distinctCustomers = new Set();

  const updateSaleStmt = db.prepare(
    `UPDATE referred_sales
     SET points_earned = ?, points_credited = ?, updated_at = datetime('now')
     WHERE id = ?`
  );
  const insertLedgerStmt = db.prepare(
    `INSERT INTO points_ledger (plumber_id, referred_sale_id, entry_type, points, eligible_amount, description, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  for (const sale of sales) {
    const isActiveQualifying = sale.transaction_status === 'Verified' && sale.payment_status === 'Paid';

    if (isActiveQualifying) {
      const custKey = (sale.customer_mobile || '').trim() || (sale.customer_name || '').trim().toLowerCase();
      if (custKey) distinctCustomers.add(custKey);

      const eligible = Math.max(0, roundMoney(sale.eligible_sales_amount || 0));
      const prevTotalPoints = Math.floor(runningVerifiedSales / 100);
      runningVerifiedSales = roundMoney(runningVerifiedSales + eligible);
      const newTotalPoints = Math.floor(runningVerifiedSales / 100);
      const salePoints = Math.max(0, newTotalPoints - prevTotalPoints);

      if (sale.points_credited === 0) {
        if (salePoints > 0) {
          insertLedgerStmt.run(
            plumberId,
            sale.id,
            'EARN',
            salePoints,
            eligible,
            `Earned ${salePoints} pts for verified paid invoice ${sale.invoice_number} (Eligible: Rs. ${eligible})`,
            actor?.id ?? null
          );
        }
        updateSaleStmt.run(salePoints, 1, sale.id);
      } else if (sale.points_earned !== salePoints) {
        const diff = salePoints - Number(sale.points_earned || 0);
        if (diff !== 0) {
          insertLedgerStmt.run(
            plumberId,
            sale.id,
            diff > 0 ? 'EARN' : 'REVERSAL',
            diff,
            eligible,
            `Adjusted ${diff > 0 ? '+' : ''}${diff} pts on ${sale.invoice_number} after recalculation`,
            actor?.id ?? null
          );
        }
        updateSaleStmt.run(salePoints, 1, sale.id);
      }
    } else {
      // Cancelled, Returned, Pending, Unpaid, or Partial -> must not hold credited points
      if (sale.points_credited === 1 && Number(sale.points_earned || 0) > 0) {
        const revPts = -Math.abs(Number(sale.points_earned || 0));
        insertLedgerStmt.run(
          plumberId,
          sale.id,
          'REVERSAL',
          revPts,
          Number(sale.eligible_sales_amount || 0),
          `Reversed ${Math.abs(revPts)} pts for ${sale.invoice_number} (${sale.transaction_status} / ${sale.payment_status})`,
          actor?.id ?? null
        );
      }
      if (sale.points_earned !== 0 || sale.points_credited !== 0) {
        updateSaleStmt.run(0, 0, sale.id);
      }
    }
  }

  const totalEarnedPoints = Math.floor(runningVerifiedSales / 100);
  const carryForwardSales = roundMoney(runningVerifiedSales - totalEarnedPoints * 100);
  const redeemedPoints = Number(
    db
      .prepare("SELECT COALESCE(SUM(required_points), 0) AS total FROM reward_redemptions WHERE plumber_id = ? AND status = 'Approved'")
      .get(plumberId).total || 0
  );
  const availablePoints = totalEarnedPoints - redeemedPoints;
  const tierInfo = getMembershipTierInfo(runningVerifiedSales);

  db.prepare(
    `UPDATE plumbers
     SET membership_level = ?,
         lifetime_referred_sales = ?,
         carry_forward_sales = ?,
         total_earned_points = ?,
         redeemed_points = ?,
         available_points = ?,
         referred_customers_count = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    tierInfo.level,
    runningVerifiedSales,
    carryForwardSales,
    totalEarnedPoints,
    redeemedPoints,
    availablePoints,
    distinctCustomers.size,
    plumberId
  );

  return db.prepare('SELECT * FROM plumbers WHERE id = ?').get(plumberId);
}

/**
 * Syncs an existing ALHRSH invoice payment/status change with its linked referred_sales record (if any).
 */
export function syncReferredSaleFromInvoice(db, invoiceId, actor = null) {
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
  if (!inv) return;
  const refSale = db.prepare('SELECT * FROM referred_sales WHERE invoice_id = ?').get(invoiceId);
  if (!refSale) return;

  db.prepare(
    `UPDATE referred_sales
     SET payment_status = ?, total_invoice_amount = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(inv.payment_status, roundMoney(inv.grand_total), refSale.id);

  recalculatePlumberLoyalty(db, refSale.plumber_id, actor);
}
