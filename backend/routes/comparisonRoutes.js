import express from 'express';
import { col, insertDoc, insertManyDocs, logAudit, nowSqlDate } from '../db.js';
import { requireAuth, requirePermission } from '../middleware.js';
import { calcDiscountedUnitPrice, resolveCurrentDiscount, resolveHistoricalDiscount, roundMoney } from '../pricingHelper.js';

const router = express.Router();

async function incrementQuotationNumber() {
  const settings = (await col('company_settings').findOne({ id: 1 }, { projection: { _id: 0 } })) || {};
  const seq = Number(settings.next_quotation_number || 1001);
  await col('company_settings').updateOne({ id: 1 }, { $inc: { next_quotation_number: 1 } });
  return { settings, number: seq };
}

async function loadSourceQuotationOrPayload(body) {
  if (body.quotation_id) {
    const qId = Number(body.quotation_id);
    const q = await col('quotations').findOne({ id: qId }, { projection: { _id: 0 } });
    if (!q) throw new Error('Source quotation not found');

    const [brand, pl, rawItems] = await Promise.all([
      col('brands').findOne({ id: q.brand_id }, { projection: { _id: 0, id: 1, name: 1, code: 1 } }),
      col('price_lists').findOne({ id: q.price_list_id }, { projection: { _id: 0, id: 1, name: 1, effective_date: 1 } }),
      col('quotation_items')
        .find({ quotation_id: qId, resolution_type: { $ne: 'excluded' } }, { projection: { _id: 0 } })
        .sort({ sort_order: 1, id: 1 })
        .toArray(),
    ]);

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

    return {
      quotation_id: q.id,
      quotation_number: q.quotation_number,
      customer_id: q.customer_id,
      base_brand_id: q.brand_id,
      base_brand_name: brand?.name || '',
      base_price_list_id: q.price_list_id,
      base_price_list_name: pl?.name || '',
      applied_discount_pct: q.applied_discount_pct,
      items,
    };
  }

  const [brand, pl] = await Promise.all([
    col('brands').findOne({ id: Number(body.base_brand_id) }, { projection: { _id: 0, id: 1, name: 1, code: 1 } }),
    col('price_lists').findOne({ id: Number(body.base_price_list_id) }, { projection: { _id: 0, id: 1, name: 1, effective_date: 1 } }),
  ]);
  if (!brand || !pl) throw new Error('Base brand and price list are required');

  const resolved = await resolveCurrentDiscount(null, body.customer_id, brand.id);
  return {
    quotation_id: null,
    quotation_number: 'Unsaved Draft',
    customer_id: body.customer_id ? Number(body.customer_id) : null,
    base_brand_id: brand.id,
    base_brand_name: brand.name,
    base_price_list_id: pl.id,
    base_price_list_name: pl.name,
    applied_discount_pct: body.applied_discount_pct ?? resolved.discount_pct,
    items: body.items || [],
  };
}

// Brand-to-Brand Comparison
router.post('/brand-to-brand', requireAuth, requirePermission('compare_rates'), async (req, res) => {
  try {
    const { targets, resolutions = {} } = req.body || {};
    if (!Array.isArray(targets) || targets.length === 0) {
      return res.status(400).json({ error: 'Select at least one target brand to compare' });
    }

    let source;
    try {
      source = await loadSourceQuotationOrPayload(req.body);
    } catch (err) {
      return res.status(404).json({ error: err.message });
    }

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

    const targetBrandIds = [...new Set(targets.map((t) => Number(t.brand_id)).filter(Boolean))];
    const [allTargetBrands, allTargetPLs, allTargetBPs, allUpcs] = await Promise.all([
      col('brands').find({ id: { $in: targetBrandIds } }, { projection: { _id: 0, id: 1, name: 1, code: 1, default_discount_pct: 1 } }).toArray(),
      col('price_lists').find({ brand_id: { $in: targetBrandIds } }, { projection: { _id: 0, id: 1, brand_id: 1, name: 1, effective_date: 1 } }).sort({ effective_date: -1, id: -1 }).toArray(),
      col('brand_products').find({ brand_id: { $in: targetBrandIds } }, { projection: { _id: 0 } }).toArray(),
      col('universal_products').find({}, { projection: { _id: 0, id: 1, upc: 1, name: 1 } }).toArray(),
    ]);

    const brandMap = new Map(allTargetBrands.map((b) => [b.id, b]));
    const plById = new Map(allTargetPLs.map((p) => [p.id, p]));
    const upcMap = new Map(allUpcs.map((u) => [u.id, u]));

    const allPlIds = allTargetPLs.map((p) => p.id);
    const allPlItems = allPlIds.length
      ? await col('price_list_items').find({ price_list_id: { $in: allPlIds } }, { projection: { _id: 0, price_list_id: 1, brand_product_id: 1, list_price: 1 } }).toArray()
      : [];

    const priceByPlAndBp = new Map();
    for (const pli of allPlItems) {
      priceByPlAndBp.set(`${pli.price_list_id}:${pli.brand_product_id}`, Number(pli.list_price));
    }

    const plRankMap = new Map(allTargetPLs.map((p, idx) => [p.id, idx]));
    const latestPriceByBp = new Map();
    for (const pli of allPlItems) {
      const rank = plRankMap.get(Number(pli.price_list_id)) ?? 999999;
      const prev = latestPriceByBp.get(Number(pli.brand_product_id));
      if (!prev || rank < prev.rank) {
        latestPriceByBp.set(Number(pli.brand_product_id), { list_price: Number(pli.list_price), rank });
      }
    }

    const brandColumns = [];
    const targetCatalogs = {};

    for (const t of targets) {
      const brand = brandMap.get(Number(t.brand_id));
      if (!brand) continue;

      let plId = t.price_list_id ? Number(t.price_list_id) : null;
      if (!plId) {
        const latest = allTargetPLs.find((p) => Number(p.brand_id) === Number(brand.id));
        plId = latest?.id || null;
      }
      const pl = plId ? plById.get(plId) || null : null;
      const discInfo = await resolveCurrentDiscount(null, source.customer_id, brand.id);

      const brandBPs = allTargetBPs.filter((bp) => Number(bp.brand_id) === Number(brand.id));
      const bpByIdMap = new Map(brandBPs.map((bp) => [bp.id, bp]));
      const activeByUpc = new Map();
      for (const bp of brandBPs) {
        if (bp.is_active === 1 && bp.universal_product_id && !activeByUpc.has(bp.universal_product_id)) {
          activeByUpc.set(bp.universal_product_id, bp);
        }
      }

      const catalogEntries = [];
      for (const bp of brandBPs) {
        if (bp.is_active !== 1) continue;
        const selectedPrice = pl ? priceByPlAndBp.get(`${pl.id}:${bp.id}`) : undefined;
        const fallbackPrice = latestPriceByBp.get(bp.id)?.list_price;
        const effectivePrice = selectedPrice !== undefined ? selectedPrice : fallbackPrice;
        if (effectivePrice === undefined || effectivePrice === null) continue;
        const u = bp.universal_product_id ? upcMap.get(bp.universal_product_id) : null;
        catalogEntries.push({
          brand_product_id: bp.id,
          brand_product_name: bp.brand_product_name,
          brand_sku: bp.brand_sku,
          size: bp.size,
          specification: bp.specification,
          unit: bp.unit,
          universal_product_id: bp.universal_product_id,
          upc: u?.upc || null,
          list_price: effectivePrice,
        });
      }
      catalogEntries.sort((a, b) => (a.brand_product_name || '').localeCompare(b.brand_product_name || ''));
      targetCatalogs[brand.id] = catalogEntries;

      let colTotal = 0;
      let missingCount = 0;
      let unresolvedMissingCount = 0;
      let alternativeCount = 0;
      let keptOriginalCount = 0;
      let excludedCount = 0;

      const cells = baseRows.map((row) => {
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
          const altBP = bpByIdMap.get(Number(userRes.alternative_brand_product_id));
          let altPrice = altBP && pl ? priceByPlAndBp.get(`${pl.id}:${altBP.id}`) : undefined;
          if (altBP && altPrice === undefined) {
            altPrice = latestPriceByBp.get(altBP.id)?.list_price;
          }
          if (altBP && altPrice !== undefined) {
            alternativeCount += 1;
            const unitNet = calcDiscountedUnitPrice(altPrice, discInfo.discount_pct);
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
              list_price: altPrice,
              discount_pct: discInfo.discount_pct,
              discounted_unit_price: unitNet,
              line_total: lineTotal,
              diff_vs_base: roundMoney(lineTotal - row.line_total),
            };
          }
        }

        const equiv = row.universal_product_id ? activeByUpc.get(Number(row.universal_product_id)) : null;
        let priceVal = equiv && pl ? priceByPlAndBp.get(`${pl.id}:${equiv.id}`) : undefined;
        if (equiv && priceVal === undefined) {
          priceVal = latestPriceByBp.get(equiv.id)?.list_price;
        }

        if (equiv && priceVal !== undefined) {
          const unitNet = calcDiscountedUnitPrice(priceVal, discInfo.discount_pct);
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
            list_price: priceVal,
            discount_pct: discInfo.discount_pct,
            discounted_unit_price: unitNet,
            line_total: lineTotal,
            diff_vs_base: roundMoney(lineTotal - row.line_total),
          };
        }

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
router.post('/save-quotation', requireAuth, requirePermission('compare_rates', 'manage_quotations'), async (req, res) => {
  const { source_quotation_id, customer_id, brand_id, price_list_id, discount_pct, cells, base_rows, notes } = req.body || {};
  try {
    if (!customer_id || !brand_id || !price_list_id || !Array.isArray(cells) || !Array.isArray(base_rows)) {
      return res.status(400).json({ error: 'Missing required fields to save compared quotation' });
    }

    const brand = await col('brands').findOne({ id: Number(brand_id) }, { projection: { _id: 0 } });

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
        brand_product_id: isShopItem ? null : (cell.brand_product_id ? Number(cell.brand_product_id) : null),
        universal_product_id: isShopItem ? null : (cell.universal_product_id || base.universal_product_id ? Number(cell.universal_product_id || base.universal_product_id) : null),
        is_shop_item: isShopItem ? 1 : 0,
        shop_item_id: isShopItem ? (cell.shop_item_id || base.shop_item_id ? Number(cell.shop_item_id || base.shop_item_id) : null) : null,
        product_name: cell.product_name,
        brand_name: isShopItem ? 'Shop Item' : (cell.brand_name || brand?.name || ''),
        unit: cell.unit || base.unit || 'Pcs',
        quantity: qty,
        list_price: listPrice,
        discount_pct: Number(cell.discount_pct ?? discount_pct ?? 0),
        discounted_unit_price: unitDisc,
        line_total: lineTot,
        is_manual_price: 0,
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
    const { settings, number: seqNum } = await incrementQuotationNumber();
    const qNum = `${settings.quotation_prefix || 'QTN'}-${seqNum}`;
    const now = nowSqlDate();

    const { id: qId } = await insertDoc('quotations', {
      quotation_number: qNum,
      customer_id: Number(customer_id),
      brand_id: Number(brand_id),
      price_list_id: Number(price_list_id),
      status: 'Draft',
      applied_discount_pct: Number(discount_pct ?? 0),
      subtotal_list_amount: subtotalList,
      total_discount_amount: totalDisc,
      grand_total: grandTotal,
      notes: notes || `Generated from brand comparison (${brand?.name})`,
      valid_until: '',
      source_quotation_id: source_quotation_id ? Number(source_quotation_id) : null,
      walkin_name: '',
      walkin_phone: '',
      created_by: req.user.id,
      created_at: now,
      updated_at: now,
    });

    await insertManyDocs(
      'quotation_items',
      itemsToSave.map((it) => ({ quotation_id: qId, ...it }))
    );

    await logAudit(req.user, 'SAVE_COMPARED_QUOTATION', 'quotation', qId, `Saved brand comparison quotation ${qNum} for ${brand?.name}`);
    return res.status(201).json({ id: qId, quotation_number: qNum, grand_total: grandTotal });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to save compared quotation' });
  } finally {
    // Save compared quotation finalized
  }
});

// Historical Price Comparison across Price List Versions
router.post('/historical', requireAuth, requirePermission('compare_rates'), async (req, res) => {
  try {
    const { price_list_ids } = req.body || {};
    if (!Array.isArray(price_list_ids) || price_list_ids.length < 2) {
      return res.status(400).json({ error: 'Select at least 2 price list versions for historical comparison' });
    }

    let source;
    try {
      source = await loadSourceQuotationOrPayload(req.body);
    } catch (err) {
      return res.status(404).json({ error: err.message });
    }

    const numericPlIds = price_list_ids.map((x) => Number(x));
    const [versionsRaw, allBrands, plItemsRaw, allBPs] = await Promise.all([
      col('price_lists').find({ id: { $in: numericPlIds } }, { projection: { _id: 0 } }).sort({ effective_date: 1, id: 1 }).toArray(),
      col('brands').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
      col('price_list_items').find({ price_list_id: { $in: numericPlIds } }, { projection: { _id: 0 } }).toArray(),
      col('brand_products').find({}, { projection: { _id: 0, id: 1, brand_id: 1, universal_product_id: 1 } }).toArray(),
    ]);

    if (versionsRaw.length < 2) {
      return res.status(400).json({ error: 'Valid price list versions not found' });
    }

    const brandMap = new Map(allBrands.map((b) => [b.id, b.name]));
    const versions = versionsRaw.map((v) => ({ ...v, brand_name: brandMap.get(v.brand_id) || '' }));
    const priceByPlAndBp = new Map(plItemsRaw.map((pli) => [`${pli.price_list_id}:${pli.brand_product_id}`, Number(pli.list_price)]));
    const bpByBrandAndUpc = new Map();
    for (const bp of allBPs) {
      if (bp.universal_product_id && !bpByBrandAndUpc.has(`${bp.brand_id}:${bp.universal_product_id}`)) {
        bpByBrandAndUpc.set(`${bp.brand_id}:${bp.universal_product_id}`, bp.id);
      }
    }

    const versionResults = [];
    for (const v of versions) {
      const discInfo = await resolveHistoricalDiscount(null, v.id, source.customer_id);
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
          bpId = bpByBrandAndUpc.get(`${v.brand_id}:${it.universal_product_id}`) || null;
        }

        const priceVal = bpId ? priceByPlAndBp.get(`${v.id}:${bpId}`) : undefined;
        if (priceVal === undefined) {
          missingItems += 1;
          return {
            available: false,
            list_price: null,
            discount_pct: discInfo.discount_pct,
            discounted_unit_price: null,
            line_total: null,
          };
        }

        const unitNet = calcDiscountedUnitPrice(priceVal, discInfo.discount_pct);
        const lineTotal = roundMoney(unitNet * Number(it.quantity));
        versionTotal = roundMoney(versionTotal + lineTotal);

        return {
          available: true,
          list_price: priceVal,
          discount_pct: discInfo.discount_pct,
          discounted_unit_price: unitNet,
          line_total: lineTotal,
        };
      });

      versionResults.push({
        price_list_id: v.id,
        price_list_name: v.name,
        effective_date: v.effective_date,
        brand_name: v.brand_name,
        discount_pct: discInfo.discount_pct,
        discount_source: discInfo.source,
        grand_total: versionTotal,
        missing_items: missingItems,
        itemPrices,
      });
    }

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
