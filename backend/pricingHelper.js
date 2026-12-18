export function roundMoney(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/**
 * Resolves current effective discount percentage for (customer_id, brand_id).
 * Customer-specific brand override takes precedence over brand default_discount_pct.
 */
export function resolveCurrentDiscount(db, customerId, brandId) {
  if (customerId) {
    const custDisc = db
      .prepare('SELECT discount_pct FROM customer_brand_discounts WHERE customer_id = ? AND brand_id = ?')
      .get(customerId, brandId);
    if (custDisc !== undefined && custDisc !== null) {
      return { discount_pct: Number(custDisc.discount_pct), source: 'customer_override' };
    }
  }
  const brand = db.prepare('SELECT default_discount_pct FROM brands WHERE id = ?').get(brandId);
  return { discount_pct: Number(brand?.default_discount_pct ?? 0), source: 'brand_default' };
}

/**
 * Resolves historical discount percentage for a specific price_list_id and optional customer_id.
 * Uses price_list_customer_discounts snapshot if present for that version,
 * otherwise uses price_lists.default_discount_pct_snapshot.
 */
export function resolveHistoricalDiscount(db, priceListId, customerId) {
  if (customerId) {
    const histCust = db
      .prepare('SELECT discount_pct FROM price_list_customer_discounts WHERE price_list_id = ? AND customer_id = ?')
      .get(priceListId, customerId);
    if (histCust !== undefined && histCust !== null) {
      return { discount_pct: Number(histCust.discount_pct), source: 'historical_customer_snapshot' };
    }
  }
  const pl = db.prepare('SELECT default_discount_pct_snapshot FROM price_lists WHERE id = ?').get(priceListId);
  return { discount_pct: Number(pl?.default_discount_pct_snapshot ?? 0), source: 'historical_brand_snapshot' };
}

export function calcDiscountedUnitPrice(listPrice, discountPct) {
  return roundMoney(Number(listPrice) * (1 - Number(discountPct) / 100));
}
