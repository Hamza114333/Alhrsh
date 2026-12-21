import { col, findAll, insertDoc, updateDoc } from './db.js';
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
export async function recalculatePlumberLoyalty(_db, plumberId, actor = null) {
  const plumber = await col('plumbers').findOne({ id: Number(plumberId) });
  if (!plumber) return null;

  const sales = await findAll('referred_sales', { plumber_id: Number(plumberId) }, { invoice_date: 1, id: 1 });

  let runningVerifiedSales = 0;
  const distinctCustomers = new Set();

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
          await insertDoc('points_ledger', {
            plumber_id: Number(plumberId),
            referred_sale_id: sale.id,
            redemption_id: null,
            entry_type: 'EARN',
            points: salePoints,
            eligible_amount: eligible,
            description: `Earned ${salePoints} pts for verified paid invoice ${sale.invoice_number} (Eligible: Rs. ${eligible})`,
            created_by: actor?.id ?? null,
          });
        }
        await updateDoc('referred_sales', { id: sale.id }, { points_earned: salePoints, points_credited: 1 });
      } else if (sale.points_earned !== salePoints) {
        const diff = salePoints - Number(sale.points_earned || 0);
        if (diff !== 0) {
          await insertDoc('points_ledger', {
            plumber_id: Number(plumberId),
            referred_sale_id: sale.id,
            redemption_id: null,
            entry_type: diff > 0 ? 'EARN' : 'REVERSAL',
            points: diff,
            eligible_amount: eligible,
            description: `Adjusted ${diff > 0 ? '+' : ''}${diff} pts on ${sale.invoice_number} after recalculation`,
            created_by: actor?.id ?? null,
          });
        }
        await updateDoc('referred_sales', { id: sale.id }, { points_earned: salePoints, points_credited: 1 });
      }
    } else {
      if (sale.points_credited === 1 && Number(sale.points_earned || 0) > 0) {
        const revPts = -Math.abs(Number(sale.points_earned || 0));
        await insertDoc('points_ledger', {
          plumber_id: Number(plumberId),
          referred_sale_id: sale.id,
          redemption_id: null,
          entry_type: 'REVERSAL',
          points: revPts,
          eligible_amount: Number(sale.eligible_sales_amount || 0),
          description: `Reversed ${Math.abs(revPts)} pts for ${sale.invoice_number} (${sale.transaction_status} / ${sale.payment_status})`,
          created_by: actor?.id ?? null,
        });
      }
      if (sale.points_earned !== 0 || sale.points_credited !== 0) {
        await updateDoc('referred_sales', { id: sale.id }, { points_earned: 0, points_credited: 0 });
      }
    }
  }

  const totalEarnedPoints = Math.floor(runningVerifiedSales / 100);
  const carryForwardSales = roundMoney(runningVerifiedSales - totalEarnedPoints * 100);
  const approvedRedemptions = await findAll('reward_redemptions', { plumber_id: Number(plumberId), status: 'Approved' });
  const redeemedPoints = approvedRedemptions.reduce((s, r) => s + Number(r.required_points || 0), 0);
  const availablePoints = totalEarnedPoints - redeemedPoints;
  const tierInfo = getMembershipTierInfo(runningVerifiedSales);

  await updateDoc('plumbers', { id: Number(plumberId) }, {
    membership_level: tierInfo.level,
    lifetime_referred_sales: runningVerifiedSales,
    carry_forward_sales: carryForwardSales,
    total_earned_points: totalEarnedPoints,
    redeemed_points: redeemedPoints,
    available_points: availablePoints,
    referred_customers_count: distinctCustomers.size,
  });

  return await col('plumbers').findOne({ id: Number(plumberId) }, { projection: { _id: 0 } });
}

export async function syncReferredSaleFromInvoice(_db, invoiceId, actor = null) {
  const inv = await col('invoices').findOne({ id: Number(invoiceId) });
  if (!inv) return;
  const refSale = await col('referred_sales').findOne({ invoice_id: Number(invoiceId) });
  if (!refSale) return;

  await updateDoc('referred_sales', { id: refSale.id }, {
    payment_status: inv.payment_status,
    total_invoice_amount: roundMoney(inv.grand_total),
  });

  await recalculatePlumberLoyalty(null, refSale.plumber_id, actor);
}
