import React, { useCallback, useEffect, useState } from 'react';
import { Wrench, Plus, Edit2, Trash2, Search, Check } from 'lucide-react';
import { apiFetch, formatCurrency } from '../api';
import { hasPermission } from '../permissions';
import { Category, ShopItem, User } from '../types';

interface Props {
  user: User;
  currencySymbol: string;
}

export default function ShopItemsPage({ user, currencySymbol }: Props) {
  const [items, setItems] = useState<ShopItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [error, setError] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<ShopItem | null>(null);
  const [form, setForm] = useState({
    sku: '',
    name: '',
    category_id: '',
    size: '',
    specification: '',
    unit: 'Pcs',
    cost_price: '0',
    selling_price: '',
    default_discount_pct: '0',
  });

  const canAdd = hasPermission(user, 'add_items');
  const canEdit = hasPermission(user, 'edit_items');
  const canDelete = hasPermission(user, 'delete_items');

  const loadCategories = useCallback(async (signal?: AbortSignal) => {
    try {
      const cRes = await apiFetch<{ categories: Category[] }>('/api/catalog/categories', { signal });
      if (!signal?.aborted) setCategories(cRes.categories);
    } catch (err: any) {
      if (err?.name !== 'AbortError') setError(err.message);
    }
  }, []);

  const loadAll = useCallback(
    async (q = search, catId = categoryFilter, signal?: AbortSignal) => {
      try {
        const sRes = await apiFetch<{ shop_items: ShopItem[] }>(
          `/api/catalog/shop-items?q=${encodeURIComponent(q)}&category_id=${encodeURIComponent(catId)}`,
          { signal }
        );
        if (!signal?.aborted) setItems(sRes.shop_items);
      } catch (err: any) {
        if (err?.name !== 'AbortError') setError(err.message);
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
      loadAll(search, categoryFilter, controller.signal);
    }, search.trim() ? 220 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadAll, search, categoryFilter]);

  function openNew() {
    setEditing(null);
    setForm({
      sku: '',
      name: '',
      category_id: categories[0]?.id ? String(categories[0].id) : '',
      size: '',
      specification: '',
      unit: 'Pcs',
      cost_price: '0',
      selling_price: '',
      default_discount_pct: '0',
    });
    setShowModal(true);
  }

  function openEdit(item: ShopItem) {
    setEditing(item);
    setForm({
      sku: item.sku,
      name: item.name,
      category_id: item.category_id ? String(item.category_id) : '',
      size: item.size || '',
      specification: item.specification || '',
      unit: item.unit || 'Pcs',
      cost_price: String(item.cost_price ?? 0),
      selling_price: String(item.selling_price ?? 0),
      default_discount_pct: String(item.default_discount_pct ?? 0),
    });
    setShowModal(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        ...form,
        category_id: form.category_id ? Number(form.category_id) : null,
        cost_price: Number(form.cost_price || 0),
        selling_price: Number(form.selling_price || 0),
        default_discount_pct: Number(form.default_discount_pct || 0),
      };
      if (editing) {
        await apiFetch(`/api/catalog/shop-items/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/catalog/shop-items', { method: 'POST', body: JSON.stringify(payload) });
      }
      setShowModal(false);
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleDelete(item: ShopItem) {
    if (!confirm(`Deactivate shop item "${item.name}"?`)) return;
    await apiFetch(`/api/catalog/shop-items/${item.id}`, { method: 'DELETE' });
    loadAll();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Wrench className="w-6 h-6 text-navy-800" />
            Shop Items (Own Store &amp; Hardware)
          </h1>
          <p className="text-sm text-slate-500">
            Manage general shop items (e.g., Barrel Nipple, Pipe Hooks, Teflon Tape, Solvent Cement). These can be added to any brand&apos;s bill and stay intact across all brand comparisons.
          </p>
        </div>
        {canAdd && (
          <button
            onClick={openNew}
            className="inline-flex items-center gap-2 bg-navy-800 hover:bg-navy-900 text-white px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Shop Item
          </button>
        )}
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>}

      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              loadAll(e.target.value, categoryFilter);
            }}
            placeholder="Search shop items by name, SKU, size, or specification..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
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
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-navy-900 text-white text-xs uppercase">
              <tr>
                <th className="px-4 py-3 text-left">SKU</th>
                <th className="px-4 py-3 text-left">Shop Item Name</th>
                <th className="px-4 py-3 text-left">Category</th>
                <th className="px-4 py-3 text-center">Unit</th>
                <th className="px-4 py-3 text-right">Selling Rate</th>
                <th className="px-4 py-3 text-right">Default Disc</th>
                <th className="px-4 py-3 text-right">Net Rate</th>
                {(canEdit || canDelete) && <th className="px-4 py-3 text-center">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => {
                const net = Math.round(item.selling_price * (1 - item.default_discount_pct / 100) * 100) / 100;
                return (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{item.sku}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{item.name}</div>
                      <div className="text-xs text-slate-400">
                        {[item.size, item.specification].filter(Boolean).join(' • ') || '-'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{item.category_name || 'General'}</td>
                    <td className="px-4 py-3 text-center text-xs font-medium">{item.unit}</td>
                    <td className="px-4 py-3 text-right text-slate-700">{formatCurrency(item.selling_price, currencySymbol)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700 font-medium">{item.default_discount_pct}%</td>
                    <td className="px-4 py-3 text-right font-semibold text-navy-900">{formatCurrency(net, currencySymbol)}</td>
                    {(canEdit || canDelete) && (
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        {canEdit && (
                          <button
                            onClick={() => openEdit(item)}
                            className="p-1.5 text-slate-500 hover:text-navy-800 hover:bg-slate-100 rounded cursor-pointer"
                            title="Edit"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            onClick={() => handleDelete(item)}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded ml-1 cursor-pointer"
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
              {items.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    No shop items found. Add items like Barrel Nipple, Pipe Hooks, Teflon Tape, etc.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex justify-between items-center">
              <h3 className="font-semibold">{editing ? 'Edit Shop Item' : 'Add Shop Item'}</h3>
              <button onClick={() => setShowModal(false)} className="text-slate-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Item SKU (auto if blank)</label>
                  <input
                    type="text"
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                    placeholder="SHOP-BN-050"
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
                    <option value="">General</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Item Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Barrel Nipple 1/2 Inch"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Size</label>
                  <input
                    type="text"
                    value={form.size}
                    onChange={(e) => setForm({ ...form, size: e.target.value })}
                    placeholder="1/2 Inch"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Specification</label>
                  <input
                    type="text"
                    value={form.specification}
                    onChange={(e) => setForm({ ...form, specification: e.target.value })}
                    placeholder="Brass / GI"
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

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Cost Price</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.cost_price}
                    onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Selling Price *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.selling_price}
                    onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
                    placeholder="140"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Default Disc (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={form.default_discount_pct}
                    onChange={(e) => setForm({ ...form, default_discount_pct: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-sm border rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-navy-800 text-white rounded-lg hover:bg-navy-900 cursor-pointer flex items-center gap-1">
                  <Check className="w-4 h-4" /> Save Shop Item
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
