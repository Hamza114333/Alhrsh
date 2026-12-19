import express from 'express';
import { getDb, logAudit } from '../db.js';
import { requireAuth, requireRole } from '../middleware.js';
import { roundMoney } from '../pricingHelper.js';
import { getMembershipTierInfo, MEMBERSHIP_TIERS, recalculatePlumberLoyalty } from '../loyaltyEngine.js';

const router = express.Router();

function getOwnPlumber(db, userId) {
  return db.prepare('SELECT * FROM plumbers WHERE user_id = ?').get(userId);
}

router.get('/dashboard', requireAuth, requireRole('Plumber'), (req, res) => {
  try {
    const db = getDb();
    const own = getOwnPlumber(db, req.user.id);
    if (!own) {
      return res.status(404).json({ error: 'Plumber profile is not linked to this account' });
    }

    // Ensure fresh values
    const plumber = recalculatePlumberLoyalty(db, own.id, req.user) || own;
    const tierInfo = getMembershipTierInfo(plumber.lifetime_referred_sales);

    const milestonesRaw = db.prepare('SELECT * FROM reward_milestones WHERE is_active = 1 ORDER BY required_points ASC').all();
    const redemptions = db
      .prepare(
        `SELECT rr.*, rm.title AS milestone_title
         FROM reward_redemptions rr
         JOIN reward_milestones rm ON rm.id = rr.milestone_id
         WHERE rr.plumber_id = ?
         ORDER BY rr.requested_at DESC, rr.id DESC`
      )
      .all(plumber.id);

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

    // Next reward progress target: first milestone not yet reached by available points (or highest milestone)
    const nextLocked = milestones.find((m) => m.required_points > availPts && m.state === 'Locked') || null;
    const highestUnlockedReady = [...milestones].reverse().find((m) => m.state === 'Unlocked') || null;

    const nextTargetPoints = nextLocked ? nextLocked.required_points : (milestones[milestones.length - 1]?.required_points || 25000);
    const nextProgressPct = nextLocked
      ? Math.min(100, Math.max(0, Math.round((availPts / nextLocked.required_points) * 1000) / 10))
      : 100;
    const nextPointsRemaining = nextLocked ? Math.max(0, nextLocked.required_points - availPts) : 0;

    const sales = db
      .prepare(
        `SELECT id, invoice_number, invoice_date, customer_name, customer_mobile,
           total_invoice_amount, eligible_sales_amount, payment_status, transaction_status, points_earned, notes
         FROM referred_sales
         WHERE plumber_id = ?
         ORDER BY invoice_date DESC, id DESC`
      )
      .all(plumber.id);

    const ledger = db
      .prepare(
        `SELECT id, entry_type, points, eligible_amount, description, created_at
         FROM points_ledger
         WHERE plumber_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 50`
      )
      .all(plumber.id);

    const nowMonth = new Date().toISOString().slice(0, 7);
    const currentMonthSales = roundMoney(
      sales
        .filter((s) => s.transaction_status === 'Verified' && s.payment_status === 'Paid' && String(s.invoice_date || '').startsWith(nowMonth))
        .reduce((sum, s) => sum + Number(s.eligible_sales_amount || 0), 0)
    );
    const currentMonthPoints = sales
      .filter((s) => s.transaction_status === 'Verified' && s.payment_status === 'Paid' && String(s.invoice_date || '').startsWith(nowMonth))
      .reduce((sum, s) => sum + Number(s.points_earned || 0), 0);

    return res.status(200).json({
      plumber,
      tierInfo,
      allTiers: MEMBERSHIP_TIERS,
      stats: {
        available_points: availPts,
        shopping_credit_value: availPts, // 1 Point = Rs. 1 Shopping Credit
        total_earned_points: plumber.total_earned_points,
        redeemed_points: plumber.redeemed_points,
        pending_redemption_points: pendingPointsSum,
        lifetime_referred_sales: plumber.lifetime_referred_sales,
        carry_forward_sales: plumber.carry_forward_sales,
        referred_customers_count: plumber.referred_customers_count,
        current_month_sales: currentMonthSales,
        current_month_points: currentMonthPoints,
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

router.post('/redeem', requireAuth, requireRole('Plumber'), (req, res) => {
  try {
    const { milestone_id, plumber_notes } = req.body || {};
    if (!milestone_id) {
      return res.status(400).json({ error: 'Please select a reward milestone to redeem' });
    }

    const db = getDb();
    const plumber = getOwnPlumber(db, req.user.id);
    if (!plumber) return res.status(404).json({ error: 'Plumber profile not found' });
    if (plumber.account_status !== 'Active') {
      return res.status(403).json({ error: 'Your account is currently not active. Contact store admin.' });
    }

    const milestone = db.prepare('SELECT * FROM reward_milestones WHERE id = ? AND is_active = 1').get(milestone_id);
    if (!milestone) return res.status(404).json({ error: 'Reward milestone not found' });

    const existingClaim = db
      .prepare("SELECT id, status FROM reward_redemptions WHERE plumber_id = ? AND milestone_id = ? AND status IN ('Pending', 'Approved')")
      .get(plumber.id, milestone.id);
    if (existingClaim) {
      return res.status(409).json({
        error: existingClaim.status === 'Approved'
          ? 'This milestone reward has already been redeemed'
          : 'A redemption request for this milestone is already pending Admin approval',
      });
    }

    const pendingPoints = Number(
      db.prepare("SELECT COALESCE(SUM(required_points), 0) AS s FROM reward_redemptions WHERE plumber_id = ? AND status = 'Pending'").get(plumber.id).s || 0
    );
    const usable = Number(plumber.available_points || 0) - pendingPoints;
    if (usable < milestone.required_points) {
      return res.status(400).json({
        error: `Insufficient available points after pending requests (${usable} pts usable, ${milestone.required_points} pts required)`,
      });
    }

    const info = db
      .prepare(
        `INSERT INTO reward_redemptions (plumber_id, milestone_id, required_points, reward_value, status, plumber_notes)
         VALUES (?, ?, ?, ?, 'Pending', ?)`
      )
      .run(plumber.id, milestone.id, milestone.required_points, milestone.shopping_credit, (plumber_notes || '').trim());

    logAudit(
      req.user,
      'REQUEST_REDEMPTION',
      'reward_redemption',
      info.lastInsertRowid,
      `${plumber.plumber_code} requested Rs. ${milestone.shopping_credit} reward (${milestone.required_points} pts)`
    );

    return res.status(201).json({
      id: Number(info.lastInsertRowid),
      message: `Redemption request for Rs. ${milestone.shopping_credit} submitted for Admin approval`,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to submit redemption request' });
  } finally {
    // Plumber redemption finalized
  }
});

router.put('/photo', requireAuth, requireRole('Plumber'), (req, res) => {
  try {
    const { profile_picture } = req.body || {};
    const db = getDb();
    const plumber = getOwnPlumber(db, req.user.id);
    if (!plumber) return res.status(404).json({ error: 'Plumber profile not found' });

    const pic = typeof profile_picture === 'string' ? profile_picture.trim() : '';
    if (pic.length > 1_500_000) {
      return res.status(400).json({ error: 'Image is too large after compression' });
    }

    db.prepare("UPDATE plumbers SET profile_picture = ?, updated_at = datetime('now') WHERE id = ?").run(pic, plumber.id);
    logAudit(req.user, 'UPDATE_PLUMBER_PHOTO', 'plumber', plumber.id, `${plumber.plumber_code} updated profile photo`);
    return res.status(200).json({ ok: true, profile_picture: pic });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update profile photo' });
  } finally {
    // Plumber photo update finalized
  }
});

export default router;
