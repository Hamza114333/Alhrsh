import express from 'express';
import { getDb, logAudit } from '../db.js';
import { requireAuth, requirePermission } from '../middleware.js';
import { calcDiscountedUnitPrice, resolveCurrentDiscount, resolveHistoricalDiscount, roundMoney } from '../pricingHelper.js';

const router = express.Router();

function loadSourceQuotationOrPayload(db, body) {
  if (body.quotation_id) {
    const q = db
      .prepare(
        `SELECT q.*, b.name AS brand_name, b.code AS brand_code, pl.name AS price_list_name, pl.effective_date
         FROM quotations q
         JOIN brands b ON b.id = q.brand_id
         JOIN price_lists pl ON pl.id = q.price_list_id
         WHERE q.id = ?`
      )
      .get(body.quotation_id);
    if (!q) throw new Error('Source quotation not found');
    const items = db
      .prepare(
        `SELECT qi.*, bp.brand_sku, up.upc, up.name AS universal_name, up.size AS upc_size, up.angle_or_spec AS upc_spec
         FROM quotation_items qi
         LEFT JOIN brand_products bp ON bp.id = qi.brand_product_id
         LEFT JOIN universal_products up ON up.id = qi.universal_product_id
         WHERE qi.quotation_id = ? AND qi.resolution_type != 'excluded'
         ORDER BY qi.sort_order, qi.id`
      )
      .all(body.quotation_id);
    return {
      quotation_id: q.id,
      quotation_number: q.quotation_number,
      customer_id: q.customer_id,
      base_brand_id: q.brand_id,
      base_brand_name: q.brand_name,
      base_price_list_id: q.price_list_id,
      base_price_list_name: q.price_list_name,
      applied_discount_pct: q.applied_discount_pct,
      items,
    };
  }

  const brand = db.prepare('SELECT id, name, code FROM brands WHERE id = ?').get(body.base_brand_id);
  const pl = db.prepare('SELECT id, name, effective_date FROM price_lists WHERE id = ?').get(body.base_price_list_id);
  if (!brand || !pl) throw new Error('Base brand and price list are required');

  return {
    quotation_id: null,
    quotation_number: 'Unsaved Draft',
    customer_id: body.customer_id || null,
    base_brand_id: brand.id,
    base_brand_name: brand.name,
    base_price_list_id: pl.id,
    base_price_list_name: pl.name,
    applied_discount_pct: body.applied_discount_pct ?? resolveCurrentDiscount(db, body.customer_id, brand.id).discount_pct,
    items: body.items || [],
  };
}

// Brand-to-Brand Comparison
router.post('/brand-to-brand', requireAuth, requirePermission('compare_rates'), (req, res) => {
  try {
    const { targets, resolutions = {} } = req.body || {};
    if (!Array.isArray(targets) || targets.length === 0) {
      return res.status(400).json({ error: 'Select at least one target brand to compare' });
    }

    const db = getDb();
    let source;
    try {
      source = loadSourceQuotationOrPayload(db, req.body);
    } catch (err) {
      return res.status(404).json({ error: err.message });
    }

  const findEquivBP = db.prepare(
    `SELECT bp.*, up.upc, up.name AS universal_name
     FROM brand_products bp
     LEFT JOIN universal_products up ON up.id = bp.universal_product_id
     WHERE bp.brand_id = ? AND bp.universal_product_id = ? AND bp.is_active = 1
     LIMIT 1`
  );
  const findBPById = db.prepare(
    `SELECT bp.*, up.upc, up.name AS universal_name
     FROM brand_products bp
     LEFT JOIN universal_products up ON up.id = bp.universal_product_id
     WHERE bp.id = ? AND bp.brand_id = ?`
  );
  const findPrice = db.prepare('SELECT list_price FROM price_list_items WHERE price_list_id = ? AND brand_product_id = ?');
  const findLatestProductPrice = db.prepare(
    `SELECT pli.list_price
     FROM price_list_items pli
     JOIN price_lists pl2 ON pl2.id = pli.price_list_id
     WHERE pli.brand_product_id = ?
     ORDER BY pl2.effective_date DESC, pl2.id DESC
     LIMIT 1`
  );

  // Compute Base Brand summary
  let baseTotal = 0;
  const baseRows = source.items.map((it, idx) => {
    const qty = Number(it.quantity);
    const unitNet = roundMoney(it.discounted_unit_price ?? calcDiscountedUnitPrice(it.list_price, it.discount_pct ?? source.applied_discount_pct));
    const lineTotal = roundMoney(unitNet * qty);
    baseTotal = roundMoney(baseTotal + lineTotal);
    return {
      itemKey: String(it.id || idx),
      sort_order: idx + 1,
      is_shop_item: Boolean(it.is_shop_item),
      shop_item_id: it.shop_item_id || null,
      universal_product_id: it.universal_product_id || null,
      upc: it.upc || null,
      universal_name: it.universal_name || it.product_name,
      product_name: it.product_name,
      unit: it.unit || 'Pcs',
      quantity: qty,
      list_price: roundMoney(it.list_price),
      discount_pct: Number(it.discount_pct ?? source.applied_discount_pct),
      discounted_unit_price: unitNet,
      line_total: lineTotal,
    };
  });

  // Build Target Brand columns
  const brandColumns = [];
  const targetCatalogs = {};

  for (const t of targets) {
    const brand = db.prepare('SELECT id, name, code, default_discount_pct FROM brands WHERE id = ?').get(t.brand_id);
    if (!brand) continue;

    let plId = t.price_list_id;
    if (!plId) {
      const latest = db
        .prepare('SELECT id FROM price_lists WHERE brand_id = ? ORDER BY effective_date DESC, id DESC LIMIT 1')
        .get(brand.id);
      plId = latest?.id;
    }
    const pl = plId ? db.prepare('SELECT id, name, effective_date FROM price_lists WHERE id = ?').get(plId) : null;
    const discInfo = resolveCurrentDiscount(db, source.customer_id, brand.id);

    // Load target catalog options for alternative product picker (preferring selected list, falling back to each product line's latest rate)
    targetCatalogs[brand.id] = db
      .prepare(
        `SELECT bp.id AS brand_product_id, bp.brand_product_name, bp.brand_sku, bp.size, bp.specification, bp.unit,
           bp.universal_product_id, up.upc,
           COALESCE(
             pli_sel.list_price,
             (SELECT pli2.list_price FROM price_list_items pli2 JOIN price_lists pl2 ON pl2.id = pli2.price_list_id
              WHERE pli2.brand_product_id = bp.id ORDER BY pl2.effective_date DESC, pl2.id DESC LIMIT 1)
           ) AS list_price
         FROM brand_products bp
         LEFT JOIN price_list_items pli_sel ON pli_sel.brand_product_id = bp.id AND pli_sel.price_list_id = ?
         LEFT JOIN universal_products up ON up.id = bp.universal_product_id
         WHERE bp.brand_id = ? AND bp.is_active = 1
           AND COALESCE(
             pli_sel.list_price,
             (SELECT pli2.list_price FROM price_list_items pli2 JOIN price_lists pl2 ON pl2.id = pli2.price_list_id
              WHERE pli2.brand_product_id = bp.id ORDER BY pl2.effective_date DESC, pl2.id DESC LIMIT 1)
           ) IS NOT NULL
         ORDER BY bp.brand_product_name`
      )
      .all(pl ? pl.id : -1, brand.id);

    let colTotal = 0;
    let missingCount = 0;
    let unresolvedMissingCount = 0;
    let alternativeCount = 0;
    let keptOriginalCount = 0;
    let excludedCount = 0;

    const cells = baseRows.map((row) => {
      // Shop Items (Barrel Nipple, Pipe Hooks, etc.) stay unchanged across ALL brands
      if (row.is_shop_item) {
        colTotal = roundMoney(colTotal + row.line_total);
        return {
          itemKey: row.itemKey,
          status: 'shop_item',
          is_shop_item: true,
          shop_item_id: row.shop_item_id,
          brand_product_id: null,
          universal_product_id: null,
          product_name: row.product_name,
          brand_name: 'Shop Item',
          unit: row.unit,
          list_price: row.list_price,
          discount_pct: row.discount_pct,
          discounted_unit_price: row.discounted_unit_price,
          line_total: row.line_total,
          diff_vs_base: 0,
        };
      }

      const resKey = `${brand.id}:${row.itemKey}`;
      const userRes = resolutions[resKey];

      if (userRes?.action === 'alternative' && userRes.alternative_brand_product_id) {
        const altBP = findBPById.get(userRes.alternative_brand_product_id, brand.id);
        let altPrice = altBP && pl ? findPrice.get(pl.id, altBP.id) : null;
        if (altBP && !altPrice) {
          altPrice = findLatestProductPrice.get(altBP.id);
        }
        if (altBP && altPrice) {
          alternativeCount += 1;
          const unitNet = calcDiscountedUnitPrice(altPrice.list_price, discInfo.discount_pct);
          const lineTotal = roundMoney(unitNet * row.quantity);
          colTotal = roundMoney(colTotal + lineTotal);
          return {
            itemKey: row.itemKey,
            status: 'alternative',
            brand_product_id: altBP.id,
            universal_product_id: altBP.universal_product_id,
            product_name: altBP.brand_product_name,
            brand_name: brand.name,
            brand_sku: altBP.brand_sku,
            unit: altBP.unit || row.unit,
            list_price: altPrice.list_price,
            discount_pct: discInfo.discount_pct,
            discounted_unit_price: unitNet,
            line_total: lineTotal,
            diff_vs_base: roundMoney(lineTotal - row.line_total),
          };
        }
      }

      // 1. Check strict UPC match in target brand (selected price list first, then the product's own product-line latest price list)
      let equiv = row.universal_product_id ? findEquivBP.get(brand.id, row.universal_product_id) : null;
      let priceRow = equiv && pl ? findPrice.get(pl.id, equiv.id) : null;
      if (equiv && !priceRow) {
        priceRow = findLatestProductPrice.get(equiv.id);
      }

      if (equiv && priceRow) {
        const unitNet = calcDiscountedUnitPrice(priceRow.list_price, discInfo.discount_pct);
        const lineTotal = roundMoney(unitNet * row.quantity);
        colTotal = roundMoney(colTotal + lineTotal);
        return {
          itemKey: row.itemKey,
          status: 'matched',
          brand_product_id: equiv.id,
          universal_product_id: row.universal_product_id,
          product_name: equiv.brand_product_name,
          brand_name: brand.name,
          brand_sku: equiv.brand_sku,
          unit: equiv.unit || row.unit,
          list_price: priceRow.list_price,
          discount_pct: discInfo.discount_pct,
          discounted_unit_price: unitNet,
          line_total: lineTotal,
          diff_vs_base: roundMoney(lineTotal - row.line_total),
        };
      }

      // Missing in target brand!
      missingCount += 1;
      const missingReason = !row.universal_product_id
        ? `"${row.product_name}" has no Universal Product Code assigned.`
        : !equiv
          ? `"${row.universal_name}" is not available in ${brand.name}.`
          : `"${equiv.brand_product_name}" has no rate in ${pl ? pl.name : 'selected price list'}.`;

      if (userRes?.action === 'keep_original') {
        keptOriginalCount += 1;
        colTotal = roundMoney(colTotal + row.line_total);
        return {
          itemKey: row.itemKey,
          status: 'kept_original',
          missingReason,
          brand_product_id: source.items[row.sort_order - 1]?.brand_product_id || null,
          universal_product_id: row.universal_product_id,
          product_name: row.product_name,
          brand_name: source.base_brand_name,
          unit: row.unit,
          list_price: row.list_price,
          discount_pct: row.discount_pct,
          discounted_unit_price: row.discounted_unit_price,
          line_total: row.line_total,
          diff_vs_base: 0,
        };
      }

      if (userRes?.action === 'exclude') {
        excludedCount += 1;
        return {
          itemKey: row.itemKey,
          status: 'excluded',
          missingReason,
          product_name: row.product_name,
          brand_name: brand.name,
          unit: row.unit,
          list_price: 0,
          discount_pct: discInfo.discount_pct,
          discounted_unit_price: 0,
          line_total: 0,
          diff_vs_base: roundMoney(0 - row.line_total),
        };
      }

      unresolvedMissingCount += 1;
      return {
        itemKey: row.itemKey,
        status: 'missing',
        missingReason,
        product_name: row.universal_name || row.product_name,
        brand_name: brand.name,
        discounted_unit_price: null,
        line_total: null,
        diff_vs_base: null,
      };
    });

    const diffAmount = roundMoney(colTotal - baseTotal);
    const diffPct = baseTotal > 0 ? roundMoney((diffAmount / baseTotal) * 100) : 0;

    brandColumns.push({
      brand_id: brand.id,
      brand_name: brand.name,
      brand_code: brand.code,
      price_list_id: pl?.id || null,
      price_list_name: pl?.name || 'No Price List',
      discount_pct: discInfo.discount_pct,
      discount_source: discInfo.source,
      grand_total: colTotal,
      diff_vs_base: diffAmount,
      diff_pct_vs_base: diffPct,
      missing_count: missingCount,
      unresolved_missing_count: unresolvedMissingCount,
      alternative_count: alternativeCount,
      kept_original_count: keptOriginalCount,
      excluded_count: excludedCount,
      cells,
    });
  }

  // Determine lowest total among base + fully or partially resolved columns (excluding columns with 0 matched/kept total)
  const candidates = [
    { brand_id: source.base_brand_id, brand_name: source.base_brand_name, grand_total: baseTotal, unresolved: 0 },
    ...brandColumns.map((c) => ({
      brand_id: c.brand_id,
      brand_name: c.brand_name,
      grand_total: c.grand_total,
      unresolved: c.unresolved_missing_count,
    })),
  ].filter((c) => c.unresolved === 0 && c.grand_total > 0);

  candidates.sort((a, b) => a.grand_total - b.grand_total);
  const lowest = candidates[0] || null;

    return res.status(200).json({
      source: {
        quotation_id: source.quotation_id,
        quotation_number: source.quotation_number,
        customer_id: source.customer_id,
        brand_id: source.base_brand_id,
        brand_name: source.base_brand_name,
        price_list_id: source.base_price_list_id,
        price_list_name: source.base_price_list_name,
        discount_pct: source.applied_discount_pct,
        grand_total: baseTotal,
      },
      rows: baseRows,
      comparisons: brandColumns,
      target_catalogs: targetCatalogs,
      lowest_quotation: lowest,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Brand comparison failed' });
  } finally {
    // Brand comparison finalized
  }
});

// Save a compared brand column as a separate quotation
router.post('/save-quotation', requireAuth, requirePermission('compare_rates', 'manage_quotations'), (req, res) => {
  const { source_quotation_id, customer_id, brand_id, price_list_id, discount_pct, cells, base_rows, notes } = req.body || {};
  const db = getDb();
  let inTx = false;
  try {
    if (!customer_id || !brand_id || !price_list_id || !Array.isArray(cells) || !Array.isArray(base_rows)) {
      return res.status(400).json({ error: 'Missing required fields to save compared quotation' });
    }

    const settings = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
    const brand = db.prepare('SELECT * FROM brands WHERE id = ?').get(brand_id);

    let subtotalList = 0;
    let grandTotal = 0;
    const itemsToSave = [];

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const base = base_rows[i];
      if (!cell || !base || cell.status === 'missing') continue;

      const resType =
        cell.status === 'kept_original'
          ? 'kept_original'
          : cell.status === 'alternative'
            ? 'alternative'
            : cell.status === 'excluded'
              ? 'excluded'
              : 'standard';

      if (resType === 'excluded') continue;

      const qty = Number(base.quantity);
      const listPrice = roundMoney(cell.list_price || 0);
      const unitDisc = roundMoney(cell.discounted_unit_price || 0);
      const lineTot = roundMoney(unitDisc * qty);

      subtotalList = roundMoney(subtotalList + listPrice * qty);
      grandTotal = roundMoney(grandTotal + lineTot);

      const isShopItem = Boolean(cell.is_shop_item || base.is_shop_item || cell.status === 'shop_item');
      itemsToSave.push({
        sort_order: itemsToSave.length + 1,
        brand_product_id: isShopItem ? null : (cell.brand_product_id || null),
        universal_product_id: isShopItem ? null : (cell.universal_product_id || base.universal_product_id || null),
        is_shop_item: isShopItem ? 1 : 0,
        shop_item_id: isShopItem ? (cell.shop_item_id || base.shop_item_id || null) : null,
        product_name: cell.product_name,
        brand_name: isShopItem ? 'Shop Item' : (cell.brand_name || brand?.name || ''),
        unit: cell.unit || base.unit || 'Pcs',
        quantity: qty,
        list_price: listPrice,
        discount_pct: Number(cell.discount_pct ?? discount_pct ?? 0),
        discounted_unit_price: unitDisc,
        line_total: lineTot,
        resolution_type: resType,
        notes: isShopItem
          ? 'Shop hardware item (shared across brands)'
          : cell.status === 'kept_original'
            ? 'Retained original brand item'
            : cell.status === 'alternative'
              ? 'Selected alternative item'
              : '',
      });
    }

    if (itemsToSave.length === 0) {
      return res.status(400).json({ error: 'Resolve or include at least one item before saving quotation' });
    }

    const totalDisc = roundMoney(Math.max(0, subtotalList - grandTotal));

    db.exec('BEGIN');
    inTx = true;
    const qNum = `${settings.quotation_prefix || 'QTN'}-${settings.next_quotation_number}`;
    db.prepare('UPDATE company_settings SET next_quotation_number = next_quotation_number + 1 WHERE id = 1').run();

    const qInfo = db
      .prepare(
        `INSERT INTO quotations (
          quotation_number, customer_id, brand_id, price_list_id, status, applied_discount_pct,
          subtotal_list_amount, total_discount_amount, grand_total, notes, source_quotation_id, created_by
        ) VALUES (?, ?, ?, ?, 'Draft', ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        qNum,
        customer_id,
        brand_id,
        price_list_id,
        Number(discount_pct ?? 0),
        subtotalList,
        totalDisc,
        grandTotal,
        notes || `Generated from brand comparison (${brand?.name})`,
        source_quotation_id || null,
        req.user.id
      );
    const qId = qInfo.lastInsertRowid;

    const ins = db.prepare(
      `INSERT INTO quotation_items (
        quotation_id, sort_order, brand_product_id, universal_product_id, is_shop_item, shop_item_id, product_name, brand_name, unit,
        quantity, list_price, discount_pct, discounted_unit_price, line_total, resolution_type, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const it of itemsToSave) {
      ins.run(
        qId,
        it.sort_order,
        it.brand_product_id,
        it.universal_product_id,
        it.is_shop_item,
        it.shop_item_id,
        it.product_name,
        it.brand_name,
        it.unit,
        it.quantity,
        it.list_price,
        it.discount_pct,
        it.discounted_unit_price,
        it.line_total,
        it.resolution_type,
        it.notes
      );
    }

    logAudit(req.user, 'SAVE_COMPARED_QUOTATION', 'quotation', qId, `Saved brand comparison quotation ${qNum} for ${brand?.name}`);
    db.exec('COMMIT');
    inTx = false;
    return res.status(201).json({ id: qId, quotation_number: qNum, grand_total: grandTotal });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to save compared quotation' });
  } finally {
    // Save compared quotation finalized
  }
});

// Historical Price Comparison across Price List Versions
router.post('/historical', requireAuth, requirePermission('compare_rates'), (req, res) => {
  try {
    const { price_list_ids } = req.body || {};
    if (!Array.isArray(price_list_ids) || price_list_ids.length < 2) {
      return res.status(400).json({ error: 'Select at least 2 price list versions for historical comparison' });
    }

    const db = getDb();
    let source;
    try {
      source = loadSourceQuotationOrPayload(db, req.body);
    } catch (err) {
      return res.status(404).json({ error: err.message });
    }

  // Load selected price lists ordered chronologically (oldest first)
  const placeholders = price_list_ids.map(() => '?').join(',');
  const versions = db
    .prepare(
      `SELECT pl.*, b.name AS brand_name
       FROM price_lists pl
       JOIN brands b ON b.id = pl.brand_id
       WHERE pl.id IN (${placeholders})
       ORDER BY pl.effective_date ASC, pl.id ASC`
    )
    .all(...price_list_ids);

  if (versions.length < 2) {
    return res.status(400).json({ error: 'Valid price list versions not found' });
  }

  const findPrice = db.prepare('SELECT list_price FROM price_list_items WHERE price_list_id = ? AND brand_product_id = ?');
  const findLatestProductPrice = db.prepare(
    `SELECT pli.list_price
     FROM price_list_items pli
     JOIN price_lists pl2 ON pl2.id = pli.price_list_id
     WHERE pli.brand_product_id = ?
     ORDER BY pl2.effective_date DESC, pl2.id DESC
     LIMIT 1`
  );
  const findBPByUpc = db.prepare('SELECT id FROM brand_products WHERE brand_id = ? AND universal_product_id = ? LIMIT 1');

  const versionResults = versions.map((v) => {
    const discInfo = resolveHistoricalDiscount(db, v.id, source.customer_id);
    let versionTotal = 0;
    let missingItems = 0;

    const itemPrices = source.items.map((it) => {
      if (it.is_shop_item) {
        const unitNet = roundMoney(it.discounted_unit_price ?? calcDiscountedUnitPrice(it.list_price, it.discount_pct ?? 0));
        const lineTotal = roundMoney(unitNet * Number(it.quantity));
        versionTotal = roundMoney(versionTotal + lineTotal);
        return {
          available: true,
          is_shop_item: true,
          list_price: roundMoney(it.list_price),
          discount_pct: Number(it.discount_pct ?? 0),
          discounted_unit_price: unitNet,
          line_total: lineTotal,
        };
      }

      let bpId = it.brand_product_id;
      if (v.brand_id !== source.base_brand_id && it.universal_product_id) {
        const mapped = findBPByUpc.get(v.brand_id, it.universal_product_id);
        bpId = mapped?.id || null;
      }

      const priceRow = bpId ? findPrice.get(v.id, bpId) : null;
      if (!priceRow) {
        missingItems += 1;
        return {
          available: false,
          list_price: null,
          discount_pct: discInfo.discount_pct,
          discounted_unit_price: null,
          line_total: null,
        };
      }

      const unitNet = calcDiscountedUnitPrice(priceRow.list_price, discInfo.discount_pct);
      const lineTotal = roundMoney(unitNet * Number(it.quantity));
      versionTotal = roundMoney(versionTotal + lineTotal);

      return {
        available: true,
        list_price: priceRow.list_price,
        discount_pct: discInfo.discount_pct,
        discounted_unit_price: unitNet,
        line_total: lineTotal,
      };
    });

    return {
      price_list_id: v.id,
      price_list_name: v.name,
      effective_date: v.effective_date,
      brand_name: v.brand_name,
      discount_pct: discInfo.discount_pct,
      discount_source: discInfo.source,
      grand_total: versionTotal,
      missing_items: missingItems,
      itemPrices,
    };
  });

  // Compute deltas against baseline (first chronological version) and previous version
  const baseline = versionResults[0];
  const latest = versionResults[versionResults.length - 1];

  const enrichedVersions = versionResults.map((v, vIdx) => {
    const diffFromBaseline = roundMoney(v.grand_total - baseline.grand_total);
    const diffPctFromBaseline = baseline.grand_total > 0 ? roundMoney((diffFromBaseline / baseline.grand_total) * 100) : 0;
    const prev = vIdx > 0 ? versionResults[vIdx - 1] : null;
    const diffFromPrev = prev ? roundMoney(v.grand_total - prev.grand_total) : 0;
    return {
      ...v,
      diff_from_baseline: diffFromBaseline,
      diff_pct_from_baseline: diffPctFromBaseline,
      diff_from_prev: diffFromPrev,
    };
  });

  const itemRows = source.items.map((it, idx) => {
    const firstCell = versionResults[0].itemPrices[idx];
    const lastCell = versionResults[versionResults.length - 1].itemPrices[idx];
    let overallDelta = null;
    let overallDeltaPct = null;
    let trend = 'unchanged';
    if (firstCell?.available && lastCell?.available) {
      overallDelta = roundMoney(lastCell.line_total - firstCell.line_total);
      overallDeltaPct = firstCell.line_total > 0 ? roundMoney((overallDelta / firstCell.line_total) * 100) : 0;
      trend = overallDelta > 0.01 ? 'increased' : overallDelta < -0.01 ? 'decreased' : 'unchanged';
    } else if (!firstCell?.available || !lastCell?.available) {
      trend = 'unavailable';
    }

    return {
      product_name: it.product_name,
      upc: it.upc || null,
      unit: it.unit || 'Pcs',
      quantity: Number(it.quantity),
      cells: versionResults.map((v) => v.itemPrices[idx]),
      overall_delta: overallDelta,
      overall_delta_pct: overallDeltaPct,
      trend,
    };
  });

    return res.status(200).json({
      source: {
        quotation_id: source.quotation_id,
        quotation_number: source.quotation_number,
        brand_id: source.base_brand_id,
        brand_name: source.base_brand_name,
        customer_id: source.customer_id,
      },
      versions: enrichedVersions,
      items: itemRows,
      net_change: roundMoney(latest.grand_total - baseline.grand_total),
      net_change_pct: baseline.grand_total > 0 ? roundMoney(((latest.grand_total - baseline.grand_total) / baseline.grand_total) * 100) : 0,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Historical comparison failed' });
  } finally {
    // Historical comparison finalized
  }
});

export default router;
