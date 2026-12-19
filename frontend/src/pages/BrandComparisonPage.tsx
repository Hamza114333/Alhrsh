import React, { useCallback, useEffect, useState } from 'react';
import {
  GitCompareArrows,
  AlertTriangle,
  Award,
  CheckCircle2,
  Save,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, formatCurrency } from '../api';
import SearchableSelect from '../components/SearchableSelect';
import { Brand, PriceList, Quotation } from '../types';

interface Props {
  initialQuotationId: number | null;
  currencySymbol: string;
  onQuotationSaved: () => void;
}

export default function BrandComparisonPage({ initialQuotationId, currencySymbol, onQuotationSaved }: Props) {
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [allPriceLists, setAllPriceLists] = useState<PriceList[]>([]);

  const [selectedQuotationId, setSelectedQuotationId] = useState<string>(initialQuotationId ? String(initialQuotationId) : '');
  const [targets, setTargets] = useState<Array<{ brand_id: number; price_list_id: number }>>([]);
  const [resolutions, setResolutions] = useState<Record<string, { action: string; alternative_brand_product_id?: number }>>({});
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [replaceModal, setReplaceModal] = useState<{
    brandId: number;
    brandName: string;
    itemKey: string;
    originalName: string;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      apiFetch<{ quotations: Quotation[] }>('/api/billing/quotations', { signal: controller.signal }),
      apiFetch<{ brands: Brand[] }>('/api/catalog/brands', { signal: controller.signal }),
      apiFetch<{ price_lists: PriceList[] }>('/api/pricelists', { signal: controller.signal }),
    ])
      .then(([qRes, bRes, plRes]) => {
        if (controller.signal.aborted) return;
        setQuotations(qRes.quotations);
        setBrands(bRes.brands);
        setAllPriceLists(plRes.price_lists);

        const qId = initialQuotationId || qRes.quotations[0]?.id;
        if (qId) {
          setSelectedQuotationId(String(qId));
          const qObj = qRes.quotations.find((x) => x.id === qId);
          // Default target brands: Popular & Dura Max (or other brands different from base brand)
          const otherBrands = bRes.brands.filter((b) => b.id !== qObj?.brand_id).slice(0, 2);
          const initTargets = otherBrands
            .map((b) => {
              const latestPl = plRes.price_lists.find((pl) => pl.brand_id === b.id);
              return latestPl ? { brand_id: b.id, price_list_id: latestPl.id } : null;
            })
            .filter((x): x is { brand_id: number; price_list_id: number } => x !== null);
          setTargets(initTargets);
        }
      })
      .catch((e) => {
        if (e?.name !== 'AbortError') setError(e.message);
      });
    return () => controller.abort();
  }, [initialQuotationId]);

  const runComparison = useCallback(
    async (currentQId = selectedQuotationId, currentTargets = targets, currentRes = resolutions, signal?: AbortSignal) => {
      if (!currentQId || currentTargets.length === 0) return;
      setLoading(true);
      setError('');
      try {
        const res = await apiFetch('/api/comparisons/brand-to-brand', {
          method: 'POST',
          signal,
          body: JSON.stringify({
            quotation_id: Number(currentQId),
            targets: currentTargets,
            resolutions: currentRes,
          }),
        });
        if (!signal?.aborted) setResult(res);
      } catch (err: any) {
        if (err?.name !== 'AbortError') setError(err.message);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [selectedQuotationId, targets, resolutions]
  );

  useEffect(() => {
    if (!selectedQuotationId || targets.length === 0) return;
    const controller = new AbortController();
    runComparison(selectedQuotationId, targets, resolutions, controller.signal);
    return () => controller.abort();
  }, [selectedQuotationId, targets, resolutions, runComparison]);

  function handleSelectQuotation(qId: string) {
    setSelectedQuotationId(qId);
    setResolutions({});
    setSuccessMsg('');
    const qObj = quotations.find((x) => String(x.id) === qId);
    if (qObj) {
      // Ensure base brand isn't duplicated in targets unless desired
      const other = brands.filter((b) => b.id !== qObj.brand_id).slice(0, 2);
      const nextTargets = other
        .map((b) => {
          const pl = allPriceLists.find((p) => p.brand_id === b.id);
          return pl ? { brand_id: b.id, price_list_id: pl.id } : null;
        })
        .filter((x): x is { brand_id: number; price_list_id: number } => x !== null);
      setTargets(nextTargets);
    }
  }

  function toggleTargetBrand(brandId: number) {
    setSuccessMsg('');
    const exists = targets.find((t) => t.brand_id === brandId);
    if (exists) {
      setTargets(targets.filter((t) => t.brand_id !== brandId));
    } else {
      const latestPl = allPriceLists.find((p) => p.brand_id === brandId);
      if (!latestPl) {
        setError('This brand has no imported price list yet.');
        return;
      }
      setTargets([...targets, { brand_id: brandId, price_list_id: latestPl.id }]);
    }
  }

  function updateTargetPriceList(brandId: number, plId: number) {
    setTargets(targets.map((t) => (t.brand_id === brandId ? { ...t, price_list_id: plId } : t)));
  }

  function setMissingResolution(targetBrandId: number, itemKey: string, action: string, altId?: number) {
    const key = `${targetBrandId}:${itemKey}`;
    setResolutions((prev) => ({
      ...prev,
      [key]: { action, alternative_brand_product_id: altId },
    }));
  }

  function clearResolution(targetBrandId: number, itemKey: string) {
    const key = `${targetBrandId}:${itemKey}`;
    setResolutions((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function buildCatalogOptions(catalog: any[]) {
    return (catalog || []).map((alt: any) => ({
      value: String(alt.brand_product_id),
      label: alt.brand_product_name,
      sublabel: `${alt.brand_sku ? `${alt.brand_sku} • ` : ''}${alt.size || '-'}${alt.specification ? ` • ${alt.specification}` : ''}`,
      badge: `List ${formatCurrency(alt.list_price, currencySymbol)}`,
      searchText: `${alt.brand_product_name} ${alt.brand_sku || ''} ${alt.size || ''} ${alt.specification || ''} ${alt.upc || ''}`,
    }));
  }

  async function saveSeparateQuotation(col: any) {
    if (!result) return;
    if (col.unresolved_missing_count > 0) {
      if (!confirm(`${col.unresolved_missing_count} missing item(s) are still unresolved and will be skipped. Continue saving quotation for ${col.brand_name}?`)) {
        return;
      }
    }
    setError('');
    setSuccessMsg('');
    try {
      const res = await apiFetch<{ quotation_number: string; grand_total: number }>('/api/comparisons/save-quotation', {
        method: 'POST',
        body: JSON.stringify({
          source_quotation_id: result.source.quotation_id,
          customer_id: result.source.customer_id,
          brand_id: col.brand_id,
          price_list_id: col.price_list_id,
          discount_pct: col.discount_pct,
          cells: col.cells,
          base_rows: result.rows,
          notes: `Compared from ${result.source.quotation_number} (${result.source.brand_name})`,
        }),
      });
      setSuccessMsg(`Saved new quotation ${res.quotation_number} for ${col.brand_name} (${formatCurrency(res.grand_total, currencySymbol)})!`);
      onQuotationSaved();
    } catch (err: any) {
      setError(err.message);
    }
  }

  const baseQuotation = quotations.find((q) => String(q.id) === selectedQuotationId);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <GitCompareArrows className="w-6 h-6 text-navy-800" />
            Brand-to-Brand Quotation Comparison
          </h1>
          <p className="text-sm text-slate-500">
            Compare any quotation across brands using Universal Product Codes. Resolve unavailable items without mismatching specifications.
          </p>
        </div>
        <button
          onClick={() => runComparison()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 bg-white border border-slate-300 hover:bg-slate-50 px-3.5 py-2 rounded-lg text-sm font-medium cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Recalculate
        </button>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-lg text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          {successMsg}
        </div>
      )}

      {/* Configuration Panel */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500 mb-1.5">1. Source Quotation</label>
            <select
              value={selectedQuotationId}
              onChange={(e) => handleSelectQuotation(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm bg-white font-medium"
            >
              {quotations.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.quotation_number} — {q.customer_name} ({q.brand_name} • {formatCurrency(q.grand_total, currencySymbol)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500 mb-1.5">
              2. Compare Against Brands (Select 1 or More)
            </label>
            <div className="flex flex-wrap gap-2">
              {brands
                .filter((b) => b.id !== baseQuotation?.brand_id)
                .map((b) => {
                  const selected = targets.some((t) => t.brand_id === b.id);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => toggleTargetBrand(b.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                        selected
                          ? 'bg-navy-800 text-white border-navy-800'
                          : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {selected ? '✓ ' : '+ '}
                      {b.name}
                    </button>
                  );
                })}
            </div>
          </div>
        </div>

        {/* Price list version picker for each selected target brand */}
        {targets.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
            {targets.map((t) => {
              const brand = brands.find((b) => b.id === t.brand_id);
              const brandPLs = allPriceLists.filter((pl) => pl.brand_id === t.brand_id);
              return (
                <div key={t.brand_id} className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <label className="block text-xs font-semibold text-navy-900 mb-1">
                    {brand?.name} Price List Version
                  </label>
                  <select
                    value={t.price_list_id}
                    onChange={(e) => updateTargetPriceList(t.brand_id, Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
                  >
                    {brandPLs.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.product_line_name ? `[${pl.product_line_name}] ` : ''}
                        {pl.name} ({pl.effective_date})
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Lowest Quotation Banner + Summary Cards */}
      {result && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-navy-900 text-white p-4 rounded-xl">
              <div className="text-xs text-blue-200 uppercase font-medium">Original ({result.source.brand_name})</div>
              <div className="text-xl font-bold mt-1">{formatCurrency(result.source.grand_total, currencySymbol)}</div>
              <div className="text-xs text-blue-200 mt-1">
                {result.source.price_list_name} • {result.source.discount_pct}% disc
              </div>
            </div>

            {result.comparisons.map((col: any) => {
              const isLowest = result.lowest_quotation?.brand_id === col.brand_id;
              return (
                <div
                  key={col.brand_id}
                  className={`p-4 rounded-xl border ${
                    isLowest ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-slate-600">{col.brand_name}</span>
                    {isLowest && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-emerald-700 text-white px-2 py-0.5 rounded-full">
                        <Award className="w-3 h-3" /> Lowest
                      </span>
                    )}
                  </div>
                  <div className="text-xl font-bold text-slate-900 mt-1">{formatCurrency(col.grand_total, currencySymbol)}</div>
                  <div
                    className={`text-xs font-medium mt-1 ${
                      col.diff_vs_base < 0 ? 'text-emerald-700' : col.diff_vs_base > 0 ? 'text-red-700' : 'text-slate-500'
                    }`}
                  >
                    {col.diff_vs_base >= 0 ? '+' : ''}
                    {formatCurrency(col.diff_vs_base, currencySymbol)} ({col.diff_pct_vs_base >= 0 ? '+' : ''}
                    {col.diff_pct_vs_base}%) vs {result.source.brand_name}
                  </div>
                  {col.missing_count > 0 && (
                    <div className="text-[11px] text-amber-700 mt-1 font-medium">
                      {col.missing_count} missing ({col.unresolved_missing_count} unresolved)
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Missing Product Resolution Panel */}
          {result.comparisons.some((c: any) => c.missing_count > 0) && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
                Unavailable / Missing Product Resolution
              </div>
              <p className="text-xs text-amber-800">
                The following items do not have an exact Universal Product Code match in one or more target brands. Choose how to handle each item:
              </p>
              <div className="space-y-3">
                {result.comparisons.map((col: any) =>
                  col.cells
                    .map((cell: any, rIdx: number) => ({ cell, row: result.rows[rIdx] }))
                    .filter(({ cell }: any) => ['missing', 'kept_original', 'alternative', 'excluded'].includes(cell.status))
                    .map(({ cell, row }: any) => {
                      const resKey = `${col.brand_id}:${row.itemKey}`;
                      const curRes = resolutions[resKey];
                      const catalog = result.target_catalogs?.[col.brand_id] || [];

                      return (
                        <div
                          key={resKey}
                          className="bg-white border border-amber-200 rounded-lg p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                        >
                          <div>
                            <div className="text-sm font-semibold text-slate-900">
                              <span className="text-amber-700">[{col.brand_name}]</span> {cell.missingReason}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              Original: {row.product_name} • Qty: {row.quantity} {row.unit} • UPC: {row.upc || 'None'}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setMissingResolution(col.brand_id, row.itemKey, 'keep_original')}
                              className={`px-3 py-1.5 rounded text-xs font-medium border cursor-pointer ${
                                curRes?.action === 'keep_original'
                                  ? 'bg-navy-800 text-white border-navy-800'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              Keep {result.source.brand_name} Product
                            </button>

                            <SearchableSelect
                              value={curRes?.action === 'alternative' ? String(curRes.alternative_brand_product_id || '') : ''}
                              onChange={(val) => {
                                if (val) {
                                  setMissingResolution(col.brand_id, row.itemKey, 'alternative', Number(val));
                                } else {
                                  clearResolution(col.brand_id, row.itemKey);
                                }
                              }}
                              options={buildCatalogOptions(catalog)}
                              placeholder={`Search & select ${col.brand_name} alternative...`}
                              searchPlaceholder={`Search ${col.brand_name} product name, SKU, size...`}
                              emptyOptionLabel="-- Clear Alternative --"
                              className="min-w-[260px] max-w-[340px]"
                              buttonClassName={`py-1.5 text-xs ${
                                curRes?.action === 'alternative' ? 'border-blue-600 ring-1 ring-blue-600 font-medium' : 'border-slate-300'
                              }`}
                            />

                            <button
                              type="button"
                              onClick={() => setMissingResolution(col.brand_id, row.itemKey, 'exclude')}
                              className={`px-3 py-1.5 rounded text-xs font-medium border cursor-pointer ${
                                curRes?.action === 'exclude'
                                  ? 'bg-slate-800 text-white border-slate-800'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              Exclude Item
                            </button>
                          </div>
                        </div>
                      );
                    })
                )}
              </div>
            </div>
          )}

          {/* Side-by-Side Comparison Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Product &amp; Universal Code</th>
                    <th className="px-3 py-3 text-center">Qty</th>
                    <th className="px-4 py-3 text-right">
                      <div>{result.source.brand_name} (Base)</div>
                      <div className="text-[10px] font-normal text-blue-200">{result.source.discount_pct}% disc</div>
                    </th>
                    {result.comparisons.map((col: any) => (
                      <th key={col.brand_id} className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <span>{col.brand_name}</span>
                          {result.lowest_quotation?.brand_id === col.brand_id && (
                            <span className="bg-emerald-500 text-white text-[10px] px-1.5 py-0.5 rounded">Lowest</span>
                          )}
                        </div>
                        <div className="text-[10px] font-normal text-blue-200">
                          {col.price_list_name} • {col.discount_pct}% disc
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.rows.map((row: any, rIdx: number) => (
                    <tr key={row.itemKey} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 flex items-center gap-1.5">
                          <span>{row.universal_name || row.product_name}</span>
                          {row.is_shop_item && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                              Shop Item
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 font-mono">
                          {row.is_shop_item ? 'Shared Across All Brands' : row.upc || 'No UPC'}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center font-medium">
                        {row.quantity} {row.unit}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="font-semibold text-slate-900">{formatCurrency(row.line_total, currencySymbol)}</div>
                        <div className="text-xs text-slate-400">{formatCurrency(row.discounted_unit_price, currencySymbol)} / {row.unit}</div>
                      </td>
                      {result.comparisons.map((col: any) => {
                        const cell = col.cells[rIdx];
                        if (!cell || cell.status === 'missing') {
                          return (
                            <td key={col.brand_id} className="px-4 py-3 text-right">
                              <div className="flex flex-col items-end gap-1">
                                <span className="inline-block text-xs px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                  Missing
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReplaceModal({
                                      brandId: col.brand_id,
                                      brandName: col.brand_name,
                                      itemKey: row.itemKey,
                                      originalName: row.product_name,
                                    })
                                  }
                                  className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                                >
                                  Search &amp; Choose Product
                                </button>
                              </div>
                            </td>
                          );
                        }
                        if (cell.status === 'excluded') {
                          return (
                            <td key={col.brand_id} className="px-4 py-3 text-right text-slate-400 italic text-xs">
                              <div>Excluded</div>
                              <button
                                type="button"
                                onClick={() => clearResolution(col.brand_id, row.itemKey)}
                                className="text-[11px] not-italic font-semibold text-blue-700 hover:underline cursor-pointer mt-0.5"
                              >
                                Restore
                              </button>
                            </td>
                          );
                        }
                        return (
                          <td key={col.brand_id} className="px-4 py-3 text-right">
                            <div className="font-semibold text-slate-900">{formatCurrency(cell.line_total, currencySymbol)}</div>
                            <div className="text-xs text-slate-400">
                              {formatCurrency(cell.discounted_unit_price, currencySymbol)} / {cell.unit}
                            </div>
                            {cell.status === 'shop_item' && (
                              <span className="inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Shop Item (Fixed)
                              </span>
                            )}
                            {cell.status === 'kept_original' && (
                              <span className="inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                                Kept {result.source.brand_name}
                              </span>
                            )}
                            {cell.status === 'alternative' && (
                              <div className="mt-0.5 flex flex-col items-end gap-0.5">
                                <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">
                                  Alt: {cell.product_name}
                                </span>
                              </div>
                            )}
                            {cell.status !== 'shop_item' && (
                              <div className="mt-1 flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReplaceModal({
                                      brandId: col.brand_id,
                                      brandName: col.brand_name,
                                      itemKey: row.itemKey,
                                      originalName: row.product_name,
                                    })
                                  }
                                  className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                                >
                                  Replace
                                </button>
                                {cell.status === 'alternative' && (
                                  <button
                                    type="button"
                                    onClick={() => clearResolution(col.brand_id, row.itemKey)}
                                    className="text-[11px] text-slate-400 hover:text-red-600 cursor-pointer"
                                  >
                                    Reset
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold">
                  <tr>
                    <td colSpan={2} className="px-4 py-3.5 text-slate-900">
                      Grand Total
                    </td>
                    <td className="px-4 py-3.5 text-right text-navy-900 text-base">
                      {formatCurrency(result.source.grand_total, currencySymbol)}
                    </td>
                    {result.comparisons.map((col: any) => (
                      <td key={col.brand_id} className="px-4 py-3.5 text-right text-base text-navy-900">
                        <div>{formatCurrency(col.grand_total, currencySymbol)}</div>
                        <div className="mt-2">
                          <button
                            type="button"
                            onClick={() => saveSeparateQuotation(col)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold bg-navy-800 hover:bg-navy-900 text-white px-3 py-1.5 rounded-lg cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" />
                            Save {col.brand_name} Quotation
                          </button>
                        </div>
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}

      {replaceModal && result && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl border border-slate-200">
            <div className="px-5 py-4 bg-navy-900 text-white rounded-t-2xl flex items-center justify-between">
              <h3 className="font-semibold text-sm">
                Choose {replaceModal.brandName} Product Replacement
              </h3>
              <button
                type="button"
                onClick={() => setReplaceModal(null)}
                className="text-slate-300 hover:text-white text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                Replacing item: <strong className="text-slate-900">{replaceModal.originalName}</strong>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Search &amp; Select {replaceModal.brandName} Product
                </label>
                <SearchableSelect
                  value={
                    resolutions[`${replaceModal.brandId}:${replaceModal.itemKey}`]?.action === 'alternative'
                      ? String(resolutions[`${replaceModal.brandId}:${replaceModal.itemKey}`]?.alternative_brand_product_id || '')
                      : ''
                  }
                  onChange={(val) => {
                    if (val) {
                      setMissingResolution(replaceModal.brandId, replaceModal.itemKey, 'alternative', Number(val));
                      setReplaceModal(null);
                    }
                  }}
                  options={buildCatalogOptions(result.target_catalogs?.[replaceModal.brandId] || [])}
                  placeholder={`Search ${replaceModal.brandName} products...`}
                  searchPlaceholder={`Type product name, SKU, size in ${replaceModal.brandName}...`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    clearResolution(replaceModal.brandId, replaceModal.itemKey);
                    setReplaceModal(null);
                  }}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Reset to Default
                </button>
                <button
                  type="button"
                  onClick={() => setReplaceModal(null)}
                  className="px-4 py-2 rounded-lg bg-slate-800 text-white text-xs font-semibold hover:bg-slate-900 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
