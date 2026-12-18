import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Upload,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Plus,
  Receipt,
  FileText,
  RefreshCw,
  Building,
} from 'lucide-react';
import { apiFetch, formatCurrency, getToken } from '../api';
import { Brand, LineItemDraft } from '../types';

interface MatchedOption {
  match_type: 'brand' | 'shop';
  brand_product_id: number | null;
  shop_item_id: number | null;
  universal_product_id: number | null;
  price_list_id: number | null;
  upc: string | null;
  sku: string;
  name: string;
  brand_name: string;
  product_line_name: string;
  size: string;
  specification: string;
  unit: string;
  list_price: number;
  discount_pct: number;
  discounted_unit_price: number;
  variant_label?: string;
  score?: number;
}

interface ScannedRowState {
  id: string;
  raw_line: string;
  query: string;
  quantity: number;
  confidence: 'high' | 'medium' | 'low' | 'choose_variant' | 'unmatched';
  is_ambiguous?: boolean;
  selectedKey: string; // "brand:<id>" | "shop:<id>" | ""
  discount_pct: number;
  variant_options: MatchedOption[];
  suggestions: MatchedOption[];
}

interface Props {
  open: boolean;
  onClose: () => void;
  brands: Brand[];
  defaultBrandId: string;
  customerId: string;
  currencySymbol: string;
  mode: 'billing' | 'quotation';
  onApplyToInvoice?: (brandId: number, items: LineItemDraft[]) => void;
  onApplyToQuotation?: (brandId: number, items: LineItemDraft[]) => void;
}

function optionKey(opt: MatchedOption | null | undefined): string {
  if (!opt) return '';
  if (opt.match_type === 'shop' && opt.shop_item_id) return `shop:${opt.shop_item_id}`;
  if (opt.brand_product_id) return `brand:${opt.brand_product_id}`;
  return '';
}

export default function PaperSlipScannerModal({
  open,
  onClose,
  brands,
  defaultBrandId,
  customerId,
  currencySymbol,
  mode,
  onApplyToInvoice,
  onApplyToQuotation,
}: Props) {
  const [selectedBrandId, setSelectedBrandId] = useState(defaultBrandId || (brands[0] ? String(brands[0].id) : ''));
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [scanning, setScanning] = useState(false);
  const [matching, setMatching] = useState(false);
  const [engineUsed, setEngineUsed] = useState('');
  const [rawText, setRawText] = useState('');
  const [rows, setRows] = useState<ScannedRowState[]>([]);
  const [catalogOptions, setCatalogOptions] = useState<MatchedOption[]>([]);
  const [brandDiscInfo, setBrandDiscInfo] = useState<{ discount_pct: number; name: string }>({ discount_pct: 0, name: '' });
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setError('');
      if (defaultBrandId) setSelectedBrandId(defaultBrandId);
      else if (brands[0]) setSelectedBrandId(String(brands[0].id));
    }
  }, [open, defaultBrandId, brands]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const optionByKey = useMemo(() => {
    const map = new Map<string, MatchedOption>();
    for (const c of catalogOptions) {
      const k = optionKey(c);
      if (k) map.set(k, c);
    }
    return map;
  }, [catalogOptions]);

  function applyMatchResponse(matchRes: any) {
    setCatalogOptions(matchRes.catalog_options || []);
    setBrandDiscInfo({
      discount_pct: matchRes.brand?.discount_pct ?? 0,
      name: matchRes.brand?.name ?? '',
    });
    const nextRows: ScannedRowState[] = (matchRes.lines || []).map((l: any) => ({
      id: l.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      raw_line: l.raw_line,
      query: l.query,
      quantity: l.quantity || 1,
      confidence: l.confidence || 'unmatched',
      is_ambiguous: Boolean(l.is_ambiguous),
      selectedKey: optionKey(l.best_match),
      discount_pct: l.best_match ? l.best_match.discount_pct : matchRes.brand?.discount_pct ?? 0,
      variant_options: l.variant_options || [],
      suggestions: l.suggestions || [],
    }));
    setRows(nextRows);
  }

  async function handleImageUpload(file: File) {
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
    setError('');
    setScanning(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      if (selectedBrandId) fd.append('brand_id', selectedBrandId);
      if (customerId) fd.append('customer_id', customerId);

      const token = getToken();
      const resp = await fetch('/api/billing/scan-slip', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to scan paper slip image');

      setEngineUsed(data.engine || '');
      setRawText(data.raw_text || '');
      if (data.match_result) {
        applyMatchResponse(data.match_result);
      }
      if (!data.lines || data.lines.length === 0) {
        setError('No readable item lines detected in the image. You can type or edit items in the text box below and click "Re-match Text".');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to scan slip');
    } finally {
      setScanning(false);
    }
  }

  async function rematchForBrand(nextBrandId: string, customLines?: Array<{ raw_line: string; query: string; quantity: number }>, useRawText = false) {
    if (!nextBrandId) return;
    setError('');
    setMatching(true);
    try {
      const payload: any = {
        brand_id: Number(nextBrandId),
        customer_id: customerId ? Number(customerId) : null,
      };
      if (useRawText) {
        payload.raw_text = rawText;
      } else {
        payload.lines =
          customLines ??
          rows.map((r) => ({
            raw_line: r.raw_line,
            query: r.query,
            quantity: r.quantity,
          }));
      }
      const res = await apiFetch<any>('/api/billing/match-slip-lines', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      applyMatchResponse(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setMatching(false);
    }
  }

  async function handleBrandSwitch(nextBrandId: string) {
    setSelectedBrandId(nextBrandId);
    if (rows.length > 0 || rawText.trim()) {
      await rematchForBrand(nextBrandId, undefined, rows.length === 0);
    }
  }

  function handlePaste(e: React.ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const it of items) {
      if (it.type.startsWith('image/')) {
        const file = it.getAsFile();
        if (file) {
          handleImageUpload(file);
          break;
        }
      }
    }
  }

  function addManualRow() {
    setRows((prev) => [
      ...prev,
      {
        id: `manual-${Date.now()}`,
        raw_line: '',
        query: '',
        quantity: 1,
        confidence: 'unmatched',
        selectedKey: '',
        discount_pct: brandDiscInfo.discount_pct || 0,
        variant_options: [],
        suggestions: [],
      },
    ]);
  }

  const computedSummary = useMemo(() => {
    let matchedCount = 0;
    let totalAmount = 0;
    for (const r of rows) {
      const opt = optionByKey.get(r.selectedKey);
      if (opt) {
        matchedCount += 1;
        const unitNet = Math.round(opt.list_price * (1 - (Number(r.discount_pct) || 0) / 100) * 100) / 100;
        totalAmount += Math.round(unitNet * (Number(r.quantity) || 0) * 100) / 100;
      }
    }
    return { matchedCount, totalAmount: Math.round(totalAmount * 100) / 100 };
  }, [rows, optionByKey]);

  function buildLineDrafts(): LineItemDraft[] {
    const drafts: LineItemDraft[] = [];
    for (const r of rows) {
      const opt = optionByKey.get(r.selectedKey);
      if (!opt) continue;
      const qty = Math.max(0.01, Number(r.quantity) || 1);
      const disc = Math.min(100, Math.max(0, Number(r.discount_pct) || 0));
      const unitNet = Math.round(opt.list_price * (1 - disc / 100) * 100) / 100;
      const lineTotal = Math.round(unitNet * qty * 100) / 100;
      const isShop = opt.match_type === 'shop';
      drafts.push({
        key: `${isShop ? 'shop' : 'bp'}-${opt.brand_product_id || opt.shop_item_id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        brand_product_id: isShop ? null : opt.brand_product_id,
        universal_product_id: opt.universal_product_id,
        price_list_id: opt.price_list_id,
        is_shop_item: isShop,
        shop_item_id: isShop ? opt.shop_item_id : null,
        upc: opt.upc,
        product_name: opt.name,
        brand_name: opt.brand_name,
        unit: opt.unit || 'Pcs',
        quantity: qty,
        list_price: opt.list_price,
        discount_pct: disc,
        discounted_unit_price: unitNet,
        line_total: lineTotal,
        is_custom_discount: isShop || disc !== brandDiscInfo.discount_pct,
      });
    }
    return drafts;
  }

  function handleApply(target: 'invoice' | 'quotation') {
    const items = buildLineDrafts();
    if (items.length === 0) {
      setError('Please match at least one item before loading into bill/quotation.');
      return;
    }
    const bId = Number(selectedBrandId);
    if (target === 'invoice' && onApplyToInvoice) {
      onApplyToInvoice(bId, items);
      onClose();
    } else if (target === 'quotation' && onApplyToQuotation) {
      onApplyToQuotation(bId, items);
      onClose();
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-3 sm:p-5"
      onPaste={handlePaste}
    >
      <div className="bg-white rounded-2xl max-w-6xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between">
          <div>
            <h3 className="font-bold text-lg flex items-center gap-2">
              <Camera className="w-5 h-5 text-blue-300" />
              Scan Customer Paper List (Photo to Bill / Quotation)
            </h3>
            <p className="text-xs text-blue-200 mt-0.5">
              Upload or paste a picture of the customer&apos;s paper list, pick which Company/Brand to price it in, review matches, and load into Invoice or Quotation.
            </p>
          </div>
          <button onClick={onClose} className="text-slate-300 hover:text-white text-lg px-2 cursor-pointer">
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Upload + Image Preview + Raw OCR Text */}
          <div className="lg:col-span-4 space-y-4">
            <div className="border-2 border-dashed border-slate-300 rounded-xl p-4 text-center bg-slate-50">
              {previewUrl ? (
                <div className="space-y-2.5">
                  <img
                    src={previewUrl}
                    alt="Uploaded paper list"
                    className="max-h-56 mx-auto rounded-lg border border-slate-200 object-contain bg-white"
                  />
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-navy-800 hover:underline cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Another Photo
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => e.target.files?.[0] && handleImageUpload(e.target.files[0])}
                      className="hidden"
                    />
                  </label>
                </div>
              ) : (
                <div className="py-4">
                  <Camera className="w-10 h-10 text-navy-800 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-800">Upload Paper List Photo</p>
                  <p className="text-xs text-slate-500 mt-1 mb-3">
                    JPG, PNG, WEBP or paste image with Ctrl+V
                  </p>
                  <label className="inline-flex items-center gap-2 bg-navy-800 hover:bg-navy-900 text-white px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer">
                    <Upload className="w-4 h-4" />
                    {scanning ? 'Scanning Image...' : 'Choose Photo'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => e.target.files?.[0] && handleImageUpload(e.target.files[0])}
                      className="hidden"
                      disabled={scanning}
                    />
                  </label>
                </div>
              )}
            </div>

            {scanning && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-blue-800 flex items-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                Reading items and quantities from paper slip...
              </div>
            )}

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                  Detected / Editable List Text
                </label>
                {engineUsed && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 font-medium">
                    {engineUsed === 'gemini_vision' ? 'Gemini Vision AI' : 'Offline OCR'}
                  </span>
                )}
              </div>
              <textarea
                rows={6}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={'Example lines (or upload photo):\n10 pcs 4" Elbow 90\n5 - 4" Tee\n20 Socket 4"\n4 Barrel Nipple 1/2"'}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-mono bg-white"
              />
              <button
                type="button"
                disabled={!rawText.trim() || matching}
                onClick={() => rematchForBrand(selectedBrandId, undefined, true)}
                className="w-full py-2 bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white rounded-lg text-xs font-semibold cursor-pointer flex items-center justify-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${matching ? 'animate-spin' : ''}`} />
                Parse &amp; Match Text Against Selected Company
              </button>
            </div>
          </div>

          {/* Right: Company Selector + Matched Items Table */}
          <div className="lg:col-span-8 space-y-4">
            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-3.5 py-2.5 rounded-lg text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {error}
              </div>
            )}

            {/* Brand / Company Picker */}
            <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase text-indigo-900 flex items-center gap-1.5">
                  <Building className="w-4 h-4 text-indigo-700" />
                  Select Company / Brand for This Slip
                </div>
                <p className="text-xs text-indigo-700 mt-0.5">
                  Switch company anytime to price the same customer slip in Dura Flow, Popular, Dura Max, etc.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={selectedBrandId}
                  onChange={(e) => handleBrandSwitch(e.target.value)}
                  disabled={matching}
                  className="px-3 py-2 border border-indigo-300 rounded-lg text-sm font-semibold bg-white text-navy-900 min-w-[200px]"
                >
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.default_discount_pct}% Disc)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Matched Rows */}
            <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="text-xs font-semibold text-slate-700">
                  Matched Items ({computedSummary.matchedCount} of {rows.length} lines matched)
                  {brandDiscInfo.name ? ` • ${brandDiscInfo.name} (${brandDiscInfo.discount_pct}% Default)` : ''}
                </div>
                <button
                  type="button"
                  onClick={addManualRow}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Row
                </button>
              </div>

              <div className="overflow-x-auto max-h-[380px]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100 text-slate-600 uppercase sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left">Detected Paper Text</th>
                      <th className="px-3 py-2 text-left">Matched Product ({brandDiscInfo.name || 'Brand'} / Shop)</th>
                      <th className="px-3 py-2 text-center w-20">Qty</th>
                      <th className="px-3 py-2 text-center w-20">Disc %</th>
                      <th className="px-3 py-2 text-right">Net Rate</th>
                      <th className="px-3 py-2 text-right">Total</th>
                      <th className="px-2 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r) => {
                      const opt = optionByKey.get(r.selectedKey);
                      const unitNet = opt ? Math.round(opt.list_price * (1 - (Number(r.discount_pct) || 0) / 100) * 100) / 100 : 0;
                      const lineTot = opt ? Math.round(unitNet * (Number(r.quantity) || 0) * 100) / 100 : 0;

                      // Put top suggestions first, then remaining brand/shop products
                      const sugKeys = new Set(r.suggestions.map((s) => optionKey(s)));
                      const otherOpts = catalogOptions.filter((o) => !sugKeys.has(optionKey(o)));

                      return (
                        <tr key={r.id} className={!opt ? 'bg-amber-50/50' : 'hover:bg-slate-50'}>
                          <td className="px-3 py-2 align-top min-w-[150px]">
                            <input
                              type="text"
                              value={r.query}
                              onChange={(e) => {
                                const q = e.target.value;
                                setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, query: q, raw_line: q } : x)));
                              }}
                              onBlur={() => {
                                if (r.query.trim()) rematchForBrand(selectedBrandId);
                              }}
                              className="w-full px-2 py-1 border border-slate-200 rounded text-xs bg-white"
                              placeholder="Item text..."
                            />
                            <div className="mt-1 flex items-center gap-1">
                              {r.confidence === 'high' && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-medium inline-flex items-center gap-0.5">
                                  <CheckCircle2 className="w-2.5 h-2.5" /> Exact Match
                                </span>
                              )}
                              {r.confidence === 'medium' && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 font-medium">
                                  Good Match
                                </span>
                              )}
                              {r.confidence === 'choose_variant' && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 font-semibold border border-amber-300">
                                  Multiple Options ({r.variant_options.length}) — Pick One
                                </span>
                              )}
                              {(r.confidence === 'low' || r.confidence === 'unmatched') && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 font-medium">
                                  Verify / Pick
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 align-top min-w-[260px]">
                            <select
                              value={r.selectedKey}
                              onChange={(e) => {
                                const k = e.target.value;
                                const picked = optionByKey.get(k);
                                setRows((prev) =>
                                  prev.map((x) =>
                                    x.id === r.id
                                      ? {
                                          ...x,
                                          selectedKey: k,
                                          discount_pct: picked ? picked.discount_pct : x.discount_pct,
                                        }
                                      : x
                                  )
                                );
                              }}
                              className={`w-full px-2 py-1.5 border rounded text-xs bg-white ${
                                opt ? 'border-slate-300 text-slate-900 font-medium' : 'border-amber-400 text-amber-800 font-semibold'
                              }`}
                            >
                              <option value="">
                                {r.variant_options.length > 0
                                  ? `-- Select Which One (${r.variant_options.length} options) --`
                                  : '-- Skip / Select Product --'}
                              </option>
                              {r.variant_options.length > 0 && (
                                <optgroup label={`Matching Options / Range (${r.variant_options.length})`}>
                                  {r.variant_options.map((v) => {
                                    const k = optionKey(v);
                                    return (
                                      <option key={`var-${k}`} value={k}>
                                        [{v.variant_label || v.product_line_name}] {v.name} ({formatCurrency(v.discounted_unit_price, currencySymbol)})
                                      </option>
                                    );
                                  })}
                                </optgroup>
                              )}
                              {r.suggestions.length > 0 && (
                                <optgroup label="Suggested Matches">
                                  {r.suggestions.map((s) => {
                                    const k = optionKey(s);
                                    return (
                                      <option key={`sug-${k}`} value={k}>
                                        {s.name} ({formatCurrency(s.discounted_unit_price, currencySymbol)})
                                      </option>
                                    );
                                  })}
                                </optgroup>
                              )}
                              <optgroup label={`All ${brandDiscInfo.name || 'Brand'} & Shop Products`}>
                                {otherOpts.map((o) => {
                                  const k = optionKey(o);
                                  return (
                                    <option key={k} value={k}>
                                      {o.name} ({formatCurrency(o.discounted_unit_price, currencySymbol)})
                                    </option>
                                  );
                                })}
                              </optgroup>
                            </select>
                            {r.variant_options.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1.5 max-h-24 overflow-y-auto">
                                {r.variant_options.map((v) => {
                                  const k = optionKey(v);
                                  const active = r.selectedKey === k;
                                  return (
                                    <button
                                      key={`chip-${r.id}-${k}`}
                                      type="button"
                                      onClick={() => {
                                        setRows((prev) =>
                                          prev.map((x) =>
                                            x.id === r.id
                                              ? { ...x, selectedKey: k, discount_pct: v.discount_pct }
                                              : x
                                          )
                                        );
                                      }}
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium border cursor-pointer transition ${
                                        active
                                          ? 'bg-navy-800 text-white border-navy-800'
                                          : 'bg-amber-50/70 text-slate-700 border-amber-300 hover:bg-amber-100'
                                      }`}
                                      title={`${v.name} — ${formatCurrency(v.discounted_unit_price, currencySymbol)}`}
                                    >
                                      {v.variant_label || v.name} • {formatCurrency(v.discounted_unit_price, currencySymbol)}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            {opt && (
                              <div className="text-[10px] text-slate-400 mt-1">
                                {opt.match_type === 'shop' ? 'Shop Item' : opt.product_line_name || opt.brand_name} • List:{' '}
                                {formatCurrency(opt.list_price, currencySymbol)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 align-top">
                            <input
                              type="number"
                              min="0.01"
                              step="any"
                              value={r.quantity}
                              onChange={(e) => {
                                const val = Math.max(0.01, Number(e.target.value) || 0);
                                setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, quantity: val } : x)));
                              }}
                              className="w-16 px-1.5 py-1 border border-slate-300 rounded text-center text-xs"
                            />
                          </td>
                          <td className="px-3 py-2 align-top">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              value={r.discount_pct}
                              onChange={(e) => {
                                const val = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                                setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, discount_pct: val } : x)));
                              }}
                              className="w-16 px-1.5 py-1 border border-slate-300 rounded text-center text-xs text-emerald-700 font-medium"
                            />
                          </td>
                          <td className="px-3 py-2 align-top text-right font-medium text-slate-700 whitespace-nowrap">
                            {opt ? formatCurrency(unitNet, currencySymbol) : '-'}
                          </td>
                          <td className="px-3 py-2 align-top text-right font-bold text-navy-900 whitespace-nowrap">
                            {opt ? formatCurrency(lineTot, currencySymbol) : '-'}
                          </td>
                          <td className="px-2 py-2 align-top text-center">
                            <button
                              type="button"
                              onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                          Upload a paper list photo (or type items on the left and click &quot;Parse &amp; Match&quot;) to detect products and prices.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-xs text-slate-500">Estimated Total ({brandDiscInfo.name || 'Selected Brand'}): </span>
            <span className="text-lg font-extrabold text-navy-900">{formatCurrency(computedSummary.totalAmount, currencySymbol)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm text-slate-700 hover:bg-white cursor-pointer"
            >
              Cancel
            </button>
            {onApplyToQuotation && (
              <button
                type="button"
                disabled={computedSummary.matchedCount === 0}
                onClick={() => handleApply('quotation')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-50 ${
                  mode === 'quotation'
                    ? 'bg-navy-800 hover:bg-navy-900 text-white'
                    : 'bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200'
                }`}
              >
                <FileText className="w-4 h-4" />
                Load into Quotation ({computedSummary.matchedCount})
              </button>
            )}
            {onApplyToInvoice && (
              <button
                type="button"
                disabled={computedSummary.matchedCount === 0}
                onClick={() => handleApply('invoice')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-50 ${
                  mode === 'billing'
                    ? 'bg-navy-800 hover:bg-navy-900 text-white'
                    : 'bg-emerald-700 hover:bg-emerald-800 text-white'
                }`}
              >
                <Receipt className="w-4 h-4" />
                Load into Bill / Invoice ({computedSummary.matchedCount})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
