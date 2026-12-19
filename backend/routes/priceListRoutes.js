import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { getXlsx } from '../excelHelper.js';
import { getDb, logAudit, UPLOAD_DIR } from '../db.js';
import { requireAuth, requirePermission } from '../middleware.js';

const router = express.Router();

const TEMP_DIR = path.join(UPLOAD_DIR, '_tmp');
fs.mkdirSync(TEMP_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, TEMP_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext !== '.xlsx' && ext !== '.xls') {
      return cb(new Error('Only .xlsx and .xls Excel files are supported'));
    }
    cb(null, true);
  },
  limits: { fileSize: 15 * 1024 * 1024 },
});

function autoDetectMapping(headers) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const find = (candidates) => {
    for (const c of candidates) {
      const hit = headers.find((h) => norm(h) === c || norm(h).includes(c));
      if (hit) return hit;
    }
    return '';
  };
  return {
    upc: find(['upc', 'universalcode', 'universalproductcode', 'commoncode']),
    sku: find(['sku', 'brandsku', 'itemcode', 'code', 'productcode']),
    productName: find(['productname', 'itemname', 'description', 'product', 'name', 'title']),
    size: find(['size', 'dimension', 'diameter', 'dimensions']),
    specification: find(['specification', 'spec', 'angle', 'grade', 'class', 'rating']),
    unit: find(['unit', 'uom', 'pack']),
    category: find(['category', 'type', 'group']),
    listPrice: find(['listprice', 'price', 'rate', 'mrp', 'unitprice', 'amount', 'retailprice']),
  };
}

function normalizeSpecToken(val) {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

// List all price lists (optionally filtered by brand_id and/or product_line_id)
router.get('/', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const brandId = req.query.brand_id;
    const productLineId = req.query.product_line_id;
    let sql = `
      SELECT pl.*, b.name AS brand_name, b.code AS brand_code,
        bpl.name AS product_line_name,
        u.full_name AS imported_by_name,
        (SELECT COUNT(*) FROM price_list_items pli WHERE pli.price_list_id = pl.id) AS item_count
      FROM price_lists pl
      JOIN brands b ON b.id = pl.brand_id
      LEFT JOIN brand_product_lines bpl ON bpl.id = pl.product_line_id
      LEFT JOIN users u ON u.id = pl.created_by
      WHERE 1=1
    `;
    const params = [];
    if (brandId) {
      sql += ' AND pl.brand_id = ?';
      params.push(brandId);
    }
    if (productLineId) {
      sql += ' AND pl.product_line_id = ?';
      params.push(productLineId);
    }
    sql += ' ORDER BY pl.effective_date DESC, pl.id DESC';
    const price_lists = db.prepare(sql).all(...params);
    return res.status(200).json({ price_lists });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load price lists' });
  } finally {
    // List price lists finalized
  }
});

// Download sample Excel template
router.get('/sample-template', requireAuth, async (req, res) => {
  try {
    const rows = [
      {
        'Universal Code': 'SAN-ELB-090-004',
        'Brand SKU': 'DF-ELB90-4',
        'Product Name': 'Dura Flow 4" 90° Bend',
        Size: '4 Inch',
        Specification: '90° uPVC',
        Unit: 'Pcs',
        Category: 'Sanitary - Pipes & Fittings',
        'List Price': 1050,
      },
      {
        'Universal Code': 'SAN-TEE-004',
        'Brand SKU': 'DF-TEE-4',
        'Product Name': 'Dura Flow 4" Equal Tee',
        Size: '4 Inch',
        Specification: 'Equal Tee uPVC',
        Unit: 'Pcs',
        Category: 'Sanitary - Pipes & Fittings',
        'List Price': 1260,
      },
      {
        'Universal Code': '',
        'Brand SKU': 'DF-NEW-01',
        'Product Name': 'Dura Flow 4" Floor Drain Trap',
        Size: '4 Inch',
        Specification: 'Heavy uPVC',
        Unit: 'Pcs',
        Category: 'Sanitary - Pipes & Fittings',
        'List Price': 890,
      },
    ];
    const XLSX = await getXlsx();
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'PriceList');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Disposition', 'attachment; filename="ALHRSH_Price_List_Template.xlsx"');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return res.status(200).send(buf);
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to generate Excel template' });
  } finally {
    // Sample template download finalized
  }
});

// Get items of a specific price list
router.get('/:id/items', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const priceList = db
      .prepare(
        `SELECT pl.*, b.name AS brand_name, b.code AS brand_code, b.default_discount_pct,
           bpl.name AS product_line_name
         FROM price_lists pl
         JOIN brands b ON b.id = pl.brand_id
         LEFT JOIN brand_product_lines bpl ON bpl.id = pl.product_line_id
         WHERE pl.id = ?`
      )
      .get(id);
    if (!priceList) return res.status(404).json({ error: 'Price list not found' });

    const items = db
      .prepare(
        `SELECT pli.*, bp.brand_product_name, bp.brand_sku, bp.size, bp.specification, bp.unit,
           up.upc, up.name AS universal_name, c.name AS category_name, bpl.name AS product_line_name
         FROM price_list_items pli
         JOIN brand_products bp ON bp.id = pli.brand_product_id
         LEFT JOIN universal_products up ON up.id = bp.universal_product_id
         LEFT JOIN categories c ON c.id = bp.category_id
         LEFT JOIN brand_product_lines bpl ON bpl.id = bp.product_line_id
         WHERE pli.price_list_id = ?
         ORDER BY bp.brand_product_name`
      )
      .all(id);

    return res.status(200).json({ price_list: priceList, items });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load price list items' });
  } finally {
    // Price list items query finalized
  }
});

// Download stored original Excel file if available
router.get('/:id/download-excel', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const pl = db.prepare('SELECT * FROM price_lists WHERE id = ?').get(id);
    if (!pl) return res.status(404).json({ error: 'Price list not found' });

    if (pl.stored_file_path && fs.existsSync(pl.stored_file_path)) {
      return res.status(200).download(pl.stored_file_path, pl.source_filename || `price_list_${id}.xlsx`);
    }

    // Fallback: generate xlsx from stored price list items
    const items = db
      .prepare(
        `SELECT up.upc AS "Universal Code", bp.brand_sku AS "Brand SKU", bp.brand_product_name AS "Product Name",
           bp.size AS "Size", bp.specification AS "Specification", bp.unit AS "Unit", pli.list_price AS "List Price"
         FROM price_list_items pli
         JOIN brand_products bp ON bp.id = pli.brand_product_id
         LEFT JOIN universal_products up ON up.id = bp.universal_product_id
         WHERE pli.price_list_id = ?`
      )
      .all(id);
    const XLSX = await getXlsx();
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(items);
    XLSX.utils.book_append_sheet(wb, ws, 'PriceList');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Disposition', `attachment; filename="${(pl.name || 'price_list').replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return res.status(200).send(buf);
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to download price list' });
  } finally {
    // Download price list finalized
  }
});

// Create a manual price list version (clone or empty) without overwriting prior versions
router.post('/create-version', requireAuth, requirePermission('import_pricelists'), (req, res) => {
  const { brand_id, product_line_id, name, effective_date, default_discount_pct_snapshot, clone_from_price_list_id, notes } = req.body || {};
  const db = getDb();
  let inTx = false;
  try {
    if (!brand_id || !name || !effective_date) {
      return res.status(400).json({ error: 'Brand, Price List Name, and Effective Date are required' });
    }
    const brand = db.prepare('SELECT * FROM brands WHERE id = ?').get(brand_id);
    if (!brand) return res.status(404).json({ error: 'Brand not found' });

    let resolvedLineId = product_line_id ? Number(product_line_id) : null;
    if (!resolvedLineId && clone_from_price_list_id) {
      resolvedLineId = db.prepare('SELECT product_line_id FROM price_lists WHERE id = ?').get(clone_from_price_list_id)?.product_line_id || null;
    }

    const discSnap =
      default_discount_pct_snapshot !== undefined && default_discount_pct_snapshot !== ''
        ? Number(default_discount_pct_snapshot)
        : brand.default_discount_pct;

    db.exec('BEGIN');
    inTx = true;
    const info = db
      .prepare(
        `INSERT INTO price_lists (brand_id, product_line_id, name, effective_date, default_discount_pct_snapshot, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(brand_id, resolvedLineId, name.trim(), effective_date, discSnap, notes || '', req.user.id);
    const newPlId = info.lastInsertRowid;

    if (clone_from_price_list_id) {
      const oldItems = db.prepare('SELECT brand_product_id, list_price FROM price_list_items WHERE price_list_id = ?').all(clone_from_price_list_id);
      const ins = db.prepare('INSERT INTO price_list_items (price_list_id, brand_product_id, list_price) VALUES (?, ?, ?)');
      for (const it of oldItems) {
        ins.run(newPlId, it.brand_product_id, it.list_price);
      }
    }

    // Snapshot customer-specific discounts for this brand into price_list_customer_discounts
    const custDiscs = db.prepare('SELECT customer_id, discount_pct FROM customer_brand_discounts WHERE brand_id = ?').all(brand_id);
    const insCD = db.prepare('INSERT INTO price_list_customer_discounts (price_list_id, customer_id, discount_pct) VALUES (?, ?, ?)');
    for (const cd of custDiscs) {
      insCD.run(newPlId, cd.customer_id, cd.discount_pct);
    }

    logAudit(req.user, 'CREATE_PRICE_LIST', 'price_list', newPlId, `Created price list version "${name}" for ${brand.name}`);
    db.exec('COMMIT');
    inTx = false;
    return res.status(201).json({ id: newPlId });
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to create price list version' });
  } finally {
    // Create version finalized
  }
});

// Step 1: Upload and parse Excel headers & preview rows
router.post('/parse-excel', requireAuth, requirePermission('import_pricelists'), upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please upload a valid .xlsx or .xls file' });
  }

  try {
    const XLSX = await getXlsx();
    const workbook = XLSX.read(fs.readFileSync(req.file.path));
    const sheetNames = workbook.SheetNames;
    const activeSheetName = req.body.sheetName && sheetNames.includes(req.body.sheetName) ? req.body.sheetName : sheetNames[0];
    const sheet = workbook.Sheets[activeSheetName];
    const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

    if (!rawRows.length) {
      return res.status(400).json({ error: 'Uploaded Excel sheet contains no rows' });
    }

    const headers = Object.keys(rawRows[0]);
    const suggestedMapping = autoDetectMapping(headers);

    return res.status(200).json({
      tempFileToken: req.file.filename,
      originalFilename: req.file.originalname,
      sheetNames,
      activeSheetName,
      headers,
      totalRows: rawRows.length,
      sampleRows: rawRows.slice(0, 8),
      suggestedMapping,
    });
  } catch (err) {
    return res.status(400).json({ error: `Failed to parse Excel file: ${err.message}` });
  } finally {
    // Parse Excel finalized
  }
});

// Step 2: Preview & match rows against Universal Codes, Brand SKUs, and Dimensions/Specs
router.post('/preview-import', requireAuth, requirePermission('import_pricelists'), async (req, res) => {
  try {
    const { tempFileToken, brand_id, product_line_id, sheetName, mapping } = req.body || {};
    if (!tempFileToken || !brand_id || !mapping?.productName || !mapping?.listPrice) {
      return res.status(400).json({ error: 'Uploaded file token, brand, product name column, and list price column are required' });
    }

    const safeToken = path.basename(tempFileToken);
    const filePath = path.join(TEMP_DIR, safeToken);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Temporary upload expired. Please re-upload the Excel file.' });
    }

    const db = getDb();
    const brand = db.prepare('SELECT * FROM brands WHERE id = ?').get(brand_id);
    if (!brand) return res.status(404).json({ error: 'Brand not found' });

    const XLSX = await getXlsx();
    const workbook = XLSX.read(fs.readFileSync(filePath));
    const activeSheet = sheetName && workbook.SheetNames.includes(sheetName) ? sheetName : workbook.SheetNames[0];
    const rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[activeSheet], { defval: '' });

    const allUpcs = db.prepare('SELECT * FROM universal_products WHERE is_active = 1').all();
    const brandProducts = db.prepare('SELECT * FROM brand_products WHERE brand_id = ?').all(brand_id);
    const categories = db.prepare('SELECT * FROM categories').all();

    const latestPl = product_line_id
      ? db
          .prepare('SELECT id FROM price_lists WHERE brand_id = ? AND product_line_id = ? ORDER BY effective_date DESC, id DESC LIMIT 1')
          .get(brand_id, product_line_id)
      : db.prepare('SELECT id FROM price_lists WHERE brand_id = ? ORDER BY effective_date DESC, id DESC LIMIT 1').get(brand_id);
    const latestPriceStmt = db.prepare('SELECT list_price FROM price_list_items WHERE price_list_id = ? AND brand_product_id = ?');

    const summary = {
      total: rawRows.length,
      matched_existing: 0,
      matched_upc_new_brand: 0,
      unmatched_new: 0,
      errors: 0,
    };

    const previewRows = rawRows.map((row, idx) => {
      const upcVal = mapping.upc ? String(row[mapping.upc] || '').trim().toUpperCase() : '';
      const skuVal = mapping.sku ? String(row[mapping.sku] || '').trim().toUpperCase() : '';
      const nameVal = String(row[mapping.productName] || '').trim();
      const sizeVal = mapping.size ? String(row[mapping.size] || '').trim() : '';
      const specVal = mapping.specification ? String(row[mapping.specification] || '').trim() : '';
      const unitVal = mapping.unit ? String(row[mapping.unit] || '').trim() || 'Pcs' : 'Pcs';
      const catVal = mapping.category ? String(row[mapping.category] || '').trim() : '';
      const rawPrice = row[mapping.listPrice];
      const parsedPrice = Number(String(rawPrice).replace(/[^0-9.-]/g, ''));

      const errors = [];
      if (!nameVal) errors.push('Missing product name');
      if (rawPrice === '' || rawPrice === null || Number.isNaN(parsedPrice) || parsedPrice < 0) {
        errors.push('Invalid or missing list price');
      }

      if (errors.length > 0) {
        summary.errors += 1;
        return {
          rowIndex: idx + 2,
          upc: upcVal,
          sku: skuVal,
          productName: nameVal,
          size: sizeVal,
          specification: specVal,
          unit: unitVal,
          category: catVal,
          listPrice: Number.isNaN(parsedPrice) ? 0 : parsedPrice,
          status: 'error',
          errors,
        };
      }

      // Match category if provided
      const matchedCat = catVal
        ? categories.find((c) => c.name.toLowerCase() === catVal.toLowerCase() || c.parent_type.toLowerCase() === catVal.toLowerCase())
        : null;

      // 1. Match Universal Product by exact UPC first
      let matchedUpc = upcVal ? allUpcs.find((u) => u.upc.toUpperCase() === upcVal) : null;

      // 2. Match existing Brand Product by SKU or UPC
      let matchedBP = null;
      if (skuVal) {
        matchedBP = brandProducts.find((bp) => bp.brand_sku.toUpperCase() === skuVal);
      }
      if (!matchedBP && matchedUpc) {
        matchedBP = brandProducts.find((bp) => bp.universal_product_id === matchedUpc.id);
      }

      // 3. If still no UPC, check exact specification + size match (NEVER name similarity alone!)
      let specMismatchWarning = null;
      if (!matchedUpc && sizeVal && specVal) {
        const candidates = allUpcs.filter(
          (u) =>
            normalizeSpecToken(u.size) === normalizeSpecToken(sizeVal) &&
            normalizeSpecToken(u.angle_or_spec) === normalizeSpecToken(specVal)
        );
        if (candidates.length === 1) {
          matchedUpc = candidates[0];
        }
      } else if (matchedUpc && sizeVal && matchedUpc.size && normalizeSpecToken(matchedUpc.size) !== normalizeSpecToken(sizeVal)) {
        specMismatchWarning = `Size "${sizeVal}" differs from UPC standard "${matchedUpc.size}"`;
      }

      let status = 'unmatched_new';
      let previousPrice = null;

      if (matchedBP) {
        status = 'matched_existing';
        summary.matched_existing += 1;
        if (!matchedUpc && matchedBP.universal_product_id) {
          matchedUpc = allUpcs.find((u) => u.id === matchedBP.universal_product_id) || null;
        }
        if (latestPl) {
          const pr = latestPriceStmt.get(latestPl.id, matchedBP.id);
          previousPrice = pr ? pr.list_price : null;
        }
      } else if (matchedUpc) {
        status = 'matched_upc_new_brand';
        summary.matched_upc_new_brand += 1;
      } else {
        status = 'unmatched_new';
        summary.unmatched_new += 1;
      }

      return {
        rowIndex: idx + 2,
        upc: matchedUpc ? matchedUpc.upc : upcVal,
        universal_product_id: matchedUpc ? matchedUpc.id : null,
        universal_product_name: matchedUpc ? matchedUpc.name : null,
        brand_product_id: matchedBP ? matchedBP.id : null,
        sku: skuVal || (matchedBP ? matchedBP.brand_sku : `${brand.code}-${idx + 101}`),
        productName: nameVal,
        size: sizeVal || matchedBP?.size || '',
        specification: specVal || matchedBP?.specification || '',
        unit: unitVal,
        category_id: matchedCat?.id || matchedBP?.category_id || matchedUpc?.category_id || null,
        category: catVal,
        listPrice: Math.round(parsedPrice * 100) / 100,
        previousPrice,
        status,
        specMismatchWarning,
        errors: [],
        // User editable fields in review step:
        action: 'import', // 'import' | 'skip'
        createNewUpc: false,
        newUpcCode: upcVal || '',
      };
    });

    return res.status(200).json({ previewRows, summary });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to preview Excel import' });
  } finally {
    // Preview import finalized
  }
});

// Step 3: Confirm & persist new immutable price list version
router.post('/confirm-import', requireAuth, requirePermission('import_pricelists'), (req, res) => {
  const { tempFileToken, originalFilename, brand_id, product_line_id, new_product_line_name, price_list_name, effective_date, default_discount_pct_snapshot, notes, rows } =
    req.body || {};

  const db = getDb();
  let inTx = false;
  try {
    if (!brand_id || !price_list_name || !effective_date || !Array.isArray(rows)) {
      return res.status(400).json({ error: 'Brand, price list name, effective date, and reviewed rows are required' });
    }

    const brand = db.prepare('SELECT * FROM brands WHERE id = ?').get(brand_id);
    if (!brand) return res.status(404).json({ error: 'Brand not found' });

    let storedPath = null;
    if (tempFileToken) {
      const safeToken = path.basename(tempFileToken);
      const tmpPath = path.join(TEMP_DIR, safeToken);
      if (fs.existsSync(tmpPath)) {
        const destName = `${Date.now()}_${(originalFilename || safeToken).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        storedPath = path.join(UPLOAD_DIR, destName);
        fs.renameSync(tmpPath, storedPath);
      }
    }

    const discSnap =
      default_discount_pct_snapshot !== undefined && default_discount_pct_snapshot !== ''
        ? Number(default_discount_pct_snapshot)
        : brand.default_discount_pct;

    db.exec('BEGIN');
    inTx = true;
    let resolvedLineId = product_line_id ? Number(product_line_id) : null;
    if (!resolvedLineId && new_product_line_name && String(new_product_line_name).trim()) {
      const cleanLine = String(new_product_line_name).trim();
      const existingLine = db
        .prepare('SELECT id FROM brand_product_lines WHERE brand_id = ? AND LOWER(name) = LOWER(?)')
        .get(brand_id, cleanLine);
      if (existingLine) {
        db.prepare('UPDATE brand_product_lines SET is_active = 1 WHERE id = ?').run(existingLine.id);
        resolvedLineId = existingLine.id;
      } else {
        resolvedLineId = Number(
          db.prepare('INSERT INTO brand_product_lines (brand_id, name, description, is_active) VALUES (?, ?, ?, 1)').run(
            brand_id,
            cleanLine,
            `${brand.name} - ${cleanLine}`
          ).lastInsertRowid
        );
      }
    }

    const plInfo = db
      .prepare(
        `INSERT INTO price_lists (brand_id, product_line_id, name, effective_date, source_filename, stored_file_path, default_discount_pct_snapshot, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(brand_id, resolvedLineId, price_list_name.trim(), effective_date, originalFilename || 'excel_import.xlsx', storedPath, discSnap, notes || '', req.user.id);
    const newPlId = plInfo.lastInsertRowid;

    // Snapshot customer discounts for historical accuracy
    const custDiscs = db.prepare('SELECT customer_id, discount_pct FROM customer_brand_discounts WHERE brand_id = ?').all(brand_id);
    const insCD = db.prepare('INSERT INTO price_list_customer_discounts (price_list_id, customer_id, discount_pct) VALUES (?, ?, ?)');
    for (const cd of custDiscs) {
      insCD.run(newPlId, cd.customer_id, cd.discount_pct);
    }

    let importedCount = 0;
    let updatedExistingCount = 0;
    let newProductsCreated = 0;
    let newUpcsCreated = 0;
    let skippedCount = 0;

    const insertUpc = db.prepare(
      `INSERT INTO universal_products (upc, name, category_id, size, angle_or_spec, unit, description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const insertBP = db.prepare(
      `INSERT INTO brand_products (brand_id, product_line_id, universal_product_id, brand_product_name, brand_sku, category_id, size, specification, unit)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const updateBP = db.prepare(
      `UPDATE brand_products
       SET product_line_id = COALESCE(?, product_line_id),
           universal_product_id = COALESCE(?, universal_product_id),
           brand_product_name = ?,
           size = COALESCE(NULLIF(?, ''), size),
           specification = COALESCE(NULLIF(?, ''), specification),
           unit = COALESCE(NULLIF(?, ''), unit),
           updated_at = datetime('now')
       WHERE id = ?`
    );
    const upsertPLI = db.prepare(
      `INSERT INTO price_list_items (price_list_id, brand_product_id, list_price)
       VALUES (?, ?, ?)
       ON CONFLICT(price_list_id, brand_product_id) DO UPDATE SET list_price = excluded.list_price`
    );

    for (const r of rows) {
      if (r.status === 'error' || r.action === 'skip') {
        skippedCount += 1;
        continue;
      }

      let upcId = r.universal_product_id || null;
      if (!upcId && r.createNewUpc && r.newUpcCode) {
        const cleanUpc = String(r.newUpcCode).trim().toUpperCase();
        const existingUpc = db.prepare('SELECT id FROM universal_products WHERE UPPER(upc) = ?').get(cleanUpc);
        if (existingUpc) {
          upcId = existingUpc.id;
        } else {
          upcId = insertUpc.run(
            cleanUpc,
            r.productName,
            r.category_id || null,
            r.size || '',
            r.specification || '',
            r.unit || 'Pcs',
            `Created during Excel import (${price_list_name})`
          ).lastInsertRowid;
          newUpcsCreated += 1;
        }
      }

      let bpId = r.brand_product_id || null;
      if (!bpId && r.sku) {
        const bySku = db
          .prepare('SELECT id FROM brand_products WHERE brand_id = ? AND UPPER(brand_sku) = UPPER(?)')
          .get(brand_id, String(r.sku).trim());
        if (bySku) bpId = bySku.id;
      }

      if (bpId) {
        updateBP.run(resolvedLineId, upcId, r.productName, r.size || '', r.specification || '', r.unit || 'Pcs', bpId);
        updatedExistingCount += 1;
      } else {
        const sku = String(r.sku || `${brand.code}-${Date.now().toString().slice(-5)}`).trim().toUpperCase();
        bpId = insertBP.run(
          brand_id,
          resolvedLineId,
          upcId,
          r.productName,
          sku,
          r.category_id || null,
          r.size || '',
          r.specification || '',
          r.unit || 'Pcs'
        ).lastInsertRowid;
        newProductsCreated += 1;
      }

      upsertPLI.run(newPlId, bpId, Number(r.listPrice));
      importedCount += 1;
    }

    const summary = {
      price_list_id: Number(newPlId),
      importedCount,
      updatedExistingCount,
      newProductsCreated,
      newUpcsCreated,
      skippedCount,
    };

    logAudit(
      req.user,
      'IMPORT_PRICE_LIST',
      'price_list',
      newPlId,
      `Imported "${price_list_name}" for ${brand.name}: ${importedCount} items (${newProductsCreated} new products, ${newUpcsCreated} new UPCs)`,
      summary
    );

    db.exec('COMMIT');
    inTx = false;
    return res.status(201).json(summary);
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    return res.status(500).json({ error: err?.message || 'Failed to confirm price list import' });
  } finally {
    // Confirm import finalized
  }
});

export default router;
