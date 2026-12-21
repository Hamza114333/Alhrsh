import express from 'express';
import { getXlsx } from '../excelHelper.js';
import { col } from '../db.js';
import { requireAuth, requirePermission } from '../middleware.js';
import { calcDiscountedUnitPrice, resolveCurrentDiscount, roundMoney } from '../pricingHelper.js';

const router = express.Router();

async function buildReportData(type, query = {}) {
  switch (type) {
    case 'brand-sales': {
      const [brands, invoices] = await Promise.all([
        col('brands').find({ is_active: 1 }, { projection: { _id: 0 } }).toArray(),
        col('invoices').find({}, { projection: { _id: 0, brand_id: 1, grand_total: 1, paid_amount: 1 } }).toArray(),
      ]);
      const agg = new Map();
      for (const inv of invoices) {
        const cur = agg.get(inv.brand_id) || { count: 0, sales: 0, collected: 0 };
        cur.count += 1;
        cur.sales += Number(inv.grand_total || 0);
        cur.collected += Number(inv.paid_amount || 0);
        agg.set(inv.brand_id, cur);
      }
      const rows = brands
        .map((b) => {
          const st = agg.get(b.id) || { count: 0, sales: 0, collected: 0 };
          return {
            brand_name: b.name,
            brand_code: b.code,
            invoice_count: st.count,
            total_sales: roundMoney(st.sales),
            total_collected: roundMoney(st.collected),
            total_outstanding: roundMoney(st.sales - st.collected),
          };
        })
        .sort((a, b) => b.total_sales - a.total_sales);
      return { title: 'Brand-wise Sales Report', rows };
    }

    case 'product-sales': {
      const [invItems, invoices, brands, upcs] = await Promise.all([
        col('invoice_items').find({}, { projection: { _id: 0 } }).toArray(),
        col('invoices').find({}, { projection: { _id: 0, id: 1, brand_id: 1 } }).toArray(),
        col('brands').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
        col('universal_products').find({}, { projection: { _id: 0, id: 1, upc: 1 } }).toArray(),
      ]);
      const invBrandMap = new Map(invoices.map((i) => [i.id, i.brand_id]));
      const brandMap = new Map(brands.map((b) => [b.id, b.name]));
      const upcMap = new Map(upcs.map((u) => [u.id, u.upc]));

      const groups = new Map();
      for (const ii of invItems) {
        const key = `${ii.brand_product_id ?? 'null'}::${ii.product_name}`;
        let g = groups.get(key);
        if (!g) {
          const bId = invBrandMap.get(ii.invoice_id);
          g = {
            product_name: ii.product_name,
            upc: ii.universal_product_id ? upcMap.get(ii.universal_product_id) || '-' : '-',
            brand_name: brandMap.get(bId) || '-',
            unit: ii.unit || 'Pcs',
            total_qty: 0,
            sum_price: 0,
            count: 0,
            total_revenue: 0,
          };
          groups.set(key, g);
        }
        g.total_qty += Number(ii.quantity || 0);
        g.sum_price += Number(ii.discounted_unit_price || 0);
        g.count += 1;
        g.total_revenue += Number(ii.line_total || 0);
      }

      const rows = [...groups.values()]
        .map((g) => ({
          product_name: g.product_name,
          upc: g.upc,
          brand_name: g.brand_name,
          total_qty: g.total_qty,
          unit: g.unit,
          avg_selling_price: g.count > 0 ? roundMoney(g.sum_price / g.count) : 0,
          total_revenue: roundMoney(g.total_revenue),
        }))
        .sort((a, b) => b.total_revenue - a.total_revenue);
      return { title: 'Product-wise Sales Report', rows };
    }

    case 'customer-sales': {
      const [customers, invoices] = await Promise.all([
        col('customers').find({ is_active: 1 }, { projection: { _id: 0 } }).toArray(),
        col('invoices').find({}, { projection: { _id: 0, customer_id: 1, grand_total: 1, paid_amount: 1 } }).toArray(),
      ]);
      const agg = new Map();
      for (const inv of invoices) {
        const cur = agg.get(inv.customer_id) || { count: 0, billed: 0, paid: 0 };
        cur.count += 1;
        cur.billed += Number(inv.grand_total || 0);
        cur.paid += Number(inv.paid_amount || 0);
        agg.set(inv.customer_id, cur);
      }
      const rows = customers
        .map((c) => {
          const st = agg.get(c.id) || { count: 0, billed: 0, paid: 0 };
          return {
            customer_name: c.company_name || c.name,
            phone: c.phone,
            city: c.city,
            invoice_count: st.count,
            total_billed: roundMoney(st.billed),
            total_paid: roundMoney(st.paid),
            invoice_balance: roundMoney(st.billed - st.paid),
          };
        })
        .sort((a, b) => b.total_billed - a.total_billed);
      return { title: 'Customer-wise Sales Report', rows };
    }

    case 'invoices': {
      const [invoices, customers, brands, priceLists] = await Promise.all([
        col('invoices').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).toArray(),
        col('customers').find({}, { projection: { _id: 0, id: 1, name: 1, company_name: 1 } }).toArray(),
        col('brands').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
        col('price_lists').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
      ]);
      const custMap = new Map(customers.map((c) => [c.id, c]));
      const brandMap = new Map(brands.map((b) => [b.id, b.name]));
      const plMap = new Map(priceLists.map((p) => [p.id, p.name]));

      const rows = invoices.map((i) => {
        const c = custMap.get(i.customer_id);
        return {
          invoice_number: i.invoice_number,
          invoice_date: i.invoice_date,
          customer_name: c?.company_name || c?.name || i.walkin_name || '',
          brand_name: brandMap.get(i.brand_id) || '',
          price_list_name: plMap.get(i.price_list_id) || '',
          grand_total: i.grand_total,
          paid_amount: i.paid_amount,
          balance_due: roundMoney(Number(i.grand_total || 0) - Number(i.paid_amount || 0)),
          payment_status: i.payment_status,
        };
      });
      return { title: 'Total Invoices Report', rows };
    }

    case 'quotations': {
      const [quots, customers, brands, priceLists] = await Promise.all([
        col('quotations').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).toArray(),
        col('customers').find({}, { projection: { _id: 0, id: 1, name: 1, company_name: 1 } }).toArray(),
        col('brands').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
        col('price_lists').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
      ]);
      const custMap = new Map(customers.map((c) => [c.id, c]));
      const brandMap = new Map(brands.map((b) => [b.id, b.name]));
      const plMap = new Map(priceLists.map((p) => [p.id, p.name]));

      const rows = quots.map((q) => {
        const c = custMap.get(q.customer_id);
        return {
          quotation_number: q.quotation_number,
          created_at: q.created_at,
          customer_name: c?.company_name || c?.name || q.walkin_name || '',
          brand_name: brandMap.get(q.brand_id) || '',
          price_list_name: plMap.get(q.price_list_id) || '',
          applied_discount_pct: q.applied_discount_pct,
          grand_total: q.grand_total,
          status: q.status,
          valid_until: q.valid_until,
        };
      });
      return { title: 'Quotation History Report', rows };
    }

    case 'brand-comparison': {
      const [brands, upcs, priceLists, brandProducts, plItems] = await Promise.all([
        col('brands').find({ is_active: 1 }, { projection: { _id: 0, id: 1, name: 1, default_discount_pct: 1 } }).sort({ name: 1 }).toArray(),
        col('universal_products').find({ is_active: 1 }, { projection: { _id: 0, id: 1, upc: 1, name: 1, size: 1, angle_or_spec: 1, unit: 1 } }).sort({ upc: 1 }).toArray(),
        col('price_lists').find({}, { projection: { _id: 0, id: 1, brand_id: 1, effective_date: 1 } }).sort({ effective_date: -1, id: -1 }).toArray(),
        col('brand_products').find({ is_active: 1 }, { projection: { _id: 0, id: 1, brand_id: 1, universal_product_id: 1 } }).toArray(),
        col('price_list_items').find({}, { projection: { _id: 0, price_list_id: 1, brand_product_id: 1, list_price: 1 } }).toArray(),
      ]);

      const latestPl = new Map();
      for (const pl of priceLists) {
        if (!latestPl.has(pl.brand_id)) latestPl.set(pl.brand_id, pl.id);
      }
      const bpMap = new Map();
      for (const bp of brandProducts) {
        if (bp.universal_product_id && !bpMap.has(`${bp.brand_id}:${bp.universal_product_id}`)) {
          bpMap.set(`${bp.brand_id}:${bp.universal_product_id}`, bp.id);
        }
      }
      const priceMap = new Map(plItems.map((pli) => [`${pli.price_list_id}:${pli.brand_product_id}`, Number(pli.list_price)]));

      const rows = upcs.map((u) => {
        const entry = {
          upc: u.upc,
          product_name: u.name,
          size: u.size,
          spec: u.angle_or_spec,
        };
        for (const b of brands) {
          const bpId = bpMap.get(`${b.id}:${u.id}`);
          const plId = latestPl.get(b.id);
          const lp = bpId && plId ? priceMap.get(`${plId}:${bpId}`) : undefined;
          entry[b.name] = lp !== undefined ? calcDiscountedUnitPrice(lp, b.default_discount_pct) : 'N/A';
        }
        return entry;
      });
      return { title: 'Cross-Brand Price Comparison Matrix (Net Rates)', rows };
    }

    case 'price-list-history': {
      const [priceLists, brands, plItems] = await Promise.all([
        col('price_lists').find({}, { projection: { _id: 0 } }).sort({ effective_date: -1, id: -1 }).toArray(),
        col('brands').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
        col('price_list_items').find({}, { projection: { _id: 0, price_list_id: 1 } }).toArray(),
      ]);
      const brandMap = new Map(brands.map((b) => [b.id, b.name]));
      const countMap = new Map();
      for (const pli of plItems) {
        countMap.set(pli.price_list_id, (countMap.get(pli.price_list_id) || 0) + 1);
      }

      const rows = priceLists
        .map((pl) => ({
          brand_name: brandMap.get(pl.brand_id) || '',
          price_list_name: pl.name,
          effective_date: pl.effective_date,
          import_date: pl.import_date,
          discount_snapshot_pct: pl.default_discount_pct_snapshot,
          source_filename: pl.source_filename,
          items_count: countMap.get(pl.id) || 0,
        }))
        .sort((a, b) => a.brand_name.localeCompare(b.brand_name) || (b.effective_date || '').localeCompare(a.effective_date || ''));
      return { title: 'Price List History Report', rows };
    }

    case 'price-changes': {
      const brandId = query.brand_id ? Number(query.brand_id) : null;
      const brandFilter = brandId ? { id: brandId } : { is_active: 1 };
      const [brands, priceLists, brandProducts, upcs, plItems] = await Promise.all([
        col('brands').find(brandFilter, { projection: { _id: 0, id: 1, name: 1 } }).sort({ name: 1 }).toArray(),
        col('price_lists').find({}, { projection: { _id: 0, id: 1, brand_id: 1, name: 1, effective_date: 1 } }).sort({ effective_date: -1, id: -1 }).toArray(),
        col('brand_products').find({}, { projection: { _id: 0 } }).toArray(),
        col('universal_products').find({}, { projection: { _id: 0, id: 1, upc: 1 } }).toArray(),
        col('price_list_items').find({}, { projection: { _id: 0 } }).toArray(),
      ]);

      const upcMap = new Map(upcs.map((u) => [u.id, u.upc]));
      const priceMap = new Map(plItems.map((pli) => [`${pli.price_list_id}:${pli.brand_product_id}`, Number(pli.list_price)]));

      const rows = [];
      for (const b of brands) {
        const pls = priceLists.filter((pl) => pl.brand_id === b.id).slice(0, 2);
        if (pls.length < 2) continue;
        const [latest, prev] = pls;
        const bps = brandProducts.filter((bp) => bp.brand_id === b.id);

        for (const bp of bps) {
          const oldVal = priceMap.get(`${prev.id}:${bp.id}`);
          const newVal = priceMap.get(`${latest.id}:${bp.id}`);
          if (oldVal === undefined && newVal === undefined) continue;
          const oldP = oldVal ?? 0;
          const newP = newVal ?? 0;
          const change = roundMoney(newP - oldP);
          const changePct = oldP > 0 ? roundMoney((change / oldP) * 100) : 0;
          rows.push({
            brand_name: b.name,
            previous_list: prev.name,
            latest_list: latest.name,
            upc: bp.universal_product_id ? upcMap.get(bp.universal_product_id) || '-' : '-',
            sku: bp.brand_sku,
            product_name: bp.brand_product_name,
            old_price: oldVal ?? 'N/A',
            new_price: newVal ?? 'N/A',
            change,
            change_pct: `${changePct}%`,
          });
        }
      }
      return { title: 'Product Price Changes Report', rows };
    }

    case 'outstanding': {
      const [custs, invoices, payments] = await Promise.all([
        col('customers').find({ is_active: 1 }, { projection: { _id: 0 } }).toArray(),
        col('invoices').find({}, { projection: { _id: 0, customer_id: 1, grand_total: 1, paid_amount: 1 } }).toArray(),
        col('payments').find({ invoice_id: null }, { projection: { _id: 0, customer_id: 1, amount: 1 } }).toArray(),
      ]);

      const invAgg = new Map();
      for (const inv of invoices) {
        const cur = invAgg.get(inv.customer_id) || { billed: 0, paid: 0 };
        cur.billed += Number(inv.grand_total || 0);
        cur.paid += Number(inv.paid_amount || 0);
        invAgg.set(inv.customer_id, cur);
      }
      const unallocMap = new Map();
      for (const p of payments) {
        unallocMap.set(p.customer_id, (unallocMap.get(p.customer_id) || 0) + Number(p.amount || 0));
      }

      const rows = custs
        .map((c) => {
          const st = invAgg.get(c.id) || { billed: 0, paid: 0 };
          const unalloc = unallocMap.get(c.id) || 0;
          const opening = Number(c.opening_balance || 0);
          return {
            customer_name: c.company_name || c.name,
            phone: c.phone,
            city: c.city,
            opening_balance: opening,
            total_billed: roundMoney(st.billed),
            total_paid: roundMoney(st.paid + unalloc),
            outstanding_balance: roundMoney(opening + (st.billed - st.paid) - unalloc),
          };
        })
        .sort((a, b) => b.outstanding_balance - a.outstanding_balance);
      return { title: 'Customer Outstanding Balances Report', rows };
    }

    case 'discounted-prices': {
      const customerId = query.customer_id ? Number(query.customer_id) : null;
      const brandId = query.brand_id ? Number(query.brand_id) : null;
      const brandFilter = brandId ? { id: brandId } : { is_active: 1 };

      const [brands, priceLists, brandProducts, upcs, plItems] = await Promise.all([
        col('brands').find(brandFilter, { projection: { _id: 0, id: 1, name: 1, default_discount_pct: 1 } }).sort({ name: 1 }).toArray(),
        col('price_lists').find({}, { projection: { _id: 0, id: 1, brand_id: 1, name: 1, effective_date: 1 } }).sort({ effective_date: -1, id: -1 }).toArray(),
        col('brand_products').find({}, { projection: { _id: 0, id: 1, brand_product_name: 1, brand_sku: 1, universal_product_id: 1, unit: 1 } }).toArray(),
        col('universal_products').find({}, { projection: { _id: 0, id: 1, upc: 1 } }).toArray(),
        col('price_list_items').find({}, { projection: { _id: 0, price_list_id: 1, brand_product_id: 1, list_price: 1 } }).toArray(),
      ]);

      const bpMap = new Map(brandProducts.map((bp) => [bp.id, bp]));
      const upcMap = new Map(upcs.map((u) => [u.id, u.upc]));

      const rows = [];
      for (const b of brands) {
        const pl = priceLists.find((p) => p.brand_id === b.id);
        if (!pl) continue;
        const disc = await resolveCurrentDiscount(null, customerId, b.id);
        const items = plItems
          .filter((pli) => pli.price_list_id === pl.id)
          .map((pli) => {
            const bp = bpMap.get(pli.brand_product_id);
            return bp ? { ...bp, list_price: pli.list_price } : null;
          })
          .filter(Boolean)
          .sort((a, z) => (a.brand_product_name || '').localeCompare(z.brand_product_name || ''));

        for (const it of items) {
          rows.push({
            brand_name: b.name,
            price_list: pl.name,
            upc: it.universal_product_id ? upcMap.get(it.universal_product_id) || '-' : '-',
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
    if (type === 'export-excel') {
      const XLSX = await getXlsx();
      const reportType = req.query.report_type || 'brand-sales';
      const data = await buildReportData(reportType, req.query);
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(data.rows.length ? data.rows : [{ Message: 'No records' }]);
      XLSX.utils.book_append_sheet(wb, ws, 'Report');
      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      res.setHeader('Content-Disposition', `attachment; filename="ALHRSH_${reportType}_${new Date().toISOString().slice(0, 10)}.xlsx"`);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      return res.status(200).send(buf);
    }
    const data = await buildReportData(type, req.query);
    return res.status(200).json(data);
  } catch (err) {
    return res.status(err?.statusCode || err?.status || 500).json({ error: err?.message || 'Failed to generate report' });
  } finally {
    // Report request complete
  }
});

export default router;
