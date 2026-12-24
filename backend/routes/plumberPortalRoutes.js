import express from 'express';
import { col, insertDoc, logAudit, nowSqlDate, updateDoc } from '../db.js';
import { requireAuth, requireRole } from '../middleware.js';
import { roundMoney } from '../pricingHelper.js';
import { getMembershipTierInfo, MEMBERSHIP_TIERS, recalculatePlumberLoyalty, RECRUIT_BONUS_POINTS, RECRUIT_MIN_SALES, roundPts } from '../loyaltyEngine.js';

const router = express.Router();

async function getOwnPlumber(userId) {
  return col('plumbers').findOne({ user_id: Number(userId) }, { projection: { _id: 0 } });
}

router.get('/dashboard', requireAuth, requireRole('Plumber'), async (req, res) => {
  try {
    const own = await getOwnPlumber(req.user.id);
    if (!own) {
      return res.status(404).json({ error: 'Plumber profile is not linked to this account' });
    }

    const plumber = (await recalculatePlumberLoyalty(null, own.id, req.user)) || own;
    const activeTierSales = plumber.tier_qualification_sales ?? plumber.lifetime_referred_sales;
    const tierInfo = getMembershipTierInfo(activeTierSales, plumber.lifetime_referred_sales);

    const [milestonesRaw, redemptionsRaw, salesRaw, ledgerRaw, referrerRow, recruitRows] = await Promise.all([
      col('reward_milestones').find({ is_active: 1 }, { projection: { _id: 0 } }).sort({ required_points: 1 }).toArray(),
      col('reward_redemptions').find({ plumber_id: plumber.id }, { projection: { _id: 0 } }).sort({ requested_at: -1, id: -1 }).toArray(),
      col('referred_sales').find({ plumber_id: plumber.id }, { projection: { _id: 0 } }).sort({ invoice_date: -1, id: -1 }).toArray(),
      col('points_ledger').find({ plumber_id: plumber.id }, { projection: { _id: 0, id: 1, entry_type: 1, points: 1, eligible_amount: 1, referred_recruit_id: 1, description: 1, created_at: 1 } }).sort({ created_at: -1, id: -1 }).limit(50).toArray(),
      plumber.referred_by_plumber_id
        ? col('plumbers').findOne({ id: plumber.referred_by_plumber_id }, { projection: { _id: 0, id: 1, plumber_code: 1, referral_code: 1, full_name: 1, partner_type: 1 } })
        : null,
      col('plumbers').find({ referred_by_plumber_id: plumber.id }, { projection: { _id: 0 } }).sort({ registration_date: -1, id: -1 }).toArray(),
    ]);

    // Never expose a recruited partner's private sales amounts to the referrer's portal
    const recruits = recruitRows.map((rec) => ({
      id: rec.id,
      plumber_code: rec.plumber_code,
      referral_code: rec.referral_code,
      full_name: rec.full_name,
      partner_type: rec.partner_type || 'Plumber',
      registration_date: rec.registration_date,
      account_status: rec.account_status,
      bonus_points: Number(rec.referral_bonus_points || RECRUIT_BONUS_POINTS),
      bonus_credited: Boolean(rec.referral_bonus_credited),
      bonus_credited_at: rec.referral_bonus_credited_at || null,
    }));

    const ledger = ledgerRaw.map((l) => ({
      id: l.id,
      entry_type: l.entry_type,
      points: l.points,
      eligible_amount: l.referred_recruit_id ? 0 : l.eligible_amount,
      description: l.referred_recruit_id && String(l.description || '').includes('fell below')
        ? `Reversed ${Math.abs(Number(l.points || 0))} bonus pts after return/adjustment on referred partner`
        : l.description,
      created_at: l.created_at,
    }));

    const milestoneMap = new Map(milestonesRaw.map((m) => [m.id, m.title]));
    const redemptions = redemptionsRaw.map((r) => ({
      ...r,
      milestone_title: milestoneMap.get(r.milestone_id) || '',
    }));

    const approvedMilestoneIds = new Set(redemptions.filter((r) => r.status === 'Approved').map((r) => r.milestone_id));
    const pendingMilestoneIds = new Set(redemptions.filter((r) => r.status === 'Pending').map((r) => r.milestone_id));
    const pendingPointsSum = redemptions
      .filter((r) => r.status === 'Pending')
      .reduce((s, r) => s + Number(r.required_points || 0), 0);

    const availPts = Math.max(0, Number(plumber.available_points || 0));
    const usablePtsAfterPending = Math.max(0, availPts - pendingPointsSum);

    const milestones = milestonesRaw.map((m) => {
      let state = 'Locked';
      if (approvedMilestoneIds.has(m.id)) {
        state = 'Redeemed';
      } else if (pendingMilestoneIds.has(m.id)) {
        state = 'Pending';
      } else if (availPts >= m.required_points) {
        state = 'Unlocked';
      }
      const pointsNeeded = Math.max(0, m.required_points - availPts);
      const progressPct = Math.min(100, Math.max(0, Math.round((availPts / m.required_points) * 1000) / 10));
      return {
        ...m,
        state,
        points_needed: pointsNeeded,
        progress_pct: progressPct,
        can_request_now: state === 'Unlocked' && usablePtsAfterPending >= m.required_points && plumber.account_status === 'Active',
      };
    });

    const nextLocked = milestones.find((m) => m.required_points > availPts && m.state === 'Locked') || null;
    const highestUnlockedReady = [...milestones].reverse().find((m) => m.state === 'Unlocked') || null;

    const nextTargetPoints = nextLocked ? nextLocked.required_points : (milestones[milestones.length - 1]?.required_points || 25000);
    const nextProgressPct = nextLocked
      ? Math.min(100, Math.max(0, Math.round((availPts / nextLocked.required_points) * 1000) / 10))
      : 100;
    const nextPointsRemaining = nextLocked ? Math.max(0, nextLocked.required_points - availPts) : 0;

    const sales = salesRaw.map((s) => ({
      id: s.id,
      invoice_number: s.invoice_number,
      invoice_date: s.invoice_date,
      customer_name: s.customer_name,
      customer_mobile: s.customer_mobile,
      total_invoice_amount: s.total_invoice_amount,
      eligible_sales_amount: s.eligible_sales_amount,
      payment_status: s.payment_status,
      transaction_status: s.transaction_status,
      points_earned: s.points_earned,
      notes: s.notes,
    }));

    const nowMonth = new Date().toISOString().slice(0, 7);
    const currentMonthSales = roundMoney(
      sales
        .filter((s) => s.transaction_status === 'Verified' && s.payment_status === 'Paid' && String(s.invoice_date || '').startsWith(nowMonth))
        .reduce((sum, s) => sum + Number(s.eligible_sales_amount || 0), 0)
    );
    const currentMonthPoints = roundPts(
      sales
        .filter((s) => s.transaction_status === 'Verified' && s.payment_status === 'Paid' && String(s.invoice_date || '').startsWith(nowMonth))
        .reduce((sum, s) => sum + Number(s.points_earned || 0), 0)
    );

    return res.status(200).json({
      plumber: { ...plumber, partner_type: plumber.partner_type || 'Plumber' },
      referredBy: referrerRow ? { ...referrerRow, partner_type: referrerRow.partner_type || 'Plumber' } : null,
      recruits,
      tierInfo,
      allTiers: MEMBERSHIP_TIERS,
      stats: {
        available_points: availPts,
        shopping_credit_value: availPts,
        total_earned_points: plumber.total_earned_points,
        redeemed_points: plumber.redeemed_points,
        pending_redemption_points: pendingPointsSum,
        lifetime_referred_sales: plumber.lifetime_referred_sales,
        tier_qualification_sales: activeTierSales,
        carry_forward_sales: plumber.carry_forward_sales,
        referred_customers_count: plumber.referred_customers_count,
        current_month_sales: currentMonthSales,
        current_month_points: currentMonthPoints,
        recruit_bonus_points_earned: Number(plumber.recruit_bonus_points_earned || 0),
        recruits_count: recruits.length,
        recruits_unlocked_count: recruits.filter((r) => r.bonus_credited).length,
      },
      progress: {
        next_reward_points: nextLocked ? nextLocked.required_points : nextTargetPoints,
        next_reward_credit: nextLocked ? nextLocked.shopping_credit : (milestones[milestones.length - 1]?.shopping_credit || 25000),
        next_reward_title: nextLocked ? nextLocked.title : 'All Milestones Achieved',
        progress_pct: nextProgressPct,
        points_remaining: nextPointsRemaining,
        has_next_locked: Boolean(nextLocked),
        highlight_unlocked: highestUnlockedReady,
      },
      milestones,
      redemptions,
      sales,
      ledger,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load plumber dashboard' });
  } finally {
    // Plumber dashboard finalized
  }
});

router.post('/redeem', requireAuth, requireRole('Plumber'), async (req, res) => {
  try {
    const { milestone_id, plumber_notes } = req.body || {};
    if (!milestone_id) {
      return res.status(400).json({ error: 'Please select a reward milestone to redeem' });
    }

    const plumber = await getOwnPlumber(req.user.id);
    if (!plumber) return res.status(404).json({ error: 'Plumber profile not found' });
    if (plumber.account_status !== 'Active') {
      return res.status(403).json({ error: 'Your account is currently not active. Contact store admin.' });
    }

    const milestone = await col('reward_milestones').findOne({ id: Number(milestone_id), is_active: 1 }, { projection: { _id: 0 } });
    if (!milestone) return res.status(404).json({ error: 'Reward milestone not found' });

    const existingClaim = await col('reward_redemptions').findOne(
      { plumber_id: plumber.id, milestone_id: milestone.id, status: { $in: ['Pending', 'Approved'] } },
      { projection: { _id: 0, id: 1, status: 1 } }
    );
    if (existingClaim) {
      return res.status(409).json({
        error: existingClaim.status === 'Approved'
          ? 'This milestone reward has already been redeemed'
          : 'A redemption request for this milestone is already pending Admin approval',
      });
    }

    const pendingRows = await col('reward_redemptions')
      .find({ plumber_id: plumber.id, status: 'Pending' }, { projection: { _id: 0, required_points: 1 } })
      .toArray();
    const pendingPoints = pendingRows.reduce((s, r) => s + Number(r.required_points || 0), 0);
    const usable = Number(plumber.available_points || 0) - pendingPoints;
    if (usable < milestone.required_points) {
      return res.status(400).json({
        error: `Insufficient available points after pending requests (${usable} pts usable, ${milestone.required_points} pts required)`,
      });
    }

    const { id: newId } = await insertDoc('reward_redemptions', {
      plumber_id: plumber.id,
      milestone_id: milestone.id,
      required_points: milestone.required_points,
      reward_value: milestone.shopping_credit,
      status: 'Pending',
      plumber_notes: (plumber_notes || '').trim(),
      admin_notes: '',
      approved_by: null,
      voucher_number: '',
      requested_at: nowSqlDate(),
      processed_at: null,
    });

    await logAudit(
      req.user,
      'REQUEST_REDEMPTION',
      'reward_redemption',
      newId,
      `${plumber.plumber_code} requested Rs. ${milestone.shopping_credit} reward (${milestone.required_points} pts)`
    );

    return res.status(201).json({
      id: Number(newId),
      message: `Redemption request for Rs. ${milestone.shopping_credit} submitted for Admin approval`,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to submit redemption request' });
  } finally {
    // Plumber redemption finalized
  }
});

router.put('/photo', requireAuth, requireRole('Plumber'), async (req, res) => {
  try {
    const { profile_picture } = req.body || {};
    const plumber = await getOwnPlumber(req.user.id);
    if (!plumber) return res.status(404).json({ error: 'Plumber profile not found' });

    const pic = typeof profile_picture === 'string' ? profile_picture.trim() : '';
    if (pic.length > 1_500_000) {
      return res.status(400).json({ error: 'Image is too large after compression' });
    }

    await updateDoc('plumbers', { id: plumber.id }, { profile_picture: pic, updated_at: nowSqlDate() });
    await logAudit(req.user, 'UPDATE_PLUMBER_PHOTO', 'plumber', plumber.id, `${plumber.plumber_code} updated profile photo`);
    return res.status(200).json({ ok: true, profile_picture: pic });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update profile photo' });
  } finally {
    // Plumber photo update finalized
  }
});

export default router;
