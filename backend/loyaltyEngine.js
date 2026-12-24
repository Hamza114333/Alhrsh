import { col, findAll, insertDoc, updateDoc } from './db.js';
import { roundMoney } from './pricingHelper.js';

export const MEMBERSHIP_TIERS = [
  {
    level: 'Bronze',
    label: 'BRONZE MEMBER',
    minSales: 0,
    maxSales: 200000,
    ratePer100: 1.0,
    nextLevel: 'Silver',
    nextThreshold: 200000,
    benefits: [
      '1 Point per Rs. 100 on Bronze sales (Rs. 1 – Rs. 200,000)',
      'Basic rewards access (1 Point = Rs. 1 Shopping Credit)',
      'Bronze membership badge',
    ],
  },
  {
    level: 'Silver',
    label: 'SILVER MEMBER',
    minSales: 200000,
    maxSales: 500000,
    ratePer100: 1.2,
    nextLevel: 'Gold',
    nextThreshold: 500000,
    benefits: [
      '1.2 Points per Rs. 100 on Silver sales (Rs. 200,000 – Rs. 500,000)',
      'Prior Rs. 200,000 bracket stays calculated at 1 Pt / Rs. 100',
      'Silver membership badge & priority processing',
    ],
  },
  {
    level: 'Gold',
    label: 'GOLD MEMBER',
    minSales: 500000,
    maxSales: 1000000,
    ratePer100: 1.5,
    nextLevel: 'Platinum',
    nextThreshold: 1000000,
    benefits: [
      '1.5 Points per Rs. 100 on Gold sales (Rs. 500,000 – Rs. 1,000,000)',
      'Priority service & exclusive gifts',
      'Gold membership badge',
    ],
  },
  {
    level: 'Platinum',
    label: 'PLATINUM MEMBER',
    minSales: 1000000,
    maxSales: null,
    ratePer100: 2.0,
    nextLevel: null,
    nextThreshold: null,
    benefits: [
      '2 Points per Rs. 100 on all sales above Rs. 1,000,000',
      'VIP rewards & highest earning rate',
      'Priority support & Platinum badge',
    ],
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

export const RECRUIT_BONUS_POINTS = 500;
export const RECRUIT_MIN_SALES = 30000;

export function roundPts(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Progressive / marginal cumulative points curve:
 * - Rs. 0 – 200,000        : 1.0 pt per Rs. 100 (max 2,000 pts)
 * - Rs. 200,000 – 500,000  : 1.2 pts per Rs. 100 (+3,600 pts -> 5,600 cumulative)
 * - Rs. 500,000 – 1,000,000: 1.5 pts per Rs. 100 (+7,500 pts -> 13,100 cumulative)
 * - Above Rs. 1,000,000    : 2.0 pts per Rs. 100
 */
export function pointsForCumulativeSales(sales) {
  const s = Math.max(0, Number(sales || 0));
  let pts = 0;
  const b1 = Math.min(s, 200000);
  pts += (b1 / 100) * 1.0;
  if (s > 200000) {
    const b2 = Math.min(s - 200000, 300000);
    pts += (b2 / 100) * 1.2;
  }
  if (s > 500000) {
    const b3 = Math.min(s - 500000, 500000);
    pts += (b3 / 100) * 1.5;
  }
  if (s > 1000000) {
    const b4 = s - 1000000;
    pts += (b4 / 100) * 2.0;
  }
  return roundPts(pts);
}

/**
 * Exact inverse of pointsForCumulativeSales:
 * Maps remaining available points (after withdrawals/redemptions) back to the active
 * tier-qualification sales volume so withdrawals that drop a plumber into a lower
 * category immediately switch their active category and future earning rate.
 */
export function salesForCumulativePoints(points) {
  const p = Math.max(0, Number(points || 0));
  if (p <= 2000) {
    return roundMoney((p / 1.0) * 100);
  }
  if (p <= 5600) {
    return roundMoney(200000 + ((p - 2000) / 1.2) * 100);
  }
  if (p <= 13100) {
    return roundMoney(500000 + ((p - 5600) / 1.5) * 100);
  }
  return roundMoney(1000000 + ((p - 13100) / 2.0) * 100);
}

export function getMembershipTierInfo(activeTierSales, lifetimeVerifiedSales = null) {
  const tierSales = Math.max(0, Number(activeTierSales || 0));
  const grossLifetime = lifetimeVerifiedSales !== null ? Math.max(0, Number(lifetimeVerifiedSales || 0)) : tierSales;
  let current = MEMBERSHIP_TIERS[0];
  for (const tier of MEMBERSHIP_TIERS) {
    if (tierSales >= tier.minSales) {
      current = tier;
    }
  }
  const remainingToNext = current.nextThreshold !== null ? Math.max(0, roundMoney(current.nextThreshold - tierSales)) : 0;
  let progressPct = 100;
  if (current.nextThreshold !== null) {
    const span = current.nextThreshold - current.minSales;
    const progressed = tierSales - current.minSales;
    progressPct = span > 0 ? Math.min(100, Math.max(0, Math.round((progressed / span) * 1000) / 10)) : 100;
  }
  return {
    ...current,
    lifetimeSales: roundMoney(tierSales),
    grossLifetimeSales: roundMoney(grossLifetime),
    remainingToNext,
    progressPct,
  };
}

/**
 * Chronologically replays all verified+paid referred sales AND approved redemptions (withdrawals):
 * - Sales earn marginal slab points ONLY on the portion falling inside each bracket:
 *   Bronze (0–200k): 1.0 / 100, Silver (200k–500k): 1.2 / 100, Gold (500k–1M): 1.5 / 100, Platinum (>1M): 2.0 / 100
 * - Approved withdrawals/redemptions deduct points and move activeTierSales down via salesForCumulativePoints(availablePoints),
 *   so if a plumber drops to a lower tier, their badge & subsequent sales calculate at that lower category's rate.
 * - Cancelled, Returned, or Unpaid sales earn 0 points and trigger automatic reversals in points_ledger.
 */
export async function recalculatePlumberLoyalty(_db, plumberId, actor = null, visited = new Set()) {
  const pId = Number(plumberId);
  if (!pId || visited.has(pId)) return null;
  visited.add(pId);

  const plumber = await col('plumbers').findOne({ id: pId });
  if (!plumber) return null;

  const [sales, approvedRedemptions, recruits, existingRecruitLedger] = await Promise.all([
    findAll('referred_sales', { plumber_id: pId }, { invoice_date: 1, id: 1 }),
    findAll('reward_redemptions', { plumber_id: pId, status: 'Approved' }, { reviewed_at: 1, requested_at: 1, id: 1 }),
    findAll('plumbers', { referred_by_plumber_id: pId }, { id: 1 }),
    findAll('points_ledger', { plumber_id: pId, referred_recruit_id: { $ne: null } }, { id: 1 }),
  ]);

  const distinctCustomers = new Set();
  const events = [];

  for (const sale of sales) {
    const isActiveQualifying = sale.transaction_status === 'Verified' && sale.payment_status === 'Paid';
    if (isActiveQualifying) {
      const custKey = (sale.customer_mobile || '').trim() || (sale.customer_name || '').trim().toLowerCase();
      if (custKey) distinctCustomers.add(custKey);
      events.push({
        kind: 'sale',
        date: String(sale.invoice_date || sale.created_at || '').slice(0, 10),
        order: 1,
        seq: Number(sale.id || 0),
        sale,
      });
    } else {
      if (sale.points_credited === 1 && Number(sale.points_earned || 0) > 0) {
        const revPts = -Math.abs(Number(sale.points_earned || 0));
        await insertDoc('points_ledger', {
          plumber_id: pId,
          referred_sale_id: sale.id,
          referred_recruit_id: null,
          redemption_id: null,
          entry_type: 'REVERSAL',
          points: revPts,
          eligible_amount: Number(sale.eligible_sales_amount || 0),
          description: `Reversed ${Math.abs(revPts)} pts for ${sale.invoice_number} (${sale.transaction_status} / ${sale.payment_status})`,
          created_by: actor?.id ?? null,
        });
      }
      if (Number(sale.points_earned || 0) !== 0 || Number(sale.points_credited || 0) !== 0) {
        await updateDoc('referred_sales', { id: sale.id }, { points_earned: 0, points_credited: 0 });
      }
    }
  }

  // Evaluate referred plumbers / electricians for the 500-pt recruit bonus once they reach Rs. 30,000 verified paid sales
  let recruitBonusEarnedPoints = 0;
  for (const rec of recruits) {
    if (!rec || Number(rec.id) === pId) continue;
    const recSales = await findAll(
      'referred_sales',
      { plumber_id: rec.id, transaction_status: 'Verified', payment_status: 'Paid' },
      { invoice_date: 1, id: 1 }
    );
    let recRunning = 0;
    let recThresholdDate = null;
    for (const rs of recSales) {
      recRunning = roundMoney(recRunning + Math.max(0, roundMoney(rs.eligible_sales_amount || 0)));
      if (!recThresholdDate && recRunning >= RECRUIT_MIN_SALES) {
        recThresholdDate = String(rs.invoice_date || rs.created_at || '').slice(0, 10);
      }
    }

    const netLedgerForRecruit = roundPts(
      existingRecruitLedger
        .filter((e) => Number(e.referred_recruit_id) === Number(rec.id))
        .reduce((sum, e) => sum + Number(e.points || 0), 0)
    );

    if (recRunning >= RECRUIT_MIN_SALES) {
      const unlockDate = recThresholdDate || String(rec.registration_date || '').slice(0, 10);
      events.push({
        kind: 'recruit_bonus',
        date: unlockDate,
        order: 1.5,
        seq: Number(rec.id || 0),
        recruit: rec,
        recRunning,
      });
      if (netLedgerForRecruit < RECRUIT_BONUS_POINTS) {
        const creditDelta = roundPts(RECRUIT_BONUS_POINTS - netLedgerForRecruit);
        await insertDoc('points_ledger', {
          plumber_id: pId,
          referred_sale_id: null,
          referred_recruit_id: rec.id,
          redemption_id: null,
          entry_type: 'RECRUIT_BONUS',
          points: creditDelta,
          eligible_amount: recRunning,
          description: `Earned ${creditDelta} bonus pts — referred ${rec.partner_type || 'Plumber'} ${rec.full_name} (${rec.plumber_code}) reached Rs. ${RECRUIT_MIN_SALES.toLocaleString()} verified paid sales`,
          created_by: actor?.id ?? null,
        });
      }
      if (!rec.referral_bonus_credited || rec.referral_bonus_credited_at !== unlockDate) {
        await updateDoc('plumbers', { id: rec.id }, {
          referral_bonus_credited: 1,
          referral_bonus_credited_at: unlockDate,
        });
      }
    } else {
      if (netLedgerForRecruit > 0) {
        await insertDoc('points_ledger', {
          plumber_id: pId,
          referred_sale_id: null,
          referred_recruit_id: rec.id,
          redemption_id: null,
          entry_type: 'REVERSAL',
          points: -netLedgerForRecruit,
          eligible_amount: recRunning,
          description: `Reversed ${netLedgerForRecruit} bonus pts — referred ${rec.partner_type || 'Plumber'} ${rec.full_name} (${rec.plumber_code}) verified paid sales fell below Rs. ${RECRUIT_MIN_SALES.toLocaleString()}`,
          created_by: actor?.id ?? null,
        });
      }
      if (rec.referral_bonus_credited) {
        await updateDoc('plumbers', { id: rec.id }, {
          referral_bonus_credited: 0,
          referral_bonus_credited_at: null,
        });
      }
    }
  }

  for (const red of approvedRedemptions) {
    events.push({
      kind: 'redemption',
      date: String(red.reviewed_at || red.requested_at || '').slice(0, 10),
      order: 2,
      seq: Number(red.id || 0),
      redemption: red,
    });
  }

  events.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order || a.seq - b.seq);

  let runningVerifiedSales = 0;
  let ownThresholdDate = null;
  let activeTierSales = 0;
  let totalEarnedPoints = 0;
  let redeemedPoints = 0;
  let availablePoints = 0;

  for (const ev of events) {
    if (ev.kind === 'sale') {
      const sale = ev.sale;
      const eligible = Math.max(0, roundMoney(sale.eligible_sales_amount || 0));
      const prevPts = pointsForCumulativeSales(activeTierSales);
      activeTierSales = roundMoney(activeTierSales + eligible);
      const nextPts = pointsForCumulativeSales(activeTierSales);
      const salePoints = Math.max(0, roundPts(nextPts - prevPts));

      runningVerifiedSales = roundMoney(runningVerifiedSales + eligible);
      if (!ownThresholdDate && runningVerifiedSales >= RECRUIT_MIN_SALES) {
        ownThresholdDate = ev.date;
      }
      totalEarnedPoints = roundPts(totalEarnedPoints + salePoints);
      availablePoints = roundPts(availablePoints + salePoints);

      const prevCredited = Number(sale.points_credited || 0);
      const prevEarned = roundPts(Number(sale.points_earned || 0));

      if (prevCredited === 0) {
        if (salePoints > 0) {
          await insertDoc('points_ledger', {
            plumber_id: pId,
            referred_sale_id: sale.id,
            referred_recruit_id: null,
            redemption_id: null,
            entry_type: 'EARN',
            points: salePoints,
            eligible_amount: eligible,
            description: `Earned ${salePoints} pts for verified paid invoice ${sale.invoice_number} (Eligible: Rs. ${eligible})`,
            created_by: actor?.id ?? null,
          });
        }
        await updateDoc('referred_sales', { id: sale.id }, { points_earned: salePoints, points_credited: 1 });
      } else if (Math.abs(prevEarned - salePoints) > 0.001) {
        const diff = roundPts(salePoints - prevEarned);
        if (diff !== 0) {
          await insertDoc('points_ledger', {
            plumber_id: pId,
            referred_sale_id: sale.id,
            referred_recruit_id: null,
            redemption_id: null,
            entry_type: diff > 0 ? 'EARN' : 'REVERSAL',
            points: diff,
            eligible_amount: eligible,
            description: `Adjusted ${diff > 0 ? '+' : ''}${diff} pts on ${sale.invoice_number} after slab/withdrawal recalculation`,
            created_by: actor?.id ?? null,
          });
        }
        await updateDoc('referred_sales', { id: sale.id }, { points_earned: salePoints, points_credited: 1 });
      }
    } else if (ev.kind === 'recruit_bonus') {
      recruitBonusEarnedPoints = roundPts(recruitBonusEarnedPoints + RECRUIT_BONUS_POINTS);
      totalEarnedPoints = roundPts(totalEarnedPoints + RECRUIT_BONUS_POINTS);
      availablePoints = roundPts(availablePoints + RECRUIT_BONUS_POINTS);
    } else {
      const cumulativeSalesPoints = pointsForCumulativeSales(activeTierSales);
      const wPts = Math.max(0, roundPts(Number(ev.redemption.required_points || 0)));
      redeemedPoints = roundPts(redeemedPoints + wPts);
      availablePoints = roundPts(Math.max(0, availablePoints - wPts));
      activeTierSales = salesForCumulativePoints(Math.min(cumulativeSalesPoints, availablePoints));
    }
  }

  const tierInfo = getMembershipTierInfo(activeTierSales, runningVerifiedSales);
  const ownsBonusQualified = Boolean(plumber.referred_by_plumber_id && runningVerifiedSales >= RECRUIT_MIN_SALES);

  await updateDoc('plumbers', { id: pId }, {
    membership_level: tierInfo.level,
    lifetime_referred_sales: runningVerifiedSales,
    tier_qualification_sales: activeTierSales,
    carry_forward_sales: 0,
    total_earned_points: totalEarnedPoints,
    redeemed_points: redeemedPoints,
    available_points: availablePoints,
    recruit_bonus_points_earned: recruitBonusEarnedPoints,
    referred_customers_count: distinctCustomers.size,
    referral_bonus_credited: ownsBonusQualified ? 1 : 0,
    referral_bonus_credited_at: ownsBonusQualified ? ownThresholdDate : null,
  });

  if (plumber.referred_by_plumber_id && !visited.has(Number(plumber.referred_by_plumber_id))) {
    await recalculatePlumberLoyalty(null, Number(plumber.referred_by_plumber_id), actor, visited);
  }

  return await col('plumbers').findOne({ id: pId }, { projection: { _id: 0 } });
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
