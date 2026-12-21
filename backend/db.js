import { MongoClient } from 'mongodb';
import { getEnvMongoUri } from './env.js';
import { hashPassword } from './auth.js';
import { syncDuraFlowOfficialLists } from './duraFlowData.js';
import { POPULAR_PRODUCT_LINES, syncPopularOfficialLists } from './popularData.js';
import { DEFAULT_ROLES } from './permissions.js';
import { REWARD_MILESTONES_DEFAULTS, recalculatePlumberLoyalty } from './loyaltyEngine.js';

export const ALL_COLLECTIONS = [
  'users',
  'roles',
  'company_settings',
  'categories',
  'brands',
  'brand_product_lines',
  'universal_products',
  'brand_products',
  'price_lists',
  'price_list_items',
  'shop_items',
  'customers',
  'customer_brand_discounts',
  'price_list_customer_discounts',
  'quotations',
  'quotation_items',
  'invoices',
  'invoice_items',
  'payments',
  'plumbers',
  'referred_sales',
  'reward_milestones',
  'reward_redemptions',
  'points_ledger',
  'supplier_accounts',
  'supplier_invoices',
  'supplier_payments',
  'supplier_incentives',
  'supplier_adjustments',
  'audit_logs',
];

let mongoClient = null;
let mongoDb = null;
let connectPromise = null;
let dbSeeded = false;
let testDbOverride = null;

export function setMongoDbForTesting(mockDb) {
  testDbOverride = mockDb || null;
  mongoDb = testDbOverride;
  dbSeeded = false;
  connectPromise = null;
}

export function nowSqlDate() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

export function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

export function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isMongoConfigured() {
  return Boolean(testDbOverride || getEnvMongoUri());
}

export function getDb() {
  if (testDbOverride) return testDbOverride;
  if (!mongoDb) {
    throw new Error('MongoDB not initialized yet; await ensureDbReady() first.');
  }
  return mongoDb;
}

export function col(name) {
  return getDb().collection(name);
}

export async function nextIds(collectionName, count = 1) {
  const n = Math.max(1, Number(count) || 1);
  const res = await col('counters').findOneAndUpdate(
    { _id: collectionName },
    { $inc: { seq: n } },
    { upsert: true, returnDocument: 'after' }
  );
  const endSeq = Number(res?.seq ?? res?.value?.seq ?? n);
  const startSeq = endSeq - n + 1;
  return Array.from({ length: n }, (_, i) => startSeq + i);
}

export async function nextId(collectionName) {
  const [id] = await nextIds(collectionName, 1);
  return id;
}

export async function syncCounter(collectionName) {
  const top = await col(collectionName).find({}, { projection: { id: 1, _id: 0 } }).sort({ id: -1 }).limit(1).toArray();
  const maxId = Number(top[0]?.id || 0);
  await col('counters').updateOne(
    { _id: collectionName },
    { $max: { seq: maxId } },
    { upsert: true }
  );
  return maxId;
}

export async function findAll(collectionName, filter = {}, sort = { id: 1 }) {
  return await col(collectionName).find(filter, { projection: { _id: 0 } }).sort(sort).toArray();
}

export async function findOne(collectionName, filter = {}) {
  return await col(collectionName).findOne(filter, { projection: { _id: 0 } });
}

export async function insertDoc(collectionName, doc) {
  const id = doc.id !== undefined && doc.id !== null ? Number(doc.id) : await nextId(collectionName);
  const ts = nowSqlDate();
  const record = {
    created_at: ts,
    updated_at: ts,
    ...doc,
    id,
  };
  await col(collectionName).insertOne({ ...record, _id: id });
  if (doc.id !== undefined && doc.id !== null) {
    await col('counters').updateOne({ _id: collectionName }, { $max: { seq: id } }, { upsert: true });
  }
  return record;
}

export async function insertManyDocs(collectionName, docs) {
  if (!docs || docs.length === 0) return [];
  const ids = await nextIds(collectionName, docs.length);
  const ts = nowSqlDate();
  const records = docs.map((doc, idx) => ({
    created_at: ts,
    updated_at: ts,
    ...doc,
    id: ids[idx],
  }));
  await col(collectionName).insertMany(
    records.map((r) => ({ ...r, _id: r.id })),
    { ordered: false }
  );
  return records;
}

export async function updateDoc(collectionName, filter, setFields) {
  return await col(collectionName).updateOne(filter, {
    $set: { ...setFields, updated_at: nowSqlDate() },
  });
}

export async function updateManyDocs(collectionName, filter, setFields) {
  return await col(collectionName).updateMany(filter, {
    $set: { ...setFields, updated_at: nowSqlDate() },
  });
}

export async function deleteDocs(collectionName, filter) {
  return await col(collectionName).deleteMany(filter);
}

export async function logAudit(user, action, entityType, entityId, summary, details = null) {
  try {
    await insertDoc('audit_logs', {
      user_id: user?.id ?? null,
      username: user?.username ?? 'system',
      user_role: user?.role ?? 'System',
      action,
      entity_type: entityType,
      entity_id: entityId ? String(entityId) : null,
      summary,
      details_json: details ? JSON.stringify(details) : null,
    });
  } catch (err) {
    console.error('Audit log write failed:', err.message);
  }
}

async function ensureIndexes() {
  const indexTasks = [
    col('users').createIndex({ id: 1 }, { unique: true }),
    col('users').createIndex({ username: 1 }, { unique: true }),
    col('roles').createIndex({ id: 1 }, { unique: true }),
    col('roles').createIndex({ name: 1 }, { unique: true }),
    col('brands').createIndex({ id: 1 }, { unique: true }),
    col('universal_products').createIndex({ id: 1 }, { unique: true }),
    col('universal_products').createIndex({ upc: 1 }, { unique: true }),
    col('brand_products').createIndex({ id: 1 }, { unique: true }),
    col('brand_products').createIndex({ brand_id: 1 }),
    col('brand_products').createIndex({ universal_product_id: 1 }),
    col('price_lists').createIndex({ id: 1 }, { unique: true }),
    col('price_list_items').createIndex({ price_list_id: 1, brand_product_id: 1 }),
    col('quotations').createIndex({ id: 1 }, { unique: true }),
    col('invoices').createIndex({ id: 1 }, { unique: true }),
    col('plumbers').createIndex({ id: 1 }, { unique: true }),
    col('supplier_accounts').createIndex({ id: 1 }, { unique: true }),
    col('temp_uploads').createIndex({ createdAt: 1 }, { expireAfterSeconds: 3600 }),
  ];
  await Promise.all(indexTasks.map((p) => p.catch(() => {})));
}

export async function ensureRoleDefaults() {
  for (const r of DEFAULT_ROLES) {
    const existing = await col('roles').findOne({ name: r.name });
    if (!existing) {
      await insertDoc('roles', {
        name: r.name,
        description: r.description,
        permissions_json: JSON.stringify(r.permissions),
        is_system: r.is_system,
      });
    }
  }
}

export async function ensureBrandProductLinesBackfill() {
  const existingLines = await findAll('brand_product_lines', {});
  const lineKeyMap = new Map(existingLines.map((l) => [`${l.brand_id}::${String(l.name).toLowerCase()}`, l]));

  const ensureLine = async (brandId, name, description = '') => {
    const key = `${brandId}::${String(name).toLowerCase()}`;
    const existing = lineKeyMap.get(key);
    if (existing) return existing.id;
    const inserted = await insertDoc('brand_product_lines', {
      brand_id: brandId,
      name,
      description,
      is_active: 1,
    });
    lineKeyMap.set(key, inserted);
    return inserted.id;
  };

  const defaultsByBrandName = {
    'Dura Flow': [
      ['PPRC Pipes & Fittings', 'PPRC pipes, sockets, elbows, tees, valves, clamps'],
      ['uPVC Pipes & Fittings', 'uPVC drainage/pressure pipes, elbows, tees, traps, solvent bond'],
      ['Electric Conduit Pipes & Fittings', 'BS-6099 electric conduit pipes, bends, wall/fan/light boxes'],
      ['Water Tanks', 'Overhead and underground water storage tanks'],
      ['Flush Tanks', 'WC flush tanks and cistern fittings'],
      ['Manhole Covers', 'Heavy-duty manhole covers and frames'],
    ],
    Popular: POPULAR_PRODUCT_LINES,
    'Dura Max': [['uPVC Pipes & Fittings', 'uPVC heavy-duty pipes and fittings']],
    'Master Sanitary': [['Valves & Brass Fittings', 'Brass ball valves, gate valves, and sanitary taps']],
    'Pakistan Cables': [['Cables & Breakers', 'Copper wiring cables and MCB circuit breakers']],
    'Schneider Electric': [['Switches & Switchgear', 'Modular switches, sockets, and MCB switchgear']],
  };

  const allBrands = await findAll('brands', {});
  for (const b of allBrands) {
    const defs = defaultsByBrandName[b.name];
    if (defs) {
      for (const [lineName, desc] of defs) {
        await ensureLine(b.id, lineName, desc);
      }
    }

    if (b.name === 'Dura Flow') {
      const pprcId = await ensureLine(b.id, 'PPRC Pipes & Fittings');
      const upvcId = await ensureLine(b.id, 'uPVC Pipes & Fittings');
      const condId = await ensureLine(b.id, 'Electric Conduit Pipes & Fittings');

      await updateManyDocs('brand_products', { brand_id: b.id, product_line_id: null, brand_sku: { $regex: '^DF-PPRC-' } }, { product_line_id: pprcId });
      await updateManyDocs('brand_products', { brand_id: b.id, product_line_id: null, brand_sku: { $regex: '^DF-UPVC-' } }, { product_line_id: upvcId });
      await updateManyDocs('brand_products', { brand_id: b.id, product_line_id: null, brand_sku: { $regex: '^DF-COND-' } }, { product_line_id: condId });

      await updateManyDocs('price_lists', { brand_id: b.id, product_line_id: null, name: { $regex: 'pprc', $options: 'i' } }, { product_line_id: pprcId });
      await updateManyDocs('price_lists', { brand_id: b.id, product_line_id: null, name: { $regex: 'upvc', $options: 'i' } }, { product_line_id: upvcId });
      await updateManyDocs('price_lists', { brand_id: b.id, product_line_id: null, name: { $regex: 'conduit', $options: 'i' } }, { product_line_id: condId });
    }

    if (b.name === 'Popular') {
      const legacy = await findOne('brand_product_lines', { brand_id: b.id, name: 'uPVC Pipes & Fittings' });
      if (legacy) {
        const used =
          (await col('brand_products').countDocuments({ product_line_id: legacy.id })) +
          (await col('price_lists').countDocuments({ product_line_id: legacy.id }));
        if (used === 0) await deleteDocs('brand_product_lines', { id: legacy.id });
      }
    }

    const unlinkedProdCount = await col('brand_products').countDocuments({ brand_id: b.id, product_line_id: null });
    const unlinkedPlCount = await col('price_lists').countDocuments({ brand_id: b.id, product_line_id: null });
    if (unlinkedProdCount > 0 || unlinkedPlCount > 0) {
      const brandLines = await findAll('brand_product_lines', { brand_id: b.id }, { id: 1 });
      const fallbackId = brandLines[0]
        ? brandLines[0].id
        : await ensureLine(b.id, 'General Products', `Standard ${b.name} product range`);
      await updateManyDocs('brand_products', { brand_id: b.id, product_line_id: null }, { product_line_id: fallbackId });
      await updateManyDocs('price_lists', { brand_id: b.id, product_line_id: null }, { product_line_id: fallbackId });
    }
  }
}

async function seedShopItemsIfEmpty() {
  const count = await col('shop_items').countDocuments({});
  if (count > 0) return;

  const catPipeDoc = await col('categories').findOne({ parent_type: 'Sanitary' }, { sort: { id: 1 } });
  const catElecDoc = await col('categories').findOne({ parent_type: 'Electrical' }, { sort: { id: 1 } });
  const catPipe = catPipeDoc?.id || null;
  const catElec = catElecDoc?.id || null;

  await insertManyDocs('shop_items', [
    { sku: 'SHOP-BN-050', name: 'Barrel Nipple 1/2 Inch (Brass)', category_id: catPipe, size: '1/2 Inch', specification: 'Heavy Brass', unit: 'Pcs', cost_price: 110, selling_price: 140, default_discount_pct: 0, is_active: 1 },
    { sku: 'SHOP-BN-075', name: 'Barrel Nipple 3/4 Inch (Brass)', category_id: catPipe, size: '3/4 Inch', specification: 'Heavy Brass', unit: 'Pcs', cost_price: 150, selling_price: 190, default_discount_pct: 0, is_active: 1 },
    { sku: 'SHOP-PH-004', name: 'Pipe Hook / Clamp 4 Inch', category_id: catPipe, size: '4 Inch', specification: 'Heavy GI Clamp', unit: 'Pcs', cost_price: 45, selling_price: 65, default_discount_pct: 0, is_active: 1 },
    { sku: 'SHOP-PH-003', name: 'Pipe Hook / Clamp 3 Inch', category_id: catPipe, size: '3 Inch', specification: 'Heavy GI Clamp', unit: 'Pcs', cost_price: 35, selling_price: 50, default_discount_pct: 0, is_active: 1 },
    { sku: 'SHOP-TT-001', name: 'PTFE Teflon Tape (12mm)', category_id: catPipe, size: '12mm', specification: 'Thread Seal Tape', unit: 'Roll', cost_price: 30, selling_price: 45, default_discount_pct: 0, is_active: 1 },
    { sku: 'SHOP-SC-100', name: 'uPVC Solvent Cement (100ml)', category_id: catPipe, size: '100ml', specification: 'Fast Weld Adhesive', unit: 'Tin', cost_price: 170, selling_price: 220, default_discount_pct: 0, is_active: 1 },
    { sku: 'SHOP-RP-100', name: 'Steel Screws & Rawal Plugs (Box)', category_id: catPipe, size: 'Standard', specification: '100 Pcs Pack', unit: 'Box', cost_price: 260, selling_price: 350, default_discount_pct: 0, is_active: 1 },
    { sku: 'SHOP-ET-001', name: 'PVC Electrical Insulation Tape', category_id: catElec, size: 'Standard', specification: 'Flame Retardant', unit: 'Roll', cost_price: 40, selling_price: 60, default_discount_pct: 0, is_active: 1 },
  ]);
}

async function seedLoyaltyIfEmpty() {
  for (const m of REWARD_MILESTONES_DEFAULTS) {
    const existing = await col('reward_milestones').findOne({ required_points: m.required_points });
    if (!existing) {
      await insertDoc('reward_milestones', { ...m, is_active: 1 });
    }
  }

  const mgrRole = await col('roles').findOne({ name: 'Manager' });
  if (mgrRole) {
    try {
      const perms = JSON.parse(mgrRole.permissions_json || '[]');
      if (Array.isArray(perms) && !perms.includes('manage_loyalty')) {
        perms.push('manage_loyalty');
        await updateDoc('roles', { id: mgrRole.id }, { permissions_json: JSON.stringify(perms) });
      }
    } catch {
      // ignore
    }
  }
}

export async function seedSupplierAccountsIfEmpty() {
  const existing = await col('supplier_accounts').findOne({});
  if (!existing) {
    const dfBrand = await col('brands').findOne({ name: { $regex: '^dura flow$', $options: 'i' } });
    await insertDoc('supplier_accounts', {
      brand_id: dfBrand ? dfBrand.id : null,
      code: 'DURAFLOW',
      name: 'Dura Flow',
      default_fixed_discount_pct: 20,
      eligible_categories_label: 'uPVC & PPRC Items',
      non_eligible_categories_label: 'Water Tanks, Flush Tanks, Manhole Covers, Garden Pipes, Other Items',
      opening_balance: 0,
      notes: 'Primary Dura Flow supplier purchase account, incentives & ledger reconciliation',
      is_active: 1,
    });
  }

  const mgr = await col('roles').findOne({ name: 'Manager' });
  if (mgr) {
    try {
      const parsed = JSON.parse(mgr.permissions_json || '[]');
      if (Array.isArray(parsed) && !parsed.includes('manage_suppliers')) {
        parsed.push('manage_suppliers');
        await updateDoc('roles', { id: mgr.id }, { permissions_json: JSON.stringify(parsed) });
      }
    } catch {
      // ignore
    }
  }
}

async function seedIfEmpty() {
  await ensureRoleDefaults();
  const userCount = await col('users').countDocuments({});
  if (userCount > 0) {
    await seedShopItemsIfEmpty();
    await ensureBrandProductLinesBackfill();
    await seedLoyaltyIfEmpty();
    await seedSupplierAccountsIfEmpty();
    return;
  }

  await insertManyDocs('users', [
    { username: 'admin', full_name: 'ALHRSH Administrator', email: 'admin@alhrsh.com', password_hash: hashPassword('admin123'), role: 'Admin', is_active: 1, token_version: 1 },
    { username: 'manager', full_name: 'Tariq Mahmood (Manager)', email: 'manager@alhrsh.com', password_hash: hashPassword('manager123'), role: 'Manager', is_active: 1, token_version: 1 },
    { username: 'operator', full_name: 'Bilal Ahmed (Billing)', email: 'billing@alhrsh.com', password_hash: hashPassword('operator123'), role: 'Billing Operator', is_active: 1, token_version: 1 },
  ]);

  await insertDoc('company_settings', {
    id: 1,
    company_name: 'ALHRSH Billing & Quotation System',
    tagline: 'Sanitary Ware, uPVC Pipes, Fittings & Electrical Solutions',
    address: 'Main Sanitary & Electrical Market, Suite 14, Lahore',
    phone: '+92 300 5550192',
    email: 'sales@alhrsh.com',
    tax_number: 'NTN-4498210-7',
    currency_symbol: 'Rs.',
    invoice_prefix: 'INV',
    next_invoice_number: 1001,
    quotation_prefix: 'QTN',
    next_quotation_number: 1001,
    invoice_footer_note: 'Goods once sold will be exchanged within 7 days in original condition. Thank you for your business!',
    quotation_footer_note: 'Quotation valid for 15 days from issue date. Rates subject to brand price list revision.',
    allow_operator_price_override: 0,
    gemini_api_key: '',
  });

  await insertManyDocs('categories', [
    { name: 'Sanitary - Pipes & Fittings', parent_type: 'Sanitary', description: 'uPVC, PPRC pipes, elbows, tees, sockets, traps', is_active: 1 },
    { name: 'Sanitary - Valves & Taps', parent_type: 'Sanitary', description: 'Brass ball valves, gate valves, bib cocks', is_active: 1 },
    { name: 'Electrical - Switches & Sockets', parent_type: 'Electrical', description: 'Modular switches, multi sockets, dimmers', is_active: 1 },
    { name: 'Electrical - Cables & Breakers', parent_type: 'Electrical', description: 'Copper cables, MCB breakers, DB boxes', is_active: 1 },
  ]);

  await insertManyDocs('brands', [
    { name: 'Dura Flow', code: 'DF', description: 'Premium uPVC & PPRC sanitary piping systems', contact_info: 'support@duraflow.pk', default_discount_pct: 49, is_active: 1 },
    { name: 'Popular', code: 'POP', description: 'Popular Pipes & Sanitary Fittings', contact_info: 'sales@popularpipes.pk', default_discount_pct: 40, is_active: 1 },
    { name: 'Dura Max', code: 'DM', description: 'Dura Max heavy-duty sanitary fittings', contact_info: 'info@duramax.pk', default_discount_pct: 45, is_active: 1 },
  ]);

  await insertDoc('customers', {
    name: 'Walk-in Cash Customer',
    company_name: 'Cash Counter',
    phone: '',
    email: '',
    address: 'Counter Sale',
    city: '',
    tax_id: '',
    opening_balance: 0,
    notes: 'Default walk-in counter customer',
    is_active: 1,
  });

  await syncDuraFlowOfficialLists(null, 1, { manageTransaction: false });
  await syncPopularOfficialLists(null, 1, { manageTransaction: false });

  await seedShopItemsIfEmpty();
  await ensureBrandProductLinesBackfill();
  await seedLoyaltyIfEmpty();
  await seedSupplierAccountsIfEmpty();
  await logAudit({ id: 1, username: 'admin', role: 'Admin' }, 'SYSTEM_SEED', 'system', 'init', 'Initialized ALHRSH Billing & Quotation System in MongoDB with clean production catalog (zero dummy transactions)');
}

export async function ensureDbReady() {
  if (testDbOverride) {
    if (!dbSeeded) {
      await ensureIndexes();
      await seedIfEmpty();
      dbSeeded = true;
    }
    return testDbOverride;
  }

  const uri = getEnvMongoUri();
  if (!uri) {
    throw new Error('MONGODB_URI is required (configure a valid mongodb:// or mongodb+srv:// connection string in .env or Vercel Environment Variables).');
  }

  if (mongoDb && dbSeeded) return mongoDb;
  if (!connectPromise) {
    connectPromise = (async () => {
      if (!mongoClient) {
        mongoClient = new MongoClient(uri, {
          serverSelectionTimeoutMS: 8000,
          connectTimeoutMS: 8000,
          maxPoolSize: 10,
        });
        await mongoClient.connect();
      }
      const rawDbName = String(process.env.MONGODB_DB_NAME || 'alhrsh').trim();
      const dbName = !rawDbName || /[./\\ "$*<>:|?]/.test(rawDbName) ? 'alhrsh' : rawDbName;
      mongoDb = mongoClient.db(dbName);
      if (!dbSeeded) {
        await ensureIndexes();
        await seedIfEmpty();
        dbSeeded = true;
      }
      return mongoDb;
    })().catch((err) => {
      connectPromise = null;
      throw err;
    });
  }
  return await connectPromise;
}

export async function exportJsonBackup() {
  const snapshot = {};
  await Promise.all(
    ALL_COLLECTIONS.map(async (name) => {
      snapshot[name] = await findAll(name, {}, { id: 1 });
    })
  );
  return {
    format: 'alhrsh-mongodb-backup-v1',
    exported_at: new Date().toISOString(),
    collections: snapshot,
  };
}

export async function restoreJsonBackup(payload) {
  const collections = payload?.collections;
  if (!collections || !Array.isArray(collections.users) || !Array.isArray(collections.brands) || !Array.isArray(collections.universal_products)) {
    throw new Error('Invalid ALHRSH JSON backup: missing users, brands, or universal_products collections');
  }

  for (const name of ALL_COLLECTIONS) {
    const docs = Array.isArray(collections[name]) ? collections[name] : [];
    await col(name).deleteMany({});
    if (docs.length > 0) {
      await col(name).insertMany(
        docs.map((d) => ({ ...d, _id: d.id })),
        { ordered: false }
      );
    }
    await syncCounter(name);
  }
  await ensureRoleDefaults();
  await ensureBrandProductLinesBackfill();
  await seedSupplierAccountsIfEmpty();
  return Object.fromEntries(ALL_COLLECTIONS.map((c) => [c, (collections[c] || []).length]));
}
