import React, { useCallback, useEffect, useState } from 'react';
import { Search, Plus, Edit2, AlertTriangle, CheckCircle2, Layers } from 'lucide-react';
import { apiFetch, formatCurrency } from '../api';
import { hasPermission } from '../permissions';
import { Brand, Category, UniversalProduct, User } from '../types';

interface Props {
  user: User;
  currencySymbol: string;
}

export default function UniversalCatalogPage({ user, currencySymbol }: Props) {
  const [products, setProducts] = useState<UniversalProduct[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<UniversalProduct | null>(null);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    upc: '',
    name: '',
    category_id: '',
    size: '',
    angle_or_spec: '',
    material: '',
    unit: 'Pcs',
    description: '',
  });

  const canAdd = hasPermission(user, 'add_items');
  const canEdit = hasPermission(user, 'edit_items');

  const loadCategories = useCallback(async (signal?: AbortSignal) => {
    try {
      const catRes = await apiFetch<{ categories: Category[] }>('/api/catalog/categories', { signal });
      if (!signal?.aborted) setCategories(catRes.categories || []);
    } catch (err: any) {
      if (err?.name !== 'AbortError') setError(err.message);
    }
  }, []);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const upcRes = await apiFetch<{ universal_products: UniversalProduct[]; brands: Brand[] }>(
          `/api/catalog/universal-products?matrix=1&q=${encodeURIComponent(search)}&category_id=${categoryFilter}`,
          { signal }
        );
        if (signal?.aborted) return;
        setProducts(upcRes.universal_products);
        setBrands(upcRes.brands || []);
      } catch (err: any) {
        if (err?.name !== 'AbortError') setError(err.message);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [search, categoryFilter]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadCategories(controller.signal);
    return () => controller.abort();
  }, [loadCategories]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      loadData(controller.signal);
    }, search.trim() ? 220 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadData, search]);

  function openNew() {
    setEditing(null);
    setForm({
      upc: '',
      name: '',
      category_id: categories[0]?.id ? String(categories[0].id) : '',
      size: '',
      angle_or_spec: '',
      material: '',
      unit: 'Pcs',
      description: '',
    });
    setShowModal(true);
  }

  function openEdit(up: UniversalProduct) {
    setEditing(up);
    setForm({
      upc: up.upc,
      name: up.name,
      category_id: up.category_id ? String(up.category_id) : '',
      size: up.size || '',
      angle_or_spec: up.angle_or_spec || '',
      material: up.material || '',
      unit: up.unit || 'Pcs',
      description: up.description || '',
    });
    setShowModal(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const payload = { ...form, category_id: form.category_id ? Number(form.category_id) : null };
      if (editing) {
        await apiFetch(`/api/catalog/universal-products/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/catalog/universal-products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowModal(false);
      loadData();
    } catch (err: any) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Layers className="w-6 h-6 text-navy-800" />
            Universal Product Catalog (UPC) &amp; Cross-Brand Matrix
          </h1>
          <p className="text-sm text-slate-500">
            One Universal Product Code links equivalent Sanitary &amp; Electrical products across all brands by exact specifications.
          </p>
        </div>
        {canAdd && (
          <button
            onClick={openNew}
            className="inline-flex items-center gap-2 bg-navy-800 hover:bg-navy-900 text-white px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Universal Product
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadData()}
            placeholder="Search by Universal Code (e.g. SAN-ELB-090-004), product name, size, or spec..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button
          onClick={() => loadData()}
          className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-sm font-medium cursor-pointer"
        >
          Search
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>
      )}

      {/* Cross-Brand Matrix Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-navy-900 text-white text-xs uppercase">
              <tr>
                <th className="px-4 py-3 text-left">Universal Code</th>
                <th className="px-4 py-3 text-left">Specification &amp; Product</th>
                <th className="px-4 py-3 text-left">Category</th>
                {brands.map((b) => (
                  <th key={b.id} className="px-4 py-3 text-right">
                    <div>{b.name}</div>
                    <div className="text-[10px] font-normal text-blue-200">Net ({b.default_discount_pct}% disc)</div>
                  </th>
                ))}
                {canEdit && <th className="px-4 py-3 text-center">Edit</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={4 + brands.length} className="px-4 py-8 text-center text-slate-400">
                    Loading universal catalog matrix...
                  </td>
                </tr>
              ) : (
                products.map((up) => {
                  // Find lowest net price across brands for highlight
                  const validPrices = brands
                    .map((b) => up.brands?.[b.id]?.net_price)
                    .filter((v): v is number => typeof v === 'number');
                  const minPrice = validPrices.length > 0 ? Math.min(...validPrices) : null;

                  return (
                    <tr key={up.id} className="hover:bg-slate-50 align-top">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-navy-800 whitespace-nowrap">{up.upc}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{up.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {[up.size, up.angle_or_spec, up.material, up.unit].filter(Boolean).join(' • ')}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{up.category_name || '-'}</td>
                      {brands.map((b) => {
                        const cell = up.brands?.[b.id];
                        if (!cell || !cell.available) {
                          return (
                            <td key={b.id} className="px-4 py-3 text-right">
                              <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                <AlertTriangle className="w-3 h-3" />
                                Unavailable
                              </span>
                            </td>
                          );
                        }
                        const isLowest = minPrice !== null && cell.net_price === minPrice && validPrices.length > 1;
                        return (
                          <td key={b.id} className="px-4 py-3 text-right">
                            <div
                              className={`font-semibold ${isLowest ? 'text-emerald-700' : 'text-slate-900'}`}
                              title={`${cell.brand_product_name} (${cell.brand_sku})`}
                            >
                              {cell.net_price !== null ? formatCurrency(cell.net_price, currencySymbol) : 'No Rate'}
                              {isLowest && <CheckCircle2 className="w-3.5 h-3.5 inline ml-1 text-emerald-600" />}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              List: {cell.list_price !== null ? formatCurrency(cell.list_price, currencySymbol) : '-'}
                            </div>
                          </td>
                        );
                      })}
                      {canEdit && (
                        <td className="px-4 py-3 text-center">
                          <button
                            onClick={() => openEdit(up)}
                            className="p-1.5 text-slate-500 hover:text-navy-800 hover:bg-slate-100 rounded cursor-pointer"
                            title="Edit Universal Product"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
              {!loading && products.length === 0 && (
                <tr>
                  <td colSpan={4 + brands.length} className="px-4 py-8 text-center text-slate-400">
                    No universal products match your search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit UPC Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full shadow-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between">
              <h3 className="font-semibold">{editing ? 'Edit Universal Product' : 'Add Universal Product Code'}</h3>
              <button onClick={() => setShowModal(false)} className="text-slate-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Universal Code (UPC) *</label>
                  <input
                    type="text"
                    required
                    value={form.upc}
                    onChange={(e) => setForm({ ...form, upc: e.target.value.toUpperCase() })}
                    placeholder="SAN-ELB-090-004"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={form.category_id}
                    onChange={(e) => setForm({ ...form, category_id: e.target.value })}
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
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Standard Product Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Elbow 90° 4 Inch"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Size / Dimension</label>
                  <input
                    type="text"
                    value={form.size}
                    onChange={(e) => setForm({ ...form, size: e.target.value })}
                    placeholder="4 Inch"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Angle / Spec</label>
                  <input
                    type="text"
                    value={form.angle_or_spec}
                    onChange={(e) => setForm({ ...form, angle_or_spec: e.target.value })}
                    placeholder="90° / 10A"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
                  <input
                    type="text"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    placeholder="Pcs"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Material</label>
                  <input
                    type="text"
                    value={form.material}
                    onChange={(e) => setForm({ ...form, material: e.target.value })}
                    placeholder="uPVC / Brass / Copper"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                  <input
                    type="text"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-navy-800 text-white rounded-lg hover:bg-navy-900 cursor-pointer">
                  Save Universal Product
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
