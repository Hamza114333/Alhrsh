import express from 'express';
import { getDb, logAudit } from '../db.js';
import { requireAuth, requirePermission } from '../middleware.js';

const router = express.Router();

// ==================== CATEGORIES ====================
router.get('/categories', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const categories = db.prepare('SELECT * FROM categories WHERE is_active = 1 ORDER BY parent_type, name').all();
    return res.status(200).json({ categories });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load categories' });
  } finally {
    // Categories query finalized
  }
});

router.post('/categories', requireAuth, requirePermission('add_items'), (req, res) => {
  try {
    const { name, parent_type, description } = req.body || {};
    if (!name || !['Sanitary', 'Electrical', 'General'].includes(parent_type)) {
      return res.status(400).json({ error: 'Category name and parent_type (Sanitary, Electrical, General) required' });
    }
    const db = getDb();
    const info = db
      .prepare('INSERT INTO categories (name, parent_type, description) VALUES (?, ?, ?)')
      .run(name.trim(), parent_type, description || '');
    logAudit(req.user, 'CREATE_CATEGORY', 'category', info.lastInsertRowid, `Created category ${name}`);
    return res.status(201).json({ id: info.lastInsertRowid });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create category' });
  } finally {
    // Create category finalized
  }
});

// ==================== BRANDS ====================
router.get('/brands', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const includeInactive = req.query.includeInactive === '1';
    const brands = db
      .prepare(
        `SELECT b.*,
          (SELECT COUNT(*) FROM brand_products bp WHERE bp.brand_id = b.id AND bp.is_active = 1) AS product_count,
          (SELECT COUNT(*) FROM brand_product_lines bpl WHERE bpl.brand_id = b.id AND bpl.is_active = 1) AS product_line_count,
          (SELECT COUNT(*) FROM price_lists pl WHERE pl.brand_id = b.id) AS price_list_count,
          (SELECT pl.name FROM price_lists pl WHERE pl.brand_id = b.id ORDER BY pl.effective_date DESC, pl.id DESC LIMIT 1) AS latest_price_list_name,
          (SELECT pl.id FROM price_lists pl WHERE pl.brand_id = b.id ORDER BY pl.effective_date DESC, pl.id DESC LIMIT 1) AS latest_price_list_id
         FROM brands b
         ${includeInactive ? '' : 'WHERE b.is_active = 1'}
         ORDER BY b.name`
      )
      .all();
    return res.status(200).json({ brands });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load brands' });
  } finally {
    // List brands finalized
  }
});

router.post('/brands', requireAuth, requirePermission('add_items'), (req, res) => {
  try {
    const { name, code, description, contact_info, default_discount_pct, product_lines } = req.body || {};
    if (!name || !code) {
      return res.status(400).json({ error: 'Brand name and code are required' });
    }
    const disc = Number(default_discount_pct ?? 0);
    if (Number.isNaN(disc) || disc < 0 || disc > 100) {
      return res.status(400).json({ error: 'Default discount must be between 0 and 100' });
    }
    const db = getDb();
    const exists = db.prepare('SELECT id FROM brands WHERE LOWER(name) = LOWER(?) OR LOWER(code) = LOWER(?)').get(name.trim(), code.trim());
    if (exists) return res.status(409).json({ error: 'Brand name or code already exists' });

    const info = db
      .prepare(
        `INSERT INTO brands (name, code, description, contact_info, default_discount_pct, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`
      )
      .run(name.trim(), code.trim().toUpperCase(), description || '', contact_info || '', disc);

    const brandId = info.lastInsertRowid;
    const lineNames = Array.isArray(product_lines)
      ? product_lines.map((s) => String(s || '').trim()).filter(Boolean)
      : typeof product_lines === 'string'
        ? product_lines.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
    const linesToInsert = lineNames.length > 0 ? lineNames : ['General Products'];
    const insLine = db.prepare('INSERT OR IGNORE INTO brand_product_lines (brand_id, name, description, is_active) VALUES (?, ?, ?, 1)');
    for (const ln of linesToInsert) {
      insLine.run(brandId, ln, `${name.trim()} - ${ln}`);
    }

    logAudit(req.user, 'CREATE_BRAND', 'brand', brandId, `Added brand ${name} (${disc}% default discount)`);
    return res.status(201).json({ id: brandId });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create brand' });
  } finally {
    // Create brand finalized
  }
});

router.put('/brands/:id', requireAuth, requirePermission('edit_items'), (req, res) => {
  try {
    const { id } = req.params;
    const { name, code, description, contact_info, default_discount_pct, is_active } = req.body || {};
    const db = getDb();
    const existing = db.prepare('SELECT * FROM brands WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Brand not found' });

    const disc = default_discount_pct !== undefined ? Number(default_discount_pct) : existing.default_discount_pct;
    if (Number.isNaN(disc) || disc < 0 || disc > 100) {
      return res.status(400).json({ error: 'Default discount must be between 0 and 100' });
    }

    db.prepare(
      `UPDATE brands
       SET name = ?, code = ?, description = ?, contact_info = ?, default_discount_pct = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      name !== undefined ? name.trim() : existing.name,
      code !== undefined ? code.trim().toUpperCase() : existing.code,
      description !== undefined ? description : existing.description,
      contact_info !== undefined ? contact_info : existing.contact_info,
      disc,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      id
    );

    logAudit(req.user, 'UPDATE_BRAND', 'brand', id, `Updated brand ${name || existing.name} (discount: ${disc}%)`, {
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

router.delete('/brands/:id', requireAuth, requirePermission('delete_items'), (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const existing = db.prepare('SELECT * FROM brands WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Brand not found' });

    db.prepare("UPDATE brands SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(id);
    logAudit(req.user, 'DEACTIVATE_BRAND', 'brand', id, `Deactivated brand ${existing.name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to delete brand' });
  } finally {
    // Delete brand finalized
  }
});

// ==================== BRAND PRODUCT LINES ====================
router.get('/product-lines', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const brandId = req.query.brand_id;
    const includeInactive = req.query.includeInactive === '1';

    let sql = `
      SELECT bpl.*,
        b.name AS brand_name, b.code AS brand_code,
        (SELECT COUNT(*) FROM brand_products bp WHERE bp.product_line_id = bpl.id AND bp.is_active = 1) AS product_count,
        (SELECT COUNT(*) FROM price_lists pl WHERE pl.product_line_id = bpl.id) AS price_list_count,
        (SELECT pl.name FROM price_lists pl WHERE pl.product_line_id = bpl.id ORDER BY pl.effective_date DESC, pl.id DESC LIMIT 1) AS latest_price_list_name,
        (SELECT pl.effective_date FROM price_lists pl WHERE pl.product_line_id = bpl.id ORDER BY pl.effective_date DESC, pl.id DESC LIMIT 1) AS latest_effective_date,
        (SELECT pl.id FROM price_lists pl WHERE pl.product_line_id = bpl.id ORDER BY pl.effective_date DESC, pl.id DESC LIMIT 1) AS latest_price_list_id
      FROM brand_product_lines bpl
      JOIN brands b ON b.id = bpl.brand_id
      WHERE 1=1
    `;
    const params = [];
    if (!includeInactive) {
      sql += ' AND bpl.is_active = 1 AND b.is_active = 1';
    }
    if (brandId) {
      sql += ' AND bpl.brand_id = ?';
      params.push(brandId);
    }
    sql += ' ORDER BY b.name, bpl.id ASC';
    const product_lines = db.prepare(sql).all(...params);
    return res.status(200).json({ product_lines });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load product lines' });
  } finally {
    // List product lines finalized
  }
});

router.post('/product-lines', requireAuth, requirePermission('add_items'), (req, res) => {
  try {
    const { brand_id, name, description } = req.body || {};
    if (!brand_id || !name || !name.trim()) {
      return res.status(400).json({ error: 'Brand and Product Line name are required' });
    }
    const db = getDb();
    const brand = db.prepare('SELECT id, name FROM brands WHERE id = ?').get(brand_id);
    if (!brand) return res.status(404).json({ error: 'Brand not found' });

    const existing = db
      .prepare('SELECT * FROM brand_product_lines WHERE brand_id = ? AND LOWER(name) = LOWER(?)')
      .get(brand_id, name.trim());
    if (existing) {
      if (existing.is_active === 1) {
        return res.status(409).json({ error: `"${name.trim()}" already exists under ${brand.name}` });
      }
      db.prepare('UPDATE brand_product_lines SET is_active = 1, name = ?, description = ? WHERE id = ?').run(
        name.trim(),
        description ?? existing.description ?? '',
        existing.id
      );
      logAudit(req.user, 'REACTIVATE_PRODUCT_LINE', 'brand_product_line', existing.id, `Reactivated product line "${name.trim()}" for ${brand.name}`);
      return res.status(201).json({ id: existing.id });
    }

    const info = db
      .prepare('INSERT INTO brand_product_lines (brand_id, name, description, is_active) VALUES (?, ?, ?, 1)')
      .run(brand_id, name.trim(), description || '');
    logAudit(req.user, 'CREATE_PRODUCT_LINE', 'brand_product_line', info.lastInsertRowid, `Added product line "${name.trim()}" under ${brand.name}`);
    return res.status(201).json({ id: info.lastInsertRowid });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create product line' });
  } finally {
    // Create product line finalized
  }
});

router.put('/product-lines/:id', requireAuth, requirePermission('edit_items'), (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, is_active } = req.body || {};
    const db = getDb();
    const existing = db.prepare('SELECT * FROM brand_product_lines WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Product line not found' });

    const cleanName = name !== undefined ? name.trim() : existing.name;
    if (!cleanName) return res.status(400).json({ error: 'Product line name cannot be empty' });

    const dup = db
      .prepare('SELECT id FROM brand_product_lines WHERE brand_id = ? AND LOWER(name) = LOWER(?) AND id != ?')
      .get(existing.brand_id, cleanName, id);
    if (dup) return res.status(409).json({ error: 'Another product line with that name already exists for this brand' });

    db.prepare('UPDATE brand_product_lines SET name = ?, description = ?, is_active = ? WHERE id = ?').run(
      cleanName,
      description !== undefined ? description : existing.description,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      id
    );
    logAudit(req.user, 'UPDATE_PRODUCT_LINE', 'brand_product_line', id, `Updated product line "${cleanName}"`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update product line' });
  } finally {
    // Update product line finalized
  }
});

router.delete('/product-lines/:id', requireAuth, requirePermission('delete_items'), (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const existing = db.prepare('SELECT * FROM brand_product_lines WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Product line not found' });

    db.prepare('UPDATE brand_product_lines SET is_active = 0 WHERE id = ?').run(id);
    logAudit(req.user, 'DEACTIVATE_PRODUCT_LINE', 'brand_product_line', id, `Deactivated product line "${existing.name}"`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to delete product line' });
  } finally {
    // Delete product line finalized
  }
});

// ==================== UNIVERSAL PRODUCTS (UPC) ====================
router.get('/universal-products', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const q = (req.query.q || '').trim().toLowerCase();
    const categoryId = req.query.category_id;
    const includeMatrix = req.query.matrix === '1';

    let sql = `
      SELECT up.*, c.name AS category_name, c.parent_type AS category_type
      FROM universal_products up
      LEFT JOIN categories c ON c.id = up.category_id
      WHERE up.is_active = 1
    `;
    const params = [];
    if (categoryId) {
      sql += ' AND up.category_id = ?';
      params.push(categoryId);
    }
    if (q) {
      sql += ' AND (LOWER(up.upc) LIKE ? OR LOWER(up.name) LIKE ? OR LOWER(up.size) LIKE ? OR LOWER(up.angle_or_spec) LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY up.upc';

    const universalProducts = db.prepare(sql).all(...params);

    if (!includeMatrix) {
      return res.status(200).json({ universal_products: universalProducts });
    }

    // Attach brand mappings + latest list price & discounted price for each active brand
    const brands = db.prepare('SELECT id, name, code, default_discount_pct FROM brands WHERE is_active = 1 ORDER BY name').all();
    const latestPlMap = new Map();
    for (const b of brands) {
      const pl = db
        .prepare('SELECT id, name, effective_date, default_discount_pct_snapshot FROM price_lists WHERE brand_id = ? ORDER BY effective_date DESC, id DESC LIMIT 1')
        .get(b.id);
      latestPlMap.set(b.id, pl || null);
    }

    const allBrandProducts = db
      .prepare(
        `SELECT bp.*, b.name AS brand_name, b.code AS brand_code, b.default_discount_pct
         FROM brand_products bp
         JOIN brands b ON b.id = bp.brand_id
         WHERE bp.is_active = 1 AND b.is_active = 1 AND bp.universal_product_id IS NOT NULL`
      )
      .all();

    const priceStmt = db.prepare('SELECT list_price FROM price_list_items WHERE price_list_id = ? AND brand_product_id = ?');

    const matrix = universalProducts.map((up) => {
      const brandMap = {};
      for (const b of brands) {
        const bp = allBrandProducts.find((item) => item.universal_product_id === up.id && item.brand_id === b.id);
        if (!bp) {
          brandMap[b.id] = { available: false };
        } else {
          const pl = latestPlMap.get(b.id);
          const priceRow = pl ? priceStmt.get(pl.id, bp.id) : null;
          const listPrice = priceRow ? priceRow.list_price : null;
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

router.post('/universal-products', requireAuth, requirePermission('add_items'), (req, res) => {
  try {
    const { upc, name, category_id, size, angle_or_spec, material, unit, description } = req.body || {};
    if (!upc || !name) {
      return res.status(400).json({ error: 'Universal Code (UPC) and Product Name are required' });
    }
    const db = getDb();
    const exists = db.prepare('SELECT id FROM universal_products WHERE UPPER(upc) = UPPER(?)').get(upc.trim());
    if (exists) return res.status(409).json({ error: 'Universal Product Code already exists' });

    const info = db
      .prepare(
        `INSERT INTO universal_products (upc, name, category_id, size, angle_or_spec, material, unit, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        upc.trim().toUpperCase(),
        name.trim(),
        category_id || null,
        size || '',
        angle_or_spec || '',
        material || '',
        unit || 'Pcs',
        description || ''
      );
    logAudit(req.user, 'CREATE_UPC', 'universal_product', info.lastInsertRowid, `Created UPC ${upc.toUpperCase()} (${name})`);
    return res.status(201).json({ id: info.lastInsertRowid });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create universal product' });
  } finally {
    // Create UPC finalized
  }
});

router.put('/universal-products/:id', requireAuth, requirePermission('edit_items'), (req, res) => {
  try {
    const { id } = req.params;
    const { upc, name, category_id, size, angle_or_spec, material, unit, description, is_active } = req.body || {};
    const db = getDb();
    const existing = db.prepare('SELECT * FROM universal_products WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Universal product not found' });

    db.prepare(
      `UPDATE universal_products
       SET upc = ?, name = ?, category_id = ?, size = ?, angle_or_spec = ?, material = ?, unit = ?, description = ?, is_active = ?
       WHERE id = ?`
    ).run(
      upc ? upc.trim().toUpperCase() : existing.upc,
      name ? name.trim() : existing.name,
      category_id !== undefined ? category_id : existing.category_id,
      size !== undefined ? size : existing.size,
      angle_or_spec !== undefined ? angle_or_spec : existing.angle_or_spec,
      material !== undefined ? material : existing.material,
      unit !== undefined ? unit : existing.unit,
      description !== undefined ? description : existing.description,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      id
    );
    logAudit(req.user, 'UPDATE_UPC', 'universal_product', id, `Updated UPC ${upc || existing.upc}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update universal product' });
  } finally {
    // Update UPC finalized
  }
});

// ==================== BRAND PRODUCTS ====================
router.get('/products', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const brandId = req.query.brand_id;
    const productLineId = req.query.product_line_id;
    const priceListId = req.query.price_list_id;
    const categoryId = req.query.category_id;
    const q = (req.query.q || '').trim().toLowerCase();
    const unlinkedOnly = req.query.unlinked === '1';
    const includeInactive = req.query.includeInactive === '1';

    let sql = `
      SELECT bp.*,
        b.name AS brand_name, b.code AS brand_code, b.default_discount_pct,
        bpl.name AS product_line_name,
        up.upc, up.name AS universal_name, up.size AS upc_size, up.angle_or_spec AS upc_spec,
        c.name AS category_name, c.parent_type AS category_type
      FROM brand_products bp
      JOIN brands b ON b.id = bp.brand_id
      LEFT JOIN brand_product_lines bpl ON bpl.id = bp.product_line_id
      LEFT JOIN universal_products up ON up.id = bp.universal_product_id
      LEFT JOIN categories c ON c.id = bp.category_id
      WHERE 1=1
    `;
    const params = [];

    if (!includeInactive) {
      sql += ' AND bp.is_active = 1 AND b.is_active = 1';
    }
    if (brandId) {
      sql += ' AND bp.brand_id = ?';
      params.push(brandId);
    }
    if (productLineId) {
      sql += ' AND bp.product_line_id = ?';
      params.push(productLineId);
    }
    if (categoryId) {
      sql += ' AND bp.category_id = ?';
      params.push(categoryId);
    }
    if (unlinkedOnly) {
      sql += ' AND bp.universal_product_id IS NULL';
    }
    if (q) {
      sql += ` AND (LOWER(bp.brand_product_name) LIKE ? OR LOWER(bp.brand_sku) LIKE ? OR LOWER(COALESCE(up.upc, '')) LIKE ? OR LOWER(COALESCE(bp.size, '')) LIKE ? OR LOWER(COALESCE(bp.specification, '')) LIKE ? OR LOWER(COALESCE(bpl.name, '')) LIKE ?)`;
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY b.name, bpl.name, bp.brand_product_name';

    const products = db.prepare(sql).all(...params);

    // Attach price from selected priceListId (only if it belongs to the requested brand) OR the product line's latest price list
    let validPriceListId = priceListId ? Number(priceListId) : null;
    if (validPriceListId && brandId) {
      const plBrand = db.prepare('SELECT brand_id FROM price_lists WHERE id = ?').get(validPriceListId);
      if (!plBrand || Number(plBrand.brand_id) !== Number(brandId)) {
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
          row = db
            .prepare('SELECT id, name FROM price_lists WHERE brand_id = ? AND product_line_id = ? ORDER BY effective_date DESC, id DESC LIMIT 1')
            .get(p.brand_id, p.product_line_id);
        }
        if (!row) {
          row = db.prepare('SELECT id, name FROM price_lists WHERE brand_id = ? ORDER BY effective_date DESC, id DESC LIMIT 1').get(p.brand_id);
        }
        latestPlByKey.set(cacheKey, row || null);
      }
      return latestPlByKey.get(cacheKey)?.id || null;
    };

    const getPriceStmt = db.prepare('SELECT list_price FROM price_list_items WHERE price_list_id = ? AND brand_product_id = ?');

    const enriched = products.map((p) => {
      const plId = getPlIdForProduct(p);
      const priceRow = plId ? getPriceStmt.get(plId, p.id) : null;
      return {
        ...p,
        list_price: priceRow ? priceRow.list_price : null,
        price_list_id: plId,
      };
    });

    return res.status(200).json({ products: enriched });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load products' });
  } finally {
    // List products finalized
  }
});

router.post('/products', requireAuth, requirePermission('add_items'), (req, res) => {
  try {
    const { brand_id, product_line_id, universal_product_id, brand_product_name, brand_sku, category_id, size, specification, unit, initial_price, price_list_id } =
      req.body || {};

    if (!brand_id || !brand_product_name || !brand_sku) {
      return res.status(400).json({ error: 'Brand, product name, and SKU are required' });
    }

    const db = getDb();
    const dup = db.prepare('SELECT id FROM brand_products WHERE brand_id = ? AND UPPER(brand_sku) = UPPER(?)').get(brand_id, brand_sku.trim());
    if (dup) return res.status(409).json({ error: 'This SKU already exists for the selected brand' });

    const resolvedLineId = product_line_id ? Number(product_line_id) : null;

    const info = db
      .prepare(
        `INSERT INTO brand_products (brand_id, product_line_id, universal_product_id, brand_product_name, brand_sku, category_id, size, specification, unit)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        brand_id,
        resolvedLineId,
        universal_product_id || null,
        brand_product_name.trim(),
        brand_sku.trim().toUpperCase(),
        category_id || null,
        size || '',
        specification || '',
        unit || 'Pcs'
      );

    const bpId = info.lastInsertRowid;

    // Optionally set price in an active price list (preferring the product line's latest list)
    if (initial_price !== undefined && initial_price !== null && initial_price !== '') {
      let targetPlId = price_list_id;
      if (!targetPlId && resolvedLineId) {
        const latestLinePl = db
          .prepare('SELECT id FROM price_lists WHERE brand_id = ? AND product_line_id = ? ORDER BY effective_date DESC, id DESC LIMIT 1')
          .get(brand_id, resolvedLineId);
        if (latestLinePl) {
          targetPlId = latestLinePl.id;
        } else {
          const line = db.prepare('SELECT name FROM brand_product_lines WHERE id = ?').get(resolvedLineId);
          const brand = db.prepare('SELECT name, default_discount_pct FROM brands WHERE id = ?').get(brand_id);
          const today = new Date().toISOString().slice(0, 10);
          targetPlId = Number(
            db
              .prepare(
                `INSERT INTO price_lists (brand_id, product_line_id, name, effective_date, default_discount_pct_snapshot, notes, created_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`
              )
              .run(
                brand_id,
                resolvedLineId,
                `${brand?.name || ''} ${line?.name || ''} (${today})`.trim(),
                today,
                brand?.default_discount_pct ?? 0,
                'Auto-created when adding product',
                req.user.id
              ).lastInsertRowid
          );
        }
      }
      if (!targetPlId) {
        const latestPl = db.prepare('SELECT id FROM price_lists WHERE brand_id = ? ORDER BY effective_date DESC, id DESC LIMIT 1').get(brand_id);
        targetPlId = latestPl?.id;
      }
      if (targetPlId) {
        db.prepare('INSERT OR REPLACE INTO price_list_items (price_list_id, brand_product_id, list_price) VALUES (?, ?, ?)').run(
          targetPlId,
          bpId,
          Number(initial_price)
        );
      }
    }

    logAudit(req.user, 'CREATE_PRODUCT', 'brand_product', bpId, `Added product ${brand_product_name} (${brand_sku})`);
    return res.status(201).json({ id: bpId });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create product' });
  } finally {
    // Create product finalized
  }
});

router.put('/products/:id', requireAuth, requirePermission('edit_items'), (req, res) => {
  try {
    const { id } = req.params;
    const { product_line_id, universal_product_id, brand_product_name, brand_sku, category_id, size, specification, unit, is_active } = req.body || {};
    const db = getDb();
    const existing = db.prepare('SELECT * FROM brand_products WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Product not found' });

    db.prepare(
      `UPDATE brand_products
       SET product_line_id = ?, universal_product_id = ?, brand_product_name = ?, brand_sku = ?, category_id = ?, size = ?, specification = ?, unit = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      product_line_id !== undefined ? (product_line_id || null) : existing.product_line_id,
      universal_product_id !== undefined ? universal_product_id : existing.universal_product_id,
      brand_product_name ? brand_product_name.trim() : existing.brand_product_name,
      brand_sku ? brand_sku.trim().toUpperCase() : existing.brand_sku,
      category_id !== undefined ? category_id : existing.category_id,
      size !== undefined ? size : existing.size,
      specification !== undefined ? specification : existing.specification,
      unit !== undefined ? unit : existing.unit,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      id
    );

    logAudit(req.user, 'UPDATE_PRODUCT', 'brand_product', id, `Updated product ${brand_product_name || existing.brand_product_name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update product' });
  } finally {
    // Update product finalized
  }
});

router.delete('/products/:id', requireAuth, requirePermission('delete_items'), (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const existing = db.prepare('SELECT * FROM brand_products WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Product not found' });

    db.prepare("UPDATE brand_products SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(id);
    logAudit(req.user, 'DEACTIVATE_PRODUCT', 'brand_product', id, `Deactivated product ${existing.brand_product_name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to delete product' });
  } finally {
    // Delete product finalized
  }
});

// ==================== SHOP ITEMS (OWN STORE / GENERAL HARDWARE) ====================
router.get('/shop-items', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const q = (req.query.q || '').trim().toLowerCase();
    const categoryId = req.query.category_id;
    const includeInactive = req.query.includeInactive === '1';

    let sql = `
      SELECT si.*, c.name AS category_name, c.parent_type AS category_type
      FROM shop_items si
      LEFT JOIN categories c ON c.id = si.category_id
      WHERE 1=1
    `;
    const params = [];
    if (!includeInactive) {
      sql += ' AND si.is_active = 1';
    }
    if (categoryId) {
      sql += ' AND si.category_id = ?';
      params.push(categoryId);
    }
    if (q) {
      sql += ' AND (LOWER(si.name) LIKE ? OR LOWER(si.sku) LIKE ? OR LOWER(COALESCE(si.size, "")) LIKE ? OR LOWER(COALESCE(si.specification, "")) LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY si.name';

    return res.status(200).json({ shop_items: db.prepare(sql).all(...params) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load shop items' });
  } finally {
    // List shop items finalized
  }
});

router.post('/shop-items', requireAuth, requirePermission('add_items'), (req, res) => {
  try {
    const { sku, name, category_id, size, specification, unit, cost_price, selling_price, default_discount_pct } = req.body || {};
    if (!name || selling_price === undefined || selling_price === null || Number(selling_price) < 0) {
      return res.status(400).json({ error: 'Item name and valid selling price are required' });
    }
    const db = getDb();
    const finalSku = (sku && sku.trim() ? sku.trim() : `SHOP-${Date.now().toString().slice(-6)}`).toUpperCase();
    const dup = db.prepare('SELECT id FROM shop_items WHERE UPPER(sku) = ?').get(finalSku);
    if (dup) return res.status(409).json({ error: 'Shop item SKU already exists' });

    const disc = Number(default_discount_pct ?? 0);
    if (Number.isNaN(disc) || disc < 0 || disc > 100) {
      return res.status(400).json({ error: 'Discount percentage must be between 0 and 100' });
    }

    const info = db
      .prepare(
        `INSERT INTO shop_items (sku, name, category_id, size, specification, unit, cost_price, selling_price, default_discount_pct)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        finalSku,
        name.trim(),
        category_id || null,
        size || '',
        specification || '',
        unit || 'Pcs',
        Number(cost_price || 0),
        Number(selling_price),
        disc
      );

    logAudit(req.user, 'CREATE_SHOP_ITEM', 'shop_item', info.lastInsertRowid, `Added shop item ${name} (${finalSku})`);
    return res.status(201).json({ id: info.lastInsertRowid });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create shop item' });
  } finally {
    // Create shop item finalized
  }
});

router.put('/shop-items/:id', requireAuth, requirePermission('edit_items'), (req, res) => {
  try {
    const { id } = req.params;
    const { sku, name, category_id, size, specification, unit, cost_price, selling_price, default_discount_pct, is_active } = req.body || {};
    const db = getDb();
    const existing = db.prepare('SELECT * FROM shop_items WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Shop item not found' });

    const disc = default_discount_pct !== undefined ? Number(default_discount_pct) : existing.default_discount_pct;
    if (Number.isNaN(disc) || disc < 0 || disc > 100) {
      return res.status(400).json({ error: 'Discount percentage must be between 0 and 100' });
    }

    db.prepare(
      `UPDATE shop_items
       SET sku = ?, name = ?, category_id = ?, size = ?, specification = ?, unit = ?,
           cost_price = ?, selling_price = ?, default_discount_pct = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      sku ? sku.trim().toUpperCase() : existing.sku,
      name ? name.trim() : existing.name,
      category_id !== undefined ? category_id : existing.category_id,
      size !== undefined ? size : existing.size,
      specification !== undefined ? specification : existing.specification,
      unit !== undefined ? unit : existing.unit,
      cost_price !== undefined ? Number(cost_price) : existing.cost_price,
      selling_price !== undefined ? Number(selling_price) : existing.selling_price,
      disc,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      id
    );

    logAudit(req.user, 'UPDATE_SHOP_ITEM', 'shop_item', id, `Updated shop item ${name || existing.name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update shop item' });
  } finally {
    // Update shop item finalized
  }
});

router.delete('/shop-items/:id', requireAuth, requirePermission('delete_items'), (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const existing = db.prepare('SELECT * FROM shop_items WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Shop item not found' });

    db.prepare("UPDATE shop_items SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(id);
    logAudit(req.user, 'DEACTIVATE_SHOP_ITEM', 'shop_item', id, `Deactivated shop item ${existing.name}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to delete shop item' });
  } finally {
    // Delete shop item finalized
  }
});

export default router;
