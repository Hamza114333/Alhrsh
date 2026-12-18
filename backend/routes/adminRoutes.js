import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { backup, DatabaseSync } from 'node:sqlite';
import { DATA_DIR, DB_PATH, getDb, logAudit, reopenDb } from '../db.js';
import { requireAuth, requirePermission, requireRole } from '../middleware.js';
import { getMongoConfig, restoreFromMongo, syncAllToMongo, testMongoConnection, validateMongoUri } from '../mongoSync.js';

const router = express.Router();

const uploadRestore = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, DATA_DIR),
    filename: (_req, _file, cb) => cb(null, `restore_tmp_${Date.now()}.db`),
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
});

router.get('/settings', requireAuth, (req, res) => {
  const db = getDb();
  const settings = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
  if (settings && req.user.role !== 'Admin') {
    settings.gemini_api_key = settings.gemini_api_key ? 'configured' : '';
  }
  if (settings) {
    settings.mongodb_uri = settings.mongodb_uri ? 'configured' : '';
  }
  res.json({ settings });
});

router.put('/settings', requireAuth, requireRole('Admin'), (req, res) => {
  const {
    company_name,
    tagline,
    address,
    phone,
    email,
    tax_number,
    currency_symbol,
    invoice_prefix,
    next_invoice_number,
    quotation_prefix,
    next_quotation_number,
    invoice_footer_note,
    quotation_footer_note,
    allow_operator_price_override,
    gemini_api_key,
  } = req.body || {};

  const db = getDb();
  const cur = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();

  db.prepare(
    `UPDATE company_settings
     SET company_name = ?, tagline = ?, address = ?, phone = ?, email = ?, tax_number = ?,
         currency_symbol = ?, invoice_prefix = ?, next_invoice_number = ?, quotation_prefix = ?,
         next_quotation_number = ?, invoice_footer_note = ?, quotation_footer_note = ?,
         allow_operator_price_override = ?, gemini_api_key = ?, updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    company_name ?? cur.company_name,
    tagline ?? cur.tagline,
    address ?? cur.address,
    phone ?? cur.phone,
    email ?? cur.email,
    tax_number ?? cur.tax_number,
    currency_symbol ?? cur.currency_symbol,
    invoice_prefix ?? cur.invoice_prefix,
    next_invoice_number !== undefined ? Number(next_invoice_number) : cur.next_invoice_number,
    quotation_prefix ?? cur.quotation_prefix,
    next_quotation_number !== undefined ? Number(next_quotation_number) : cur.next_quotation_number,
    invoice_footer_note ?? cur.invoice_footer_note,
    quotation_footer_note ?? cur.quotation_footer_note,
    allow_operator_price_override !== undefined ? (allow_operator_price_override ? 1 : 0) : cur.allow_operator_price_override,
    gemini_api_key !== undefined ? String(gemini_api_key || '').trim() : cur.gemini_api_key ?? ''
  );

  logAudit(req.user, 'UPDATE_SETTINGS', 'company_settings', 1, 'Updated company & billing settings');
  res.json({ ok: true });
});

router.get('/audit-logs', requireAuth, requirePermission('view_audit'), (req, res) => {
  const db = getDb();
  const limit = Math.min(Number(req.query.limit || 150), 500);
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?').all(limit);
  res.json({ logs });
});

router.get('/backup-db', requireAuth, requireRole('Admin'), async (req, res) => {
  const db = getDb();
  const snapPath = path.join(DATA_DIR, `backup_alhrsh_${Date.now()}.db`);
  try {
    await backup(db, snapPath);
    logAudit(req.user, 'BACKUP_DATABASE', 'system', 'db', 'Exported SQLite database backup');
    res.download(snapPath, `ALHRSH_Backup_${new Date().toISOString().slice(0, 10)}.db`, () => {
      try {
        if (fs.existsSync(snapPath)) fs.unlinkSync(snapPath);
      } catch {
        // ignore cleanup
      }
    });
  } catch (err) {
    res.status(500).json({ error: `Backup failed: ${err.message}` });
  }
});

router.post('/restore-db', requireAuth, requireRole('Admin'), uploadRestore.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Please upload a valid SQLite .db backup file' });
  const tmpFile = req.file.path;

  try {
    // Validate SQLite file has required tables
    const testDb = new DatabaseSync(tmpFile, { readOnly: true });
    const tables = testDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name);
    testDb.close();

    if (!tables.includes('users') || !tables.includes('brands') || !tables.includes('universal_products')) {
      fs.unlinkSync(tmpFile);
      return res.status(400).json({ error: 'Invalid ALHRSH backup file: missing core tables' });
    }

    // Close active DB, replace DB_PATH, reopen
    const curDb = getDb();
    try {
      curDb.close();
    } catch {
      // ignore
    }
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(DB_PATH + suffix)) fs.unlinkSync(DB_PATH + suffix);
    }
    fs.copyFileSync(tmpFile, DB_PATH);
    fs.unlinkSync(tmpFile);

    reopenDb();
    logAudit(req.user, 'RESTORE_DATABASE', 'system', 'db', 'Restored database from uploaded backup file');
    res.json({ ok: true, message: 'Database restored successfully' });
  } catch (err) {
    if (fs.existsSync(tmpFile)) {
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // ignore
      }
    }
    reopenDb();
    res.status(500).json({ error: `Restore failed: ${err.message}` });
  }
});

// ==================== MONGODB ATLAS CLOUD SYNC & BACKUP ====================
router.get('/mongodb/status', requireAuth, requireRole('Admin'), (req, res) => {
  res.json({ config: getMongoConfig() });
});

router.post('/mongodb/config', requireAuth, requireRole('Admin'), (req, res) => {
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

  logAudit(req.user, 'UPDATE_MONGODB_CONFIG', 'system', 'mongodb', `Updated MongoDB configuration (DB: ${nextDbName}, Auto-Sync: ${nextAutoSync ? 'ON' : 'OFF'})`);
  res.json({ ok: true, config: getMongoConfig() });
});

router.post('/mongodb/test', requireAuth, requireRole('Admin'), async (req, res) => {
  const { mongodb_uri, mongodb_db_name } = req.body || {};
  const uriToUse = mongodb_uri && !String(mongodb_uri).includes('****') ? mongodb_uri : undefined;
  try {
    const result = await testMongoConnection(uriToUse, mongodb_db_name);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: `MongoDB connection failed: ${err.message}` });
  }
});

router.post('/mongodb/sync', requireAuth, requireRole('Admin'), async (req, res) => {
  try {
    const result = await syncAllToMongo(req.user);
    res.json({ ...result, config: getMongoConfig() });
  } catch (err) {
    res.status(400).json({ error: `MongoDB sync failed: ${err.message}`, config: getMongoConfig() });
  }
});

router.post('/mongodb/restore', requireAuth, requireRole('Admin'), async (req, res) => {
  try {
    const result = await restoreFromMongo(req.user);
    res.json({ ...result, config: getMongoConfig() });
  } catch (err) {
    res.status(400).json({ error: `MongoDB restore failed: ${err.message}` });
  }
});

export default router;
