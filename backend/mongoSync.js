import { MongoClient } from 'mongodb';
import { getDb, initSchema, logAudit } from './db.js';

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
  'audit_logs',
];

export function maskMongoUri(uri) {
  if (!uri || typeof uri !== 'string') return '';
  return uri.replace(/(mongodb(?:\+srv)?:\/\/[^:]+:)([^@]+)(@)/i, '$1****$3');
}

export function getMongoConfig() {
  const db = getDb();
  const s = db.prepare('SELECT * FROM company_settings WHERE id = 1').get() || {};
  const uri = (process.env.MONGODB_URI || s.mongodb_uri || '').trim();
  const dbName = (process.env.MONGODB_DB_NAME || s.mongodb_db_name || 'alhrsh').trim() || 'alhrsh';
  return {
    uri,
    masked_uri: maskMongoUri(uri),
    has_uri: Boolean(uri),
    db_name: dbName,
    atlas_project_url:
      s.mongodb_atlas_project_url || 'https://cloud.mongodb.com/v2/6b0fbc5875abf5808e96c518#/settings/groupSettings',
    auto_sync: Boolean(s.mongodb_auto_sync),
    last_sync_at: s.mongodb_last_sync_at || null,
    last_sync_status: s.mongodb_last_sync_status || null,
  };
}

export function validateMongoUri(uri) {
  const trimmed = String(uri || '').trim();
  if (!trimmed) return 'MongoDB connection string is required';
  if (!/^mongodb(\+srv)?:\/\//i.test(trimmed)) {
    return 'Connection string must start with mongodb:// or mongodb+srv:// (from Atlas -> Connect -> Drivers, not the cloud.mongodb.com web URL)';
  }
  return null;
}

async function withMongoClient(uri, dbName, fn) {
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
  });
  await client.connect();
  try {
    const mdb = client.db(dbName || 'alhrsh');
    await mdb.command({ ping: 1 });
    return await fn(mdb, client);
  } finally {
    await client.close().catch(() => {});
  }
}

export async function testMongoConnection(customUri, customDbName) {
  const cfg = getMongoConfig();
  const uri = (customUri !== undefined ? String(customUri).trim() : cfg.uri) || cfg.uri;
  const dbName = (customDbName !== undefined ? String(customDbName).trim() : cfg.db_name) || 'alhrsh';
  const errMsg = validateMongoUri(uri);
  if (errMsg) throw new Error(errMsg);

  return await withMongoClient(uri, dbName, async (mdb) => {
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

export async function syncAllToMongo(actor = null) {
  const cfg = getMongoConfig();
  const errMsg = validateMongoUri(cfg.uri);
  if (errMsg) throw new Error(errMsg);

  const sqlite = getDb();
  const counts = {};

  try {
    await withMongoClient(cfg.uri, cfg.db_name, async (mdb) => {
      for (const table of SYNC_TABLES) {
        const rows = sqlite.prepare(`SELECT * FROM ${table}`).all();
        const col = mdb.collection(table);
        await col.deleteMany({});
        if (rows.length > 0) {
          const docs = rows.map((row) => {
            const doc = { ...row, _id: row.id };
            // Avoid pushing raw DB secret URI to remote settings doc
            if (table === 'company_settings') {
              delete doc.mongodb_uri;
            }
            return doc;
          });
          await col.insertMany(docs, { ordered: false });
        }
        counts[table] = rows.length;
      }

      const nowIso = new Date().toISOString();
      await mdb.collection('_alhrsh_sync_meta').replaceOne(
        { _id: 'latest' },
        {
          _id: 'latest',
          synced_at: nowIso,
          synced_by: actor?.username || 'system',
          counts,
        },
        { upsert: true }
      );
    });

    const nowText = new Date().toISOString();
    sqlite
      .prepare('UPDATE company_settings SET mongodb_last_sync_at = ?, mongodb_last_sync_status = ? WHERE id = 1')
      .run(nowText, 'Synced OK');

    if (actor) {
      logAudit(actor, 'MONGODB_SYNC', 'system', 'mongodb', `Synced all data to MongoDB (${cfg.db_name})`, counts);
    }
    return { ok: true, db_name: cfg.db_name, synced_at: nowText, counts };
  } catch (err) {
    try {
      sqlite
        .prepare('UPDATE company_settings SET mongodb_last_sync_status = ? WHERE id = 1')
        .run(`Error: ${err.message.slice(0, 180)}`);
    } catch {
      // ignore
    }
    throw err;
  }
}

export async function restoreFromMongo(actor = null) {
  const cfg = getMongoConfig();
  const errMsg = validateMongoUri(cfg.uri);
  if (errMsg) throw new Error(errMsg);

  const sqlite = getDb();
  const localSettings = sqlite.prepare('SELECT mongodb_uri, mongodb_db_name, mongodb_atlas_project_url, mongodb_auto_sync FROM company_settings WHERE id = 1').get() || {};

  const snapshot = {};
  await withMongoClient(cfg.uri, cfg.db_name, async (mdb) => {
    for (const table of SYNC_TABLES) {
      const docs = await mdb.collection(table).find({}).toArray();
      snapshot[table] = docs.map(({ _id, ...rest }) => rest);
    }
  });

  if (!snapshot.users?.length || !snapshot.brands?.length) {
    throw new Error('Selected MongoDB database does not contain ALHRSH backup collections (users / brands missing).');
  }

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
  } catch (err) {
    sqlite.exec('ROLLBACK');
    throw err;
  } finally {
    sqlite.exec('PRAGMA foreign_keys = ON;');
  }

  initSchema();
  const counts = Object.fromEntries(SYNC_TABLES.map((t) => [t, (snapshot[t] || []).length]));
  if (actor) {
    logAudit(actor, 'MONGODB_RESTORE', 'system', 'mongodb', `Restored database from MongoDB (${cfg.db_name})`, counts);
  }
  return { ok: true, db_name: cfg.db_name, counts };
}

let autoSyncTimer = null;
let autoSyncRunning = false;

export async function bootstrapMongoState() {
  const cfg = getMongoConfig();
  if (!cfg.has_uri) return { ok: false, skipped: true };
  try {
    return await restoreFromMongo(null);
  } catch (err) {
    if (String(err?.message || '').includes('does not contain ALHRSH backup collections')) {
      return await syncAllToMongo(null);
    }
    throw err;
  }
}

export async function flushMongoAutoSync() {
  const cfg = getMongoConfig();
  const isServerless = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT);
  const enabled = cfg.auto_sync || (isServerless && Boolean(process.env.MONGODB_URI));
  if (!enabled || !cfg.has_uri) return;
  if (autoSyncRunning) return;
  autoSyncRunning = true;
  try {
    await syncAllToMongo(null);
  } catch (err) {
    console.error('MongoDB auto-sync failed:', err.message);
  } finally {
    autoSyncRunning = false;
  }
}

export function scheduleMongoAutoSync() {
  const cfg = getMongoConfig();
  const isServerless = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT);
  const enabled = cfg.auto_sync || (isServerless && Boolean(process.env.MONGODB_URI));
  if (!enabled || !cfg.has_uri) return;
  if (isServerless) {
    void flushMongoAutoSync();
    return;
  }
  if (autoSyncTimer) clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => {
    void flushMongoAutoSync();
  }, 4000);
}
