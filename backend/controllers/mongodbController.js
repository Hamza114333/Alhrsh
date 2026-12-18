import { getDb, logAudit } from '../db.js';
import {
  getMongoCollectionsSummary,
  getMongoConfig,
  restoreFromMongo,
  syncAllToMongo,
  testMongoConnection,
  validateMongoUri,
} from '../mongoSync.js';

export function getMongoStatus(_req, res) {
  res.json({ config: getMongoConfig() });
}

export function saveMongoConfig(req, res) {
  const { mongodb_uri, mongodb_db_name, mongodb_atlas_project_url, mongodb_auto_sync } = req.body || {};
  const db = getDb();
  const cur = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();

  let nextUri = cur.mongodb_uri || '';
  if (mongodb_uri !== undefined && String(mongodb_uri).trim() !== '' && !String(mongodb_uri).includes('****')) {
    const errMsg = validateMongoUri(mongodb_uri);
    if (errMsg) return res.status(400).json({ error: errMsg });
    nextUri = String(mongodb_uri).trim();
  } else if (mongodb_uri === '') {
    nextUri = '';
  }

  const nextDbName = (mongodb_db_name !== undefined ? String(mongodb_db_name).trim() : cur.mongodb_db_name) || 'alhrsh';
  const nextAtlasUrl =
    mongodb_atlas_project_url !== undefined ? String(mongodb_atlas_project_url).trim() : cur.mongodb_atlas_project_url || '';
  const nextAutoSync =
    mongodb_auto_sync !== undefined ? (mongodb_auto_sync ? 1 : 0) : cur.mongodb_auto_sync ?? 0;

  db.prepare(
    `UPDATE company_settings
     SET mongodb_uri = ?, mongodb_db_name = ?, mongodb_atlas_project_url = ?, mongodb_auto_sync = ?, updated_at = datetime('now')
     WHERE id = 1`
  ).run(nextUri, nextDbName, nextAtlasUrl, nextAutoSync);

  logAudit(
    req.user,
    'UPDATE_MONGODB_CONFIG',
    'system',
    'mongodb',
    `Updated MongoDB configuration (DB: ${nextDbName}, Auto-Sync: ${nextAutoSync ? 'ON' : 'OFF'})`
  );
  res.json({ ok: true, config: getMongoConfig() });
}

export async function testMongo(req, res) {
  const { mongodb_uri, mongodb_db_name } = req.body || {};
  const uriToUse = mongodb_uri && !String(mongodb_uri).includes('****') ? mongodb_uri : undefined;
  try {
    const result = await testMongoConnection(uriToUse, mongodb_db_name);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: `MongoDB connection failed: ${err.message}` });
  }
}

export async function syncMongo(req, res) {
  try {
    const result = await syncAllToMongo(req.user);
    res.json({ ...result, config: getMongoConfig() });
  } catch (err) {
    res.status(400).json({ error: `MongoDB sync failed: ${err.message}`, config: getMongoConfig() });
  }
}

export async function restoreMongo(req, res) {
  try {
    const result = await restoreFromMongo(req.user);
    res.json({ ...result, config: getMongoConfig() });
  } catch (err) {
    res.status(400).json({ error: `MongoDB restore failed: ${err.message}` });
  }
}

export async function listMongoCollections(_req, res) {
  try {
    const summary = await getMongoCollectionsSummary();
    res.json(summary);
  } catch (err) {
    res.status(400).json({ ok: false, error: `MongoDB query failed: ${err.message}`, collections: [] });
  }
}
