import express from 'express';
import { getDb, logAudit } from '../db.js';
import { requireAuth, requirePermission } from '../middleware.js';
import { syncReferredSaleFromInvoice } from '../loyaltyEngine.js';

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const q = (req.query.q || '').trim().toLowerCase();
    let sql = `
      SELECT c.*,
        (SELECT COUNT(*) FROM invoices i WHERE i.customer_id = c.id) AS invoice_count,
        (SELECT COUNT(*) FROM quotations qn WHERE qn.customer_id = c.id) AS quotation_count,
        COALESCE((SELECT SUM(i.grand_total) FROM invoices i WHERE i.customer_id = c.id), 0) AS total_billed,
        COALESCE((SELECT SUM(i.paid_amount) FROM invoices i WHERE i.customer_id = c.id), 0) AS total_paid_on_invoices,
        COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.customer_id = c.id AND p.invoice_id IS NULL), 0) AS unallocated_payments
      FROM customers c
      WHERE c.is_active = 1
    `;
    const params = [];
    if (q) {
      sql += ' AND (LOWER(c.name) LIKE ? OR LOWER(COALESCE(c.company_name, "")) LIKE ? OR LOWER(COALESCE(c.phone, "")) LIKE ? OR LOWER(COALESCE(c.city, "")) LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY c.name';
    const rows = db.prepare(sql).all(...params);
    const customers = rows.map((c) => {
      const outstanding = Math.round((c.opening_balance + (c.total_billed - c.total_paid_on_invoices) - c.unallocated_payments) * 100) / 100;
      return { ...c, outstanding_balance: outstanding };
    });
    return res.status(200).json({ customers });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load customers' });
  } finally {
    // List customers finalized
  }
});

router.get('/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const discounts = db
      .prepare(
        `SELECT b.id AS brand_id, b.name AS brand_name, b.code AS brand_code, b.default_discount_pct,
           cbd.discount_pct AS customer_discount_pct
         FROM brands b
         LEFT JOIN customer_brand_discounts cbd ON cbd.brand_id = b.id AND cbd.customer_id = ?
         WHERE b.is_active = 1
         ORDER BY b.name`
      )
      .all(id);

    const invoices = db
      .prepare(
        `SELECT i.*, b.name AS brand_name, pl.name AS price_list_name
         FROM invoices i
         JOIN brands b ON b.id = i.brand_id
         JOIN price_lists pl ON pl.id = i.price_list_id
         WHERE i.customer_id = ?
         ORDER BY i.invoice_date DESC, i.id DESC`
      )
      .all(id);

    const quotations = db
      .prepare(
        `SELECT q.*, b.name AS brand_name, pl.name AS price_list_name
         FROM quotations q
         JOIN brands b ON b.id = q.brand_id
         JOIN price_lists pl ON pl.id = q.price_list_id
         WHERE q.customer_id = ?
         ORDER BY q.created_at DESC, q.id DESC`
      )
      .all(id);

    const payments = db
      .prepare(
        `SELECT p.*, i.invoice_number
         FROM payments p
         LEFT JOIN invoices i ON i.id = p.invoice_id
         WHERE p.customer_id = ?
         ORDER BY p.payment_date DESC, p.id DESC`
      )
      .all(id);

    const totalBilled = invoices.reduce((s, inv) => s + inv.grand_total, 0);
    const totalPaidInvoices = invoices.reduce((s, inv) => s + inv.paid_amount, 0);
    const unallocated = payments.filter((p) => !p.invoice_id).reduce((s, p) => s + p.amount, 0);
    const outstanding_balance = Math.round((customer.opening_balance + (totalBilled - totalPaidInvoices) - unallocated) * 100) / 100;

    return res.status(200).json({
      customer: { ...customer, outstanding_balance },
      discounts,
      invoices,
      quotations,
      payments,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load customer details' });
  } finally {
    // Get customer finalized
  }
});

router.post('/', requireAuth, requirePermission('manage_customers'), (req, res) => {
  try {
    const { name, company_name, phone, email, address, city, tax_id, opening_balance, notes } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Customer name is required' });

    const db = getDb();
    const info = db
      .prepare(
        `INSERT INTO customers (name, company_name, phone, email, address, city, tax_id, opening_balance, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        name.trim(),
        company_name || '',
        phone || '',
        email || '',
        address || '',
        city || '',
        tax_id || '',
        Number(opening_balance || 0),
        notes || ''
      );
    logAudit(req.user, 'CREATE_CUSTOMER', 'customer', info.lastInsertRowid, `Added customer ${name}`);
    return res.status(201).json({ id: info.lastInsertRowid });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create customer' });
  } finally {
    // Create customer finalized
  }
});

router.put('/:id', requireAuth, requirePermission('manage_customers'), (req, res) => {
  try {
    const { id } = req.params;
    const { name, company_name, phone, email, address, city, tax_id, opening_balance, notes, is_active } = req.body || {};
    const db = getDb();
    const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Customer not found' });

    db.prepare(
      `UPDATE customers
       SET name = ?, company_name = ?, phone = ?, email = ?, address = ?, city = ?, tax_id = ?, opening_balance = ?, notes = ?, is_active = ?
       WHERE id = ?`
    ).run(
      name ? name.trim() : existing.name,
      company_name !== undefined ? company_name : existing.company_name,
      phone !== undefined ? phone : existing.phone,
      email !== undefined ? email : existing.email,
      address !== undefined ? address : existing.address,
      city !== undefined ? city : existing.city,
      tax_id !== undefined ? tax_id : existing.tax_id,
      opening_balance !== undefined ? Number(opening_balance) : existing.opening_balance,
      notes !== undefined ? notes : existing.notes,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      id
    );
    logAudit(req.user, 'UPDATE_CUSTOMER', 'customer', id, `Updated customer ${name || existing.name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update customer' });
  } finally {
    // Update customer finalized
  }
});

router.put('/:id/discounts', requireAuth, requirePermission('manage_customers'), (req, res) => {
  const { id } = req.params;
  const { discounts } = req.body || {}; // [{ brand_id, discount_pct: number | null }]
  const db = getDb();
  let inTx = false;
  try {
    if (!Array.isArray(discounts)) return res.status(400).json({ error: 'discounts array required' });
    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    db.exec('BEGIN');
    inTx = true;
    const upsert = db.prepare(
      `INSERT INTO customer_brand_discounts (customer_id, brand_id, discount_pct, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(customer_id, brand_id) DO UPDATE SET discount_pct = excluded.discount_pct, updated_at = datetime('now')`
    );
    const del = db.prepare('DELETE FROM customer_brand_discounts WHERE customer_id = ? AND brand_id = ?');

    for (const d of discounts) {
      if (d.discount_pct === null || d.discount_pct === '' || d.discount_pct === undefined) {
        del.run(id, d.brand_id);
      } else {
        const val = Number(d.discount_pct);
        if (Number.isNaN(val) || val < 0 || val > 100) {
          throw new Error('Discount percentage must be between 0 and 100');
        }
        upsert.run(id, d.brand_id, val);
      }
    }
    logAudit(req.user, 'UPDATE_CUSTOMER_DISCOUNTS', 'customer', id, `Updated brand discounts for ${customer.company_name || customer.name}`, discounts);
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
    return res.status(400).json({ error: err?.message || 'Failed to update customer discounts' });
  } finally {
    // Update discounts finalized
  }
});

router.post('/:id/payments', requireAuth, requirePermission('create_invoices', 'manage_customers'), (req, res) => {
  const { id } = req.params;
  const { invoice_id, amount, payment_date, method, reference, notes } = req.body || {};
  const db = getDb();
  let inTx = false;
  try {
    const amt = Number(amount);
    if (!amt || amt <= 0) return res.status(400).json({ error: 'Positive payment amount is required' });

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    db.exec('BEGIN');
    inTx = true;
    const info = db
      .prepare(
        `INSERT INTO payments (customer_id, invoice_id, amount, payment_date, method, reference, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, invoice_id || null, amt, payment_date || new Date().toISOString().slice(0, 10), method || 'Cash', reference || '', notes || '', req.user.id);

    if (invoice_id) {
      const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND customer_id = ?').get(invoice_id, id);
      if (inv) {
        const newPaid = Math.round((inv.paid_amount + amt) * 100) / 100;
        const status = newPaid >= inv.grand_total - 0.01 ? 'Paid' : newPaid > 0 ? 'Partial' : 'Unpaid';
        db.prepare('UPDATE invoices SET paid_amount = ?, payment_status = ? WHERE id = ?').run(newPaid, status, invoice_id);
        syncReferredSaleFromInvoice(db, invoice_id, req.user);
      }
    }
    logAudit(req.user, 'RECORD_PAYMENT', 'payment', info.lastInsertRowid, `Recorded payment of ${amt} for ${customer.company_name || customer.name}`);
    db.exec('COMMIT');
    inTx = false;
    return res.status(201).json({ id: info.lastInsertRowid });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to record customer payment' });
  } finally {
    // Customer payment finalized
  }
});

export default router;
