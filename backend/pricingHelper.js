import { col } from './db.js';

export function roundMoney(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/**
 * Resolves current effective discount percentage for (customer_id, brand_id).
 * Customer-specific brand override takes precedence over brand default_discount_pct.
 */
export async function resolveCurrentDiscount(_db, customerId, brandId) {
  const bId = Number(brandId);
  if (customerId) {
    const custDisc = await col('customer_brand_discounts').findOne(
      { customer_id: Number(customerId), brand_id: bId },
      { projection: { _id: 0, discount_pct: 1 } }
    );
    if (custDisc !== undefined && custDisc !== null) {
      return { discount_pct: Number(custDisc.discount_pct), source: 'customer_override' };
    }
  }
  const brand = await col('brands').findOne(
    { id: bId },
    { projection: { _id: 0, default_discount_pct: 1 } }
  );
  return { discount_pct: Number(brand?.default_discount_pct ?? 0), source: 'brand_default' };
}

/**
 * Resolves historical discount percentage for a specific price_list_id and optional customer_id.
 * Uses price_list_customer_discounts snapshot if present for that version,
 * otherwise uses price_lists.default_discount_pct_snapshot.
 */
export async function resolveHistoricalDiscount(_db, priceListId, customerId) {
  const plId = Number(priceListId);
  if (customerId) {
    const histCust = await col('price_list_customer_discounts').findOne(
      { price_list_id: plId, customer_id: Number(customerId) },
      { projection: { _id: 0, discount_pct: 1 } }
    );
    if (histCust !== undefined && histCust !== null) {
      return { discount_pct: Number(histCust.discount_pct), source: 'historical_customer_snapshot' };
    }
  }
  const pl = await col('price_lists').findOne(
    { id: plId },
    { projection: { _id: 0, default_discount_pct_snapshot: 1 } }
  );
  return { discount_pct: Number(pl?.default_discount_pct_snapshot ?? 0), source: 'historical_brand_snapshot' };
}

export function calcDiscountedUnitPrice(listPrice, discountPct) {
  return roundMoney(Number(listPrice) * (1 - Number(discountPct) / 100));
}
