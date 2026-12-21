import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import { getXlsx } from '../excelHelper.js';
import { col, findAll, insertDoc, insertManyDocs, logAudit, updateDoc, escapeRegex } from '../db.js';
import { requireAuth, requirePermission } from '../middleware.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const dot = String(file.originalname || '').lastIndexOf('.');
    const ext = dot >= 0 ? file.originalname.slice(dot).toLowerCase() : '';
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
router.get('/', requireAuth, async (req, res) => {
  try {
    const brandId = req.query.brand_id ? Number(req.query.brand_id) : null;
    const productLineId = req.query.product_line_id ? Number(req.query.product_line_id) : null;
    const filter = {};
    if (brandId) filter.brand_id = brandId;
    if (productLineId) filter.product_line_id = productLineId;

    const [rawLists, brands, lines, users, plItems] = await Promise.all([
      findAll('price_lists', filter, { effective_date: -1, id: -1 }),
      findAll('brands', {}),
      findAll('brand_product_lines', {}),
      findAll('users', {}),
      findAll('price_list_items', {}),
    ]);

    const brandMap = new Map(brands.map((b) => [b.id, b]));
    const lineMap = new Map(lines.map((l) => [l.id, l]));
    const userMap = new Map(users.map((u) => [u.id, u]));
    const countMap = new Map();
    for (const pli of plItems) {
      countMap.set(pli.price_list_id, (countMap.get(pli.price_list_id) || 0) + 1);
    }

    const price_lists = rawLists.map((pl) => {
      const b = brandMap.get(pl.brand_id);
      const l = pl.product_line_id ? lineMap.get(pl.product_line_id) : null;
      const u = pl.created_by ? userMap.get(pl.created_by) : null;
      return {
        ...pl,
        brand_name: b?.name || '',
        brand_code: b?.code || '',
        product_line_name: l?.name || null,
        imported_by_name: u?.full_name || null,
        item_count: countMap.get(pl.id) || 0,
      };
    });
    return res.status(200).json({ price_lists });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load price lists' });
  } finally {
    // List price lists finalized
  }
});

// Download sample Excel template
router.get('/sample-template', requireAuth, async (_req, res) => {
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
router.get('/:id/items', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const pl = await col('price_lists').findOne({ id }, { projection: { _id: 0 } });
    if (!pl) return res.status(404).json({ error: 'Price list not found' });

    const [brand, line, plItems, brandProds, upcs, categories, lines] = await Promise.all([
      col('brands').findOne({ id: pl.brand_id }, { projection: { _id: 0 } }),
      pl.product_line_id ? col('brand_product_lines').findOne({ id: pl.product_line_id }, { projection: { _id: 0 } }) : null,
      findAll('price_list_items', { price_list_id: id }),
      findAll('brand_products', { brand_id: pl.brand_id }),
      findAll('universal_products', {}),
      findAll('categories', {}),
      findAll('brand_product_lines', { brand_id: pl.brand_id }),
    ]);

    const bpMap = new Map(brandProds.map((bp) => [bp.id, bp]));
    const upcMap = new Map(upcs.map((u) => [u.id, u]));
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const lineMap = new Map(lines.map((l) => [l.id, l]));

    const items = plItems
      .map((pli) => {
        const bp = bpMap.get(pli.brand_product_id);
        if (!bp) return null;
        const up = bp.universal_product_id ? upcMap.get(bp.universal_product_id) : null;
        const cat = bp.category_id ? catMap.get(bp.category_id) : null;
        const l = bp.product_line_id ? lineMap.get(bp.product_line_id) : null;
        return {
          ...pli,
          brand_product_name: bp.brand_product_name,
          brand_sku: bp.brand_sku,
          size: bp.size,
          specification: bp.specification,
          unit: bp.unit,
          upc: up?.upc || null,
          universal_name: up?.name || null,
          category_name: cat?.name || null,
          product_line_name: l?.name || null,
        };
      })
      .filter(Boolean)
      .sort((a, b) => (a.brand_product_name || '').localeCompare(b.brand_product_name || ''));

    return res.status(200).json({
      price_list: {
        ...pl,
        brand_name: brand?.name || '',
        brand_code: brand?.code || '',
        default_discount_pct: brand?.default_discount_pct ?? 0,
        product_line_name: line?.name || null,
      },
      items,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load price list items' });
  } finally {
    // Price list items query finalized
  }
});

// Download Excel file from MongoDB stored buffer or generated items
router.get('/:id/download-excel', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const pl = await col('price_lists').findOne({ id }, { projection: { _id: 0 } });
    if (!pl) return res.status(404).json({ error: 'Price list not found' });

    if (pl.stored_file_base64) {
      const rawBuf = Buffer.from(pl.stored_file_base64, 'base64');
      const fname = (pl.source_filename || `price_list_${id}.xlsx`).replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      return res.status(200).send(rawBuf);
    }

    const [plItems, brandProds, upcs] = await Promise.all([
      findAll('price_list_items', { price_list_id: id }),
      findAll('brand_products', { brand_id: pl.brand_id }),
      findAll('universal_products', {}),
    ]);
    const bpMap = new Map(brandProds.map((bp) => [bp.id, bp]));
    const upcMap = new Map(upcs.map((u) => [u.id, u]));

    const items = plItems
      .map((pli) => {
        const bp = bpMap.get(pli.brand_product_id);
        if (!bp) return null;
        const up = bp.universal_product_id ? upcMap.get(bp.universal_product_id) : null;
        return {
          'Universal Code': up?.upc || '',
          'Brand SKU': bp.brand_sku || '',
          'Product Name': bp.brand_product_name || '',
          Size: bp.size || '',
          Specification: bp.specification || '',
          Unit: bp.unit || 'Pcs',
          'List Price': pli.list_price,
        };
      })
      .filter(Boolean);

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
router.post('/create-version', requireAuth, requirePermission('import_pricelists'), async (req, res) => {
  try {
    const { brand_id, product_line_id, name, effective_date, default_discount_pct_snapshot, clone_from_price_list_id, notes } = req.body || {};
    if (!brand_id || !name || !effective_date) {
      return res.status(400).json({ error: 'Brand, Price List Name, and Effective Date are required' });
    }
    const bId = Number(brand_id);
    const brand = await col('brands').findOne({ id: bId });
    if (!brand) return res.status(404).json({ error: 'Brand not found' });

    let resolvedLineId = product_line_id ? Number(product_line_id) : null;
    if (!resolvedLineId && clone_from_price_list_id) {
      const clonePl = await col('price_lists').findOne({ id: Number(clone_from_price_list_id) });
      resolvedLineId = clonePl?.product_line_id || null;
    }

    const discSnap =
      default_discount_pct_snapshot !== undefined && default_discount_pct_snapshot !== ''
        ? Number(default_discount_pct_snapshot)
        : brand.default_discount_pct;

    const createdPl = await insertDoc('price_lists', {
      brand_id: bId,
      product_line_id: resolvedLineId,
      name: name.trim(),
      effective_date,
      import_date: new Date().toISOString().slice(0, 19).replace('T', ' '),
      source_filename: '',
      default_discount_pct_snapshot: discSnap,
      notes: notes || '',
      created_by: req.user.id,
    });
    const newPlId = createdPl.id;

    if (clone_from_price_list_id) {
      const oldItems = await findAll('price_list_items', { price_list_id: Number(clone_from_price_list_id) });
      if (oldItems.length > 0) {
        await insertManyDocs(
          'price_list_items',
          oldItems.map((it) => ({
            price_list_id: newPlId,
            brand_product_id: it.brand_product_id,
            list_price: it.list_price,
          }))
        );
      }
    }

    const custDiscs = await findAll('customer_brand_discounts', { brand_id: bId });
    if (custDiscs.length > 0) {
      await insertManyDocs(
        'price_list_customer_discounts',
        custDiscs.map((cd) => ({
          price_list_id: newPlId,
          customer_id: cd.customer_id,
          discount_pct: cd.discount_pct,
        }))
      );
    }

    await logAudit(req.user, 'CREATE_PRICE_LIST', 'price_list', newPlId, `Created price list version "${name}" for ${brand.name}`);
    return res.status(201).json({ id: newPlId });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to create price list version' });
  } finally {
    // Create version finalized
  }
});

// Step 1: Upload and parse Excel headers & preview rows (stored cleanly in MongoDB temp_uploads)
router.post('/parse-excel', requireAuth, requirePermission('import_pricelists'), upload.single('file'), async (req, res) => {
  if (!req.file?.buffer) {
    return res.status(400).json({ error: 'Please upload a valid .xlsx or .xls file' });
  }

  try {
    const XLSX = await getXlsx();
    const workbook = XLSX.read(req.file.buffer);
    const sheetNames = workbook.SheetNames;
    const activeSheetName = req.body.sheetName && sheetNames.includes(req.body.sheetName) ? req.body.sheetName : sheetNames[0];
    const sheet = workbook.Sheets[activeSheetName];
    const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

    if (!rawRows.length) {
      return res.status(400).json({ error: 'Uploaded Excel sheet contains no rows' });
    }

    const token = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
    await col('temp_uploads').insertOne({
      _id: token,
      token,
      originalFilename: req.file.originalname,
      fileBase64: req.file.buffer.toString('base64'),
      createdAt: new Date(),
    });

    const headers = Object.keys(rawRows[0]);
    const suggestedMapping = autoDetectMapping(headers);

    return res.status(200).json({
      tempFileToken: token,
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

    const tmpDoc = await col('temp_uploads').findOne({ token: String(tempFileToken) });
    if (!tmpDoc?.fileBase64) {
      return res.status(404).json({ error: 'Temporary upload expired. Please re-upload the Excel file.' });
    }

    const bId = Number(brand_id);
    const lineId = product_line_id ? Number(product_line_id) : null;
    const brand = await col('brands').findOne({ id: bId });
    if (!brand) return res.status(404).json({ error: 'Brand not found' });

    const XLSX = await getXlsx();
    const workbook = XLSX.read(Buffer.from(tmpDoc.fileBase64, 'base64'));
    const activeSheet = sheetName && workbook.SheetNames.includes(sheetName) ? sheetName : workbook.SheetNames[0];
    const rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[activeSheet], { defval: '' });

    const [allUpcs, brandProducts, categories, latestPl] = await Promise.all([
      findAll('universal_products', { is_active: 1 }),
      findAll('brand_products', { brand_id: bId }),
      findAll('categories', {}),
      col('price_lists').findOne(
        lineId ? { brand_id: bId, product_line_id: lineId } : { brand_id: bId },
        { sort: { effective_date: -1, id: -1 } }
      ),
    ]);

    const latestPrices = latestPl ? await findAll('price_list_items', { price_list_id: latestPl.id }) : [];
    const latestPriceByBp = new Map(latestPrices.map((p) => [p.brand_product_id, p.list_price]));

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

      const matchedCat = catVal
        ? categories.find((c) => c.name.toLowerCase() === catVal.toLowerCase() || c.parent_type.toLowerCase() === catVal.toLowerCase())
        : null;

      let matchedUpc = upcVal ? allUpcs.find((u) => u.upc.toUpperCase() === upcVal) : null;

      let matchedBP = null;
      if (skuVal) {
        matchedBP = brandProducts.find((bp) => bp.brand_sku.toUpperCase() === skuVal);
      }
      if (!matchedBP && matchedUpc) {
        matchedBP = brandProducts.find((bp) => bp.universal_product_id === matchedUpc.id);
      }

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
        if (latestPriceByBp.has(matchedBP.id)) {
          previousPrice = latestPriceByBp.get(matchedBP.id);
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
        action: 'import',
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

// Step 3: Confirm & persist new immutable price list version in MongoDB
router.post('/confirm-import', requireAuth, requirePermission('import_pricelists'), async (req, res) => {
  try {
    const {
      tempFileToken,
      originalFilename,
      brand_id,
      product_line_id,
      new_product_line_name,
      price_list_name,
      effective_date,
      default_discount_pct_snapshot,
      notes,
      rows,
    } = req.body || {};

    if (!brand_id || !price_list_name || !effective_date || !Array.isArray(rows)) {
      return res.status(400).json({ error: 'Brand, price list name, effective date, and reviewed rows are required' });
    }

    const bId = Number(brand_id);
    const brand = await col('brands').findOne({ id: bId });
    if (!brand) return res.status(404).json({ error: 'Brand not found' });

    let storedFileBase64 = null;
    if (tempFileToken) {
      const tmpDoc = await col('temp_uploads').findOne({ token: String(tempFileToken) });
      if (tmpDoc?.fileBase64) {
        storedFileBase64 = tmpDoc.fileBase64;
        await col('temp_uploads').deleteOne({ token: String(tempFileToken) }).catch(() => {});
      }
    }

    const discSnap =
      default_discount_pct_snapshot !== undefined && default_discount_pct_snapshot !== ''
        ? Number(default_discount_pct_snapshot)
        : brand.default_discount_pct;

    let resolvedLineId = product_line_id ? Number(product_line_id) : null;
    if (!resolvedLineId && new_product_line_name && String(new_product_line_name).trim()) {
      const cleanLine = String(new_product_line_name).trim();
      const existingLine = await col('brand_product_lines').findOne({
        brand_id: bId,
        name: { $regex: `^${escapeRegex(cleanLine)}$`, $options: 'i' },
      });
      if (existingLine) {
        await updateDoc('brand_product_lines', { id: existingLine.id }, { is_active: 1 });
        resolvedLineId = existingLine.id;
      } else {
        const lineDoc = await insertDoc('brand_product_lines', {
          brand_id: bId,
          name: cleanLine,
          description: `${brand.name} - ${cleanLine}`,
          is_active: 1,
        });
        resolvedLineId = lineDoc.id;
      }
    }

    const plCreated = await insertDoc('price_lists', {
      brand_id: bId,
      product_line_id: resolvedLineId,
      name: price_list_name.trim(),
      effective_date,
      import_date: new Date().toISOString().slice(0, 19).replace('T', ' '),
      source_filename: originalFilename || 'excel_import.xlsx',
      stored_file_base64: storedFileBase64,
      default_discount_pct_snapshot: discSnap,
      notes: notes || '',
      created_by: req.user.id,
    });
    const newPlId = plCreated.id;

    const custDiscs = await findAll('customer_brand_discounts', { brand_id: bId });
    if (custDiscs.length > 0) {
      await insertManyDocs(
        'price_list_customer_discounts',
        custDiscs.map((cd) => ({
          price_list_id: newPlId,
          customer_id: cd.customer_id,
          discount_pct: cd.discount_pct,
        }))
      );
    }

    let importedCount = 0;
    let updatedExistingCount = 0;
    let newProductsCreated = 0;
    let newUpcsCreated = 0;
    let skippedCount = 0;

    const [existingUpcs, existingBrandProds] = await Promise.all([
      findAll('universal_products', {}),
      findAll('brand_products', { brand_id: bId }),
    ]);
    const upcByCode = new Map(existingUpcs.map((u) => [String(u.upc).toUpperCase(), u]));
    const bpBySku = new Map(existingBrandProds.map((bp) => [String(bp.brand_sku).toUpperCase(), bp]));
    const pliDocs = [];
    const seenBpInPl = new Map();

    for (const r of rows) {
      if (r.status === 'error' || r.action === 'skip') {
        skippedCount += 1;
        continue;
      }

      let upcId = r.universal_product_id ? Number(r.universal_product_id) : null;
      if (!upcId && r.createNewUpc && r.newUpcCode) {
        const cleanUpc = String(r.newUpcCode).trim().toUpperCase();
        const existingUpc = upcByCode.get(cleanUpc);
        if (existingUpc) {
          upcId = existingUpc.id;
        } else {
          const createdUpc = await insertDoc('universal_products', {
            upc: cleanUpc,
            name: r.productName,
            category_id: r.category_id ? Number(r.category_id) : null,
            size: r.size || '',
            angle_or_spec: r.specification || '',
            material: '',
            unit: r.unit || 'Pcs',
            description: `Created during Excel import (${price_list_name})`,
            is_active: 1,
          });
          upcByCode.set(cleanUpc, createdUpc);
          upcId = createdUpc.id;
          newUpcsCreated += 1;
        }
      }

      let bpId = r.brand_product_id ? Number(r.brand_product_id) : null;
      if (!bpId && r.sku) {
        const bySku = bpBySku.get(String(r.sku).trim().toUpperCase());
        if (bySku) bpId = bySku.id;
      }

      if (bpId) {
        const existingBp = existingBrandProds.find((x) => x.id === bpId);
        await updateDoc('brand_products', { id: bpId }, {
          product_line_id: resolvedLineId || existingBp?.product_line_id || null,
          universal_product_id: upcId || existingBp?.universal_product_id || null,
          brand_product_name: r.productName,
          size: r.size || existingBp?.size || '',
          specification: r.specification || existingBp?.specification || '',
          unit: r.unit || existingBp?.unit || 'Pcs',
        });
        updatedExistingCount += 1;
      } else {
        const sku = String(r.sku || `${brand.code}-${Date.now().toString().slice(-5)}`).trim().toUpperCase();
        const createdBp = await insertDoc('brand_products', {
          brand_id: bId,
          product_line_id: resolvedLineId,
          universal_product_id: upcId,
          brand_product_name: r.productName,
          brand_sku: sku,
          category_id: r.category_id ? Number(r.category_id) : null,
          size: r.size || '',
          specification: r.specification || '',
          unit: r.unit || 'Pcs',
          is_active: 1,
        });
        bpBySku.set(sku, createdBp);
        existingBrandProds.push(createdBp);
        bpId = createdBp.id;
        newProductsCreated += 1;
      }

      seenBpInPl.set(bpId, Number(r.listPrice));
      importedCount += 1;
    }

    for (const [bpId, listPrice] of seenBpInPl.entries()) {
      pliDocs.push({ price_list_id: newPlId, brand_product_id: bpId, list_price: listPrice });
    }
    if (pliDocs.length > 0) {
      await insertManyDocs('price_list_items', pliDocs);
    }

    const summary = {
      price_list_id: Number(newPlId),
      importedCount,
      updatedExistingCount,
      newProductsCreated,
      newUpcsCreated,
      skippedCount,
    };

    await logAudit(
      req.user,
      'IMPORT_PRICE_LIST',
      'price_list',
      newPlId,
      `Imported "${price_list_name}" for ${brand.name}: ${importedCount} items (${newProductsCreated} new products, ${newUpcsCreated} new UPCs)`,
      summary
    );

    return res.status(201).json(summary);
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to confirm price list import' });
  } finally {
    // Confirm import finalized
  }
});

export default router;
