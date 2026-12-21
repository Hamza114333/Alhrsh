import express from 'express';
import { col, deleteDocs, findAll, insertDoc, logAudit, updateDoc } from '../db.js';
import { requireAuth, requirePermission } from '../middleware.js';
import { syncReferredSaleFromInvoice } from '../loyaltyEngine.js';

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  try {
    const q = (req.query.q || '').trim().toLowerCase();
    const [rawCustomers, allInvoices, allQuotations, allPayments] = await Promise.all([
      findAll('customers', { is_active: { $ne: 0 } }, { name: 1 }),
      findAll('invoices', {}),
      findAll('quotations', {}),
      findAll('payments', {}),
    ]);

    const invStats = new Map();
    for (const i of allInvoices) {
      const rec = invStats.get(i.customer_id) || { count: 0, billed: 0, paid: 0 };
      rec.count += 1;
      rec.billed += Number(i.grand_total || 0);
      rec.paid += Number(i.paid_amount || 0);
      invStats.set(i.customer_id, rec);
    }
    const qtnCount = new Map();
    for (const qn of allQuotations) {
      qtnCount.set(qn.customer_id, (qtnCount.get(qn.customer_id) || 0) + 1);
    }
    const unallocByCust = new Map();
    for (const p of allPayments) {
      if (!p.invoice_id) {
        unallocByCust.set(p.customer_id, (unallocByCust.get(p.customer_id) || 0) + Number(p.amount || 0));
      }
    }

    const customers = rawCustomers
      .filter((c) => {
        if (!q) return true;
        return (
          (c.name || '').toLowerCase().includes(q) ||
          (c.company_name || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.city || '').toLowerCase().includes(q)
        );
      })
      .map((c) => {
        const st = invStats.get(c.id) || { count: 0, billed: 0, paid: 0 };
        const unalloc = unallocByCust.get(c.id) || 0;
        const outstanding = Math.round(((c.opening_balance || 0) + (st.billed - st.paid) - unalloc) * 100) / 100;
        return {
          ...c,
          invoice_count: st.count,
          quotation_count: qtnCount.get(c.id) || 0,
          total_billed: st.billed,
          total_paid_on_invoices: st.paid,
          unallocated_payments: unalloc,
          outstanding_balance: outstanding,
        };
      });
    return res.status(200).json({ customers });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load customers' });
  } finally {
    // List customers finalized
  }
});

router.get('/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const customer = await col('customers').findOne({ id }, { projection: { _id: 0 } });
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const [brands, custDiscounts, priceLists, rawInvoices, rawQuotations, rawPayments] = await Promise.all([
      findAll('brands', { is_active: { $ne: 0 } }, { name: 1 }),
      findAll('customer_brand_discounts', { customer_id: id }),
      findAll('price_lists', {}),
      findAll('invoices', { customer_id: id }, { invoice_date: -1, id: -1 }),
      findAll('quotations', { customer_id: id }, { created_at: -1, id: -1 }),
      findAll('payments', { customer_id: id }, { payment_date: -1, id: -1 }),
    ]);

    const cbdMap = new Map(custDiscounts.map((d) => [d.brand_id, d.discount_pct]));
    const brandMap = new Map(brands.map((b) => [b.id, b]));
    const plMap = new Map(priceLists.map((pl) => [pl.id, pl]));
    const invMap = new Map(rawInvoices.map((i) => [i.id, i]));

    const discounts = brands.map((b) => ({
      brand_id: b.id,
      brand_name: b.name,
      brand_code: b.code,
      default_discount_pct: b.default_discount_pct,
      customer_discount_pct: cbdMap.has(b.id) ? cbdMap.get(b.id) : null,
    }));

    const invoices = rawInvoices.map((i) => ({
      ...i,
      brand_name: brandMap.get(i.brand_id)?.name || '',
      price_list_name: plMap.get(i.price_list_id)?.name || '',
    }));

    const quotations = rawQuotations.map((q) => ({
      ...q,
      brand_name: brandMap.get(q.brand_id)?.name || '',
      price_list_name: plMap.get(q.price_list_id)?.name || '',
    }));

    const payments = rawPayments.map((p) => ({
      ...p,
      invoice_number: p.invoice_id ? invMap.get(p.invoice_id)?.invoice_number || null : null,
    }));

    const totalBilled = invoices.reduce((s, inv) => s + Number(inv.grand_total || 0), 0);
    const totalPaidInvoices = invoices.reduce((s, inv) => s + Number(inv.paid_amount || 0), 0);
    const unallocated = payments.filter((p) => !p.invoice_id).reduce((s, p) => s + Number(p.amount || 0), 0);
    const outstanding_balance = Math.round(((customer.opening_balance || 0) + (totalBilled - totalPaidInvoices) - unallocated) * 100) / 100;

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

router.post('/', requireAuth, requirePermission('manage_customers'), async (req, res) => {
  try {
    const { name, company_name, phone, email, address, city, tax_id, opening_balance, notes } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Customer name is required' });

    const created = await insertDoc('customers', {
      name: name.trim(),
      company_name: company_name || '',
      phone: phone || '',
      email: email || '',
      address: address || '',
      city: city || '',
      tax_id: tax_id || '',
      opening_balance: Number(opening_balance || 0),
      notes: notes || '',
      is_active: 1,
    });
    await logAudit(req.user, 'CREATE_CUSTOMER', 'customer', created.id, `Added customer ${name}`);
    return res.status(201).json({ id: created.id });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create customer' });
  } finally {
    // Create customer finalized
  }
});

router.put('/:id', requireAuth, requirePermission('manage_customers'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, company_name, phone, email, address, city, tax_id, opening_balance, notes, is_active } = req.body || {};
    const existing = await col('customers').findOne({ id });
    if (!existing) return res.status(404).json({ error: 'Customer not found' });

    await updateDoc('customers', { id }, {
      name: name ? name.trim() : existing.name,
      company_name: company_name !== undefined ? company_name : existing.company_name,
      phone: phone !== undefined ? phone : existing.phone,
      email: email !== undefined ? email : existing.email,
      address: address !== undefined ? address : existing.address,
      city: city !== undefined ? city : existing.city,
      tax_id: tax_id !== undefined ? tax_id : existing.tax_id,
      opening_balance: opening_balance !== undefined ? Number(opening_balance) : existing.opening_balance,
      notes: notes !== undefined ? notes : existing.notes,
      is_active: is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
    });
    await logAudit(req.user, 'UPDATE_CUSTOMER', 'customer', id, `Updated customer ${name || existing.name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update customer' });
  } finally {
    // Update customer finalized
  }
});

router.put('/:id/discounts', requireAuth, requirePermission('manage_customers'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { discounts } = req.body || {};
    if (!Array.isArray(discounts)) return res.status(400).json({ error: 'discounts array required' });
    const customer = await col('customers').findOne({ id });
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    for (const d of discounts) {
      const bId = Number(d.brand_id);
      if (d.discount_pct === null || d.discount_pct === '' || d.discount_pct === undefined) {
        await deleteDocs('customer_brand_discounts', { customer_id: id, brand_id: bId });
      } else {
        const val = Number(d.discount_pct);
        if (Number.isNaN(val) || val < 0 || val > 100) {
          return res.status(400).json({ error: 'Discount percentage must be between 0 and 100' });
        }
        const existing = await col('customer_brand_discounts').findOne({ customer_id: id, brand_id: bId });
        if (existing) {
          await updateDoc('customer_brand_discounts', { id: existing.id }, { discount_pct: val });
        } else {
          await insertDoc('customer_brand_discounts', { customer_id: id, brand_id: bId, discount_pct: val });
        }
      }
    }
    await logAudit(req.user, 'UPDATE_CUSTOMER_DISCOUNTS', 'customer', id, `Updated brand discounts for ${customer.company_name || customer.name}`, discounts);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(400).json({ error: err?.message || 'Failed to update customer discounts' });
  } finally {
    // Update discounts finalized
  }
});

router.post('/:id/payments', requireAuth, requirePermission('create_invoices', 'manage_customers'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { invoice_id, amount, payment_date, method, reference, notes } = req.body || {};
    const amt = Number(amount);
    if (!amt || amt <= 0) return res.status(400).json({ error: 'Positive payment amount is required' });

    const customer = await col('customers').findOne({ id });
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const invId = invoice_id ? Number(invoice_id) : null;
    const created = await insertDoc('payments', {
      customer_id: id,
      invoice_id: invId,
      amount: amt,
      payment_date: payment_date || new Date().toISOString().slice(0, 10),
      method: method || 'Cash',
      reference: reference || '',
      notes: notes || '',
      created_by: req.user.id,
    });

    if (invId) {
      const inv = await col('invoices').findOne({ id: invId, customer_id: id });
      if (inv) {
        const newPaid = Math.round((Number(inv.paid_amount || 0) + amt) * 100) / 100;
        const status = newPaid >= inv.grand_total - 0.01 ? 'Paid' : newPaid > 0 ? 'Partial' : 'Unpaid';
        await updateDoc('invoices', { id: invId }, { paid_amount: newPaid, payment_status: status });
        await syncReferredSaleFromInvoice(null, invId, req.user);
      }
    }
    await logAudit(req.user, 'RECORD_PAYMENT', 'payment', created.id, `Recorded payment of ${amt} for ${customer.company_name || customer.name}`);
    return res.status(201).json({ id: created.id });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to record customer payment' });
  } finally {
    // Customer payment finalized
  }
});

export default router;
