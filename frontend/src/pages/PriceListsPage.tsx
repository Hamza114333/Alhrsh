import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Download,
  Eye,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Plus,
  Layers,
  Calendar,
} from 'lucide-react';
import { apiFetch, downloadWithAuth, formatCurrency } from '../api';
import SearchableSelect from '../components/SearchableSelect';
import { hasPermission } from '../permissions';
import { Brand, BrandProductLine, PriceList, UniversalProduct, User } from '../types';

interface Props {
  user: User;
  currencySymbol: string;
}

export default function PriceListsPage({ user, currencySymbol }: Props) {
  const [priceLists, setPriceLists] = useState<PriceList[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [productLines, setProductLines] = useState<BrandProductLine[]>([]);
  const [upcs, setUpcs] = useState<UniversalProduct[]>([]);
  const [brandFilter, setBrandFilter] = useState('');
  const [productLineFilter, setProductLineFilter] = useState('');
  const [viewMode, setViewMode] = useState<'grouped' | 'table'>('grouped');
  const [error, setError] = useState('');

  // View items modal
  const [viewingPL, setViewingPL] = useState<PriceList | null>(null);
  const [viewingItems, setViewingItems] = useState<any[]>([]);

  // Import Wizard state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [importBrandId, setImportBrandId] = useState('');
  const [importProductLineId, setImportProductLineId] = useState('');
  const [newProductLineName, setNewProductLineName] = useState('');
  const [priceListName, setPriceListName] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().slice(0, 10));
  const [discountSnapshot, setDiscountSnapshot] = useState('');
  const [importNotes, setImportNotes] = useState('');

  const [tempFileToken, setTempFileToken] = useState('');
  const [originalFilename, setOriginalFilename] = useState('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [sampleRows, setSampleRows] = useState<any[]>([]);
  const [mapping, setMapping] = useState({
    upc: '',
    sku: '',
    productName: '',
    size: '',
    specification: '',
    unit: '',
    category: '',
    listPrice: '',
  });
  const [previewRows, setPreviewRows] = useState<any[]>([]);
  const [previewSummary, setPreviewSummary] = useState<any>(null);
  const [importResult, setImportResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const canImport = hasPermission(user, 'import_pricelists');

  const loadReferenceData = useCallback(async (signal?: AbortSignal) => {
    try {
      const [bRes, linesRes, uRes] = await Promise.all([
        apiFetch<{ brands: Brand[] }>('/api/catalog/brands', { signal }),
        apiFetch<{ product_lines: BrandProductLine[] }>('/api/catalog/product-lines', { signal }),
        apiFetch<{ universal_products: UniversalProduct[] }>('/api/catalog/universal-products', { signal }),
      ]);
      if (signal?.aborted) return;
      setBrands(bRes.brands);
      setProductLines(linesRes.product_lines);
      setUpcs(uRes.universal_products);
      if (!importBrandId && bRes.brands.length > 0) {
        const firstBrand = bRes.brands[0];
        setImportBrandId(String(firstBrand.id));
        setDiscountSnapshot(String(firstBrand.default_discount_pct));
        const firstLine = linesRes.product_lines.find((l) => l.brand_id === firstBrand.id);
        setImportProductLineId(firstLine ? String(firstLine.id) : '');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') setError(err.message);
    }
  }, [importBrandId]);

  const loadPriceLists = useCallback(async (signal?: AbortSignal) => {
    try {
      const plParams = new URLSearchParams();
      if (brandFilter) plParams.set('brand_id', brandFilter);
      if (productLineFilter) plParams.set('product_line_id', productLineFilter);
      const plQuery = plParams.toString() ? `?${plParams.toString()}` : '';
      const plRes = await apiFetch<{ price_lists: PriceList[] }>(`/api/pricelists${plQuery}`, { signal });
      if (!signal?.aborted) setPriceLists(plRes.price_lists);
    } catch (err: any) {
      if (err?.name !== 'AbortError') setError(err.message);
    }
  }, [brandFilter, productLineFilter]);

  async function loadAll() {
    await Promise.all([loadPriceLists(), loadReferenceData()]);
  }

  useEffect(() => {
    const controller = new AbortController();
    loadReferenceData(controller.signal);
    return () => controller.abort();
  }, [loadReferenceData]);

  useEffect(() => {
    const controller = new AbortController();
    loadPriceLists(controller.signal);
    return () => controller.abort();
  }, [loadPriceLists]);

  const groupedBrandSections = useMemo(() => {
    return brands
      .filter((b) => !brandFilter || String(b.id) === brandFilter)
      .map((brand) => {
        const brandLines = productLines.filter(
          (l) => l.brand_id === brand.id && (!productLineFilter || String(l.id) === productLineFilter)
        );
        const unassignedLists = !productLineFilter
          ? priceLists.filter((pl) => pl.brand_id === brand.id && !pl.product_line_id)
          : [];
        return { brand, brandLines, unassignedLists };
      })
      .filter((section) => section.brandLines.length > 0 || section.unassignedLists.length > 0);
  }, [brands, productLines, priceLists, brandFilter, productLineFilter]);

  async function openItemsModal(pl: PriceList) {
    try {
      const res = await apiFetch<{ price_list: PriceList; items: any[] }>(`/api/pricelists/${pl.id}/items`);
      setViewingPL(res.price_list);
      setViewingItems(res.items);
    } catch (err: any) {
      setError(err.message);
    }
  }

  function startWizard(preBrandId?: number, preLineId?: number) {
    setError('');
    setStep(1);
    setTempFileToken('');
    setOriginalFilename('');
    setPriceListName('');
    setImportNotes('');
    setNewProductLineName('');
    setPreviewRows([]);
    setImportResult(null);
    if (brands.length > 0) {
      const targetBrandId = preBrandId ? String(preBrandId) : importBrandId;
      const b = brands.find((x) => String(x.id) === targetBrandId) || brands[0];
      setImportBrandId(String(b.id));
      setDiscountSnapshot(String(b.default_discount_pct));
      const brandLines = productLines.filter((l) => l.brand_id === b.id);
      if (preLineId) {
        setImportProductLineId(String(preLineId));
      } else {
        setImportProductLineId(brandLines[0] ? String(brandLines[0].id) : '');
      }
    }
    setWizardOpen(true);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch<any>('/api/pricelists/parse-excel', { method: 'POST', body: fd });
      setTempFileToken(res.tempFileToken);
      setOriginalFilename(res.originalFilename);
      setSheetNames(res.sheetNames);
      setActiveSheet(res.activeSheetName);
      setHeaders(res.headers);
      setSampleRows(res.sampleRows);
      setMapping(res.suggestedMapping);
      if (!priceListName) {
        setPriceListName(file.name.replace(/\.(xlsx|xls)$/i, '').replace(/[_-]+/g, ' '));
      }
      setStep(2);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function runPreviewMatch() {
    if (!importBrandId || !mapping.productName || !mapping.listPrice) {
      setError('Select brand, Product Name column, and List Price column.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<any>('/api/pricelists/preview-import', {
        method: 'POST',
        body: JSON.stringify({
          tempFileToken,
          brand_id: Number(importBrandId),
          product_line_id: importProductLineId && importProductLineId !== '__new__' ? Number(importProductLineId) : null,
          sheetName: activeSheet,
          mapping,
        }),
      });
      setPreviewRows(res.previewRows);
      setPreviewSummary(res.summary);
      setStep(3);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function updatePreviewRow(idx: number, patch: Record<string, any>) {
    setPreviewRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  async function confirmImport() {
    if (!priceListName.trim() || !effectiveDate) {
      setError('Price List Name and Effective Date are required.');
      return;
    }
    if (importProductLineId === '__new__' && !newProductLineName.trim()) {
      setError('Please enter the new Product Line name.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<any>('/api/pricelists/confirm-import', {
        method: 'POST',
        body: JSON.stringify({
          tempFileToken,
          originalFilename,
          brand_id: Number(importBrandId),
          product_line_id: importProductLineId && importProductLineId !== '__new__' ? Number(importProductLineId) : null,
          new_product_line_name: importProductLineId === '__new__' ? newProductLineName.trim() : '',
          price_list_name: priceListName,
          effective_date: effectiveDate,
          default_discount_pct_snapshot: discountSnapshot,
          notes: importNotes,
          rows: previewRows,
        }),
      });
      setImportResult(res);
      setStep(4);
      loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <FileSpreadsheet className="w-6 h-6 text-navy-800" />
            Price Lists &amp; Excel Import
          </h1>
          <p className="text-sm text-slate-500">
            Every imported price list is stored as an immutable historical version — previous price lists are never overwritten.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => downloadWithAuth('/api/pricelists/sample-template', 'ALHRSH_Price_List_Template.xlsx')}
            className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 px-3.5 py-2.5 rounded-lg text-sm font-medium cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Sample Excel Template
          </button>
          {canImport && (
            <button
              onClick={() => startWizard()}
              className="inline-flex items-center gap-2 bg-navy-800 hover:bg-navy-900 text-white px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Import Excel Price List
            </button>
          )}
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>}

      {/* Filter Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold uppercase text-slate-500">Brand:</label>
            <select
              value={brandFilter}
              onChange={(e) => {
                setBrandFilter(e.target.value);
                setProductLineFilter('');
              }}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="">All Brands</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold uppercase text-slate-500">Product Line:</label>
            <select
              value={productLineFilter}
              onChange={(e) => setProductLineFilter(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="">All Product Lines</option>
              {productLines
                .filter((l) => !brandFilter || String(l.brand_id) === brandFilter)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {brandFilter ? l.name : `${l.brand_name} — ${l.name}`}
                  </option>
                ))}
            </select>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="bg-slate-100 p-0.5 rounded-lg inline-flex border border-slate-200">
            <button
              type="button"
              onClick={() => setViewMode('grouped')}
              className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                viewMode === 'grouped' ? 'bg-navy-800 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              By Product Line
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                viewMode === 'table' ? 'bg-navy-800 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Versions ({priceLists.length})
            </button>
          </div>
        </div>
      </div>

      {viewMode === 'grouped' ? (
        <div className="space-y-5">
          {groupedBrandSections.map(({ brand, brandLines, unassignedLists }) => {
              return (
                <div key={brand.id} className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                  <div className="px-5 py-3.5 bg-navy-900 text-white flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-bold text-base flex items-center gap-2">
                        {brand.name}
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/15 text-blue-100">{brand.code}</span>
                      </h2>
                      <p className="text-xs text-blue-200">
                        Default Discount: {brand.default_discount_pct}% • {brandLines.length} Product Lines
                      </p>
                    </div>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {brandLines.map((line) => {
                      const lineLists = priceLists.filter(
                        (pl) => pl.brand_id === brand.id && pl.product_line_id === line.id
                      );
                      return (
                        <div key={line.id} className="p-4 hover:bg-slate-50/50">
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                            <div className="flex items-center gap-2">
                              <Layers className="w-4 h-4 text-indigo-700" />
                              <h3 className="font-semibold text-slate-900">{line.name}</h3>
                              <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                                {lineLists.length} {lineLists.length === 1 ? 'dated list' : 'dated lists'}
                              </span>
                            </div>
                            {canImport && (
                              <button
                                type="button"
                                onClick={() => startWizard(brand.id, line.id)}
                                className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-medium cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" /> Import Dated List
                              </button>
                            )}
                          </div>
                          {lineLists.length > 0 ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                              {lineLists.map((pl) => (
                                <div
                                  key={pl.id}
                                  className="border border-slate-200 rounded-lg p-3 bg-white flex flex-col justify-between gap-2"
                                >
                                  <div>
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                                        <Calendar className="w-3 h-3" /> {pl.effective_date}
                                      </span>
                                      <span className="text-xs font-semibold text-emerald-700">
                                        {pl.item_count} items
                                      </span>
                                    </div>
                                    <div className="font-medium text-sm text-slate-900 mt-1.5">{pl.name}</div>
                                    {pl.notes && <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">{pl.notes}</div>}
                                  </div>
                                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                                    <span className="text-[11px] text-slate-500">Disc: {pl.default_discount_pct_snapshot}%</span>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        onClick={() => openItemsModal(pl)}
                                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-slate-300 hover:bg-slate-100 text-slate-700 cursor-pointer"
                                      >
                                        <Eye className="w-3 h-3" /> Rates
                                      </button>
                                      <button
                                        onClick={() => downloadWithAuth(`/api/pricelists/${pl.id}/download-excel`)}
                                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-blue-200 hover:bg-blue-50 text-blue-700 cursor-pointer"
                                        title="Download Excel"
                                      >
                                        <Download className="w-3 h-3" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-xs text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-lg px-3 py-2.5">
                              No dated price lists uploaded yet for {line.name}. Click &quot;Import Dated List&quot; to upload an Excel sheet.
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {unassignedLists.length > 0 && (
                      <div className="p-4">
                        <div className="text-xs font-semibold uppercase text-slate-500 mb-2">Other Price Lists</div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                          {unassignedLists.map((pl) => (
                            <div key={pl.id} className="border border-slate-200 rounded-lg p-3 bg-white flex items-center justify-between">
                              <div>
                                <div className="font-medium text-sm">{pl.name}</div>
                                <div className="text-xs text-slate-500">{pl.effective_date} • {pl.item_count} items</div>
                              </div>
                              <button onClick={() => openItemsModal(pl)} className="text-xs px-2 py-1 border rounded cursor-pointer">
                                View
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      ) : (
        /* Price Lists Table */
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-navy-900 text-white text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Brand</th>
                  <th className="px-4 py-3 text-left">Product Line</th>
                  <th className="px-4 py-3 text-left">Price List Version</th>
                  <th className="px-4 py-3 text-left">Effective Date</th>
                  <th className="px-4 py-3 text-left">Imported On</th>
                  <th className="px-4 py-3 text-right">Discount Snapshot</th>
                  <th className="px-4 py-3 text-right">Products</th>
                  <th className="px-4 py-3 text-left">Source Excel</th>
                  <th className="px-4 py-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {priceLists.map((pl) => (
                  <tr key={pl.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-navy-800">{pl.brand_name}</td>
                    <td className="px-4 py-3">
                      {pl.product_line_name ? (
                        <span className="inline-block px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-medium">
                          {pl.product_line_name}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{pl.name}</div>
                      {pl.notes && <div className="text-xs text-slate-400">{pl.notes}</div>}
                    </td>
                    <td className="px-4 py-3 text-slate-700 font-medium">{pl.effective_date}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{pl.import_date?.slice(0, 16)}</td>
                    <td className="px-4 py-3 text-right font-medium text-emerald-700">{pl.default_discount_pct_snapshot}%</td>
                    <td className="px-4 py-3 text-right font-semibold">{pl.item_count}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{pl.source_filename || '-'}</td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      <button
                        onClick={() => openItemsModal(pl)}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded border border-slate-300 hover:bg-slate-100 text-slate-700 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" /> View Rates
                      </button>
                      <button
                        onClick={() => downloadWithAuth(`/api/pricelists/${pl.id}/download-excel`)}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded border border-blue-200 hover:bg-blue-50 text-blue-700 ml-1.5 cursor-pointer"
                        title="Download Excel"
                      >
                        <Download className="w-3.5 h-3.5" /> Excel
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* View Items Modal */}
      {viewingPL && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-4xl w-full max-h-[85vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex justify-between items-center">
              <div>
                <h3 className="font-semibold">
                  {viewingPL.brand_name}
                  {viewingPL.product_line_name ? ` — ${viewingPL.product_line_name}` : ''} — {viewingPL.name}
                </h3>
                <p className="text-xs text-blue-200">
                  Effective: {viewingPL.effective_date} • Stored Discount Snapshot: {viewingPL.default_discount_pct_snapshot}%
                </p>
              </div>
              <button onClick={() => setViewingPL(null)} className="text-slate-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
            <div className="overflow-auto flex-1">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase sticky top-0 border-b">
                  <tr>
                    <th className="px-4 py-2.5 text-left">UPC</th>
                    <th className="px-4 py-2.5 text-left">SKU</th>
                    <th className="px-4 py-2.5 text-left">Product</th>
                    <th className="px-4 py-2.5 text-left">Spec</th>
                    <th className="px-4 py-2.5 text-right">List Price</th>
                    <th className="px-4 py-2.5 text-right">Net ({viewingPL.default_discount_pct_snapshot}%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {viewingItems.map((it) => {
                    const net = Math.round(it.list_price * (1 - viewingPL.default_discount_pct_snapshot / 100) * 100) / 100;
                    return (
                      <tr key={it.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-mono text-xs text-blue-800">{it.upc || '-'}</td>
                        <td className="px-4 py-2 font-mono text-xs">{it.brand_sku}</td>
                        <td className="px-4 py-2 font-medium">{it.brand_product_name}</td>
                        <td className="px-4 py-2 text-xs text-slate-500">
                          {[it.size, it.specification, it.unit].filter(Boolean).join(' • ')}
                        </td>
                        <td className="px-4 py-2 text-right">{formatCurrency(it.list_price, currencySymbol)}</td>
                        <td className="px-4 py-2 text-right font-semibold text-navy-900">{formatCurrency(net, currencySymbol)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Excel Import Wizard Modal */}
      {wizardOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-lg">Import Brand Price List from Excel</h3>
                <div className="flex items-center gap-2 text-xs text-blue-200 mt-1">
                  <span className={step === 1 ? 'text-white font-bold underline' : ''}>1. Upload File</span>
                  <span>→</span>
                  <span className={step === 2 ? 'text-white font-bold underline' : ''}>2. Map Columns</span>
                  <span>→</span>
                  <span className={step === 3 ? 'text-white font-bold underline' : ''}>3. Review &amp; Match UPCs</span>
                  <span>→</span>
                  <span className={step === 4 ? 'text-white font-bold underline' : ''}>4. Complete</span>
                </div>
              </div>
              <button onClick={() => setWizardOpen(false)} className="text-slate-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>

            <div className="p-6 overflow-auto flex-1 space-y-5">
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded-lg text-sm flex items-center gap-2">
                  <AlertCircle className="w-4 h-4" />
                  {error}
                </div>
              )}

              {step === 1 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Select Brand *</label>
                      <select
                        value={importBrandId}
                        onChange={(e) => {
                          const bId = e.target.value;
                          setImportBrandId(bId);
                          const b = brands.find((x) => String(x.id) === bId);
                          if (b) setDiscountSnapshot(String(b.default_discount_pct));
                          const linesForBrand = productLines.filter((l) => String(l.brand_id) === bId);
                          setImportProductLineId(linesForBrand[0] ? String(linesForBrand[0].id) : '');
                          setNewProductLineName('');
                        }}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                      >
                        {brands.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} (Default Disc: {b.default_discount_pct}%)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Product Line / Category *</label>
                      <select
                        value={importProductLineId}
                        onChange={(e) => setImportProductLineId(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                      >
                        <option value="">-- General / Unspecified --</option>
                        {productLines
                          .filter((l) => String(l.brand_id) === importBrandId)
                          .map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        <option value="__new__">+ Create New Product Line...</option>
                      </select>
                      {importProductLineId === '__new__' && (
                        <input
                          type="text"
                          value={newProductLineName}
                          onChange={(e) => setNewProductLineName(e.target.value)}
                          placeholder="e.g. Water Tanks, Flush Tanks, Manhole Covers"
                          className="w-full mt-2 px-3 py-2 border border-indigo-300 rounded-lg text-sm bg-indigo-50/40"
                        />
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Effective Date *</label>
                      <input
                        type="date"
                        value={effectiveDate}
                        onChange={(e) => setEffectiveDate(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Price List Version Name *</label>
                      <input
                        type="text"
                        value={priceListName}
                        onChange={(e) => setPriceListName(e.target.value)}
                        placeholder="e.g. October 2026 Price List"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Version Discount Snapshot (%)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={discountSnapshot}
                        onChange={(e) => setDiscountSnapshot(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    </div>
                  </div>

                  <div className="border-2 border-dashed border-slate-300 rounded-xl p-8 text-center bg-slate-50">
                    <Upload className="w-10 h-10 text-navy-800 mx-auto mb-2" />
                    <p className="text-sm font-medium text-slate-800">Upload Brand Price List (.xlsx or .xls)</p>
                    <p className="text-xs text-slate-500 mt-1 mb-4">
                      Creates a brand-new historical version without overwriting existing price lists.
                    </p>
                    <label className="inline-flex items-center gap-2 bg-navy-800 hover:bg-navy-900 text-white px-4 py-2 rounded-lg text-sm font-medium cursor-pointer">
                      <FileSpreadsheet className="w-4 h-4" />
                      {busy ? 'Reading Excel...' : 'Choose Excel File'}
                      <input type="file" accept=".xlsx,.xls" onChange={handleFileUpload} className="hidden" disabled={busy} />
                    </label>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Product Name Column *</label>
                      <select
                        value={mapping.productName}
                        onChange={(e) => setMapping({ ...mapping, productName: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm bg-white"
                      >
                        <option value="">-- Select --</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">List Price Column *</label>
                      <select
                        value={mapping.listPrice}
                        onChange={(e) => setMapping({ ...mapping, listPrice: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm bg-white"
                      >
                        <option value="">-- Select --</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Universal Code (UPC)</label>
                      <select
                        value={mapping.upc}
                        onChange={(e) => setMapping({ ...mapping, upc: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm bg-white"
                      >
                        <option value="">-- None --</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Brand SKU</label>
                      <select
                        value={mapping.sku}
                        onChange={(e) => setMapping({ ...mapping, sku: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm bg-white"
                      >
                        <option value="">-- Auto / None --</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Size / Dimension</label>
                      <select
                        value={mapping.size}
                        onChange={(e) => setMapping({ ...mapping, size: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm bg-white"
                      >
                        <option value="">-- None --</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Specification</label>
                      <select
                        value={mapping.specification}
                        onChange={(e) => setMapping({ ...mapping, specification: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm bg-white"
                      >
                        <option value="">-- None --</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Unit</label>
                      <select
                        value={mapping.unit}
                        onChange={(e) => setMapping({ ...mapping, unit: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm bg-white"
                      >
                        <option value="">-- Default Pcs --</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                      <select
                        value={mapping.category}
                        onChange={(e) => setMapping({ ...mapping, category: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm bg-white"
                      >
                        <option value="">-- None --</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold uppercase text-slate-500 mb-2">
                      Sample Excel Data ({originalFilename} — Sheet: {activeSheet})
                    </h4>
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 border-b">
                          <tr>
                            {headers.map((h) => (
                              <th key={h} className="px-3 py-2 text-left font-medium text-slate-700">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sampleRows.map((r, i) => (
                            <tr key={i}>
                              {headers.map((h) => (
                                <td key={h} className="px-3 py-1.5 text-slate-600">
                                  {String(r[h] ?? '')}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="flex justify-between pt-2">
                    <button onClick={() => setStep(1)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer">
                      Back
                    </button>
                    <button
                      onClick={runPreviewMatch}
                      disabled={busy}
                      className="inline-flex items-center gap-2 bg-navy-800 hover:bg-navy-900 text-white px-5 py-2 rounded-lg text-sm font-medium cursor-pointer"
                    >
                      {busy ? 'Matching...' : 'Match & Review Products'}
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  {/* Summary Pills */}
                  {previewSummary && (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-xs text-slate-500">Total Rows</div>
                        <div className="text-lg font-bold">{previewSummary.total}</div>
                      </div>
                      <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                        <div className="text-xs text-emerald-700">Matched Existing</div>
                        <div className="text-lg font-bold text-emerald-800">{previewSummary.matched_existing}</div>
                      </div>
                      <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
                        <div className="text-xs text-blue-700">Matched UPC (New SKU)</div>
                        <div className="text-lg font-bold text-blue-800">{previewSummary.matched_upc_new_brand}</div>
                      </div>
                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                        <div className="text-xs text-amber-700">Unmatched / New</div>
                        <div className="text-lg font-bold text-amber-800">{previewSummary.unmatched_new}</div>
                      </div>
                      <div className="p-3 rounded-lg bg-red-50 border border-red-200">
                        <div className="text-xs text-red-700">Errors</div>
                        <div className="text-lg font-bold text-red-800">{previewSummary.errors}</div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Confirm Version Name *</label>
                      <input
                        type="text"
                        value={priceListName}
                        onChange={(e) => setPriceListName(e.target.value)}
                        className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Effective Date *</label>
                      <input
                        type="date"
                        value={effectiveDate}
                        onChange={(e) => setEffectiveDate(e.target.value)}
                        className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
                      />
                    </div>
                  </div>

                  {/* Review Table */}
                  <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-96">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-100 text-slate-700 uppercase sticky top-0 border-b">
                        <tr>
                          <th className="px-3 py-2 text-left">Row</th>
                          <th className="px-3 py-2 text-left">Status</th>
                          <th className="px-3 py-2 text-left">Product &amp; Specs</th>
                          <th className="px-3 py-2 text-left">Universal Code Assignment</th>
                          <th className="px-3 py-2 text-right">Prev Rate</th>
                          <th className="px-3 py-2 text-right">New Rate</th>
                          <th className="px-3 py-2 text-center">Import</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {previewRows.map((r, idx) => (
                          <tr key={idx} className={r.status === 'error' ? 'bg-red-50/60' : ''}>
                            <td className="px-3 py-2 text-slate-500">{r.rowIndex}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {r.status === 'matched_existing' && (
                                <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  Matched Existing
                                </span>
                              )}
                              {r.status === 'matched_upc_new_brand' && (
                                <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                  UPC Match (New)
                                </span>
                              )}
                              {r.status === 'unmatched_new' && (
                                <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                  Unmatched
                                </span>
                              )}
                              {r.status === 'error' && (
                                <span className="px-2 py-0.5 rounded bg-red-100 text-red-700">
                                  Error: {r.errors.join(', ')}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-medium text-slate-900">{r.productName || '-'}</div>
                              <div className="text-[11px] text-slate-500">
                                SKU: {r.sku} {r.size ? `• ${r.size}` : ''} {r.specification ? `• ${r.specification}` : ''}
                              </div>
                              {r.specMismatchWarning && (
                                <div className="text-[11px] text-amber-700 flex items-center gap-1 mt-0.5">
                                  <AlertTriangle className="w-3 h-3" /> {r.specMismatchWarning}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 min-w-[230px]">
                              {r.status !== 'error' && (
                                <div className="space-y-1">
                                  <SearchableSelect
                                    value={r.createNewUpc ? '__CREATE__' : String(r.universal_product_id || '')}
                                    onChange={(val) => {
                                      if (val === '__CREATE__') {
                                        updatePreviewRow(idx, {
                                          createNewUpc: true,
                                          universal_product_id: null,
                                          newUpcCode: r.newUpcCode || `NEW-${r.sku}`,
                                        });
                                      } else {
                                        updatePreviewRow(idx, {
                                          createNewUpc: false,
                                          universal_product_id: val ? Number(val) : null,
                                        });
                                      }
                                    }}
                                    options={upcs.map((u) => ({
                                      value: String(u.id),
                                      label: `${u.upc} — ${u.name}`,
                                      sublabel: `${u.size || '-'}${u.angle_or_spec ? ` • ${u.angle_or_spec}` : ''}`,
                                      searchText: `${u.upc} ${u.name} ${u.size || ''} ${u.angle_or_spec || ''}`,
                                    }))}
                                    emptyOptionLabel="-- Unlinked --"
                                    specialOptions={[{ value: '__CREATE__', label: '+ Create New UPC...', sublabel: 'Assign a new universal product code' }]}
                                    placeholder="Search UPC to link..."
                                    searchPlaceholder="Search by product name, UPC, or size..."
                                    buttonClassName="px-2 py-1 text-xs"
                                  />
                                  {r.createNewUpc && (
                                    <input
                                      type="text"
                                      value={r.newUpcCode}
                                      onChange={(e) => updatePreviewRow(idx, { newUpcCode: e.target.value.toUpperCase() })}
                                      placeholder="Enter new UPC code"
                                      className="w-full px-2 py-1 border border-blue-300 rounded text-xs font-mono"
                                    />
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right text-slate-400">
                              {r.previousPrice !== null && r.previousPrice !== undefined ? formatCurrency(r.previousPrice, currencySymbol) : '-'}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold text-navy-900">
                              {r.status !== 'error' ? formatCurrency(r.listPrice, currencySymbol) : '-'}
                            </td>
                            <td className="px-3 py-2 text-center">
                              {r.status !== 'error' && (
                                <input
                                  type="checkbox"
                                  checked={r.action !== 'skip'}
                                  onChange={(e) => updatePreviewRow(idx, { action: e.target.checked ? 'import' : 'skip' })}
                                />
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex justify-between pt-2">
                    <button onClick={() => setStep(2)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer">
                      Back to Mapping
                    </button>
                    <button
                      onClick={confirmImport}
                      disabled={busy}
                      className="inline-flex items-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white px-5 py-2 rounded-lg text-sm font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {busy ? 'Saving Price List...' : 'Confirm & Save New Price List Version'}
                    </button>
                  </div>
                </div>
              )}

              {step === 4 && importResult && (
                <div className="text-center py-6 space-y-4">
                  <CheckCircle2 className="w-14 h-14 text-emerald-600 mx-auto" />
                  <h4 className="text-xl font-bold text-slate-900">Price List Imported Successfully!</h4>
                  <p className="text-sm text-slate-600">
                    Saved <strong>{priceListName}</strong> as a new historical version without modifying previous lists.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-2xl mx-auto text-left pt-2">
                    <div className="p-3 bg-slate-50 rounded-lg border">
                      <div className="text-xs text-slate-500">Total Imported</div>
                      <div className="text-lg font-bold">{importResult.importedCount}</div>
                    </div>
                    <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200">
                      <div className="text-xs text-emerald-700">Updated Rates</div>
                      <div className="text-lg font-bold text-emerald-800">{importResult.updatedExistingCount}</div>
                    </div>
                    <div className="p-3 bg-blue-50 rounded-lg border border-blue-200">
                      <div className="text-xs text-blue-700">New Brand Products</div>
                      <div className="text-lg font-bold text-blue-800">{importResult.newProductsCreated}</div>
                    </div>
                    <div className="p-3 bg-indigo-50 rounded-lg border border-indigo-200">
                      <div className="text-xs text-indigo-700">New UPCs Created</div>
                      <div className="text-lg font-bold text-indigo-800">{importResult.newUpcsCreated}</div>
                    </div>
                  </div>
                  <button
                    onClick={() => setWizardOpen(false)}
                    className="mt-4 bg-navy-800 text-white px-6 py-2.5 rounded-lg text-sm font-medium cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
