import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { DATA_DIR, DB_PATH, exportDbBackup, getDb, inspectSqliteBackupTables, logAudit, reopenDb } from '../db.js';
import { requireAuth, requirePermission, requireRole } from '../middleware.js';
import {
  getMongoStatus,
  listMongoCollections,
  restoreMongo,
  saveMongoConfig,
  syncMongo,
  testMongo,
} from '../controllers/mongodbController.js';

const router = express.Router();

const uploadRestore = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, DATA_DIR),
    filename: (_req, _file, cb) => cb(null, `restore_tmp_${Date.now()}.db`),
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
});

router.get('/settings', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const settings = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
    if (settings && req.user.role !== 'Admin') {
      settings.gemini_api_key = settings.gemini_api_key ? 'configured' : '';
    }
    if (settings) {
      settings.mongodb_uri = settings.mongodb_uri ? 'configured' : '';
    }
    return res.status(200).json({ settings });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load settings' });
  } finally {
    // Get settings finalized
  }
});

router.put('/settings', requireAuth, requireRole('Admin'), (req, res) => {
  try {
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
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update settings' });
  } finally {
    // Update settings finalized
  }
});

router.get('/audit-logs', requireAuth, requirePermission('view_audit'), (req, res) => {
  try {
    const db = getDb();
    const limit = Math.min(Number(req.query.limit || 150), 500);
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?').all(limit);
    return res.status(200).json({ logs });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load audit logs' });
  } finally {
    // Audit logs finalized
  }
});

router.get('/backup-db', requireAuth, requireRole('Admin'), async (req, res) => {
  const snapPath = path.join(DATA_DIR, `backup_alhrsh_${Date.now()}.db`);
  try {
    exportDbBackup(snapPath);
    logAudit(req.user, 'BACKUP_DATABASE', 'system', 'db', 'Exported SQLite database backup');
    return res.status(200).download(snapPath, `ALHRSH_Backup_${new Date().toISOString().slice(0, 10)}.db`, () => {
      try {
        if (fs.existsSync(snapPath)) fs.unlinkSync(snapPath);
      } catch {
        // ignore cleanup
      }
    });
  } catch (err) {
    return res.status(500).json({ error: `Backup failed: ${err.message}` });
  } finally {
    // Backup request finalized
  }
});

router.post('/restore-db', requireAuth, requireRole('Admin'), uploadRestore.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Please upload a valid SQLite .db backup file' });
  const tmpFile = req.file.path;

  try {
    // Validate SQLite file has required tables
    const tables = inspectSqliteBackupTables(tmpFile);

    if (!tables.includes('users') || !tables.includes('brands') || !tables.includes('universal_products')) {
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

    reopenDb();
    logAudit(req.user, 'RESTORE_DATABASE', 'system', 'db', 'Restored database from uploaded backup file');
    return res.status(200).json({ ok: true, message: 'Database restored successfully' });
  } catch (err) {
    reopenDb();
    return res.status(500).json({ error: `Restore failed: ${err.message}` });
  } finally {
    if (fs.existsSync(tmpFile)) {
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // ignore cleanup
      }
    }
  }
});

// ==================== MONGODB ATLAS CLOUD SYNC & BACKUP ====================
router.get('/mongodb/status', requireAuth, requireRole('Admin'), getMongoStatus);
router.post('/mongodb/config', requireAuth, requireRole('Admin'), saveMongoConfig);
router.post('/mongodb/test', requireAuth, requireRole('Admin'), testMongo);
router.post('/mongodb/sync', requireAuth, requireRole('Admin'), syncMongo);
router.post('/mongodb/restore', requireAuth, requireRole('Admin'), restoreMongo);
router.get('/mongodb/collections', requireAuth, requireRole('Admin'), listMongoCollections);

export default router;
