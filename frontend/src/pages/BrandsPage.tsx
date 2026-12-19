import React, { useCallback, useEffect, useState } from 'react';
import { Building, Plus, Edit2, Trash2, Package, Search, Link2, Check, Layers } from 'lucide-react';
import { apiFetch, formatCurrency } from '../api';
import SearchableSelect from '../components/SearchableSelect';
import { hasPermission } from '../permissions';
import { Brand, BrandProduct, BrandProductLine, Category, UniversalProduct, User } from '../types';

interface Props {
  user: User;
  currencySymbol: string;
}

export default function BrandsPage({ user, currencySymbol }: Props) {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [selectedBrand, setSelectedBrand] = useState<Brand | null>(null);
  const [productLines, setProductLines] = useState<BrandProductLine[]>([]);
  const [selectedLineId, setSelectedLineId] = useState<string>('');
  const [products, setProducts] = useState<BrandProduct[]>([]);
  const [upcs, setUpcs] = useState<UniversalProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [prodSearch, setProdSearch] = useState('');
  const [error, setError] = useState('');

  // Brand Modal
  const [showBrandModal, setShowBrandModal] = useState(false);
  const [editingBrand, setEditingBrand] = useState<Brand | null>(null);
  const [brandForm, setBrandForm] = useState({ name: '', code: '', description: '', contact_info: '', default_discount_pct: '0', product_lines: '' });

  // Product Line Modal
  const [showLineModal, setShowLineModal] = useState(false);
  const [editingLine, setEditingLine] = useState<BrandProductLine | null>(null);
  const [lineForm, setLineForm] = useState({ name: '', description: '' });

  // Product Modal
  const [showProdModal, setShowProdModal] = useState(false);
  const [editingProd, setEditingProd] = useState<BrandProduct | null>(null);
  const [prodForm, setProdForm] = useState({
    brand_id: '',
    product_line_id: '',
    universal_product_id: '',
    brand_product_name: '',
    brand_sku: '',
    category_id: '',
    size: '',
    specification: '',
    unit: 'Pcs',
    initial_price: '',
  });

  const canAdd = hasPermission(user, 'add_items');
  const canEdit = hasPermission(user, 'edit_items');
  const canDelete = hasPermission(user, 'delete_items');

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    try {
      const [bRes, uRes, cRes] = await Promise.all([
        apiFetch<{ brands: Brand[] }>('/api/catalog/brands', { signal }),
        apiFetch<{ universal_products: UniversalProduct[] }>('/api/catalog/universal-products', { signal }),
        apiFetch<{ categories: Category[] }>('/api/catalog/categories', { signal }),
      ]);
      if (signal?.aborted) return;
      setBrands(bRes.brands);
      setUpcs(uRes.universal_products);
      setCategories(cRes.categories);
      setSelectedBrand((prev) => {
        if (!prev) return bRes.brands[0] || null;
        return bRes.brands.find((b) => b.id === prev.id) || bRes.brands[0] || null;
      });
    } catch (err: any) {
      if (err?.name !== 'AbortError') setError(err.message);
    }
  }, []);

  const loadBrandDetails = useCallback(
    async (brandId: number, q = prodSearch, lineId = selectedLineId, signal?: AbortSignal) => {
      try {
        const [lineRes, prodRes] = await Promise.all([
          apiFetch<{ product_lines: BrandProductLine[] }>(`/api/catalog/product-lines?brand_id=${brandId}`, { signal }),
          apiFetch<{ products: BrandProduct[] }>(
            `/api/catalog/products?brand_id=${brandId}${lineId ? `&product_line_id=${lineId}` : ''}&q=${encodeURIComponent(q)}`,
            { signal }
          ),
        ]);
        if (signal?.aborted) return;
        setProductLines(lineRes.product_lines);
        setProducts(prodRes.products);
      } catch (err: any) {
        if (err?.name !== 'AbortError') setError(err.message);
      }
    },
    [prodSearch, selectedLineId]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  useEffect(() => {
    setSelectedLineId('');
  }, [selectedBrand?.id]);

  useEffect(() => {
    if (!selectedBrand?.id) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      loadBrandDetails(selectedBrand.id, prodSearch, selectedLineId, controller.signal);
    }, prodSearch.trim() ? 220 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [selectedBrand?.id, selectedLineId, prodSearch, loadBrandDetails]);

  function openNewBrand() {
    setEditingBrand(null);
    setBrandForm({ name: '', code: '', description: '', contact_info: '', default_discount_pct: '0', product_lines: '' });
    setShowBrandModal(true);
  }

  function openEditBrand(b: Brand) {
    setEditingBrand(b);
    setBrandForm({
      name: b.name,
      code: b.code,
      description: b.description || '',
      contact_info: b.contact_info || '',
      default_discount_pct: String(b.default_discount_pct),
      product_lines: '',
    });
    setShowBrandModal(true);
  }

  async function saveBrand(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const payload = { ...brandForm, default_discount_pct: Number(brandForm.default_discount_pct) };
      if (editingBrand) {
        await apiFetch(`/api/catalog/brands/${editingBrand.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/catalog/brands', { method: 'POST', body: JSON.stringify(payload) });
      }
      setShowBrandModal(false);
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  function openNewLine() {
    if (!selectedBrand) return;
    setEditingLine(null);
    setLineForm({ name: '', description: '' });
    setShowLineModal(true);
  }

  function openEditLine(line: BrandProductLine) {
    setEditingLine(line);
    setLineForm({ name: line.name, description: line.description || '' });
    setShowLineModal(true);
  }

  async function saveProductLine(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBrand) return;
    setError('');
    try {
      if (editingLine) {
        await apiFetch(`/api/catalog/product-lines/${editingLine.id}`, {
          method: 'PUT',
          body: JSON.stringify(lineForm),
        });
      } else {
        await apiFetch('/api/catalog/product-lines', {
          method: 'POST',
          body: JSON.stringify({ brand_id: selectedBrand.id, ...lineForm }),
        });
      }
      setShowLineModal(false);
      await loadBrandDetails(selectedBrand.id, prodSearch, selectedLineId);
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function removeProductLine(line: BrandProductLine) {
    if (!confirm(`Deactivate product line "${line.name}" under ${selectedBrand?.name}?`)) return;
    await apiFetch(`/api/catalog/product-lines/${line.id}`, { method: 'DELETE' });
    if (selectedLineId === String(line.id)) setSelectedLineId('');
    if (selectedBrand) await loadBrandDetails(selectedBrand.id, prodSearch, '');
    await loadAll();
  }

  async function deactivateBrand(b: Brand) {
    if (!confirm(`Deactivate brand "${b.name}"? Existing invoices and historical price lists will remain preserved.`)) return;
    await apiFetch(`/api/catalog/brands/${b.id}`, { method: 'DELETE' });
    setSelectedBrand(null);
    loadAll();
  }

  function openNewProduct() {
    if (!selectedBrand) return;
    setEditingProd(null);
    setProdForm({
      brand_id: String(selectedBrand.id),
      product_line_id: selectedLineId || (productLines[0]?.id ? String(productLines[0].id) : ''),
      universal_product_id: '',
      brand_product_name: '',
      brand_sku: '',
      category_id: categories[0]?.id ? String(categories[0].id) : '',
      size: '',
      specification: '',
      unit: 'Pcs',
      initial_price: '',
    });
    setShowProdModal(true);
  }

  function openEditProduct(p: BrandProduct) {
    setEditingProd(p);
    setProdForm({
      brand_id: String(p.brand_id),
      product_line_id: p.product_line_id ? String(p.product_line_id) : '',
      universal_product_id: p.universal_product_id ? String(p.universal_product_id) : '',
      brand_product_name: p.brand_product_name,
      brand_sku: p.brand_sku,
      category_id: p.category_id ? String(p.category_id) : '',
      size: p.size || '',
      specification: p.specification || '',
      unit: p.unit || 'Pcs',
      initial_price: '',
    });
    setShowProdModal(true);
  }

  async function saveProduct(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        ...prodForm,
        brand_id: Number(prodForm.brand_id),
        product_line_id: prodForm.product_line_id ? Number(prodForm.product_line_id) : null,
        universal_product_id: prodForm.universal_product_id ? Number(prodForm.universal_product_id) : null,
        category_id: prodForm.category_id ? Number(prodForm.category_id) : null,
        initial_price: prodForm.initial_price !== '' ? Number(prodForm.initial_price) : undefined,
      };
      if (editingProd) {
        await apiFetch(`/api/catalog/products/${editingProd.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/catalog/products', { method: 'POST', body: JSON.stringify(payload) });
      }
      setShowProdModal(false);
      if (selectedBrand) loadBrandDetails(selectedBrand.id, prodSearch, selectedLineId);
      loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function deactivateProduct(p: BrandProduct) {
    if (!confirm(`Deactivate "${p.brand_product_name}"?`)) return;
    await apiFetch(`/api/catalog/products/${p.id}`, { method: 'DELETE' });
    if (selectedBrand) loadBrandDetails(selectedBrand.id, prodSearch, selectedLineId);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Building className="w-6 h-6 text-navy-800" />
            Brands &amp; Product Catalog
          </h1>
          <p className="text-sm text-slate-500">
            Configure each brand&apos;s independent default discount, SKU catalog, and Universal Product Code links.
          </p>
        </div>
        {canAdd && (
          <button
            onClick={openNewBrand}
            className="inline-flex items-center gap-2 bg-navy-800 hover:bg-navy-900 text-white px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Brand
          </button>
        )}
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Brands Sidebar List */}
        <div className="lg:col-span-4 space-y-2.5">
          {brands.map((b) => {
            const active = selectedBrand?.id === b.id;
            return (
              <div
                key={b.id}
                onClick={() => setSelectedBrand(b)}
                className={`p-4 rounded-xl border transition cursor-pointer ${
                  active ? 'bg-navy-900 text-white border-navy-900 shadow-sm' : 'bg-white border-slate-200 hover:border-blue-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{b.name}</span>
                      <span
                        className={`text-[11px] px-1.5 py-0.5 rounded font-mono ${
                          active ? 'bg-blue-500/30 text-blue-100' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {b.code}
                      </span>
                    </div>
                    <div className={`text-xs mt-1 ${active ? 'text-blue-200' : 'text-slate-500'}`}>
                      {b.product_line_count ?? 0} product lines • {b.product_count ?? 0} items • {b.price_list_count ?? 0} lists
                    </div>
                  </div>
                  <div className="text-right">
                    <div className={`text-sm font-bold ${active ? 'text-emerald-300' : 'text-emerald-700'}`}>
                      {b.default_discount_pct}% Disc
                    </div>
                    {(canEdit || canDelete) && (
                      <div className="flex items-center justify-end gap-1 mt-1" onClick={(e) => e.stopPropagation()}>
                        {canEdit && (
                          <button
                            onClick={() => openEditBrand(b)}
                            className={`p-1 rounded cursor-pointer ${active ? 'hover:bg-white/10 text-blue-100' : 'hover:bg-slate-100 text-slate-500'}`}
                            title="Edit Brand"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            onClick={() => deactivateBrand(b)}
                            className={`p-1 rounded cursor-pointer ${active ? 'hover:bg-white/10 text-red-300' : 'hover:bg-red-50 text-red-500'}`}
                            title="Deactivate Brand"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                {b.latest_price_list_name && (
                  <div className={`text-[11px] mt-2 pt-2 border-t ${active ? 'border-white/15 text-blue-100' : 'border-slate-100 text-slate-400'}`}>
                    Latest List: {b.latest_price_list_name}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Selected Brand Products */}
        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          {selectedBrand ? (
            <>
              <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <Package className="w-5 h-5 text-blue-700" />
                    {selectedBrand.name} Products
                  </h2>
                  <p className="text-xs text-slate-500">
                    Default Customer Discount: <strong>{selectedBrand.default_discount_pct}%</strong> • Active List:{' '}
                    <strong>{selectedBrand.latest_price_list_name || 'None'}</strong>
                  </p>
                </div>
                {canAdd && (
                  <button
                    onClick={openNewProduct}
                    className="inline-flex items-center gap-1.5 bg-navy-800 hover:bg-navy-900 text-white px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add Product to {selectedBrand.name}
                  </button>
                )}
              </div>

              <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-600 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-navy-700" />
                    Product Lines under {selectedBrand.name}
                  </span>
                  {canAdd && (
                    <button
                      type="button"
                      onClick={openNewLine}
                      className="text-xs font-medium text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
                    >
                      + Add Product Line
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedLineId('')}
                    className={`px-3 py-1 rounded-full text-xs font-medium border cursor-pointer transition ${
                      selectedLineId === ''
                        ? 'bg-navy-800 text-white border-navy-800'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    All Lines ({selectedBrand.product_count ?? products.length})
                  </button>
                  {productLines.map((line) => {
                    const isSelected = selectedLineId === String(line.id);
                    return (
                      <div
                        key={line.id}
                        className={`inline-flex items-center rounded-full border text-xs transition ${
                          isSelected
                            ? 'bg-navy-800 text-white border-navy-800'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedLineId(String(line.id))}
                          className="px-3 py-1 font-medium cursor-pointer"
                        >
                          {line.name}{' '}
                          <span className={`ml-0.5 text-[11px] ${isSelected ? 'text-blue-200' : 'text-slate-400'}`}>
                            ({line.product_count ?? 0} • {line.price_list_count ?? 0} {line.price_list_count === 1 ? 'list' : 'lists'})
                          </span>
                        </button>
                        {(canEdit || canDelete) && isSelected && (
                          <span className="flex items-center pr-2 gap-1 border-l border-white/20 pl-1.5">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openEditLine(line)}
                                className="text-blue-200 hover:text-white cursor-pointer"
                                title="Edit Product Line"
                              >
                                <Edit2 className="w-3 h-3" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => removeProductLine(line)}
                                className="text-red-300 hover:text-white cursor-pointer"
                                title="Deactivate Product Line"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 border-b border-slate-100 bg-slate-50 flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={prodSearch}
                    onChange={(e) => {
                      setProdSearch(e.target.value);
                      loadBrandDetails(selectedBrand.id, e.target.value, selectedLineId);
                    }}
                    placeholder="Filter brand products by name, SKU, size, or UPC..."
                    className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5 text-left">SKU</th>
                      <th className="px-4 py-2.5 text-left">Brand Product Name</th>
                      <th className="px-4 py-2.5 text-left">Universal Code (UPC)</th>
                      <th className="px-4 py-2.5 text-right">List Price</th>
                      <th className="px-4 py-2.5 text-right">Net ({selectedBrand.default_discount_pct}%)</th>
                      {(canEdit || canDelete) && <th className="px-4 py-2.5 text-center">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {products.map((p) => {
                      const net =
                        p.list_price !== null && p.list_price !== undefined
                          ? Math.round(p.list_price * (1 - selectedBrand.default_discount_pct / 100) * 100) / 100
                          : null;
                      return (
                        <tr key={p.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-mono text-xs text-slate-700">{p.brand_sku}</td>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-slate-900">{p.brand_product_name}</div>
                            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5">
                              {p.product_line_name && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-medium text-[11px]">
                                  {p.product_line_name}
                                </span>
                              )}
                              <span>{[p.size, p.specification, p.unit].filter(Boolean).join(' • ')}</span>
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            {p.upc ? (
                              <span className="inline-flex items-center gap-1 text-xs font-mono px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                                <Link2 className="w-3 h-3" />
                                {p.upc}
                              </span>
                            ) : (
                              <span className="text-xs text-amber-600">Unlinked</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right text-slate-600">
                            {p.list_price !== null && p.list_price !== undefined ? formatCurrency(p.list_price, currencySymbol) : '-'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold text-navy-900">
                            {net !== null ? formatCurrency(net, currencySymbol) : '-'}
                          </td>
                          {(canEdit || canDelete) && (
                            <td className="px-4 py-2.5 text-center whitespace-nowrap">
                              {canEdit && (
                                <button
                                  onClick={() => openEditProduct(p)}
                                  className="p-1 text-slate-500 hover:text-navy-800 cursor-pointer"
                                  title="Edit Product"
                                >
                                  <Edit2 className="w-4 h-4" />
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  onClick={() => deactivateProduct(p)}
                                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer ml-1"
                                  title="Deactivate"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    {products.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                          No products found for {selectedBrand.name}.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="p-10 text-center text-slate-400">Select a brand to view its products.</div>
          )}
        </div>
      </div>

      {/* Brand Modal */}
      {showBrandModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full shadow-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex justify-between items-center">
              <h3 className="font-semibold">{editingBrand ? 'Edit Brand' : 'Add New Brand'}</h3>
              <button onClick={() => setShowBrandModal(false)} className="text-slate-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
            <form onSubmit={saveBrand} className="p-6 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Brand Name *</label>
                  <input
                    type="text"
                    required
                    value={brandForm.name}
                    onChange={(e) => setBrandForm({ ...brandForm, name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Code *</label>
                  <input
                    type="text"
                    required
                    value={brandForm.code}
                    onChange={(e) => setBrandForm({ ...brandForm, code: e.target.value.toUpperCase() })}
                    placeholder="DF"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Default Customer Discount (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  required
                  value={brandForm.default_discount_pct}
                  onChange={(e) => setBrandForm({ ...brandForm, default_discount_pct: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Contact Info</label>
                <input
                  type="text"
                  value={brandForm.contact_info}
                  onChange={(e) => setBrandForm({ ...brandForm, contact_info: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              {!editingBrand && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Product Lines (comma-separated, optional)
                  </label>
                  <input
                    type="text"
                    value={brandForm.product_lines}
                    onChange={(e) => setBrandForm({ ...brandForm, product_lines: e.target.value })}
                    placeholder="e.g. PPRC Pipes & Fittings, uPVC Pipes & Fittings, Water Tanks"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={brandForm.description}
                  onChange={(e) => setBrandForm({ ...brandForm, description: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowBrandModal(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-navy-800 text-white rounded-lg hover:bg-navy-900 cursor-pointer flex items-center gap-1">
                  <Check className="w-4 h-4" /> Save Brand
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Modal */}
      {showProdModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full shadow-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex justify-between items-center">
              <h3 className="font-semibold">{editingProd ? 'Edit Brand Product' : `Add Product to ${selectedBrand?.name}`}</h3>
              <button onClick={() => setShowProdModal(false)} className="text-slate-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
            <form onSubmit={saveProduct} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Brand SKU *</label>
                  <input
                    type="text"
                    required
                    value={prodForm.brand_sku}
                    onChange={(e) => setProdForm({ ...prodForm, brand_sku: e.target.value.toUpperCase() })}
                    placeholder="DF-ELB90-4"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Product Line</label>
                  <select
                    value={prodForm.product_line_id}
                    onChange={(e) => setProdForm({ ...prodForm, product_line_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="">-- Select Product Line --</option>
                    {productLines.map((line) => (
                      <option key={line.id} value={line.id}>
                        {line.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={prodForm.category_id}
                  onChange={(e) => setProdForm({ ...prodForm, category_id: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="">Select Category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Brand Product Name *</label>
                <input
                  type="text"
                  required
                  value={prodForm.brand_product_name}
                  onChange={(e) => setProdForm({ ...prodForm, brand_product_name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Link to Universal Product Code (UPC)</label>
                <SearchableSelect
                  value={prodForm.universal_product_id}
                  onChange={(val) => setProdForm({ ...prodForm, universal_product_id: val })}
                  options={upcs.map((u) => ({
                    value: String(u.id),
                    label: `${u.upc} — ${u.name}`,
                    sublabel: `${u.size || '-'}${u.angle_or_spec ? ` • ${u.angle_or_spec}` : ''}`,
                    searchText: `${u.upc} ${u.name} ${u.size || ''} ${u.angle_or_spec || ''}`,
                  }))}
                  emptyOptionLabel="-- Not Linked --"
                  placeholder="Search & link Universal Product Code..."
                  searchPlaceholder="Search by product name, UPC, or size..."
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Size</label>
                  <input
                    type="text"
                    value={prodForm.size}
                    onChange={(e) => setProdForm({ ...prodForm, size: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Specification</label>
                  <input
                    type="text"
                    value={prodForm.specification}
                    onChange={(e) => setProdForm({ ...prodForm, specification: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
                  <input
                    type="text"
                    value={prodForm.unit}
                    onChange={(e) => setProdForm({ ...prodForm, unit: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              {!editingProd && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Initial List Price (optional — adds to latest price list)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={prodForm.initial_price}
                    onChange={(e) => setProdForm({ ...prodForm, initial_price: e.target.value })}
                    placeholder="e.g. 1000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowProdModal(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-navy-800 text-white rounded-lg hover:bg-navy-900 cursor-pointer">
                  Save Product
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Line Modal */}
      {showLineModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full shadow-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex justify-between items-center">
              <h3 className="font-semibold">
                {editingLine ? 'Edit Product Line' : `Add Product Line to ${selectedBrand?.name}`}
              </h3>
              <button onClick={() => setShowLineModal(false)} className="text-slate-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
            <form onSubmit={saveProductLine} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Product Line Name *</label>
                <input
                  type="text"
                  required
                  value={lineForm.name}
                  onChange={(e) => setLineForm({ ...lineForm, name: e.target.value })}
                  placeholder="e.g. Water Tanks, Flush Tanks, Manhole Covers"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description (optional)</label>
                <textarea
                  rows={2}
                  value={lineForm.description}
                  onChange={(e) => setLineForm({ ...lineForm, description: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowLineModal(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-navy-800 text-white rounded-lg hover:bg-navy-900 cursor-pointer">
                  Save Product Line
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
