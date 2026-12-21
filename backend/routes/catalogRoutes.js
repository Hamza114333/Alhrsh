import express from 'express';
import { col, findAll, insertDoc, insertManyDocs, logAudit, updateDoc, escapeRegex } from '../db.js';
import { requireAuth, requirePermission } from '../middleware.js';

const router = express.Router();

// ==================== CATEGORIES ====================
router.get('/categories', requireAuth, async (_req, res) => {
  try {
    const categories = await findAll('categories', { is_active: { $ne: 0 } }, { parent_type: 1, name: 1 });
    return res.status(200).json({ categories });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load categories' });
  } finally {
    // Categories query finalized
  }
});

router.post('/categories', requireAuth, requirePermission('add_items'), async (req, res) => {
  try {
    const { name, parent_type, description } = req.body || {};
    if (!name || !['Sanitary', 'Electrical', 'General'].includes(parent_type)) {
      return res.status(400).json({ error: 'Category name and parent_type (Sanitary, Electrical, General) required' });
    }
    const created = await insertDoc('categories', {
      name: name.trim(),
      parent_type,
      description: description || '',
      is_active: 1,
    });
    await logAudit(req.user, 'CREATE_CATEGORY', 'category', created.id, `Created category ${name}`);
    return res.status(201).json({ id: created.id });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create category' });
  } finally {
    // Create category finalized
  }
});

// ==================== BRANDS ====================
router.get('/brands', requireAuth, async (req, res) => {
  try {
    const includeInactive = req.query.includeInactive === '1';
    const [rawBrands, products, lines, priceLists] = await Promise.all([
      findAll('brands', includeInactive ? {} : { is_active: 1 }, { name: 1 }),
      findAll('brand_products', { is_active: 1 }),
      findAll('brand_product_lines', { is_active: 1 }),
      findAll('price_lists', {}, { effective_date: -1, id: -1 }),
    ]);

    const prodCountByBrand = new Map();
    for (const p of products) prodCountByBrand.set(p.brand_id, (prodCountByBrand.get(p.brand_id) || 0) + 1);
    const lineCountByBrand = new Map();
    for (const l of lines) lineCountByBrand.set(l.brand_id, (lineCountByBrand.get(l.brand_id) || 0) + 1);
    const plCountByBrand = new Map();
    const latestPlByBrand = new Map();
    for (const pl of priceLists) {
      plCountByBrand.set(pl.brand_id, (plCountByBrand.get(pl.brand_id) || 0) + 1);
      if (!latestPlByBrand.has(pl.brand_id)) latestPlByBrand.set(pl.brand_id, pl);
    }

    const brands = rawBrands.map((b) => {
      const latest = latestPlByBrand.get(b.id);
      return {
        ...b,
        product_count: prodCountByBrand.get(b.id) || 0,
        product_line_count: lineCountByBrand.get(b.id) || 0,
        price_list_count: plCountByBrand.get(b.id) || 0,
        latest_price_list_name: latest?.name || null,
        latest_price_list_id: latest?.id || null,
      };
    });
    return res.status(200).json({ brands });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load brands' });
  } finally {
    // List brands finalized
  }
});

router.post('/brands', requireAuth, requirePermission('add_items'), async (req, res) => {
  try {
    const { name, code, description, contact_info, default_discount_pct, product_lines } = req.body || {};
    if (!name || !code) {
      return res.status(400).json({ error: 'Brand name and code are required' });
    }
    const disc = Number(default_discount_pct ?? 0);
    if (Number.isNaN(disc) || disc < 0 || disc > 100) {
      return res.status(400).json({ error: 'Default discount must be between 0 and 100' });
    }
    const exists = await col('brands').findOne({
      $or: [
        { name: { $regex: `^${escapeRegex(name.trim())}$`, $options: 'i' } },
        { code: { $regex: `^${escapeRegex(code.trim())}$`, $options: 'i' } },
      ],
    });
    if (exists) return res.status(409).json({ error: 'Brand name or code already exists' });

    const createdBrand = await insertDoc('brands', {
      name: name.trim(),
      code: code.trim().toUpperCase(),
      description: description || '',
      contact_info: contact_info || '',
      default_discount_pct: disc,
      is_active: 1,
    });

    const lineNames = Array.isArray(product_lines)
      ? product_lines.map((s) => String(s || '').trim()).filter(Boolean)
      : typeof product_lines === 'string'
        ? product_lines.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
    const linesToInsert = lineNames.length > 0 ? [...new Set(lineNames)] : ['General Products'];
    await insertManyDocs(
      'brand_product_lines',
      linesToInsert.map((ln) => ({
        brand_id: createdBrand.id,
        name: ln,
        description: `${name.trim()} - ${ln}`,
        is_active: 1,
      }))
    );

    await logAudit(req.user, 'CREATE_BRAND', 'brand', createdBrand.id, `Added brand ${name} (${disc}% default discount)`);
    return res.status(201).json({ id: createdBrand.id });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create brand' });
  } finally {
    // Create brand finalized
  }
});

router.put('/brands/:id', requireAuth, requirePermission('edit_items'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, code, description, contact_info, default_discount_pct, is_active } = req.body || {};
    const existing = await col('brands').findOne({ id });
    if (!existing) return res.status(404).json({ error: 'Brand not found' });

    const disc = default_discount_pct !== undefined ? Number(default_discount_pct) : existing.default_discount_pct;
    if (Number.isNaN(disc) || disc < 0 || disc > 100) {
      return res.status(400).json({ error: 'Default discount must be between 0 and 100' });
    }

    await updateDoc('brands', { id }, {
      name: name !== undefined ? name.trim() : existing.name,
      code: code !== undefined ? code.trim().toUpperCase() : existing.code,
      description: description !== undefined ? description : existing.description,
      contact_info: contact_info !== undefined ? contact_info : existing.contact_info,
      default_discount_pct: disc,
      is_active: is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
    });

    await logAudit(req.user, 'UPDATE_BRAND', 'brand', id, `Updated brand ${name || existing.name} (discount: ${disc}%)`, {
      previous_discount: existing.default_discount_pct,
      new_discount: disc,
    });
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update brand' });
  } finally {
    // Update brand finalized
  }
});

router.delete('/brands/:id', requireAuth, requirePermission('delete_items'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await col('brands').findOne({ id });
    if (!existing) return res.status(404).json({ error: 'Brand not found' });

    await updateDoc('brands', { id }, { is_active: 0 });
    await logAudit(req.user, 'DEACTIVATE_BRAND', 'brand', id, `Deactivated brand ${existing.name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to delete brand' });
  } finally {
    // Delete brand finalized
  }
});

// ==================== BRAND PRODUCT LINES ====================
router.get('/product-lines', requireAuth, async (req, res) => {
  try {
    const brandId = req.query.brand_id ? Number(req.query.brand_id) : null;
    const includeInactive = req.query.includeInactive === '1';

    const [allLines, allBrands, allProducts, allPriceLists] = await Promise.all([
      findAll('brand_product_lines', brandId ? { brand_id: brandId } : {}, { id: 1 }),
      findAll('brands', {}),
      findAll('brand_products', { is_active: 1 }),
      findAll('price_lists', {}, { effective_date: -1, id: -1 }),
    ]);

    const brandMap = new Map(allBrands.map((b) => [b.id, b]));
    const prodCountByLine = new Map();
    for (const p of allProducts) {
      if (p.product_line_id) prodCountByLine.set(p.product_line_id, (prodCountByLine.get(p.product_line_id) || 0) + 1);
    }
    const plCountByLine = new Map();
    const latestPlByLine = new Map();
    for (const pl of allPriceLists) {
      if (pl.product_line_id) {
        plCountByLine.set(pl.product_line_id, (plCountByLine.get(pl.product_line_id) || 0) + 1);
        if (!latestPlByLine.has(pl.product_line_id)) latestPlByLine.set(pl.product_line_id, pl);
      }
    }

    const product_lines = allLines
      .filter((l) => {
        const b = brandMap.get(l.brand_id);
        if (!b) return false;
        if (!includeInactive && (!l.is_active || !b.is_active)) return false;
        return true;
      })
      .map((l) => {
        const b = brandMap.get(l.brand_id);
        const latest = latestPlByLine.get(l.id);
        return {
          ...l,
          brand_name: b?.name || '',
          brand_code: b?.code || '',
          product_count: prodCountByLine.get(l.id) || 0,
          price_list_count: plCountByLine.get(l.id) || 0,
          latest_price_list_name: latest?.name || null,
          latest_effective_date: latest?.effective_date || null,
          latest_price_list_id: latest?.id || null,
        };
      })
      .sort((a, b) => a.brand_name.localeCompare(b.brand_name) || a.id - b.id);

    return res.status(200).json({ product_lines });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load product lines' });
  } finally {
    // List product lines finalized
  }
});

router.post('/product-lines', requireAuth, requirePermission('add_items'), async (req, res) => {
  try {
    const { brand_id, name, description } = req.body || {};
    if (!brand_id || !name || !name.trim()) {
      return res.status(400).json({ error: 'Brand and Product Line name are required' });
    }
    const bId = Number(brand_id);
    const brand = await col('brands').findOne({ id: bId });
    if (!brand) return res.status(404).json({ error: 'Brand not found' });

    const existing = await col('brand_product_lines').findOne({
      brand_id: bId,
      name: { $regex: `^${escapeRegex(name.trim())}$`, $options: 'i' },
    });
    if (existing) {
      if (existing.is_active === 1) {
        return res.status(409).json({ error: `"${name.trim()}" already exists under ${brand.name}` });
      }
      await updateDoc('brand_product_lines', { id: existing.id }, {
        is_active: 1,
        name: name.trim(),
        description: description ?? existing.description ?? '',
      });
      await logAudit(req.user, 'REACTIVATE_PRODUCT_LINE', 'brand_product_line', existing.id, `Reactivated product line "${name.trim()}" for ${brand.name}`);
      return res.status(201).json({ id: existing.id });
    }

    const created = await insertDoc('brand_product_lines', {
      brand_id: bId,
      name: name.trim(),
      description: description || '',
      is_active: 1,
    });
    await logAudit(req.user, 'CREATE_PRODUCT_LINE', 'brand_product_line', created.id, `Added product line "${name.trim()}" under ${brand.name}`);
    return res.status(201).json({ id: created.id });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create product line' });
  } finally {
    // Create product line finalized
  }
});

router.put('/product-lines/:id', requireAuth, requirePermission('edit_items'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, description, is_active } = req.body || {};
    const existing = await col('brand_product_lines').findOne({ id });
    if (!existing) return res.status(404).json({ error: 'Product line not found' });

    const cleanName = name !== undefined ? name.trim() : existing.name;
    if (!cleanName) return res.status(400).json({ error: 'Product line name cannot be empty' });

    const dup = await col('brand_product_lines').findOne({
      brand_id: existing.brand_id,
      name: { $regex: `^${escapeRegex(cleanName)}$`, $options: 'i' },
      id: { $ne: id },
    });
    if (dup) return res.status(409).json({ error: 'Another product line with that name already exists for this brand' });

    await updateDoc('brand_product_lines', { id }, {
      name: cleanName,
      description: description !== undefined ? description : existing.description,
      is_active: is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
    });
    await logAudit(req.user, 'UPDATE_PRODUCT_LINE', 'brand_product_line', id, `Updated product line "${cleanName}"`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update product line' });
  } finally {
    // Update product line finalized
  }
});

router.delete('/product-lines/:id', requireAuth, requirePermission('delete_items'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await col('brand_product_lines').findOne({ id });
    if (!existing) return res.status(404).json({ error: 'Product line not found' });

    await updateDoc('brand_product_lines', { id }, { is_active: 0 });
    await logAudit(req.user, 'DEACTIVATE_PRODUCT_LINE', 'brand_product_line', id, `Deactivated product line "${existing.name}"`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to delete product line' });
  } finally {
    // Delete product line finalized
  }
});

// ==================== UNIVERSAL PRODUCTS (UPC) ====================
router.get('/universal-products', requireAuth, async (req, res) => {
  try {
    const q = (req.query.q || '').trim().toLowerCase();
    const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
    const includeMatrix = req.query.matrix === '1';

    const upFilter = { is_active: { $ne: 0 } };
    if (categoryId) upFilter.category_id = categoryId;

    const [rawUpcs, categories] = await Promise.all([
      findAll('universal_products', upFilter, { upc: 1 }),
      findAll('categories', {}),
    ]);
    const catMap = new Map(categories.map((c) => [c.id, c]));

    const universalProducts = rawUpcs
      .filter((up) => {
        if (!q) return true;
        return (
          (up.upc || '').toLowerCase().includes(q) ||
          (up.name || '').toLowerCase().includes(q) ||
          (up.size || '').toLowerCase().includes(q) ||
          (up.angle_or_spec || '').toLowerCase().includes(q)
        );
      })
      .map((up) => {
        const c = catMap.get(up.category_id);
        return {
          ...up,
          category_name: c?.name || null,
          category_type: c?.parent_type || null,
        };
      });

    if (!includeMatrix) {
      return res.status(200).json({ universal_products: universalProducts });
    }

    const [brands, allPriceLists, allBrandProducts, allPlItems] = await Promise.all([
      findAll('brands', { is_active: 1 }, { name: 1 }),
      findAll('price_lists', {}, { effective_date: -1, id: -1 }),
      findAll('brand_products', { is_active: 1, universal_product_id: { $ne: null } }),
      findAll('price_list_items', {}),
    ]);

    const latestPlMap = new Map();
    for (const pl of allPriceLists) {
      if (!latestPlMap.has(pl.brand_id)) latestPlMap.set(pl.brand_id, pl);
    }

    const priceByPlAndBp = new Map();
    for (const pli of allPlItems) {
      priceByPlAndBp.set(`${pli.price_list_id}::${pli.brand_product_id}`, pli.list_price);
    }

    const bpByUpcAndBrand = new Map();
    for (const bp of allBrandProducts) {
      bpByUpcAndBrand.set(`${bp.universal_product_id}::${bp.brand_id}`, bp);
    }

    const matrix = universalProducts.map((up) => {
      const brandMap = {};
      for (const b of brands) {
        const bp = bpByUpcAndBrand.get(`${up.id}::${b.id}`);
        if (!bp) {
          brandMap[b.id] = { available: false };
        } else {
          const pl = latestPlMap.get(b.id);
          const listPrice = pl ? priceByPlAndBp.get(`${pl.id}::${bp.id}`) ?? null : null;
          const disc = b.default_discount_pct;
          const netPrice = listPrice !== null ? Math.round(listPrice * (1 - disc / 100) * 100) / 100 : null;
          brandMap[b.id] = {
            available: true,
            brand_product_id: bp.id,
            brand_product_name: bp.brand_product_name,
            brand_sku: bp.brand_sku,
            price_list_name: pl?.name || null,
            list_price: listPrice,
            discount_pct: disc,
            net_price: netPrice,
          };
        }
      }
      return { ...up, brands: brandMap };
    });

    return res.status(200).json({ universal_products: matrix, brands });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load universal products' });
  } finally {
    // Universal products query finalized
  }
});

router.post('/universal-products', requireAuth, requirePermission('add_items'), async (req, res) => {
  try {
    const { upc, name, category_id, size, angle_or_spec, material, unit, description } = req.body || {};
    if (!upc || !name) {
      return res.status(400).json({ error: 'Universal Code (UPC) and Product Name are required' });
    }
    const exists = await col('universal_products').findOne({
      upc: { $regex: `^${escapeRegex(upc.trim())}$`, $options: 'i' },
    });
    if (exists) return res.status(409).json({ error: 'Universal Product Code already exists' });

    const created = await insertDoc('universal_products', {
      upc: upc.trim().toUpperCase(),
      name: name.trim(),
      category_id: category_id ? Number(category_id) : null,
      size: size || '',
      angle_or_spec: angle_or_spec || '',
      material: material || '',
      unit: unit || 'Pcs',
      description: description || '',
      is_active: 1,
    });
    await logAudit(req.user, 'CREATE_UPC', 'universal_product', created.id, `Created UPC ${upc.toUpperCase()} (${name})`);
    return res.status(201).json({ id: created.id });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create universal product' });
  } finally {
    // Create UPC finalized
  }
});

router.put('/universal-products/:id', requireAuth, requirePermission('edit_items'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { upc, name, category_id, size, angle_or_spec, material, unit, description, is_active } = req.body || {};
    const existing = await col('universal_products').findOne({ id });
    if (!existing) return res.status(404).json({ error: 'Universal product not found' });

    await updateDoc('universal_products', { id }, {
      upc: upc ? upc.trim().toUpperCase() : existing.upc,
      name: name ? name.trim() : existing.name,
      category_id: category_id !== undefined ? (category_id ? Number(category_id) : null) : existing.category_id,
      size: size !== undefined ? size : existing.size,
      angle_or_spec: angle_or_spec !== undefined ? angle_or_spec : existing.angle_or_spec,
      material: material !== undefined ? material : existing.material,
      unit: unit !== undefined ? unit : existing.unit,
      description: description !== undefined ? description : existing.description,
      is_active: is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
    });
    await logAudit(req.user, 'UPDATE_UPC', 'universal_product', id, `Updated UPC ${upc || existing.upc}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update universal product' });
  } finally {
    // Update UPC finalized
  }
});

// ==================== BRAND PRODUCTS ====================
router.get('/products', requireAuth, async (req, res) => {
  try {
    const brandId = req.query.brand_id ? Number(req.query.brand_id) : null;
    const productLineId = req.query.product_line_id ? Number(req.query.product_line_id) : null;
    const priceListId = req.query.price_list_id ? Number(req.query.price_list_id) : null;
    const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
    const q = (req.query.q || '').trim().toLowerCase();
    const unlinkedOnly = req.query.unlinked === '1';
    const includeInactive = req.query.includeInactive === '1';

    const bpFilter = {};
    if (!includeInactive) bpFilter.is_active = 1;
    if (brandId) bpFilter.brand_id = brandId;
    if (productLineId) bpFilter.product_line_id = productLineId;
    if (categoryId) bpFilter.category_id = categoryId;
    if (unlinkedOnly) bpFilter.universal_product_id = null;

    const [rawProducts, brands, lines, upcs, categories, allPriceLists, allPlItems] = await Promise.all([
      findAll('brand_products', bpFilter),
      findAll('brands', {}),
      findAll('brand_product_lines', {}),
      findAll('universal_products', {}),
      findAll('categories', {}),
      findAll('price_lists', {}, { effective_date: -1, id: -1 }),
      findAll('price_list_items', {}),
    ]);

    const brandMap = new Map(brands.map((b) => [b.id, b]));
    const lineMap = new Map(lines.map((l) => [l.id, l]));
    const upcMap = new Map(upcs.map((u) => [u.id, u]));
    const catMap = new Map(categories.map((c) => [c.id, c]));

    let validPriceListId = priceListId || null;
    if (validPriceListId && brandId) {
      const plObj = allPriceLists.find((p) => p.id === validPriceListId);
      if (!plObj || Number(plObj.brand_id) !== Number(brandId)) {
        validPriceListId = null;
      }
    }

    const latestPlByKey = new Map();
    const getPlIdForProduct = (p) => {
      if (validPriceListId && (!brandId || Number(brandId) === Number(p.brand_id))) {
        return validPriceListId;
      }
      const cacheKey = `${p.brand_id}:${p.product_line_id || 0}`;
      if (!latestPlByKey.has(cacheKey)) {
        let row = null;
        if (p.product_line_id) {
          row = allPriceLists.find((pl) => pl.brand_id === p.brand_id && pl.product_line_id === p.product_line_id) || null;
        }
        if (!row) {
          row = allPriceLists.find((pl) => pl.brand_id === p.brand_id) || null;
        }
        latestPlByKey.set(cacheKey, row);
      }
      return latestPlByKey.get(cacheKey)?.id || null;
    };

    const priceByPlAndBp = new Map();
    for (const pli of allPlItems) {
      priceByPlAndBp.set(`${pli.price_list_id}::${pli.brand_product_id}`, pli.list_price);
    }

    const products = rawProducts
      .map((p) => {
        const b = brandMap.get(p.brand_id);
        if (!b || (!includeInactive && !b.is_active)) return null;
        const l = p.product_line_id ? lineMap.get(p.product_line_id) : null;
        const up = p.universal_product_id ? upcMap.get(p.universal_product_id) : null;
        const c = p.category_id ? catMap.get(p.category_id) : null;
        return {
          ...p,
          brand_name: b.name,
          brand_code: b.code,
          default_discount_pct: b.default_discount_pct,
          product_line_name: l?.name || null,
          upc: up?.upc || null,
          universal_name: up?.name || null,
          upc_size: up?.size || null,
          upc_spec: up?.angle_or_spec || null,
          category_name: c?.name || null,
          category_type: c?.parent_type || null,
        };
      })
      .filter(Boolean)
      .filter((p) => {
        if (!q) return true;
        return (
          (p.brand_product_name || '').toLowerCase().includes(q) ||
          (p.brand_sku || '').toLowerCase().includes(q) ||
          (p.upc || '').toLowerCase().includes(q) ||
          (p.size || '').toLowerCase().includes(q) ||
          (p.specification || '').toLowerCase().includes(q) ||
          (p.product_line_name || '').toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          (a.brand_name || '').localeCompare(b.brand_name || '') ||
          (a.product_line_name || '').localeCompare(b.product_line_name || '') ||
          (a.brand_product_name || '').localeCompare(b.brand_product_name || '')
      )
      .map((p) => {
        const plId = getPlIdForProduct(p);
        const listPrice = plId ? priceByPlAndBp.get(`${plId}::${p.id}`) ?? null : null;
        return {
          ...p,
          list_price: listPrice,
          price_list_id: plId,
        };
      });

    return res.status(200).json({ products });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load products' });
  } finally {
    // List products finalized
  }
});

router.post('/products', requireAuth, requirePermission('add_items'), async (req, res) => {
  try {
    const { brand_id, product_line_id, universal_product_id, brand_product_name, brand_sku, category_id, size, specification, unit, initial_price, price_list_id } =
      req.body || {};

    if (!brand_id || !brand_product_name || !brand_sku) {
      return res.status(400).json({ error: 'Brand, product name, and SKU are required' });
    }
    const bId = Number(brand_id);
    const dup = await col('brand_products').findOne({
      brand_id: bId,
      brand_sku: { $regex: `^${escapeRegex(brand_sku.trim())}$`, $options: 'i' },
    });
    if (dup) return res.status(409).json({ error: 'This SKU already exists for the selected brand' });

    const resolvedLineId = product_line_id ? Number(product_line_id) : null;
    const created = await insertDoc('brand_products', {
      brand_id: bId,
      product_line_id: resolvedLineId,
      universal_product_id: universal_product_id ? Number(universal_product_id) : null,
      brand_product_name: brand_product_name.trim(),
      brand_sku: brand_sku.trim().toUpperCase(),
      category_id: category_id ? Number(category_id) : null,
      size: size || '',
      specification: specification || '',
      unit: unit || 'Pcs',
      is_active: 1,
    });
    const bpId = created.id;

    if (initial_price !== undefined && initial_price !== null && initial_price !== '') {
      let targetPlId = price_list_id ? Number(price_list_id) : null;
      if (!targetPlId && resolvedLineId) {
        const latestLinePl = await col('price_lists').findOne(
          { brand_id: bId, product_line_id: resolvedLineId },
          { sort: { effective_date: -1, id: -1 } }
        );
        if (latestLinePl) {
          targetPlId = latestLinePl.id;
        } else {
          const line = await col('brand_product_lines').findOne({ id: resolvedLineId });
          const brand = await col('brands').findOne({ id: bId });
          const today = new Date().toISOString().slice(0, 10);
          const plCreated = await insertDoc('price_lists', {
            brand_id: bId,
            product_line_id: resolvedLineId,
            name: `${brand?.name || ''} ${line?.name || ''} (${today})`.trim(),
            effective_date: today,
            import_date: new Date().toISOString().slice(0, 19).replace('T', ' '),
            source_filename: '',
            default_discount_pct_snapshot: brand?.default_discount_pct ?? 0,
            notes: 'Auto-created when adding product',
            created_by: req.user.id,
          });
          targetPlId = plCreated.id;
        }
      }
      if (!targetPlId) {
        const latestPl = await col('price_lists').findOne({ brand_id: bId }, { sort: { effective_date: -1, id: -1 } });
        targetPlId = latestPl?.id;
      }
      if (targetPlId) {
        const existingPli = await col('price_list_items').findOne({ price_list_id: targetPlId, brand_product_id: bpId });
        if (existingPli) {
          await updateDoc('price_list_items', { id: existingPli.id }, { list_price: Number(initial_price) });
        } else {
          await insertDoc('price_list_items', { price_list_id: targetPlId, brand_product_id: bpId, list_price: Number(initial_price) });
        }
      }
    }

    await logAudit(req.user, 'CREATE_PRODUCT', 'brand_product', bpId, `Added product ${brand_product_name} (${brand_sku})`);
    return res.status(201).json({ id: bpId });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create product' });
  } finally {
    // Create product finalized
  }
});

router.put('/products/:id', requireAuth, requirePermission('edit_items'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { product_line_id, universal_product_id, brand_product_name, brand_sku, category_id, size, specification, unit, is_active } = req.body || {};
    const existing = await col('brand_products').findOne({ id });
    if (!existing) return res.status(404).json({ error: 'Product not found' });

    await updateDoc('brand_products', { id }, {
      product_line_id: product_line_id !== undefined ? (product_line_id ? Number(product_line_id) : null) : existing.product_line_id,
      universal_product_id: universal_product_id !== undefined ? (universal_product_id ? Number(universal_product_id) : null) : existing.universal_product_id,
      brand_product_name: brand_product_name ? brand_product_name.trim() : existing.brand_product_name,
      brand_sku: brand_sku ? brand_sku.trim().toUpperCase() : existing.brand_sku,
      category_id: category_id !== undefined ? (category_id ? Number(category_id) : null) : existing.category_id,
      size: size !== undefined ? size : existing.size,
      specification: specification !== undefined ? specification : existing.specification,
      unit: unit !== undefined ? unit : existing.unit,
      is_active: is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
    });

    await logAudit(req.user, 'UPDATE_PRODUCT', 'brand_product', id, `Updated product ${brand_product_name || existing.brand_product_name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update product' });
  } finally {
    // Update product finalized
  }
});

router.delete('/products/:id', requireAuth, requirePermission('delete_items'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await col('brand_products').findOne({ id });
    if (!existing) return res.status(404).json({ error: 'Product not found' });

    await updateDoc('brand_products', { id }, { is_active: 0 });
    await logAudit(req.user, 'DEACTIVATE_PRODUCT', 'brand_product', id, `Deactivated product ${existing.brand_product_name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to delete product' });
  } finally {
    // Delete product finalized
  }
});

// ==================== SHOP ITEMS (OWN STORE / GENERAL HARDWARE) ====================
router.get('/shop-items', requireAuth, async (req, res) => {
  try {
    const q = (req.query.q || '').trim().toLowerCase();
    const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
    const includeInactive = req.query.includeInactive === '1';

    const filter = {};
    if (!includeInactive) filter.is_active = 1;
    if (categoryId) filter.category_id = categoryId;

    const [rawItems, categories] = await Promise.all([
      findAll('shop_items', filter, { name: 1 }),
      findAll('categories', {}),
    ]);
    const catMap = new Map(categories.map((c) => [c.id, c]));

    const shop_items = rawItems
      .filter((si) => {
        if (!q) return true;
        return (
          (si.name || '').toLowerCase().includes(q) ||
          (si.sku || '').toLowerCase().includes(q) ||
          (si.size || '').toLowerCase().includes(q) ||
          (si.specification || '').toLowerCase().includes(q)
        );
      })
      .map((si) => {
        const c = si.category_id ? catMap.get(si.category_id) : null;
        return {
          ...si,
          category_name: c?.name || null,
          category_type: c?.parent_type || null,
        };
      });

    return res.status(200).json({ shop_items });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load shop items' });
  } finally {
    // List shop items finalized
  }
});

router.post('/shop-items', requireAuth, requirePermission('add_items'), async (req, res) => {
  try {
    const { sku, name, category_id, size, specification, unit, cost_price, selling_price, default_discount_pct } = req.body || {};
    if (!name || selling_price === undefined || selling_price === null || Number(selling_price) < 0) {
      return res.status(400).json({ error: 'Item name and valid selling price are required' });
    }
    const finalSku = (sku && sku.trim() ? sku.trim() : `SHOP-${Date.now().toString().slice(-6)}`).toUpperCase();
    const dup = await col('shop_items').findOne({ sku: { $regex: `^${escapeRegex(finalSku)}$`, $options: 'i' } });
    if (dup) return res.status(409).json({ error: 'Shop item SKU already exists' });

    const disc = Number(default_discount_pct ?? 0);
    if (Number.isNaN(disc) || disc < 0 || disc > 100) {
      return res.status(400).json({ error: 'Discount percentage must be between 0 and 100' });
    }

    const created = await insertDoc('shop_items', {
      sku: finalSku,
      name: name.trim(),
      category_id: category_id ? Number(category_id) : null,
      size: size || '',
      specification: specification || '',
      unit: unit || 'Pcs',
      cost_price: Number(cost_price || 0),
      selling_price: Number(selling_price),
      default_discount_pct: disc,
      is_active: 1,
    });

    await logAudit(req.user, 'CREATE_SHOP_ITEM', 'shop_item', created.id, `Added shop item ${name} (${finalSku})`);
    return res.status(201).json({ id: created.id });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create shop item' });
  } finally {
    // Create shop item finalized
  }
});

router.put('/shop-items/:id', requireAuth, requirePermission('edit_items'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { sku, name, category_id, size, specification, unit, cost_price, selling_price, default_discount_pct, is_active } = req.body || {};
    const existing = await col('shop_items').findOne({ id });
    if (!existing) return res.status(404).json({ error: 'Shop item not found' });

    const disc = default_discount_pct !== undefined ? Number(default_discount_pct) : existing.default_discount_pct;
    if (Number.isNaN(disc) || disc < 0 || disc > 100) {
      return res.status(400).json({ error: 'Discount percentage must be between 0 and 100' });
    }

    await updateDoc('shop_items', { id }, {
      sku: sku ? sku.trim().toUpperCase() : existing.sku,
      name: name ? name.trim() : existing.name,
      category_id: category_id !== undefined ? (category_id ? Number(category_id) : null) : existing.category_id,
      size: size !== undefined ? size : existing.size,
      specification: specification !== undefined ? specification : existing.specification,
      unit: unit !== undefined ? unit : existing.unit,
      cost_price: cost_price !== undefined ? Number(cost_price) : existing.cost_price,
      selling_price: selling_price !== undefined ? Number(selling_price) : existing.selling_price,
      default_discount_pct: disc,
      is_active: is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
    });

    await logAudit(req.user, 'UPDATE_SHOP_ITEM', 'shop_item', id, `Updated shop item ${name || existing.name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update shop item' });
  } finally {
    // Update shop item finalized
  }
});

router.delete('/shop-items/:id', requireAuth, requirePermission('delete_items'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await col('shop_items').findOne({ id });
    if (!existing) return res.status(404).json({ error: 'Shop item not found' });

    await updateDoc('shop_items', { id }, { is_active: 0 });
    await logAudit(req.user, 'DEACTIVATE_SHOP_ITEM', 'shop_item', id, `Deactivated shop item ${existing.name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to delete shop item' });
  } finally {
    // Delete shop item finalized
  }
});

export default router;
