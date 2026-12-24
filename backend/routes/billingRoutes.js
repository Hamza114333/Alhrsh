import express from 'express';
import multer from 'multer';
import { col, insertDoc, insertManyDocs, logAudit, nextId, nextIds, nowSqlDate, todayDate, updateDoc, deleteDocs } from '../db.js';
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

async function incrementSettingCounter(field) {
  const before = await col('company_settings').findOne({ id: 1 }, { projection: { _id: 0 } });
  const current = Number(before?.[field] || 1001);
  await col('company_settings').updateOne({ id: 1 }, { $inc: { [field]: 1 } });
  return { settings: before || {}, number: current };
}

// Dashboard KPIs & overview
router.get('/dashboard', requireAuth, async (_req, res) => {
  try {
    const [
      totalBrands,
      totalUniversalProducts,
      totalBrandProducts,
      totalCustomers,
      totalQuotations,
      totalInvoices,
      invAll,
      recentInvoices,
      priceLists,
      recentQuots,
      customers,
      brands,
      plItems,
    ] = await Promise.all([
      col('brands').countDocuments({ is_active: 1 }),
      col('universal_products').countDocuments({ is_active: 1 }),
      col('brand_products').countDocuments({ is_active: 1 }),
      col('customers').countDocuments({ is_active: 1 }),
      col('quotations').countDocuments({}),
      col('invoices').countDocuments({}),
      col('invoices').find({}, { projection: { _id: 0, grand_total: 1, paid_amount: 1 } }).toArray(),
      col('invoices').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).limit(8).toArray(),
      col('price_lists').find({}, { projection: { _id: 0 } }).sort({ import_date: -1, id: -1 }).limit(6).toArray(),
      col('quotations').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).limit(5).toArray(),
      col('customers').find({}, { projection: { _id: 0, id: 1, name: 1, company_name: 1 } }).toArray(),
      col('brands').find({}, { projection: { _id: 0, id: 1, name: 1, code: 1 } }).toArray(),
      col('price_list_items').find({}, { projection: { _id: 0, price_list_id: 1 } }).toArray(),
    ]);

    const salesTotal = invAll.reduce((sum, i) => sum + Number(i.grand_total || 0), 0);
    const collectedTotal = invAll.reduce((sum, i) => sum + Number(i.paid_amount || 0), 0);

    const custMap = new Map(customers.map((c) => [c.id, c]));
    const brandMap = new Map(brands.map((b) => [b.id, b]));
    const plItemCountMap = new Map();
    for (const pli of plItems) {
      plItemCountMap.set(pli.price_list_id, (plItemCountMap.get(pli.price_list_id) || 0) + 1);
    }

    const recentTransactions = recentInvoices.map((i) => {
      const c = custMap.get(i.customer_id);
      const b = brandMap.get(i.brand_id);
      return {
        id: i.id,
        ref_no: i.invoice_number,
        tx_type: 'Invoice',
        tx_date: i.invoice_date,
        amount: i.grand_total,
        paid_amount: i.paid_amount,
        status: i.payment_status,
        customer_name: (i.walkin_name && i.walkin_name.trim()) ? i.walkin_name : (c?.company_name || c?.name || ''),
        brand_name: b?.name || '',
      };
    });

    const latestPriceLists = priceLists.map((pl) => {
      const b = brandMap.get(pl.brand_id);
      return {
        id: pl.id,
        name: pl.name,
        effective_date: pl.effective_date,
        import_date: pl.import_date,
        source_filename: pl.source_filename,
        default_discount_pct_snapshot: pl.default_discount_pct_snapshot,
        brand_name: b?.name || '',
        brand_code: b?.code || '',
        item_count: plItemCountMap.get(pl.id) || 0,
      };
    });

    const recentQuotations = recentQuots.map((q) => {
      const c = custMap.get(q.customer_id);
      const b = brandMap.get(q.brand_id);
      return {
        id: q.id,
        quotation_number: q.quotation_number,
        status: q.status,
        grand_total: q.grand_total,
        created_at: q.created_at,
        customer_name: c?.company_name || c?.name || '',
        brand_name: b?.name || '',
      };
    });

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
router.get('/effective-discount', requireAuth, async (req, res) => {
  try {
    const { customer_id, brand_id } = req.query;
    if (!brand_id) return res.status(400).json({ error: 'brand_id is required' });
    const resolved = await resolveCurrentDiscount(null, customer_id ? Number(customer_id) : null, Number(brand_id));
    return res.status(200).json(resolved);
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to resolve effective discount' });
  } finally {
    // Effective discount lookup finalized
  }
});

function buildLineItems(items, defaultDiscountPct, allowManualOverride) {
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
      brand_product_id: it.is_shop_item ? null : (it.brand_product_id ? Number(it.brand_product_id) : null),
      universal_product_id: it.is_shop_item ? null : (it.universal_product_id ? Number(it.universal_product_id) : null),
      is_shop_item: it.is_shop_item ? 1 : 0,
      shop_item_id: it.is_shop_item ? (it.shop_item_id ? Number(it.shop_item_id) : null) : null,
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

async function resolveWalkinOrSaveCustomer(customerId, walkinName, walkinPhone, saveAsCustomer, user) {
  const cleanName = (walkinName || '').trim();
  const cleanPhone = (walkinPhone || '').trim();
  if (saveAsCustomer && cleanName) {
    const { id: newId } = await insertDoc('customers', {
      name: cleanName,
      company_name: '',
      phone: cleanPhone,
      email: '',
      address: '',
      city: '',
      opening_balance: 0,
      notes: '',
      is_active: 1,
      created_at: nowSqlDate(),
    });
    await logAudit(user, 'CREATE_CUSTOMER', 'customer', newId, `Quick-saved customer ${cleanName} during billing`);
    return { finalCustomerId: newId, finalWalkinName: '', finalWalkinPhone: '' };
  }
  return { finalCustomerId: Number(customerId), finalWalkinName: cleanName, finalWalkinPhone: cleanPhone };
}

// ==================== QUOTATIONS ====================
router.get('/quotations', requireAuth, async (req, res) => {
  try {
    const q = (req.query.q || '').trim().toLowerCase();
    const status = req.query.status;
    const filter = status ? { status } : {};

    const [quots, customers, brands, priceLists, users, qItems] = await Promise.all([
      col('quotations').find(filter, { projection: { _id: 0 } }).sort({ id: -1 }).toArray(),
      col('customers').find({}, { projection: { _id: 0, id: 1, name: 1, company_name: 1 } }).toArray(),
      col('brands').find({}, { projection: { _id: 0, id: 1, name: 1, code: 1 } }).toArray(),
      col('price_lists').find({}, { projection: { _id: 0, id: 1, name: 1, effective_date: 1 } }).toArray(),
      col('users').find({}, { projection: { _id: 0, id: 1, full_name: 1 } }).toArray(),
      col('quotation_items').find({}, { projection: { _id: 0, quotation_id: 1 } }).toArray(),
    ]);

    const custMap = new Map(customers.map((c) => [c.id, c]));
    const brandMap = new Map(brands.map((b) => [b.id, b]));
    const plMap = new Map(priceLists.map((p) => [p.id, p]));
    const userMap = new Map(users.map((u) => [u.id, u]));
    const countMap = new Map();
    for (const qi of qItems) {
      countMap.set(qi.quotation_id, (countMap.get(qi.quotation_id) || 0) + 1);
    }

    let rows = quots.map((row) => {
      const c = custMap.get(row.customer_id);
      const b = brandMap.get(row.brand_id);
      const pl = plMap.get(row.price_list_id);
      const u = row.created_by ? userMap.get(row.created_by) : null;
      return {
        ...row,
        customer_name: (row.walkin_name && row.walkin_name.trim()) ? row.walkin_name : (c?.company_name || c?.name || ''),
        contact_name: c?.name || '',
        brand_name: b?.name || '',
        brand_code: b?.code || '',
        price_list_name: pl?.name || '',
        effective_date: pl?.effective_date || '',
        created_by_name: u?.full_name || null,
        item_count: countMap.get(row.id) || 0,
        _cust_raw_name: c?.name || '',
        _cust_raw_comp: c?.company_name || '',
      };
    });

    if (q) {
      rows = rows.filter(
        (r) =>
          (r.quotation_number || '').toLowerCase().includes(q) ||
          (r.walkin_name || '').toLowerCase().includes(q) ||
          r._cust_raw_name.toLowerCase().includes(q) ||
          r._cust_raw_comp.toLowerCase().includes(q) ||
          r.brand_name.toLowerCase().includes(q)
      );
    }

    const sanitized = rows.map(({ _cust_raw_name, _cust_raw_comp, ...rest }) => rest);
    return res.status(200).json({ quotations: sanitized });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load quotations' });
  } finally {
    // List quotations finalized
  }
});

router.get('/quotations/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const raw = await col('quotations').findOne({ id }, { projection: { _id: 0 } });
    if (!raw) return res.status(404).json({ error: 'Quotation not found' });

    const [c, b, pl, rawItems] = await Promise.all([
      col('customers').findOne({ id: raw.customer_id }, { projection: { _id: 0 } }),
      col('brands').findOne({ id: raw.brand_id }, { projection: { _id: 0 } }),
      col('price_lists').findOne({ id: raw.price_list_id }, { projection: { _id: 0 } }),
      col('quotation_items').find({ quotation_id: id }, { projection: { _id: 0 } }).sort({ sort_order: 1, id: 1 }).toArray(),
    ]);

    const hasWalkin = Boolean(raw.walkin_name && raw.walkin_name.trim());
    const quotation = {
      ...raw,
      customer_name: hasWalkin ? raw.walkin_name : (c?.name || ''),
      customer_company: hasWalkin ? '' : (c?.company_name || ''),
      customer_phone: (raw.walkin_phone && raw.walkin_phone.trim()) ? raw.walkin_phone : (c?.phone || ''),
      customer_address: hasWalkin ? '' : (c?.address || ''),
      customer_city: hasWalkin ? '' : (c?.city || ''),
      customer_email: c?.email || '',
      brand_name: b?.name || '',
      brand_code: b?.code || '',
      price_list_name: pl?.name || '',
      effective_date: pl?.effective_date || '',
    };

    const bpIds = [...new Set(rawItems.map((i) => i.brand_product_id).filter(Boolean))];
    const upcIds = [...new Set(rawItems.map((i) => i.universal_product_id).filter(Boolean))];
    const [bps, upcs] = await Promise.all([
      bpIds.length ? col('brand_products').find({ id: { $in: bpIds } }, { projection: { _id: 0, id: 1, brand_sku: 1 } }).toArray() : [],
      upcIds.length ? col('universal_products').find({ id: { $in: upcIds } }, { projection: { _id: 0, id: 1, upc: 1, name: 1, size: 1, angle_or_spec: 1 } }).toArray() : [],
    ]);
    const bpMap = new Map(bps.map((x) => [x.id, x]));
    const upcMap = new Map(upcs.map((x) => [x.id, x]));

    const items = rawItems.map((qi) => {
      const bp = qi.brand_product_id ? bpMap.get(qi.brand_product_id) : null;
      const up = qi.universal_product_id ? upcMap.get(qi.universal_product_id) : null;
      return {
        ...qi,
        brand_sku: bp?.brand_sku || null,
        upc: up?.upc || null,
        universal_name: up?.name || null,
        upc_size: up?.size || null,
        upc_spec: up?.angle_or_spec || null,
      };
    });

    return res.status(200).json({ quotation, items });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load quotation' });
  } finally {
    // Get quotation finalized
  }
});

router.post('/quotations', requireAuth, requirePermission('manage_quotations'), async (req, res) => {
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

    const settings = (await col('company_settings').findOne({ id: 1 }, { projection: { _id: 0 } })) || {};
    const allowOverride = hasPermission(req.user, 'override_prices') || settings.allow_operator_price_override === 1;

    const resolved = await resolveCurrentDiscount(null, Number(customer_id), Number(brand_id));
    const rawDisc = applied_discount_pct !== undefined && applied_discount_pct !== null && applied_discount_pct !== '' ? Number(applied_discount_pct) : null;
    const discPct = rawDisc !== null && !Number.isNaN(rawDisc) && rawDisc >= 0 && rawDisc <= 100 ? rawDisc : resolved.discount_pct;

    let built;
    try {
      built = buildLineItems(items, discPct, allowOverride);
    } catch (err) {
      return res.status(403).json({ error: err.message });
    }

    if (built.computed.length === 0) {
      return res.status(400).json({ error: 'Quotation must have at least one item with quantity > 0' });
    }

    const custResolved = await resolveWalkinOrSaveCustomer(customer_id, walkin_name, walkin_phone, save_as_customer, req.user);
    const { number: seqNum } = await incrementSettingCounter('next_quotation_number');
    const qNum = `${settings.quotation_prefix || 'QTN'}-${seqNum}`;
    const now = nowSqlDate();

    const { id: qId } = await insertDoc('quotations', {
      quotation_number: qNum,
      customer_id: custResolved.finalCustomerId,
      brand_id: Number(brand_id),
      price_list_id: Number(price_list_id),
      status: status || 'Draft',
      applied_discount_pct: discPct,
      subtotal_list_amount: built.subtotalList,
      total_discount_amount: built.totalDiscount,
      grand_total: built.grandTotal,
      notes: notes || '',
      valid_until: valid_until || '',
      source_quotation_id: source_quotation_id ? Number(source_quotation_id) : null,
      walkin_name: custResolved.finalWalkinName,
      walkin_phone: custResolved.finalWalkinPhone,
      created_by: req.user.id,
      created_at: now,
      updated_at: now,
    });

    await insertManyDocs(
      'quotation_items',
      built.computed.map((c) => ({ quotation_id: qId, ...c }))
    );

    await logAudit(req.user, 'CREATE_QUOTATION', 'quotation', qId, `Created quotation ${qNum} (Total: ${built.grandTotal})`);
    return res.status(201).json({ id: qId, quotation_number: qNum, grand_total: built.grandTotal });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create quotation' });
  } finally {
    // Create quotation finalized
  }
});

router.put('/quotations/:id', requireAuth, requirePermission('manage_quotations'), async (req, res) => {
  const id = Number(req.params.id);
  const { customer_id, brand_id, price_list_id, status, notes, valid_until, items, applied_discount_pct, walkin_name, walkin_phone } =
    req.body || {};
  try {
    const existing = await col('quotations').findOne({ id }, { projection: { _id: 0 } });
    if (!existing) return res.status(404).json({ error: 'Quotation not found' });

    const settings = (await col('company_settings').findOne({ id: 1 }, { projection: { _id: 0 } })) || {};
    const allowOverride = hasPermission(req.user, 'override_prices') || settings.allow_operator_price_override === 1;

    const targetCustomer = customer_id !== undefined ? Number(customer_id) : existing.customer_id;
    const targetBrand = brand_id !== undefined ? Number(brand_id) : existing.brand_id;
    const targetPL = price_list_id !== undefined ? Number(price_list_id) : existing.price_list_id;

    const resolved = await resolveCurrentDiscount(null, Number(targetCustomer), Number(targetBrand));
    const rawDisc = applied_discount_pct !== undefined && applied_discount_pct !== null && applied_discount_pct !== '' ? Number(applied_discount_pct) : null;
    const discPct =
      rawDisc !== null && !Number.isNaN(rawDisc) && rawDisc >= 0 && rawDisc <= 100
        ? rawDisc
        : existing.applied_discount_pct ?? resolved.discount_pct;

    if (Array.isArray(items) && items.length > 0) {
      const built = buildLineItems(items, discPct, allowOverride);
      await deleteDocs('quotation_items', { quotation_id: id });
      await insertManyDocs(
        'quotation_items',
        built.computed.map((c) => ({ quotation_id: id, ...c }))
      );

      await updateDoc(
        'quotations',
        { id },
        {
          customer_id: targetCustomer,
          brand_id: targetBrand,
          price_list_id: targetPL,
          status: status || existing.status,
          applied_discount_pct: discPct,
          subtotal_list_amount: built.subtotalList,
          total_discount_amount: built.totalDiscount,
          grand_total: built.grandTotal,
          notes: notes !== undefined ? notes : existing.notes,
          valid_until: valid_until !== undefined ? valid_until : existing.valid_until,
          walkin_name: walkin_name !== undefined ? walkin_name : existing.walkin_name,
          walkin_phone: walkin_phone !== undefined ? walkin_phone : existing.walkin_phone,
          updated_at: nowSqlDate(),
        }
      );
    } else {
      await updateDoc(
        'quotations',
        { id },
        {
          status: status || existing.status,
          notes: notes !== undefined ? notes : existing.notes,
          valid_until: valid_until !== undefined ? valid_until : existing.valid_until,
          updated_at: nowSqlDate(),
        }
      );
    }

    await logAudit(req.user, 'UPDATE_QUOTATION', 'quotation', id, `Updated quotation ${existing.quotation_number}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(400).json({ error: err?.message || 'Failed to update quotation' });
  } finally {
    // Update quotation finalized
  }
});

// Convert quotation into an invoice
router.post('/quotations/:id/convert-to-invoice', requireAuth, requirePermission('create_invoices'), async (req, res) => {
  const id = Number(req.params.id);
  const {
    paid_amount,
    payment_method,
    invoice_date,
    due_date,
    notes,
    plumber_id,
    referral_code,
    is_genuine_referral,
    eligible_sales_amount,
    verify_referral_now,
  } = req.body || {};
  try {
    const quotation = await col('quotations').findOne({ id }, { projection: { _id: 0 } });
    if (!quotation) return res.status(404).json({ error: 'Quotation not found' });

    const qItems = await col('quotation_items')
      .find({ quotation_id: id, resolution_type: { $ne: 'excluded' } }, { projection: { _id: 0 } })
      .sort({ sort_order: 1, id: 1 })
      .toArray();
    if (qItems.length === 0) return res.status(400).json({ error: 'Quotation has no billable items' });

    let attributedPlumber = null;
    if (plumber_id || (referral_code && String(referral_code).trim())) {
      if (plumber_id) {
        attributedPlumber = await col('plumbers').findOne({ id: Number(plumber_id) }, { projection: { _id: 0 } });
      } else {
        const cleanRef = String(referral_code).trim().toUpperCase();
        attributedPlumber = await col('plumbers').findOne(
          { $or: [{ plumber_code: cleanRef }, { referral_code: cleanRef }] },
          { projection: { _id: 0 } }
        );
      }
      if (!attributedPlumber) return res.status(404).json({ error: 'Entered Plumber ID / Referral Code was not found' });
      if (attributedPlumber.account_status !== 'Active') {
        return res.status(400).json({ error: `Plumber ${attributedPlumber.plumber_code} is ${attributedPlumber.account_status} and cannot be assigned` });
      }
      if (!is_genuine_referral) {
        return res.status(400).json({ error: 'Please confirm this customer is a genuine partner referral' });
      }
    }

    const paid = roundMoney(paid_amount || 0);
    const payStatus = paid >= quotation.grand_total - 0.01 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';
    const eligibleAmt = attributedPlumber
      ? roundMoney(
          eligible_sales_amount !== undefined && eligible_sales_amount !== null && eligible_sales_amount !== ''
            ? Math.min(quotation.grand_total, Math.max(0, Number(eligible_sales_amount)))
            : quotation.grand_total
        )
      : null;
    const canVerifyReferralNow = Boolean(verify_referral_now && hasPermission(req.user, 'manage_loyalty'));

    const { settings, number: seqNum } = await incrementSettingCounter('next_invoice_number');
    const invNum = `${settings.invoice_prefix || 'INV'}-${seqNum}`;
    const invDate = invoice_date || todayDate();
    const now = nowSqlDate();

    const { id: invId } = await insertDoc('invoices', {
      invoice_number: invNum,
      quotation_id: id,
      customer_id: quotation.customer_id,
      brand_id: quotation.brand_id,
      price_list_id: quotation.price_list_id,
      applied_discount_pct: quotation.applied_discount_pct,
      subtotal_list_amount: quotation.subtotal_list_amount,
      total_discount_amount: quotation.total_discount_amount,
      grand_total: quotation.grand_total,
      paid_amount: paid,
      payment_status: payStatus,
      notes: notes !== undefined ? notes : quotation.notes,
      invoice_date: invDate,
      due_date: due_date || '',
      walkin_name: quotation.walkin_name || '',
      walkin_phone: quotation.walkin_phone || '',
      plumber_id: attributedPlumber ? attributedPlumber.id : null,
      referral_code: attributedPlumber ? attributedPlumber.referral_code : null,
      eligible_sales_amount: eligibleAmt,
      referral_verified: canVerifyReferralNow ? 1 : 0,
      created_by: req.user.id,
      created_at: now,
    });

    await insertManyDocs(
      'invoice_items',
      qItems.map((qi, idx) => ({
        invoice_id: invId,
        sort_order: idx + 1,
        brand_product_id: qi.brand_product_id || null,
        universal_product_id: qi.universal_product_id || null,
        is_shop_item: qi.is_shop_item || 0,
        shop_item_id: qi.shop_item_id || null,
        product_name: qi.product_name,
        unit: qi.unit || 'Pcs',
        quantity: qi.quantity,
        list_price: qi.list_price,
        discount_pct: qi.discount_pct,
        discounted_unit_price: qi.discounted_unit_price,
        line_total: qi.line_total,
        is_manual_price: qi.is_manual_price || 0,
      }))
    );

    if (paid > 0) {
      await insertDoc('payments', {
        customer_id: quotation.customer_id,
        invoice_id: invId,
        amount: paid,
        payment_date: invDate,
        method: payment_method || 'Cash',
        notes: `Initial payment on ${invNum} (from ${quotation.quotation_number})`,
        created_by: req.user.id,
        created_at: now,
      });
    }

    if (attributedPlumber) {
      const custRow = await col('customers').findOne({ id: quotation.customer_id }, { projection: { _id: 0, name: 1, company_name: 1, phone: 1 } });
      await insertDoc('referred_sales', {
        invoice_id: invId,
        invoice_number: invNum,
        invoice_date: invDate,
        customer_id: quotation.customer_id,
        customer_name: quotation.walkin_name || custRow?.company_name || custRow?.name || 'Customer',
        customer_mobile: quotation.walkin_phone || custRow?.phone || '',
        is_genuine_referral: 1,
        plumber_id: attributedPlumber.id,
        plumber_code_snapshot: attributedPlumber.plumber_code,
        referral_code_snapshot: attributedPlumber.referral_code,
        total_invoice_amount: quotation.grand_total,
        eligible_sales_amount: eligibleAmt ?? quotation.grand_total,
        returned_amount: 0,
        return_notes: '',
        returned_at: null,
        payment_status: payStatus,
        transaction_status: canVerifyReferralNow ? 'Verified' : 'Pending',
        notes: notes !== undefined ? notes : quotation.notes,
        verified_by: canVerifyReferralNow ? req.user.id : null,
        verified_at: canVerifyReferralNow ? now : null,
        created_by: req.user.id,
        created_at: now,
      });
      await recalculatePlumberLoyalty(null, attributedPlumber.id, req.user);
    }

    await updateDoc('quotations', { id }, { status: 'Converted', updated_at: now });
    await logAudit(req.user, 'CONVERT_QUOTATION_TO_INVOICE', 'invoice', invId, `Converted ${quotation.quotation_number} to Invoice ${invNum}`);
    return res.status(201).json({ id: invId, invoice_number: invNum });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to convert quotation to invoice' });
  } finally {
    // Convert quotation finalized
  }
});

// ==================== INVOICES ====================
router.get('/invoices', requireAuth, async (req, res) => {
  try {
    const q = (req.query.q || '').trim().toLowerCase();
    const paymentStatus = req.query.payment_status;
    const filter = paymentStatus ? { payment_status: paymentStatus } : {};

    const [invs, customers, brands, priceLists, users, plumbers, invItems] = await Promise.all([
      col('invoices').find(filter, { projection: { _id: 0 } }).sort({ id: -1 }).toArray(),
      col('customers').find({}, { projection: { _id: 0, id: 1, name: 1, company_name: 1 } }).toArray(),
      col('brands').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
      col('price_lists').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
      col('users').find({}, { projection: { _id: 0, id: 1, full_name: 1 } }).toArray(),
      col('plumbers').find({}, { projection: { _id: 0, id: 1, plumber_code: 1, full_name: 1 } }).toArray(),
      col('invoice_items').find({}, { projection: { _id: 0, invoice_id: 1 } }).toArray(),
    ]);

    const custMap = new Map(customers.map((c) => [c.id, c]));
    const brandMap = new Map(brands.map((b) => [b.id, b]));
    const plMap = new Map(priceLists.map((p) => [p.id, p]));
    const userMap = new Map(users.map((u) => [u.id, u]));
    const plumberMap = new Map(plumbers.map((p) => [p.id, p]));
    const countMap = new Map();
    for (const ii of invItems) {
      countMap.set(ii.invoice_id, (countMap.get(ii.invoice_id) || 0) + 1);
    }

    let rows = invs.map((i) => {
      const c = custMap.get(i.customer_id);
      const b = brandMap.get(i.brand_id);
      const pl = plMap.get(i.price_list_id);
      const u = i.created_by ? userMap.get(i.created_by) : null;
      const p = i.plumber_id ? plumberMap.get(i.plumber_id) : null;
      return {
        ...i,
        customer_name: (i.walkin_name && i.walkin_name.trim()) ? i.walkin_name : (c?.company_name || c?.name || ''),
        contact_name: c?.name || '',
        brand_name: b?.name || '',
        price_list_name: pl?.name || '',
        created_by_name: u?.full_name || null,
        plumber_code: p?.plumber_code || null,
        plumber_name: p?.full_name || null,
        item_count: countMap.get(i.id) || 0,
        _cust_raw_name: c?.name || '',
        _cust_raw_comp: c?.company_name || '',
      };
    });

    if (q) {
      rows = rows.filter(
        (r) =>
          (r.invoice_number || '').toLowerCase().includes(q) ||
          (r.walkin_name || '').toLowerCase().includes(q) ||
          r._cust_raw_name.toLowerCase().includes(q) ||
          r._cust_raw_comp.toLowerCase().includes(q) ||
          r.brand_name.toLowerCase().includes(q)
      );
    }

    const sanitized = rows.map(({ _cust_raw_name, _cust_raw_comp, ...rest }) => rest);
    return res.status(200).json({ invoices: sanitized });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load invoices' });
  } finally {
    // List invoices finalized
  }
});

router.get('/invoices/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const raw = await col('invoices').findOne({ id }, { projection: { _id: 0 } });
    if (!raw) return res.status(404).json({ error: 'Invoice not found' });

    const [c, b, pl, rawItems] = await Promise.all([
      col('customers').findOne({ id: raw.customer_id }, { projection: { _id: 0 } }),
      col('brands').findOne({ id: raw.brand_id }, { projection: { _id: 0 } }),
      col('price_lists').findOne({ id: raw.price_list_id }, { projection: { _id: 0 } }),
      col('invoice_items').find({ invoice_id: id }, { projection: { _id: 0 } }).sort({ sort_order: 1, id: 1 }).toArray(),
    ]);

    const invoice = {
      ...raw,
      customer_name: c?.name || '',
      customer_company: c?.company_name || '',
      customer_phone: c?.phone || '',
      customer_address: c?.address || '',
      customer_city: c?.city || '',
      customer_email: c?.email || '',
      brand_name: b?.name || '',
      price_list_name: pl?.name || '',
    };

    const bpIds = [...new Set(rawItems.map((i) => i.brand_product_id).filter(Boolean))];
    const upcIds = [...new Set(rawItems.map((i) => i.universal_product_id).filter(Boolean))];
    const [bps, upcs] = await Promise.all([
      bpIds.length ? col('brand_products').find({ id: { $in: bpIds } }, { projection: { _id: 0, id: 1, brand_sku: 1 } }).toArray() : [],
      upcIds.length ? col('universal_products').find({ id: { $in: upcIds } }, { projection: { _id: 0, id: 1, upc: 1 } }).toArray() : [],
    ]);
    const bpMap = new Map(bps.map((x) => [x.id, x]));
    const upcMap = new Map(upcs.map((x) => [x.id, x]));

    const items = rawItems.map((ii) => ({
      ...ii,
      brand_sku: ii.brand_product_id ? bpMap.get(ii.brand_product_id)?.brand_sku || null : null,
      upc: ii.universal_product_id ? upcMap.get(ii.universal_product_id)?.upc || null : null,
    }));

    return res.status(200).json({ invoice, items });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load invoice' });
  } finally {
    // Get invoice finalized
  }
});

// Strict customer-facing print payload: NEVER returns discount_pct, discount_amount, or list_price!
router.get('/invoices/:id/print-data', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const raw = await col('invoices').findOne({ id }, { projection: { _id: 0 } });
    if (!raw) return res.status(404).json({ error: 'Invoice not found' });

    const [c, b, rawItems, settings] = await Promise.all([
      col('customers').findOne({ id: raw.customer_id }, { projection: { _id: 0 } }),
      col('brands').findOne({ id: raw.brand_id }, { projection: { _id: 0 } }),
      col('invoice_items').find({ invoice_id: id }, { projection: { _id: 0 } }).sort({ sort_order: 1, id: 1 }).toArray(),
      col('company_settings').findOne({ id: 1 }, { projection: { _id: 0 } }),
    ]);

    const hasWalkin = Boolean(raw.walkin_name && raw.walkin_name.trim());
    const inv = {
      id: raw.id,
      invoice_number: raw.invoice_number,
      invoice_date: raw.invoice_date,
      due_date: raw.due_date,
      grand_total: raw.grand_total,
      paid_amount: raw.paid_amount,
      payment_status: raw.payment_status,
      notes: raw.notes,
      customer_name: hasWalkin ? raw.walkin_name : (c?.name || ''),
      customer_company: hasWalkin ? '' : (c?.company_name || ''),
      customer_phone: (raw.walkin_phone && raw.walkin_phone.trim()) ? raw.walkin_phone : (c?.phone || ''),
      customer_address: hasWalkin ? '' : (c?.address || ''),
      customer_city: hasWalkin ? '' : (c?.city || ''),
      brand_name: b?.name || '',
    };

    const items = rawItems.map((ii) => ({
      sort_order: ii.sort_order,
      product_name: ii.product_name,
      unit: ii.unit,
      quantity: ii.quantity,
      unit_price: ii.discounted_unit_price,
      line_total: ii.line_total,
    }));

    return res.status(200).json({ invoice: inv, items, company: settings || {} });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load print data' });
  } finally {
    // Invoice print data finalized
  }
});

router.post('/invoices', requireAuth, requirePermission('create_invoices'), async (req, res) => {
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
        attributedPlumber = await col('plumbers').findOne({ id: Number(plumber_id) }, { projection: { _id: 0 } });
      } else {
        const cleanRef = String(referral_code).trim().toUpperCase();
        attributedPlumber = await col('plumbers').findOne(
          { $or: [{ plumber_code: cleanRef }, { referral_code: cleanRef }] },
          { projection: { _id: 0 } }
        );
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

    const settings = (await col('company_settings').findOne({ id: 1 }, { projection: { _id: 0 } })) || {};
    const allowOverride = hasPermission(req.user, 'override_prices') || settings.allow_operator_price_override === 1;

    const resolved = await resolveCurrentDiscount(null, Number(customer_id), Number(brand_id));
    const rawDisc = applied_discount_pct !== undefined && applied_discount_pct !== null && applied_discount_pct !== '' ? Number(applied_discount_pct) : null;
    const discPct = rawDisc !== null && !Number.isNaN(rawDisc) && rawDisc >= 0 && rawDisc <= 100 ? rawDisc : resolved.discount_pct;

    let built;
    try {
      built = buildLineItems(items, discPct, allowOverride);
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

    const custResolved = await resolveWalkinOrSaveCustomer(customer_id, walkin_name, walkin_phone, save_as_customer, req.user);
    const { number: seqNum } = await incrementSettingCounter('next_invoice_number');
    const invNum = `${settings.invoice_prefix || 'INV'}-${seqNum}`;
    const invDate = invoice_date || todayDate();
    const now = nowSqlDate();

    const { id: invId } = await insertDoc('invoices', {
      invoice_number: invNum,
      quotation_id: null,
      customer_id: custResolved.finalCustomerId,
      brand_id: Number(brand_id),
      price_list_id: Number(price_list_id),
      applied_discount_pct: discPct,
      subtotal_list_amount: built.subtotalList,
      total_discount_amount: built.totalDiscount,
      grand_total: built.grandTotal,
      paid_amount: paid,
      payment_status: payStatus,
      notes: notes || '',
      invoice_date: invDate,
      due_date: due_date || '',
      walkin_name: custResolved.finalWalkinName,
      walkin_phone: custResolved.finalWalkinPhone,
      plumber_id: attributedPlumber ? attributedPlumber.id : null,
      referral_code: attributedPlumber ? attributedPlumber.referral_code : null,
      eligible_sales_amount: eligibleAmt,
      referral_verified: canVerifyReferralNow ? 1 : 0,
      created_by: req.user.id,
      created_at: now,
    });

    await insertManyDocs(
      'invoice_items',
      built.computed.map((c) => ({ invoice_id: invId, ...c }))
    );

    if (paid > 0) {
      await insertDoc('payments', {
        customer_id: custResolved.finalCustomerId,
        invoice_id: invId,
        amount: paid,
        payment_date: invDate,
        method: payment_method || 'Cash',
        notes: `Payment on ${invNum}`,
        created_by: req.user.id,
        created_at: now,
      });
    }

    if (attributedPlumber) {
      const custRow = await col('customers').findOne({ id: custResolved.finalCustomerId }, { projection: { _id: 0, name: 1, company_name: 1, phone: 1 } });
      const refCustName = custResolved.finalWalkinName || custRow?.company_name || custRow?.name || 'Customer';
      const refCustPhone = custResolved.finalWalkinPhone || custRow?.phone || '';
      await insertDoc('referred_sales', {
        invoice_id: invId,
        invoice_number: invNum,
        invoice_date: invDate,
        customer_id: custResolved.finalCustomerId,
        customer_name: refCustName,
        customer_mobile: refCustPhone,
        is_genuine_referral: 1,
        plumber_id: attributedPlumber.id,
        plumber_code_snapshot: attributedPlumber.plumber_code,
        referral_code_snapshot: attributedPlumber.referral_code,
        total_invoice_amount: built.grandTotal,
        eligible_sales_amount: eligibleAmt ?? built.grandTotal,
        returned_amount: 0,
        return_notes: '',
        returned_at: null,
        payment_status: payStatus,
        transaction_status: canVerifyReferralNow ? 'Verified' : 'Pending',
        notes: notes || '',
        verified_by: canVerifyReferralNow ? req.user.id : null,
        verified_at: canVerifyReferralNow ? now : null,
        created_by: req.user.id,
        created_at: now,
      });
      await recalculatePlumberLoyalty(null, attributedPlumber.id, req.user);
    }

    const manualCount = built.computed.filter((c) => c.is_manual_price).length;
    await logAudit(
      req.user,
      'CREATE_INVOICE',
      'invoice',
      invId,
      `Generated Invoice ${invNum} (Total: ${built.grandTotal}${manualCount ? `, ${manualCount} manual price overrides` : ''})`
    );
    return res.status(201).json({ id: invId, invoice_number: invNum, grand_total: built.grandTotal });
  } catch (err) {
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
    const settings = await col('company_settings').findOne({ id: 1 }, { projection: { _id: 0, gemini_api_key: 1 } });
    const extracted = await extractLinesFromSlipImage(
      req.file.buffer,
      req.file.mimetype,
      settings?.gemini_api_key || ''
    );

    const requestedBrandId = req.body?.brand_id ? Number(req.body.brand_id) : null;
    const defaultBrand = requestedBrandId
      ? await col('brands').findOne({ id: requestedBrandId, is_active: 1 }, { projection: { _id: 0, id: 1 } })
      : await col('brands').findOne({ is_active: 1 }, { sort: { id: 1 }, projection: { _id: 0, id: 1 } });

    let matchResult = null;
    if (defaultBrand) {
      matchResult = await matchLinesAgainstBrand(null, {
        brand_id: defaultBrand.id,
        customer_id: req.body?.customer_id ? Number(req.body.customer_id) : null,
        lines: extracted.lines,
      });
    }

    await logAudit(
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

router.post('/match-slip-lines', requireAuth, requirePermission('create_invoices', 'manage_quotations'), async (req, res) => {
  try {
    const { brand_id, customer_id, price_list_id, lines, raw_text } = req.body || {};
    if (!brand_id) {
      return res.status(400).json({ error: 'Please select a target Company / Brand.' });
    }
    const parsedLines = Array.isArray(lines) && lines.length > 0 ? lines : parseSlipText(raw_text || '');
    const matchResult = await matchLinesAgainstBrand(null, {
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
