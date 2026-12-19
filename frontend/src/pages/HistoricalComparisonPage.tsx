import React, { useEffect, useMemo, useState } from 'react';
import { History, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { apiFetch, formatCurrency } from '../api';
import { PriceList, Quotation } from '../types';

interface Props {
  initialQuotationId: number | null;
  currencySymbol: string;
}

export default function HistoricalComparisonPage({ initialQuotationId, currencySymbol }: Props) {
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [priceLists, setPriceLists] = useState<PriceList[]>([]);
  const [selectedQuotationId, setSelectedQuotationId] = useState<string>(initialQuotationId ? String(initialQuotationId) : '');
  const [selectedVersionIds, setSelectedVersionIds] = useState<number[]>([]);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      apiFetch<{ quotations: Quotation[] }>('/api/billing/quotations', { signal: controller.signal }),
      apiFetch<{ price_lists: PriceList[] }>('/api/pricelists', { signal: controller.signal }),
    ])
      .then(([qRes, plRes]) => {
        if (controller.signal.aborted) return;
        setQuotations(qRes.quotations);
        setPriceLists(plRes.price_lists);

        const qId = initialQuotationId || qRes.quotations[0]?.id;
        if (qId) {
          setSelectedQuotationId(String(qId));
          const qObj = qRes.quotations.find((x) => x.id === qId);
          if (qObj) {
            const brandPLs = plRes.price_lists.filter((pl) => pl.brand_id === qObj.brand_id);
            setSelectedVersionIds(brandPLs.map((pl) => pl.id));
          }
        }
      })
      .catch((e) => {
        if (e?.name !== 'AbortError') setError(e.message);
      });
    return () => controller.abort();
  }, [initialQuotationId]);

  const currentQuotation = useMemo(
    () => quotations.find((q) => String(q.id) === selectedQuotationId),
    [quotations, selectedQuotationId]
  );
  const brandPriceLists = useMemo(
    () => priceLists.filter((pl) => pl.brand_id === currentQuotation?.brand_id),
    [priceLists, currentQuotation?.brand_id]
  );

  useEffect(() => {
    if (!selectedQuotationId || selectedVersionIds.length < 2) {
      setResult(null);
      return;
    }
    const controller = new AbortController();
    setError('');
    apiFetch('/api/comparisons/historical', {
      method: 'POST',
      signal: controller.signal,
      body: JSON.stringify({
        quotation_id: Number(selectedQuotationId),
        price_list_ids: selectedVersionIds,
      }),
    })
      .then((res) => {
        if (!controller.signal.aborted) setResult(res);
      })
      .catch((e) => {
        if (e?.name !== 'AbortError') setError(e.message);
      });
    return () => controller.abort();
  }, [selectedQuotationId, selectedVersionIds]);

  function handleSelectQuotation(qId: string) {
    setSelectedQuotationId(qId);
    const qObj = quotations.find((x) => String(x.id) === qId);
    if (qObj) {
      const brandPLs = priceLists.filter((pl) => pl.brand_id === qObj.brand_id);
      setSelectedVersionIds(brandPLs.map((pl) => pl.id));
    }
  }

  function toggleVersion(plId: number) {
    setSelectedVersionIds((prev) =>
      prev.includes(plId) ? prev.filter((id) => id !== plId) : [...prev, plId]
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <History className="w-6 h-6 text-navy-800" />
          Historical Price List Comparison
        </h1>
        <p className="text-sm text-slate-500">
          Compare any saved quotation across historical price list versions using the actual stored prices and historical discount snapshots of each period.
        </p>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>}

      <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500 mb-1.5">Select Saved Quotation</label>
            <select
              value={selectedQuotationId}
              onChange={(e) => handleSelectQuotation(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm bg-white font-medium"
            >
              {quotations.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.quotation_number} — {q.customer_name} ({q.brand_name})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500 mb-1.5">
              Select 2+ Price List Versions ({currentQuotation?.brand_name})
            </label>
            <div className="flex flex-wrap gap-2">
              {brandPriceLists.map((pl) => {
                const active = selectedVersionIds.includes(pl.id);
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => toggleVersion(pl.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                      active
                        ? 'bg-navy-800 text-white border-navy-800'
                        : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {pl.product_line_name ? `[${pl.product_line_name}] ` : ''}
                    {pl.name} ({pl.effective_date})
                  </button>
                );
              })}
              {brandPriceLists.length < 2 && (
                <span className="text-xs text-amber-700">
                  This brand currently has fewer than 2 price list versions. Import another Excel price list to compare over time.
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {result && (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {result.versions.map((v: any, idx: number) => (
              <div key={v.price_list_id} className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                <div className="text-xs font-semibold text-navy-800 uppercase">{v.price_list_name}</div>
                <div className="text-xs text-slate-400">
                  Effective: {v.effective_date} • Stored Disc: {v.discount_pct}%
                </div>
                <div className="text-xl font-bold text-slate-900 mt-2">{formatCurrency(v.grand_total, currencySymbol)}</div>
                {idx > 0 ? (
                  <div
                    className={`text-xs font-medium mt-1 ${
                      v.diff_from_baseline > 0 ? 'text-red-700' : v.diff_from_baseline < 0 ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {v.diff_from_baseline >= 0 ? '+' : ''}
                    {formatCurrency(v.diff_from_baseline, currencySymbol)} ({v.diff_pct_from_baseline >= 0 ? '+' : ''}
                    {v.diff_pct_from_baseline}%) vs {result.versions[0].price_list_name}
                  </div>
                ) : (
                  <div className="text-xs text-slate-400 mt-1">Baseline Period</div>
                )}
              </div>
            ))}

            <div
              className={`p-4 rounded-xl border ${
                result.net_change > 0
                  ? 'bg-red-50 border-red-200'
                  : result.net_change < 0
                    ? 'bg-emerald-50 border-emerald-200'
                    : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="text-xs font-bold uppercase text-slate-600">Overall Net Change</div>
              <div className="text-xl font-bold text-slate-900 mt-2">
                {result.net_change >= 0 ? '+' : ''}
                {formatCurrency(result.net_change, currencySymbol)}
              </div>
              <div className="text-xs font-semibold mt-1">
                {result.net_change_pct >= 0 ? '+' : ''}
                {result.net_change_pct}% from {result.versions[0]?.price_list_name} to{' '}
                {result.versions[result.versions.length - 1]?.price_list_name}
              </div>
            </div>
          </div>

          {/* Product-wise Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Product</th>
                    <th className="px-3 py-3 text-center">Qty</th>
                    {result.versions.map((v: any) => (
                      <th key={v.price_list_id} className="px-4 py-3 text-right">
                        <div>{v.price_list_name}</div>
                        <div className="text-[10px] font-normal text-blue-200">
                          {v.effective_date} • {v.discount_pct}% disc
                        </div>
                      </th>
                    ))}
                    <th className="px-4 py-3 text-right">Price Change</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.items.map((item: any, idx: number) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{item.product_name}</div>
                        <div className="text-xs text-slate-400 font-mono">{item.upc || ''}</div>
                      </td>
                      <td className="px-3 py-3 text-center">
                        {item.quantity} {item.unit}
                      </td>
                      {item.cells.map((cell: any, cIdx: number) => (
                        <td key={cIdx} className="px-4 py-3 text-right">
                          {cell.available ? (
                            <>
                              <div className="font-semibold text-slate-900">{formatCurrency(cell.line_total, currencySymbol)}</div>
                              <div className="text-[11px] text-slate-400">
                                Net: {formatCurrency(cell.discounted_unit_price, currencySymbol)} (List: {cell.list_price})
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-amber-600">Not in list</span>
                          )}
                        </td>
                      ))}
                      <td className="px-4 py-3 text-right">
                        {item.overall_delta !== null ? (
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded ${
                              item.trend === 'increased'
                                ? 'bg-red-50 text-red-700'
                                : item.trend === 'decreased'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {item.trend === 'increased' && <TrendingUp className="w-3.5 h-3.5" />}
                            {item.trend === 'decreased' && <TrendingDown className="w-3.5 h-3.5" />}
                            {item.trend === 'unchanged' && <Minus className="w-3.5 h-3.5" />}
                            {item.overall_delta >= 0 ? '+' : ''}
                            {formatCurrency(item.overall_delta, currencySymbol)} ({item.overall_delta_pct >= 0 ? '+' : ''}
                            {item.overall_delta_pct}%)
                          </span>
                        ) : (
                          '-'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
