import express from 'express';
import multer from 'multer';
import { col, exportJsonBackup, findAll, logAudit, restoreJsonBackup, updateDoc } from '../db.js';
import { requireAuth, requirePermission, requireRole } from '../middleware.js';

const router = express.Router();

const uploadRestore = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

router.get('/settings', requireAuth, async (req, res) => {
  try {
    const settings = await col('company_settings').findOne({ id: 1 }, { projection: { _id: 0 } });
    if (settings && req.user.role !== 'Admin') {
      settings.gemini_api_key = settings.gemini_api_key ? 'configured' : '';
    }
    return res.status(200).json({ settings });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load settings' });
  } finally {
    // Get settings finalized
  }
});

router.put('/settings', requireAuth, requireRole('Admin'), async (req, res) => {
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

    const cur = await col('company_settings').findOne({ id: 1 });
    await updateDoc('company_settings', { id: 1 }, {
      company_name: company_name ?? cur.company_name,
      tagline: tagline ?? cur.tagline,
      address: address ?? cur.address,
      phone: phone ?? cur.phone,
      email: email ?? cur.email,
      tax_number: tax_number ?? cur.tax_number,
      currency_symbol: currency_symbol ?? cur.currency_symbol,
      invoice_prefix: invoice_prefix ?? cur.invoice_prefix,
      next_invoice_number: next_invoice_number !== undefined ? Number(next_invoice_number) : cur.next_invoice_number,
      quotation_prefix: quotation_prefix ?? cur.quotation_prefix,
      next_quotation_number: next_quotation_number !== undefined ? Number(next_quotation_number) : cur.next_quotation_number,
      invoice_footer_note: invoice_footer_note ?? cur.invoice_footer_note,
      quotation_footer_note: quotation_footer_note ?? cur.quotation_footer_note,
      allow_operator_price_override:
        allow_operator_price_override !== undefined ? (allow_operator_price_override ? 1 : 0) : cur.allow_operator_price_override,
      gemini_api_key: gemini_api_key !== undefined ? String(gemini_api_key || '').trim() : cur.gemini_api_key ?? '',
    });

    await logAudit(req.user, 'UPDATE_SETTINGS', 'company_settings', 1, 'Updated company & billing settings');
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to update settings' });
  } finally {
    // Update settings finalized
  }
});

router.get('/audit-logs', requireAuth, requirePermission('view_audit'), async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit || 150), 500);
    const logs = await col('audit_logs').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).limit(limit).toArray();
    return res.status(200).json({ logs });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to load audit logs' });
  } finally {
    // Audit logs finalized
  }
});

router.get('/backup-db', requireAuth, requireRole('Admin'), async (req, res) => {
  try {
    const snapshot = await exportJsonBackup();
    await logAudit(req.user, 'BACKUP_DATABASE', 'system', 'mongodb', 'Exported MongoDB JSON backup');
    res.setHeader('Content-Disposition', `attachment; filename="ALHRSH_Backup_${new Date().toISOString().slice(0, 10)}.json"`);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).send(JSON.stringify(snapshot, null, 2));
  } catch (err) {
    return res.status(500).json({ error: `Backup failed: ${err.message}` });
  } finally {
    // Backup request finalized
  }
});

router.post('/restore-db', requireAuth, requireRole('Admin'), uploadRestore.single('file'), async (req, res) => {
  try {
    if (!req.file?.buffer) {
      return res.status(400).json({ error: 'Please upload a valid ALHRSH .json backup file' });
    }
    let parsed;
    try {
      parsed = JSON.parse(req.file.buffer.toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Invalid JSON backup file format' });
    }
    const counts = await restoreJsonBackup(parsed);
    await logAudit(req.user, 'RESTORE_DATABASE', 'system', 'mongodb', 'Restored MongoDB database from JSON backup', counts);
    return res.status(200).json({ ok: true, message: 'MongoDB database restored successfully', counts });
  } catch (err) {
    return res.status(400).json({ error: `Restore failed: ${err.message}` });
  } finally {
    // Restore request finalized
  }
});

export default router;
