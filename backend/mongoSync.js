import { MongoClient } from 'mongodb';
import { getEnvMongoUri, isPlaceholderMongoUri, normalizeMongoUri } from './env.js';
import {
  clearDirtyTables,
  getDb,
  initSchema,
  isMongoPrimaryMode,
  logAudit,
  peekDirtyTables,
  seedSupplierAccountsIfEmpty,
  setSuppressDirtyTracking,
} from './db.js';

export const SYNC_TABLES = [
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

export const SYNC_TABLE_SET = new Set(SYNC_TABLES);
const clientCache = new Map();
let lastSyncedVersion = 0;

export function maskMongoUri(uri) {
  if (!uri || typeof uri !== 'string') return '';
  return uri.replace(/(mongodb(?:\+srv)?:\/\/[^:]+:)([^@]+)(@)/i, '$1****$3');
}

export function getMongoConfig() {
  const db = getDb();
  const s = db.prepare('SELECT * FROM company_settings WHERE id = 1').get() || {};
  const envUri = getEnvMongoUri();
  const settingsUri = !isPlaceholderMongoUri(s.mongodb_uri) ? normalizeMongoUri(s.mongodb_uri) : '';
  const uri = envUri || settingsUri;
  const dbName = (process.env.MONGODB_DB_NAME || s.mongodb_db_name || 'alhrsh').trim() || 'alhrsh';
  return {
    uri,
    masked_uri: maskMongoUri(uri),
    has_uri: Boolean(uri),
    source: envUri ? 'env' : settingsUri ? 'settings' : 'none',
    active_mode: isMongoPrimaryMode() || Boolean(settingsUri && s.mongodb_auto_sync) ? 'mongodb' : 'local_fallback',
    db_name: dbName,
    atlas_project_url:
      s.mongodb_atlas_project_url || 'https://cloud.mongodb.com/v2/6b0fbc5875abf5808e96c518#/settings/groupSettings',
    auto_sync: Boolean(envUri) || Boolean(s.mongodb_auto_sync),
    last_sync_at: s.mongodb_last_sync_at || null,
    last_sync_status: s.mongodb_last_sync_status || null,
    dirty_pending: peekDirtyTables().filter((t) => SYNC_TABLE_SET.has(t)).length,
  };
}

export function validateMongoUri(uri) {
  const trimmed = String(uri || '').trim();
  if (!trimmed || isPlaceholderMongoUri(trimmed)) {
    return 'MongoDB connection string is required (set MONGODB_URI in .env / Vercel env vars, or paste it below).';
  }
  if (!/^mongodb(\+srv)?:\/\//i.test(trimmed)) {
    return 'Connection string must start with mongodb:// or mongodb+srv:// (from Atlas -> Connect -> Drivers, not the cloud.mongodb.com web URL)';
  }
  return null;
}

async function getPooledClient(uri) {
  let promise = clientCache.get(uri);
  if (!promise) {
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      maxPoolSize: 5,
    });
    promise = client.connect().then(() => client).catch((err) => {
      clientCache.delete(uri);
      throw err;
    });
    clientCache.set(uri, promise);
  }
  return promise;
}

async function withMongoClient(uri, dbName, fn) {
  const client = await getPooledClient(uri);
  try {
    const mdb = client.db(dbName || 'alhrsh');
    return await fn(mdb, client);
  } catch (err) {
    // Evict dead pooled socket so next call reconnects cleanly
    if (/closed|topology|ECONNRESET|ETIMEDOUT|Authentication|ENOTFOUND/i.test(String(err?.message || ''))) {
      clientCache.delete(uri);
      await client.close().catch(() => {});
    }
    throw err;
  }
}

export async function testMongoConnection(customUri, customDbName) {
  const cfg = getMongoConfig();
  const uri = normalizeMongoUri(customUri !== undefined ? String(customUri).trim() : cfg.uri) || cfg.uri;
  const dbName = (customDbName !== undefined ? String(customDbName).trim() : cfg.db_name) || 'alhrsh';
  const errMsg = validateMongoUri(uri);
  if (errMsg) throw new Error(errMsg);

  return await withMongoClient(uri, dbName, async (mdb) => {
    await mdb.command({ ping: 1 });
    const collections = await mdb.listCollections().toArray();
    const meta = await mdb.collection('_alhrsh_sync_meta').findOne({ _id: 'latest' });
    return {
      ok: true,
      db_name: dbName,
      collection_count: collections.length,
      collections: collections.map((c) => c.name),
      last_cloud_sync: meta || null,
    };
  });
}

export async function getMongoCollectionsSummary() {
  const cfg = getMongoConfig();
  const errMsg = validateMongoUri(cfg.uri);
  if (errMsg) {
    return { ok: false, configured: false, error: errMsg, db_name: cfg.db_name, collections: [] };
  }
  return await withMongoClient(cfg.uri, cfg.db_name, async (mdb) => {
    const [, meta, ...results] = await Promise.all([
      mdb.command({ ping: 1 }),
      mdb.collection('_alhrsh_sync_meta').findOne({ _id: 'latest' }),
      ...SYNC_TABLES.map(async (table) => ({
        name: table,
        count: await mdb.collection(table).countDocuments(),
      })),
    ]);
    return {
      ok: true,
      configured: true,
      db_name: cfg.db_name,
      source: cfg.source,
      meta: meta || null,
      collections: results,
      total_documents: results.reduce((sum, c) => sum + c.count, 0),
    };
  });
}

export async function syncTablesToMongo(tables = null, actor = null) {
  const cfg = getMongoConfig();
  const errMsg = validateMongoUri(cfg.uri);
  if (errMsg) throw new Error(errMsg);

  const list = (tables && tables.length > 0 ? tables : SYNC_TABLES).filter((t) => SYNC_TABLE_SET.has(t));
  if (list.length === 0) return { ok: true, db_name: cfg.db_name, counts: {}, skipped: true };

  const sqlite = getDb();
  const counts = {};

  try {
    await withMongoClient(cfg.uri, cfg.db_name, async (mdb) => {
      await Promise.all(
        list.map(async (table) => {
          const rows = sqlite.prepare(`SELECT * FROM ${table}`).all();
          const col = mdb.collection(table);
          await col.deleteMany({});
          if (rows.length > 0) {
            const docs = rows.map((row) => {
              const doc = { ...row, _id: row.id };
              if (table === 'company_settings') {
                delete doc.mongodb_uri;
              }
              return doc;
            });
            await col.insertMany(docs, { ordered: false });
          }
          counts[table] = rows.length;
        })
      );

      const nowIso = new Date().toISOString();
      const version = Date.now();
      lastSyncedVersion = version;
      await mdb.collection('_alhrsh_sync_meta').replaceOne(
        { _id: 'latest' },
        {
          _id: 'latest',
          version,
          synced_at: nowIso,
          synced_by: actor?.username || 'system',
          db_mode: cfg.active_mode,
          counts,
        },
        { upsert: true }
      );
    });

    clearDirtyTables(list);
    const nowText = new Date().toISOString();
    setSuppressDirtyTracking(true);
    try {
      sqlite
        .prepare('UPDATE company_settings SET mongodb_last_sync_at = ?, mongodb_last_sync_status = ? WHERE id = 1')
        .run(nowText, `MongoDB Synced (${list.length} collections)`);
    } finally {
      setSuppressDirtyTracking(false);
    }

    if (actor) {
      logAudit(actor, 'MONGODB_SYNC', 'system', 'mongodb', `Synced ${list.length} collections to MongoDB (${cfg.db_name})`, counts);
    }
    return { ok: true, db_name: cfg.db_name, synced_at: nowText, counts };
  } catch (err) {
    setSuppressDirtyTracking(true);
    try {
      sqlite
        .prepare('UPDATE company_settings SET mongodb_last_sync_status = ? WHERE id = 1')
        .run(`Error: ${err.message.slice(0, 180)}`);
    } catch {
      // ignore
    } finally {
      setSuppressDirtyTracking(false);
    }
    throw err;
  }
}

export async function syncAllToMongo(actor = null) {
  return await syncTablesToMongo(SYNC_TABLES, actor);
}

export async function restoreFromMongo(actor = null) {
  const cfg = getMongoConfig();
  const errMsg = validateMongoUri(cfg.uri);
  if (errMsg) throw new Error(errMsg);

  const sqlite = getDb();
  const localSettings =
    sqlite
      .prepare('SELECT mongodb_uri, mongodb_db_name, mongodb_atlas_project_url, mongodb_auto_sync FROM company_settings WHERE id = 1')
      .get() || {};

  const snapshot = {};
  let remoteMeta = null;
  await withMongoClient(cfg.uri, cfg.db_name, async (mdb) => {
    const [metaDoc, ...tableDocs] = await Promise.all([
      mdb.collection('_alhrsh_sync_meta').findOne({ _id: 'latest' }),
      ...SYNC_TABLES.map((table) => mdb.collection(table).find({}).toArray()),
    ]);
    remoteMeta = metaDoc;
    SYNC_TABLES.forEach((table, idx) => {
      snapshot[table] = tableDocs[idx].map(({ _id, ...rest }) => rest);
    });
  });

  if (!snapshot.users?.length || !snapshot.brands?.length) {
    throw new Error('Selected MongoDB database does not contain ALHRSH backup collections (users / brands missing).');
  }

  setSuppressDirtyTracking(true);
  sqlite.exec('PRAGMA foreign_keys = OFF;');
  sqlite.exec('BEGIN');
  try {
    for (const table of [...SYNC_TABLES].reverse()) {
      sqlite.exec(`DELETE FROM ${table}`);
    }

    for (const table of SYNC_TABLES) {
      const rows = snapshot[table] || [];
      if (rows.length === 0) continue;
      const validCols = new Set(sqlite.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));

      for (const row of rows) {
        const mergedRow =
          table === 'company_settings'
            ? {
                ...row,
                mongodb_uri: localSettings.mongodb_uri || row.mongodb_uri || '',
                mongodb_db_name: localSettings.mongodb_db_name || row.mongodb_db_name || cfg.db_name,
                mongodb_atlas_project_url: localSettings.mongodb_atlas_project_url || row.mongodb_atlas_project_url || '',
                mongodb_auto_sync: localSettings.mongodb_auto_sync ?? row.mongodb_auto_sync ?? 0,
              }
            : row;

        const cols = Object.keys(mergedRow).filter((k) => validCols.has(k));
        if (cols.length === 0) continue;
        const placeholders = cols.map(() => '?').join(', ');
        const stmt = sqlite.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`);
        stmt.run(...cols.map((c) => mergedRow[c] ?? null));
      }

      if (table !== 'company_settings') {
        const maxRow = sqlite.prepare(`SELECT COALESCE(MAX(id), 0) AS maxId FROM ${table}`).get();
        sqlite.prepare('DELETE FROM sqlite_sequence WHERE name = ?').run(table);
        sqlite.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run(table, maxRow.maxId || 0);
      }
    }

    sqlite.exec('COMMIT');
    clearDirtyTables();
    if (remoteMeta?.version) lastSyncedVersion = Number(remoteMeta.version);
  } catch (err) {
    sqlite.exec('ROLLBACK');
    throw err;
  } finally {
    sqlite.exec('PRAGMA foreign_keys = ON;');
    setSuppressDirtyTracking(false);
  }

  initSchema();
  seedSupplierAccountsIfEmpty();
  const counts = Object.fromEntries(SYNC_TABLES.map((t) => [t, (snapshot[t] || []).length]));
  if (actor) {
    logAudit(actor, 'MONGODB_RESTORE', 'system', 'mongodb', `Restored database from MongoDB (${cfg.db_name})`, counts);
  }
  return { ok: true, db_name: cfg.db_name, counts };
}

let flushInFlight = null;
let autoSyncTimer = null;
let lastFreshnessCheck = 0;

export async function bootstrapMongoState() {
  const cfg = getMongoConfig();
  if (!cfg.has_uri) return { ok: false, skipped: true, reason: 'No valid MONGODB_URI configured' };
  try {
    return await restoreFromMongo(null);
  } catch (err) {
    if (String(err?.message || '').includes('does not contain ALHRSH backup collections')) {
      return await syncAllToMongo(null);
    }
    throw err;
  }
}

export async function refreshFromMongoIfStaleOnServerless() {
  const isServerless = Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT);
  if (!isServerless) return;
  const cfg = getMongoConfig();
  if (!cfg.has_uri) return;
  const now = Date.now();
  if (now - lastFreshnessCheck < 10000) return;
  lastFreshnessCheck = now;
  try {
    await withMongoClient(cfg.uri, cfg.db_name, async (mdb) => {
      const meta = await mdb.collection('_alhrsh_sync_meta').findOne({ _id: 'latest' });
      if (meta?.version && Number(meta.version) > lastSyncedVersion) {
        await restoreFromMongo(null);
      }
    });
  } catch {
    // Non-fatal check
  }
}

export async function flushPendingMongoWrites() {
  const dirty = peekDirtyTables().filter((t) => SYNC_TABLE_SET.has(t));
  if (dirty.length === 0) return { ok: true, skipped: true };
  const cfg = getMongoConfig();
  if (!cfg.has_uri || (!cfg.auto_sync && !isMongoPrimaryMode())) return { ok: true, skipped: true };

  if (flushInFlight) {
    await flushInFlight.catch(() => {});
  }

  const batch = peekDirtyTables().filter((t) => SYNC_TABLE_SET.has(t));
  if (batch.length === 0) return { ok: true, skipped: true };

  flushInFlight = syncTablesToMongo(batch, null).finally(() => {
    flushInFlight = null;
  });
  return await flushInFlight;
}

export function scheduleMongoAutoSync() {
  const dirty = peekDirtyTables().filter((t) => SYNC_TABLE_SET.has(t));
  if (dirty.length === 0) return;
  const cfg = getMongoConfig();
  if (!cfg.has_uri || (!cfg.auto_sync && !isMongoPrimaryMode())) return;

  const isServerless = Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT);
  if (isServerless) return; // Serverless awaits flushPendingMongoWrites() directly before Lambda returns

  if (autoSyncTimer) clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => {
    void flushPendingMongoWrites().catch((err) => {
      console.error('MongoDB background sync failed:', err.message);
    });
  }, 250);
}
