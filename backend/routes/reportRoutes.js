import express from 'express';
import { getXlsx } from '../excelHelper.js';
import { getDb } from '../db.js';
import { requireAuth, requirePermission } from '../middleware.js';
import { calcDiscountedUnitPrice, resolveCurrentDiscount, roundMoney } from '../pricingHelper.js';

const router = express.Router();

function buildReportData(db, type, query = {}) {
  switch (type) {
    case 'brand-sales': {
      const rows = db
        .prepare(
          `SELECT b.name AS brand_name, b.code AS brand_code,
             COUNT(i.id) AS invoice_count,
             COALESCE(SUM(i.grand_total), 0) AS total_sales,
             COALESCE(SUM(i.paid_amount), 0) AS total_collected,
             COALESCE(SUM(i.grand_total - i.paid_amount), 0) AS total_outstanding
           FROM brands b
           LEFT JOIN invoices i ON i.brand_id = b.id
           WHERE b.is_active = 1
           GROUP BY b.id
           ORDER BY total_sales DESC`
        )
        .all();
      return { title: 'Brand-wise Sales Report', rows };
    }

    case 'product-sales': {
      const rows = db
        .prepare(
          `SELECT ii.product_name, COALESCE(up.upc, '-') AS upc, b.name AS brand_name,
             SUM(ii.quantity) AS total_qty, ii.unit,
             ROUND(AVG(ii.discounted_unit_price), 2) AS avg_selling_price,
             ROUND(SUM(ii.line_total), 2) AS total_revenue
           FROM invoice_items ii
           JOIN invoices i ON i.id = ii.invoice_id
           JOIN brands b ON b.id = i.brand_id
           LEFT JOIN universal_products up ON up.id = ii.universal_product_id
           GROUP BY ii.brand_product_id, ii.product_name
           ORDER BY total_revenue DESC`
        )
        .all();
      return { title: 'Product-wise Sales Report', rows };
    }

    case 'customer-sales': {
      const rows = db
        .prepare(
          `SELECT COALESCE(c.company_name, c.name) AS customer_name, c.phone, c.city,
             COUNT(i.id) AS invoice_count,
             COALESCE(SUM(i.grand_total), 0) AS total_billed,
             COALESCE(SUM(i.paid_amount), 0) AS total_paid,
             COALESCE(SUM(i.grand_total - i.paid_amount), 0) AS invoice_balance
           FROM customers c
           LEFT JOIN invoices i ON i.customer_id = c.id
           WHERE c.is_active = 1
           GROUP BY c.id
           ORDER BY total_billed DESC`
        )
        .all();
      return { title: 'Customer-wise Sales Report', rows };
    }

    case 'invoices': {
      const rows = db
        .prepare(
          `SELECT i.invoice_number, i.invoice_date, COALESCE(c.company_name, c.name) AS customer_name,
             b.name AS brand_name, pl.name AS price_list_name, i.grand_total, i.paid_amount,
             ROUND(i.grand_total - i.paid_amount, 2) AS balance_due, i.payment_status
           FROM invoices i
           JOIN customers c ON c.id = i.customer_id
           JOIN brands b ON b.id = i.brand_id
           JOIN price_lists pl ON pl.id = i.price_list_id
           ORDER BY i.id DESC`
        )
        .all();
      return { title: 'Total Invoices Report', rows };
    }

    case 'quotations': {
      const rows = db
        .prepare(
          `SELECT q.quotation_number, q.created_at, COALESCE(c.company_name, c.name) AS customer_name,
             b.name AS brand_name, pl.name AS price_list_name, q.applied_discount_pct,
             q.grand_total, q.status, q.valid_until
           FROM quotations q
           JOIN customers c ON c.id = q.customer_id
           JOIN brands b ON b.id = q.brand_id
           JOIN price_lists pl ON pl.id = q.price_list_id
           ORDER BY q.id DESC`
        )
        .all();
      return { title: 'Quotation History Report', rows };
    }

    case 'brand-comparison': {
      const brands = db.prepare('SELECT id, name, default_discount_pct FROM brands WHERE is_active = 1 ORDER BY name').all();
      const upcs = db.prepare('SELECT id, upc, name, size, angle_or_spec, unit FROM universal_products WHERE is_active = 1 ORDER BY upc').all();
      const latestPl = new Map();
      for (const b of brands) {
        latestPl.set(
          b.id,
          db.prepare('SELECT id FROM price_lists WHERE brand_id = ? ORDER BY effective_date DESC, id DESC LIMIT 1').get(b.id)?.id || null
        );
      }
      const bpStmt = db.prepare('SELECT id FROM brand_products WHERE brand_id = ? AND universal_product_id = ? AND is_active = 1 LIMIT 1');
      const priceStmt = db.prepare('SELECT list_price FROM price_list_items WHERE price_list_id = ? AND brand_product_id = ?');

      const rows = upcs.map((u) => {
        const entry = {
          upc: u.upc,
          product_name: u.name,
          size: u.size,
          spec: u.angle_or_spec,
        };
        for (const b of brands) {
          const bp = bpStmt.get(b.id, u.id);
          const plId = latestPl.get(b.id);
          const pr = bp && plId ? priceStmt.get(plId, bp.id) : null;
          entry[b.name] = pr ? calcDiscountedUnitPrice(pr.list_price, b.default_discount_pct) : 'N/A';
        }
        return entry;
      });
      return { title: 'Cross-Brand Price Comparison Matrix (Net Rates)', rows };
    }

    case 'price-list-history': {
      const rows = db
        .prepare(
          `SELECT b.name AS brand_name, pl.name AS price_list_name, pl.effective_date, pl.import_date,
             pl.default_discount_pct_snapshot AS discount_snapshot_pct, pl.source_filename,
             (SELECT COUNT(*) FROM price_list_items pli WHERE pli.price_list_id = pl.id) AS items_count
           FROM price_lists pl
           JOIN brands b ON b.id = pl.brand_id
           ORDER BY b.name, pl.effective_date DESC, pl.id DESC`
        )
        .all();
      return { title: 'Price List History Report', rows };
    }

    case 'price-changes': {
      const brandId = query.brand_id ? Number(query.brand_id) : null;
      const brands = brandId
        ? db.prepare('SELECT id, name FROM brands WHERE id = ?').all(brandId)
        : db.prepare('SELECT id, name FROM brands WHERE is_active = 1 ORDER BY name').all();

      const rows = [];
      for (const b of brands) {
        const pls = db
          .prepare('SELECT id, name, effective_date FROM price_lists WHERE brand_id = ? ORDER BY effective_date DESC, id DESC LIMIT 2')
          .all(b.id);
        if (pls.length < 2) continue;
        const [latest, prev] = pls;
        const items = db
          .prepare(
            `SELECT bp.brand_product_name, bp.brand_sku, up.upc,
               pli_prev.list_price AS old_price, pli_new.list_price AS new_price
             FROM brand_products bp
             LEFT JOIN universal_products up ON up.id = bp.universal_product_id
             LEFT JOIN price_list_items pli_prev ON pli_prev.brand_product_id = bp.id AND pli_prev.price_list_id = ?
             LEFT JOIN price_list_items pli_new ON pli_new.brand_product_id = bp.id AND pli_new.price_list_id = ?
             WHERE bp.brand_id = ? AND (pli_prev.list_price IS NOT NULL OR pli_new.list_price IS NOT NULL)`
          )
          .all(prev.id, latest.id, b.id);

        for (const it of items) {
          const oldP = it.old_price ?? 0;
          const newP = it.new_price ?? 0;
          const change = roundMoney(newP - oldP);
          const changePct = oldP > 0 ? roundMoney((change / oldP) * 100) : 0;
          rows.push({
            brand_name: b.name,
            previous_list: prev.name,
            latest_list: latest.name,
            upc: it.upc || '-',
            sku: it.brand_sku,
            product_name: it.brand_product_name,
            old_price: it.old_price ?? 'N/A',
            new_price: it.new_price ?? 'N/A',
            change,
            change_pct: `${changePct}%`,
          });
        }
      }
      return { title: 'Product Price Changes Report', rows };
    }

    case 'outstanding': {
      const custs = db
        .prepare(
          `SELECT c.id, COALESCE(c.company_name, c.name) AS customer_name, c.phone, c.city, c.opening_balance,
             COALESCE((SELECT SUM(i.grand_total) FROM invoices i WHERE i.customer_id = c.id), 0) AS total_billed,
             COALESCE((SELECT SUM(i.paid_amount) FROM invoices i WHERE i.customer_id = c.id), 0) AS total_paid_invoices,
             COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.customer_id = c.id AND p.invoice_id IS NULL), 0) AS unallocated_payments
           FROM customers c WHERE c.is_active = 1`
        )
        .all();
      const rows = custs
        .map((c) => ({
          customer_name: c.customer_name,
          phone: c.phone,
          city: c.city,
          opening_balance: c.opening_balance,
          total_billed: roundMoney(c.total_billed),
          total_paid: roundMoney(c.total_paid_invoices + c.unallocated_payments),
          outstanding_balance: roundMoney(c.opening_balance + (c.total_billed - c.total_paid_invoices) - c.unallocated_payments),
        }))
        .sort((a, b) => b.outstanding_balance - a.outstanding_balance);
      return { title: 'Customer Outstanding Balances Report', rows };
    }

    case 'discounted-prices': {
      const customerId = query.customer_id ? Number(query.customer_id) : null;
      const brandId = query.brand_id ? Number(query.brand_id) : null;
      const brands = brandId
        ? db.prepare('SELECT id, name, default_discount_pct FROM brands WHERE id = ?').all(brandId)
        : db.prepare('SELECT id, name, default_discount_pct FROM brands WHERE is_active = 1 ORDER BY name').all();

      const rows = [];
      for (const b of brands) {
        const pl = db.prepare('SELECT id, name FROM price_lists WHERE brand_id = ? ORDER BY effective_date DESC, id DESC LIMIT 1').get(b.id);
        if (!pl) continue;
        const disc = resolveCurrentDiscount(db, customerId, b.id);
        const items = db
          .prepare(
            `SELECT bp.brand_product_name, bp.brand_sku, up.upc, bp.unit, pli.list_price
             FROM price_list_items pli
             JOIN brand_products bp ON bp.id = pli.brand_product_id
             LEFT JOIN universal_products up ON up.id = bp.universal_product_id
             WHERE pli.price_list_id = ?
             ORDER BY bp.brand_product_name`
          )
          .all(pl.id);
        for (const it of items) {
          rows.push({
            brand_name: b.name,
            price_list: pl.name,
            upc: it.upc || '-',
            sku: it.brand_sku,
            product_name: it.brand_product_name,
            unit: it.unit,
            list_price: it.list_price,
            discount_pct: `${disc.discount_pct}%`,
            discounted_selling_price: calcDiscountedUnitPrice(it.list_price, disc.discount_pct),
          });
        }
      }
      return { title: 'Discounted Selling Prices Report', rows };
    }

    default:
      return { title: 'Report', rows: [] };
  }
}

router.get('/:type', requireAuth, requirePermission('view_reports'), async (req, res) => {
  try {
    const { type } = req.params;
    const db = getDb();
    if (type === 'export-excel') {
      const XLSX = await getXlsx();
      const reportType = req.query.report_type || 'brand-sales';
      const data = buildReportData(db, reportType, req.query);
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(data.rows.length ? data.rows : [{ Message: 'No records' }]);
      XLSX.utils.book_append_sheet(wb, ws, 'Report');
      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      res.setHeader('Content-Disposition', `attachment; filename="ALHRSH_${reportType}_${new Date().toISOString().slice(0, 10)}.xlsx"`);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      return res.status(200).send(buf);
    }
    const data = buildReportData(db, type, req.query);
    return res.status(200).json(data);
  } catch (err) {
    return res.status(err?.statusCode || err?.status || 500).json({ error: err?.message || 'Failed to generate report' });
  } finally {
    // Report request complete
  }
});

export default router;
