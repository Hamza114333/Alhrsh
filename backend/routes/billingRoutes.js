import express from 'express';
import multer from 'multer';
import { getDb, logAudit } from '../db.js';
import { hasPermission, requireAuth, requirePermission } from '../middleware.js';
import { calcDiscountedUnitPrice, resolveCurrentDiscount, roundMoney } from '../pricingHelper.js';
import { extractLinesFromSlipImage, matchLinesAgainstBrand, parseSlipText } from '../slipScanner.js';
import { recalculatePlumberLoyalty } from '../loyaltyEngine.js';

const router = express.Router();

const uploadSlip = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype || !file.mimetype.startsWith('image/')) {
      return cb(new Error('Please upload a valid image file (JPG, PNG, WEBP)'));
    }
    cb(null, true);
  },
});

// Dashboard KPIs & overview
router.get('/dashboard', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const totalBrands = db.prepare('SELECT COUNT(*) AS c FROM brands WHERE is_active = 1').get().c;
    const totalUniversalProducts = db.prepare('SELECT COUNT(*) AS c FROM universal_products WHERE is_active = 1').get().c;
    const totalBrandProducts = db.prepare('SELECT COUNT(*) AS c FROM brand_products WHERE is_active = 1').get().c;
    const totalCustomers = db.prepare('SELECT COUNT(*) AS c FROM customers WHERE is_active = 1').get().c;
    const totalQuotations = db.prepare('SELECT COUNT(*) AS c FROM quotations').get().c;
    const totalInvoices = db.prepare('SELECT COUNT(*) AS c FROM invoices').get().c;
    const salesTotal = db.prepare('SELECT COALESCE(SUM(grand_total), 0) AS s FROM invoices').get().s;
    const collectedTotal = db.prepare('SELECT COALESCE(SUM(paid_amount), 0) AS s FROM invoices').get().s;

    const recentTransactions = db
      .prepare(
        `SELECT i.id, i.invoice_number AS ref_no, 'Invoice' AS tx_type, i.invoice_date AS tx_date,
           i.grand_total AS amount, i.paid_amount, i.payment_status AS status,
           COALESCE(NULLIF(i.walkin_name, ''), c.company_name, c.name) AS customer_name, b.name AS brand_name
         FROM invoices i
         JOIN customers c ON c.id = i.customer_id
         JOIN brands b ON b.id = i.brand_id
         ORDER BY i.id DESC LIMIT 8`
      )
      .all();

    const latestPriceLists = db
      .prepare(
        `SELECT pl.id, pl.name, pl.effective_date, pl.import_date, pl.source_filename,
           pl.default_discount_pct_snapshot, b.name AS brand_name, b.code AS brand_code,
           (SELECT COUNT(*) FROM price_list_items pli WHERE pli.price_list_id = pl.id) AS item_count
         FROM price_lists pl
         JOIN brands b ON b.id = pl.brand_id
         ORDER BY pl.import_date DESC, pl.id DESC LIMIT 6`
      )
      .all();

    const recentQuotations = db
      .prepare(
        `SELECT q.id, q.quotation_number, q.status, q.grand_total, q.created_at,
           COALESCE(c.company_name, c.name) AS customer_name, b.name AS brand_name
         FROM quotations q
         JOIN customers c ON c.id = q.customer_id
         JOIN brands b ON b.id = q.brand_id
         ORDER BY q.id DESC LIMIT 5`
      )
      .all();

    return res.status(200).json({
      kpis: {
        totalBrands,
        totalUniversalProducts,
        totalBrandProducts,
        totalCustomers,
        totalQuotations,
        totalInvoices,
        salesTotal: roundMoney(salesTotal),
        collectedTotal: roundMoney(collectedTotal),
      },
      recentTransactions,
      latestPriceLists,
      recentQuotations,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load billing dashboard' });
  } finally {
    // Billing dashboard finalized
  }
});

// Effective discount lookup
router.get('/effective-discount', requireAuth, (req, res) => {
  try {
    const { customer_id, brand_id } = req.query;
    if (!brand_id) return res.status(400).json({ error: 'brand_id is required' });
    const db = getDb();
    const resolved = resolveCurrentDiscount(db, customer_id ? Number(customer_id) : null, Number(brand_id));
    return res.status(200).json(resolved);
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to resolve effective discount' });
  } finally {
    // Effective discount lookup finalized
  }
});

function buildLineItems(db, items, defaultDiscountPct, allowManualOverride) {
  let subtotalList = 0;
  let grandTotal = 0;
  const computed = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const qty = Number(it.quantity || 0);
    if (qty <= 0) continue;

    const listPrice = roundMoney(it.list_price ?? 0);
    const discPct = it.discount_pct !== undefined && it.discount_pct !== null ? Number(it.discount_pct) : defaultDiscountPct;
    if (Number.isNaN(discPct) || discPct < 0 || discPct > 100) {
      throw new Error('Item discount percentage must be between 0 and 100');
    }

    let discountedUnitPrice = calcDiscountedUnitPrice(listPrice, discPct);
    let isManual = 0;
    if (it.is_manual_price && it.manual_unit_price !== undefined && it.manual_unit_price !== null) {
      if (!allowManualOverride) {
        throw new Error('Manual price adjustment is not authorized for your role');
      }
      discountedUnitPrice = roundMoney(it.manual_unit_price);
      isManual = 1;
    }

    const lineTotal = roundMoney(discountedUnitPrice * qty);
    if (it.resolution_type !== 'excluded') {
      subtotalList = roundMoney(subtotalList + listPrice * qty);
      grandTotal = roundMoney(grandTotal + lineTotal);
    }

    computed.push({
      sort_order: i + 1,
      brand_product_id: it.is_shop_item ? null : (it.brand_product_id || null),
      universal_product_id: it.is_shop_item ? null : (it.universal_product_id || null),
      is_shop_item: it.is_shop_item ? 1 : 0,
      shop_item_id: it.is_shop_item ? (it.shop_item_id || null) : null,
      product_name: it.product_name,
      brand_name: it.is_shop_item ? 'Shop Item' : (it.brand_name || null),
      unit: it.unit || 'Pcs',
      quantity: qty,
      list_price: listPrice,
      discount_pct: discPct,
      discounted_unit_price: discountedUnitPrice,
      line_total: lineTotal,
      is_manual_price: isManual,
      resolution_type: it.resolution_type || 'standard',
      notes: it.notes || '',
    });
  }

  const totalDiscount = roundMoney(Math.max(0, subtotalList - grandTotal));
  return { computed, subtotalList, totalDiscount, grandTotal };
}

function resolveWalkinOrSaveCustomer(db, customerId, walkinName, walkinPhone, saveAsCustomer, user) {
  const cleanName = (walkinName || '').trim();
  const cleanPhone = (walkinPhone || '').trim();
  if (saveAsCustomer && cleanName) {
    const info = db
      .prepare('INSERT INTO customers (name, company_name, phone, opening_balance) VALUES (?, ?, ?, 0)')
      .run(cleanName, '', cleanPhone);
    logAudit(user, 'CREATE_CUSTOMER', 'customer', info.lastInsertRowid, `Quick-saved customer ${cleanName} during billing`);
    return { finalCustomerId: info.lastInsertRowid, finalWalkinName: '', finalWalkinPhone: '' };
  }
  return { finalCustomerId: customerId, finalWalkinName: cleanName, finalWalkinPhone: cleanPhone };
}

// ==================== QUOTATIONS ====================
router.get('/quotations', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const q = (req.query.q || '').trim().toLowerCase();
    const status = req.query.status;
    let sql = `
      SELECT q.*, COALESCE(NULLIF(q.walkin_name, ''), c.company_name, c.name) AS customer_name, c.name AS contact_name,
        b.name AS brand_name, b.code AS brand_code, pl.name AS price_list_name, pl.effective_date,
        u.full_name AS created_by_name,
        (SELECT COUNT(*) FROM quotation_items qi WHERE qi.quotation_id = q.id) AS item_count
      FROM quotations q
      JOIN customers c ON c.id = q.customer_id
      JOIN brands b ON b.id = q.brand_id
      JOIN price_lists pl ON pl.id = q.price_list_id
      LEFT JOIN users u ON u.id = q.created_by
      WHERE 1=1
    `;
    const params = [];
    if (status) {
      sql += ' AND q.status = ?';
      params.push(status);
    }
    if (q) {
      sql += ' AND (LOWER(q.quotation_number) LIKE ? OR LOWER(COALESCE(q.walkin_name, "")) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(COALESCE(c.company_name, "")) LIKE ? OR LOWER(b.name) LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY q.id DESC';
    return res.status(200).json({ quotations: db.prepare(sql).all(...params) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load quotations' });
  } finally {
    // List quotations finalized
  }
});

router.get('/quotations/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const quotation = db
      .prepare(
        `SELECT q.*,
           COALESCE(NULLIF(q.walkin_name, ''), c.name) AS customer_name,
           CASE WHEN NULLIF(q.walkin_name, '') IS NOT NULL THEN '' ELSE c.company_name END AS customer_company,
           COALESCE(NULLIF(q.walkin_phone, ''), c.phone) AS customer_phone,
           CASE WHEN NULLIF(q.walkin_name, '') IS NOT NULL THEN '' ELSE c.address END AS customer_address,
           CASE WHEN NULLIF(q.walkin_name, '') IS NOT NULL THEN '' ELSE c.city END AS customer_city,
           c.email AS customer_email,
           b.name AS brand_name, b.code AS brand_code, pl.name AS price_list_name, pl.effective_date
         FROM quotations q
         JOIN customers c ON c.id = q.customer_id
         JOIN brands b ON b.id = q.brand_id
         JOIN price_lists pl ON pl.id = q.price_list_id
         WHERE q.id = ?`
      )
      .get(id);
    if (!quotation) return res.status(404).json({ error: 'Quotation not found' });

    const items = db
      .prepare(
        `SELECT qi.*, bp.brand_sku, up.upc, up.name AS universal_name, up.size AS upc_size, up.angle_or_spec AS upc_spec
         FROM quotation_items qi
         LEFT JOIN brand_products bp ON bp.id = qi.brand_product_id
         LEFT JOIN universal_products up ON up.id = qi.universal_product_id
         WHERE qi.quotation_id = ?
         ORDER BY qi.sort_order, qi.id`
      )
      .all(id);

    return res.status(200).json({ quotation, items });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load quotation' });
  } finally {
    // Get quotation finalized
  }
});

router.post('/quotations', requireAuth, requirePermission('manage_quotations'), (req, res) => {
  const db = getDb();
  let inTx = false;
  try {
    const {
      customer_id,
      brand_id,
      price_list_id,
      status,
      notes,
      valid_until,
      items,
      applied_discount_pct,
      source_quotation_id,
      walkin_name,
      walkin_phone,
      save_as_customer,
    } = req.body || {};
    if (!customer_id || !brand_id || !price_list_id || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Customer, brand, price list, and at least one item are required' });
    }

    const settings = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
    const allowOverride = hasPermission(req.user, 'override_prices') || settings.allow_operator_price_override === 1;

    const resolved = resolveCurrentDiscount(db, Number(customer_id), Number(brand_id));
    const rawDisc = applied_discount_pct !== undefined && applied_discount_pct !== null && applied_discount_pct !== '' ? Number(applied_discount_pct) : null;
    const discPct = rawDisc !== null && !Number.isNaN(rawDisc) && rawDisc >= 0 && rawDisc <= 100 ? rawDisc : resolved.discount_pct;

    let built;
    try {
      built = buildLineItems(db, items, discPct, allowOverride);
    } catch (err) {
      return res.status(403).json({ error: err.message });
    }

    if (built.computed.length === 0) {
      return res.status(400).json({ error: 'Quotation must have at least one item with quantity > 0' });
    }

    db.exec('BEGIN');
    inTx = true;
    const custResolved = resolveWalkinOrSaveCustomer(db, customer_id, walkin_name, walkin_phone, save_as_customer, req.user);
    const qNum = `${settings.quotation_prefix || 'QTN'}-${settings.next_quotation_number}`;
    db.prepare('UPDATE company_settings SET next_quotation_number = next_quotation_number + 1 WHERE id = 1').run();

    const info = db
      .prepare(
        `INSERT INTO quotations (
          quotation_number, customer_id, brand_id, price_list_id, status, applied_discount_pct,
          subtotal_list_amount, total_discount_amount, grand_total, notes, valid_until, source_quotation_id, walkin_name, walkin_phone, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        qNum,
        custResolved.finalCustomerId,
        brand_id,
        price_list_id,
        status || 'Draft',
        discPct,
        built.subtotalList,
        built.totalDiscount,
        built.grandTotal,
        notes || '',
        valid_until || '',
        source_quotation_id || null,
        custResolved.finalWalkinName,
        custResolved.finalWalkinPhone,
        req.user.id
      );

    const qId = info.lastInsertRowid;
    const insItem = db.prepare(
      `INSERT INTO quotation_items (
        quotation_id, sort_order, brand_product_id, universal_product_id, is_shop_item, shop_item_id, product_name, brand_name, unit,
        quantity, list_price, discount_pct, discounted_unit_price, line_total, is_manual_price, resolution_type, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const c of built.computed) {
      insItem.run(
        qId,
        c.sort_order,
        c.brand_product_id,
        c.universal_product_id,
        c.is_shop_item,
        c.shop_item_id,
        c.product_name,
        c.brand_name,
        c.unit,
        c.quantity,
        c.list_price,
        c.discount_pct,
        c.discounted_unit_price,
        c.line_total,
        c.is_manual_price,
        c.resolution_type,
        c.notes
      );
    }

    logAudit(req.user, 'CREATE_QUOTATION', 'quotation', qId, `Created quotation ${qNum} (Total: ${built.grandTotal})`);
    db.exec('COMMIT');
    inTx = false;
    return res.status(201).json({ id: qId, quotation_number: qNum, grand_total: built.grandTotal });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to create quotation' });
  } finally {
    // Create quotation finalized
  }
});

router.put('/quotations/:id', requireAuth, requirePermission('manage_quotations'), (req, res) => {
  const { id } = req.params;
  const { customer_id, brand_id, price_list_id, status, notes, valid_until, items, applied_discount_pct, walkin_name, walkin_phone } =
    req.body || {};
  const db = getDb();
  let inTx = false;
  try {
    const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Quotation not found' });

    const settings = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
    const allowOverride = hasPermission(req.user, 'override_prices') || settings.allow_operator_price_override === 1;

    const targetCustomer = customer_id ?? existing.customer_id;
    const targetBrand = brand_id ?? existing.brand_id;
    const targetPL = price_list_id ?? existing.price_list_id;

    const resolved = resolveCurrentDiscount(db, Number(targetCustomer), Number(targetBrand));
    const rawDisc = applied_discount_pct !== undefined && applied_discount_pct !== null && applied_discount_pct !== '' ? Number(applied_discount_pct) : null;
    const discPct =
      rawDisc !== null && !Number.isNaN(rawDisc) && rawDisc >= 0 && rawDisc <= 100
        ? rawDisc
        : existing.applied_discount_pct ?? resolved.discount_pct;

    db.exec('BEGIN');
    inTx = true;
    if (Array.isArray(items) && items.length > 0) {
      const built = buildLineItems(db, items, discPct, allowOverride);
      db.prepare('DELETE FROM quotation_items WHERE quotation_id = ?').run(id);
      const insItem = db.prepare(
        `INSERT INTO quotation_items (
          quotation_id, sort_order, brand_product_id, universal_product_id, is_shop_item, shop_item_id, product_name, brand_name, unit,
          quantity, list_price, discount_pct, discounted_unit_price, line_total, is_manual_price, resolution_type, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const c of built.computed) {
        insItem.run(
          id,
          c.sort_order,
          c.brand_product_id,
          c.universal_product_id,
          c.is_shop_item,
          c.shop_item_id,
          c.product_name,
          c.brand_name,
          c.unit,
          c.quantity,
          c.list_price,
          c.discount_pct,
          c.discounted_unit_price,
          c.line_total,
          c.is_manual_price,
          c.resolution_type,
          c.notes
        );
      }

      db.prepare(
        `UPDATE quotations SET customer_id = ?, brand_id = ?, price_list_id = ?, status = ?, applied_discount_pct = ?,
          subtotal_list_amount = ?, total_discount_amount = ?, grand_total = ?, notes = ?, valid_until = ?,
          walkin_name = ?, walkin_phone = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        targetCustomer,
        targetBrand,
        targetPL,
        status || existing.status,
        discPct,
        built.subtotalList,
        built.totalDiscount,
        built.grandTotal,
        notes !== undefined ? notes : existing.notes,
        valid_until !== undefined ? valid_until : existing.valid_until,
        walkin_name !== undefined ? walkin_name : existing.walkin_name,
        walkin_phone !== undefined ? walkin_phone : existing.walkin_phone,
        id
      );
    } else {
      db.prepare(`UPDATE quotations SET status = ?, notes = ?, valid_until = ?, updated_at = datetime('now') WHERE id = ?`).run(
        status || existing.status,
        notes !== undefined ? notes : existing.notes,
        valid_until !== undefined ? valid_until : existing.valid_until,
        id
      );
    }
    logAudit(req.user, 'UPDATE_QUOTATION', 'quotation', id, `Updated quotation ${existing.quotation_number}`);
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
    return res.status(400).json({ error: err?.message || 'Failed to update quotation' });
  } finally {
    // Update quotation finalized
  }
});

// Convert quotation into an invoice
router.post('/quotations/:id/convert-to-invoice', requireAuth, requirePermission('create_invoices'), (req, res) => {
  const { id } = req.params;
  const { paid_amount, payment_method, invoice_date, due_date, notes } = req.body || {};
  const db = getDb();
  let inTx = false;
  try {
    const quotation = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
    if (!quotation) return res.status(404).json({ error: 'Quotation not found' });

    const qItems = db
      .prepare("SELECT * FROM quotation_items WHERE quotation_id = ? AND resolution_type != 'excluded' ORDER BY sort_order, id")
      .all(id);
    if (qItems.length === 0) return res.status(400).json({ error: 'Quotation has no billable items' });

    const settings = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
    const paid = roundMoney(paid_amount || 0);
    const payStatus = paid >= quotation.grand_total - 0.01 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';

    db.exec('BEGIN');
    inTx = true;
    const invNum = `${settings.invoice_prefix || 'INV'}-${settings.next_invoice_number}`;
    db.prepare('UPDATE company_settings SET next_invoice_number = next_invoice_number + 1 WHERE id = 1').run();

    const invInfo = db
      .prepare(
        `INSERT INTO invoices (
          invoice_number, quotation_id, customer_id, brand_id, price_list_id, applied_discount_pct,
          subtotal_list_amount, total_discount_amount, grand_total, paid_amount, payment_status,
          notes, invoice_date, due_date, walkin_name, walkin_phone, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        invNum,
        id,
        quotation.customer_id,
        quotation.brand_id,
        quotation.price_list_id,
        quotation.applied_discount_pct,
        quotation.subtotal_list_amount,
        quotation.total_discount_amount,
        quotation.grand_total,
        paid,
        payStatus,
        notes !== undefined ? notes : quotation.notes,
        invoice_date || new Date().toISOString().slice(0, 10),
        due_date || '',
        quotation.walkin_name || '',
        quotation.walkin_phone || '',
        req.user.id
      );

    const invId = invInfo.lastInsertRowid;
    const insII = db.prepare(
      `INSERT INTO invoice_items (
        invoice_id, sort_order, brand_product_id, universal_product_id, is_shop_item, shop_item_id, product_name, unit,
        quantity, list_price, discount_pct, discounted_unit_price, line_total, is_manual_price
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    qItems.forEach((qi, idx) => {
      insII.run(
        invId,
        idx + 1,
        qi.brand_product_id,
        qi.universal_product_id,
        qi.is_shop_item || 0,
        qi.shop_item_id || null,
        qi.product_name,
        qi.unit,
        qi.quantity,
        qi.list_price,
        qi.discount_pct,
        qi.discounted_unit_price,
        qi.line_total,
        qi.is_manual_price
      );
    });

    if (paid > 0) {
      db.prepare(
        `INSERT INTO payments (customer_id, invoice_id, amount, payment_date, method, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        quotation.customer_id,
        invId,
        paid,
        invoice_date || new Date().toISOString().slice(0, 10),
        payment_method || 'Cash',
        `Initial payment on ${invNum} (from ${quotation.quotation_number})`,
        req.user.id
      );
    }

    db.prepare("UPDATE quotations SET status = 'Converted', updated_at = datetime('now') WHERE id = ?").run(id);
    logAudit(req.user, 'CONVERT_QUOTATION_TO_INVOICE', 'invoice', invId, `Converted ${quotation.quotation_number} to Invoice ${invNum}`);
    db.exec('COMMIT');
    inTx = false;
    return res.status(201).json({ id: invId, invoice_number: invNum });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to convert quotation to invoice' });
  } finally {
    // Convert quotation finalized
  }
});

// ==================== INVOICES ====================
router.get('/invoices', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const q = (req.query.q || '').trim().toLowerCase();
    const paymentStatus = req.query.payment_status;
    let sql = `
      SELECT i.*, COALESCE(NULLIF(i.walkin_name, ''), c.company_name, c.name) AS customer_name, c.name AS contact_name,
        b.name AS brand_name, pl.name AS price_list_name, u.full_name AS created_by_name,
        p.plumber_code, p.full_name AS plumber_name,
        (SELECT COUNT(*) FROM invoice_items ii WHERE ii.invoice_id = i.id) AS item_count
      FROM invoices i
      JOIN customers c ON c.id = i.customer_id
      JOIN brands b ON b.id = i.brand_id
      JOIN price_lists pl ON pl.id = i.price_list_id
      LEFT JOIN users u ON u.id = i.created_by
      LEFT JOIN plumbers p ON p.id = i.plumber_id
      WHERE 1=1
    `;
    const params = [];
    if (paymentStatus) {
      sql += ' AND i.payment_status = ?';
      params.push(paymentStatus);
    }
    if (q) {
      sql += ' AND (LOWER(i.invoice_number) LIKE ? OR LOWER(COALESCE(i.walkin_name, "")) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(COALESCE(c.company_name, "")) LIKE ? OR LOWER(b.name) LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY i.id DESC';
    return res.status(200).json({ invoices: db.prepare(sql).all(...params) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load invoices' });
  } finally {
    // List invoices finalized
  }
});

router.get('/invoices/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const invoice = db
      .prepare(
        `SELECT i.*, c.name AS customer_name, c.company_name AS customer_company, c.phone AS customer_phone,
           c.address AS customer_address, c.city AS customer_city, c.email AS customer_email,
           b.name AS brand_name, pl.name AS price_list_name
         FROM invoices i
         JOIN customers c ON c.id = i.customer_id
         JOIN brands b ON b.id = i.brand_id
         JOIN price_lists pl ON pl.id = i.price_list_id
         WHERE i.id = ?`
      )
      .get(id);
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

    const items = db
      .prepare(
        `SELECT ii.*, bp.brand_sku, up.upc
         FROM invoice_items ii
         LEFT JOIN brand_products bp ON bp.id = ii.brand_product_id
         LEFT JOIN universal_products up ON up.id = ii.universal_product_id
         WHERE ii.invoice_id = ?
         ORDER BY ii.sort_order, ii.id`
      )
      .all(id);

    return res.status(200).json({ invoice, items });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load invoice' });
  } finally {
    // Get invoice finalized
  }
});

// Strict customer-facing print payload: NEVER returns discount_pct, discount_amount, or list_price!
router.get('/invoices/:id/print-data', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const inv = db
      .prepare(
        `SELECT i.id, i.invoice_number, i.invoice_date, i.due_date, i.grand_total, i.paid_amount, i.payment_status, i.notes,
           COALESCE(NULLIF(i.walkin_name, ''), c.name) AS customer_name,
           CASE WHEN NULLIF(i.walkin_name, '') IS NOT NULL THEN '' ELSE c.company_name END AS customer_company,
           COALESCE(NULLIF(i.walkin_phone, ''), c.phone) AS customer_phone,
           CASE WHEN NULLIF(i.walkin_name, '') IS NOT NULL THEN '' ELSE c.address END AS customer_address,
           CASE WHEN NULLIF(i.walkin_name, '') IS NOT NULL THEN '' ELSE c.city END AS customer_city,
           b.name AS brand_name
         FROM invoices i
         JOIN customers c ON c.id = i.customer_id
         JOIN brands b ON b.id = i.brand_id
         WHERE i.id = ?`
      )
      .get(id);
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    const items = db
      .prepare(
        `SELECT sort_order, product_name, unit, quantity, discounted_unit_price AS unit_price, line_total
         FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order, id`
      )
      .all(id);

    const settings = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
    return res.status(200).json({ invoice: inv, items, company: settings });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load print data' });
  } finally {
    // Invoice print data finalized
  }
});

router.post('/invoices', requireAuth, requirePermission('create_invoices'), (req, res) => {
  const db = getDb();
  let inTx = false;
  try {
    const {
      customer_id,
      brand_id,
      price_list_id,
      items,
      paid_amount,
      payment_method,
      invoice_date,
      due_date,
      notes,
      applied_discount_pct,
      walkin_name,
      walkin_phone,
      save_as_customer,
      plumber_id,
      referral_code,
      is_genuine_referral,
      eligible_sales_amount,
      verify_referral_now,
    } = req.body || {};
    if (!customer_id || !brand_id || !price_list_id || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Customer, brand, price list, and at least one item are required' });
    }

    let attributedPlumber = null;
    if (plumber_id || (referral_code && String(referral_code).trim())) {
      if (plumber_id) {
        attributedPlumber = db.prepare('SELECT * FROM plumbers WHERE id = ?').get(Number(plumber_id));
      } else {
        const cleanRef = String(referral_code).trim().toUpperCase();
        attributedPlumber = db
          .prepare('SELECT * FROM plumbers WHERE UPPER(plumber_code) = ? OR UPPER(referral_code) = ?')
          .get(cleanRef, cleanRef);
      }
      if (!attributedPlumber) {
        return res.status(404).json({ error: 'Entered Plumber ID / Referral Code was not found' });
      }
      if (attributedPlumber.account_status !== 'Active') {
        return res.status(400).json({ error: `Plumber ${attributedPlumber.plumber_code} is ${attributedPlumber.account_status} and cannot be assigned` });
      }
      if (!is_genuine_referral) {
        return res.status(400).json({ error: 'Please confirm that this customer is a genuine plumber referral before completing the invoice' });
      }
    }

    const settings = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
    const allowOverride = hasPermission(req.user, 'override_prices') || settings.allow_operator_price_override === 1;

    const resolved = resolveCurrentDiscount(db, Number(customer_id), Number(brand_id));
    const rawDisc = applied_discount_pct !== undefined && applied_discount_pct !== null && applied_discount_pct !== '' ? Number(applied_discount_pct) : null;
    const discPct = rawDisc !== null && !Number.isNaN(rawDisc) && rawDisc >= 0 && rawDisc <= 100 ? rawDisc : resolved.discount_pct;

    let built;
    try {
      built = buildLineItems(db, items, discPct, allowOverride);
    } catch (err) {
      return res.status(403).json({ error: err.message });
    }

    if (built.computed.length === 0) {
      return res.status(400).json({ error: 'Invoice must have at least one item with quantity > 0' });
    }

    const eligibleAmt = attributedPlumber
      ? roundMoney(
          eligible_sales_amount !== undefined && eligible_sales_amount !== null && eligible_sales_amount !== ''
            ? Math.min(built.grandTotal, Math.max(0, Number(eligible_sales_amount)))
            : built.grandTotal
        )
      : null;
    const canVerifyReferralNow = Boolean(verify_referral_now && hasPermission(req.user, 'manage_loyalty'));

    const paid = roundMoney(paid_amount || 0);
    const payStatus = paid >= built.grandTotal - 0.01 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';

    db.exec('BEGIN');
    inTx = true;
    const custResolved = resolveWalkinOrSaveCustomer(db, customer_id, walkin_name, walkin_phone, save_as_customer, req.user);
    const invNum = `${settings.invoice_prefix || 'INV'}-${settings.next_invoice_number}`;
    db.prepare('UPDATE company_settings SET next_invoice_number = next_invoice_number + 1 WHERE id = 1').run();

    const invInfo = db
      .prepare(
        `INSERT INTO invoices (
          invoice_number, customer_id, brand_id, price_list_id, applied_discount_pct,
          subtotal_list_amount, total_discount_amount, grand_total, paid_amount, payment_status,
          notes, invoice_date, due_date, walkin_name, walkin_phone,
          plumber_id, referral_code, eligible_sales_amount, referral_verified, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        invNum,
        custResolved.finalCustomerId,
        brand_id,
        price_list_id,
        discPct,
        built.subtotalList,
        built.totalDiscount,
        built.grandTotal,
        paid,
        payStatus,
        notes || '',
        invoice_date || new Date().toISOString().slice(0, 10),
        due_date || '',
        custResolved.finalWalkinName,
        custResolved.finalWalkinPhone,
        attributedPlumber ? attributedPlumber.id : null,
        attributedPlumber ? attributedPlumber.referral_code : null,
        eligibleAmt,
        canVerifyReferralNow ? 1 : 0,
        req.user.id
      );

    const invId = invInfo.lastInsertRowid;
    const insII = db.prepare(
      `INSERT INTO invoice_items (
        invoice_id, sort_order, brand_product_id, universal_product_id, is_shop_item, shop_item_id, product_name, unit,
        quantity, list_price, discount_pct, discounted_unit_price, line_total, is_manual_price
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const c of built.computed) {
      insII.run(
        invId,
        c.sort_order,
        c.brand_product_id,
        c.universal_product_id,
        c.is_shop_item,
        c.shop_item_id,
        c.product_name,
        c.unit,
        c.quantity,
        c.list_price,
        c.discount_pct,
        c.discounted_unit_price,
        c.line_total,
        c.is_manual_price
      );
    }

    if (paid > 0) {
      db.prepare(
        `INSERT INTO payments (customer_id, invoice_id, amount, payment_date, method, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        custResolved.finalCustomerId,
        invId,
        paid,
        invoice_date || new Date().toISOString().slice(0, 10),
        payment_method || 'Cash',
        `Payment on ${invNum}`,
        req.user.id
      );
    }

    if (attributedPlumber) {
      const custRow = db.prepare('SELECT name, company_name, phone FROM customers WHERE id = ?').get(custResolved.finalCustomerId);
      const refCustName = custResolved.finalWalkinName || custRow?.company_name || custRow?.name || 'Customer';
      const refCustPhone = custResolved.finalWalkinPhone || custRow?.phone || '';
      db.prepare(
        `INSERT INTO referred_sales (
          invoice_id, invoice_number, invoice_date, customer_id, customer_name, customer_mobile,
          is_genuine_referral, plumber_id, plumber_code_snapshot, referral_code_snapshot,
          total_invoice_amount, eligible_sales_amount, payment_status, transaction_status,
          notes, verified_by, verified_at, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        invId,
        invNum,
        invoice_date || new Date().toISOString().slice(0, 10),
        custResolved.finalCustomerId,
        refCustName,
        refCustPhone,
        attributedPlumber.id,
        attributedPlumber.plumber_code,
        attributedPlumber.referral_code,
        built.grandTotal,
        eligibleAmt ?? built.grandTotal,
        payStatus,
        canVerifyReferralNow ? 'Verified' : 'Pending',
        notes || '',
        canVerifyReferralNow ? req.user.id : null,
        canVerifyReferralNow ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null,
        req.user.id
      );
      recalculatePlumberLoyalty(db, attributedPlumber.id, req.user);
    }

    const manualCount = built.computed.filter((c) => c.is_manual_price).length;
    logAudit(
      req.user,
      'CREATE_INVOICE',
      'invoice',
      invId,
      `Generated Invoice ${invNum} (Total: ${built.grandTotal}${manualCount ? `, ${manualCount} manual price overrides` : ''})`
    );
    db.exec('COMMIT');
    inTx = false;
    return res.status(201).json({ id: invId, invoice_number: invNum, grand_total: built.grandTotal });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to generate invoice' });
  } finally {
    // Create invoice finalized
  }
});

// ==================== PAPER SLIP SCANNER (OCR + BRAND MATCHER) ====================
router.post('/scan-slip', requireAuth, requirePermission('create_invoices', 'manage_quotations'), uploadSlip.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please upload a photo or image of the paper list.' });
  }
  try {
    const db = getDb();
    const settings = db.prepare('SELECT gemini_api_key FROM company_settings WHERE id = 1').get();
    const extracted = await extractLinesFromSlipImage(
      req.file.buffer,
      req.file.mimetype,
      settings?.gemini_api_key || ''
    );

    const requestedBrandId = req.body?.brand_id ? Number(req.body.brand_id) : null;
    const defaultBrand = requestedBrandId
      ? db.prepare('SELECT id FROM brands WHERE id = ? AND is_active = 1').get(requestedBrandId)
      : db.prepare('SELECT id FROM brands WHERE is_active = 1 ORDER BY id LIMIT 1').get();

    let matchResult = null;
    if (defaultBrand) {
      matchResult = matchLinesAgainstBrand(db, {
        brand_id: defaultBrand.id,
        customer_id: req.body?.customer_id ? Number(req.body.customer_id) : null,
        lines: extracted.lines,
      });
    }

    logAudit(
      req.user,
      'SCAN_PAPER_SLIP',
      'slip_scan',
      req.file.originalname || 'image',
      `Scanned paper list (${extracted.engine}): ${extracted.lines.length} line(s) detected`
    );

    return res.status(200).json({
      engine: extracted.engine,
      raw_text: extracted.raw_text,
      lines: extracted.lines,
      match_result: matchResult,
    });
  } catch (err) {
    return res.status(err?.statusCode || err?.status || 500).json({ error: err?.message || 'Paper slip scan failed' });
  } finally {
    // Paper slip scan finalized
  }
});

router.post('/match-slip-lines', requireAuth, requirePermission('create_invoices', 'manage_quotations'), (req, res) => {
  try {
    const { brand_id, customer_id, price_list_id, lines, raw_text } = req.body || {};
    if (!brand_id) {
      return res.status(400).json({ error: 'Please select a target Company / Brand.' });
    }
    const db = getDb();
    const parsedLines = Array.isArray(lines) && lines.length > 0 ? lines : parseSlipText(raw_text || '');
    const matchResult = matchLinesAgainstBrand(db, {
      brand_id: Number(brand_id),
      customer_id: customer_id ? Number(customer_id) : null,
      price_list_id: price_list_id ? Number(price_list_id) : null,
      lines: parsedLines,
    });
    return res.status(200).json(matchResult);
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to match slip lines' });
  } finally {
    // Match slip lines finalized
  }
});

export default router;
