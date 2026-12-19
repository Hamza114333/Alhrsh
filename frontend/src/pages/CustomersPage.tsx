import React, { useCallback, useEffect, useState } from 'react';
import { Users, Plus, Edit2, Search, Percent, CreditCard, Receipt, FileText } from 'lucide-react';
import { apiFetch, formatCurrency } from '../api';
import { hasPermission } from '../permissions';
import { Customer, User } from '../types';

interface Props {
  user: User;
  currencySymbol: string;
}

export default function CustomersPage({ user, currencySymbol }: Props) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState({
    name: '',
    company_name: '',
    phone: '',
    email: '',
    address: '',
    city: '',
    tax_id: '',
    opening_balance: '0',
    notes: '',
  });

  // Discounts editing state
  const [discountDraft, setDiscountDraft] = useState<Record<number, string>>({});
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payRef, setPayRef] = useState('');

  const canManageDiscounts = hasPermission(user, 'manage_customers');

  const loadCustomerDetail = useCallback(async (id: number, signal?: AbortSignal) => {
    try {
      const detail = await apiFetch<any>(`/api/customers/${id}`, { signal });
      if (signal?.aborted) return;
      setSelected(detail);
      const map: Record<number, string> = {};
      for (const d of detail.discounts || []) {
        map[d.brand_id] = d.customer_discount_pct !== null && d.customer_discount_pct !== undefined ? String(d.customer_discount_pct) : '';
      }
      setDiscountDraft(map);
    } catch (e: any) {
      if (e?.name !== 'AbortError') setError(e.message);
    }
  }, []);

  const loadCustomers = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await apiFetch<{ customers: Customer[] }>(`/api/customers?q=${encodeURIComponent(search)}`, { signal });
      if (signal?.aborted) return;
      setCustomers(res.customers);
      if (res.customers.length > 0) {
        setSelected((prev: any) => {
          if (!prev) loadCustomerDetail(res.customers[0].id, signal);
          return prev;
        });
      }
    } catch (e: any) {
      if (e?.name !== 'AbortError') setError(e.message);
    }
  }, [search, loadCustomerDetail]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      loadCustomers(controller.signal);
    }, search.trim() ? 220 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadCustomers, search]);

  function openNew() {
    setEditing(null);
    setForm({ name: '', company_name: '', phone: '', email: '', address: '', city: '', tax_id: '', opening_balance: '0', notes: '' });
    setShowModal(true);
  }

  function openEdit(c: Customer) {
    setEditing(c);
    setForm({
      name: c.name,
      company_name: c.company_name || '',
      phone: c.phone || '',
      email: c.email || '',
      address: c.address || '',
      city: c.city || '',
      tax_id: c.tax_id || '',
      opening_balance: String(c.opening_balance || 0),
      notes: c.notes || '',
    });
    setShowModal(true);
  }

  async function saveCustomer(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const payload = { ...form, opening_balance: Number(form.opening_balance || 0) };
      if (editing) {
        await apiFetch(`/api/customers/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        await loadCustomerDetail(editing.id);
      } else {
        const res = await apiFetch<{ id: number }>('/api/customers', { method: 'POST', body: JSON.stringify(payload) });
        await loadCustomerDetail(res.id);
      }
      setShowModal(false);
      await loadCustomers();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function saveDiscounts() {
    if (!selected?.customer) return;
    setError('');
    setSuccessMsg('');
    try {
      const discounts = Object.entries(discountDraft).map(([brandId, val]) => ({
        brand_id: Number(brandId),
        discount_pct: val.trim() === '' ? null : Number(val),
      }));
      await apiFetch(`/api/customers/${selected.customer.id}/discounts`, {
        method: 'PUT',
        body: JSON.stringify({ discounts }),
      });
      setSuccessMsg('Customer brand-specific discounts updated.');
      await loadCustomerDetail(selected.customer.id);
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function recordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!selected?.customer || !payAmount) return;
    setError('');
    setSuccessMsg('');
    try {
      await apiFetch(`/api/customers/${selected.customer.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(payAmount), method: payMethod, reference: payRef }),
      });
      setPayAmount('');
      setPayRef('');
      setSuccessMsg('Payment recorded successfully.');
      await loadCustomerDetail(selected.customer.id);
      await loadCustomers();
    } catch (err: any) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Users className="w-6 h-6 text-navy-800" />
            Customer Management &amp; Brand Discounts
          </h1>
          <p className="text-sm text-slate-500">
            Manage customer profiles, brand-specific discount overrides, billing/quotation history, and outstanding balances.
          </p>
        </div>
        {canManageDiscounts && (
          <button
            onClick={openNew}
            className="inline-flex items-center gap-2 bg-navy-800 hover:bg-navy-900 text-white px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Customer
          </button>
        )}
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>}
      {successMsg && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-lg text-sm">{successMsg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left List */}
        <div className="lg:col-span-4 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadCustomers()}
              placeholder="Search customers..."
              className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            />
          </div>

          <div className="space-y-2">
            {customers.map((c) => {
              const active = selected?.customer?.id === c.id;
              return (
                <div
                  key={c.id}
                  onClick={() => loadCustomerDetail(c.id)}
                  className={`p-4 rounded-xl border transition cursor-pointer ${
                    active ? 'bg-navy-900 text-white border-navy-900' : 'bg-white border-slate-200 hover:border-blue-300'
                  }`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <div className="font-semibold">{c.company_name || c.name}</div>
                      {c.company_name && <div className={`text-xs ${active ? 'text-blue-200' : 'text-slate-500'}`}>{c.name}</div>}
                      <div className={`text-xs mt-1 ${active ? 'text-blue-200' : 'text-slate-400'}`}>
                        {c.phone || 'No phone'} • {c.city || '-'}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className={`text-xs font-bold ${active ? 'text-amber-300' : (c.outstanding_balance || 0) > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {formatCurrency(c.outstanding_balance ?? 0, currencySymbol)}
                      </div>
                      <div className={`text-[11px] ${active ? 'text-blue-200' : 'text-slate-400'}`}>Balance</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-8 space-y-5">
          {selected?.customer ? (
            <>
              {/* Profile Header */}
              <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">
                    {selected.customer.company_name || selected.customer.name}
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Contact: {selected.customer.name} • {selected.customer.phone} • {selected.customer.email || 'No email'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {[selected.customer.address, selected.customer.city].filter(Boolean).join(', ')}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="text-xs text-slate-500">Outstanding Balance</div>
                    <div className="text-lg font-bold text-amber-700">
                      {formatCurrency(selected.customer.outstanding_balance, currencySymbol)}
                    </div>
                  </div>
                  {canManageDiscounts && (
                    <button
                      onClick={() => openEdit(selected.customer)}
                      className="p-2 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      title="Edit Customer"
                    >
                      <Edit2 className="w-4 h-4 text-slate-700" />
                    </button>
                  )}
                </div>
              </div>

              {/* Brand-Specific Customer Discounts */}
              <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-900 flex items-center gap-2 text-sm">
                    <Percent className="w-4 h-4 text-blue-700" />
                    Customer-Specific Brand Discounts (Leave blank to use Brand Default)
                  </h3>
                  {canManageDiscounts && (
                    <button
                      onClick={saveDiscounts}
                      className="px-3.5 py-1.5 bg-navy-800 hover:bg-navy-900 text-white text-xs font-medium rounded-lg cursor-pointer"
                    >
                      Save Discounts
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {(selected.discounts || []).map((d: any) => (
                    <div key={d.brand_id} className="p-3 rounded-lg border border-slate-200 bg-slate-50">
                      <div className="text-xs font-semibold text-slate-800">{d.brand_name}</div>
                      <div className="text-[11px] text-slate-500 mb-1.5">Brand Default: {d.default_discount_pct}%</div>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        disabled={!canManageDiscounts}
                        value={discountDraft[d.brand_id] ?? ''}
                        onChange={(e) => setDiscountDraft({ ...discountDraft, [d.brand_id]: e.target.value })}
                        placeholder={`Default (${d.default_discount_pct}%)`}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm bg-white disabled:bg-slate-100"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Receive Payment */}
              <form onSubmit={recordPayment} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
                <h3 className="font-semibold text-slate-900 flex items-center gap-2 text-sm">
                  <CreditCard className="w-4 h-4 text-emerald-700" />
                  Record Customer Payment
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="Amount"
                    className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                  <input
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Reference / Receipt #"
                    className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                  <button type="submit" className="bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-sm font-medium px-4 py-2 cursor-pointer">
                    Record Payment
                  </button>
                </div>
              </form>

              {/* Invoices & Quotations History */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-4 py-3 border-b bg-slate-50 font-semibold text-sm flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-navy-800" /> Billing History ({selected.invoices?.length || 0})
                  </div>
                  <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                    {(selected.invoices || []).map((inv: any) => (
                      <div key={inv.id} className="px-4 py-2.5 flex justify-between text-sm">
                        <div>
                          <div className="font-medium text-navy-900">{inv.invoice_number}</div>
                          <div className="text-xs text-slate-400">
                            {inv.invoice_date} • {inv.brand_name}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-semibold">{formatCurrency(inv.grand_total, currencySymbol)}</div>
                          <div className="text-xs text-slate-500">{inv.payment_status}</div>
                        </div>
                      </div>
                    ))}
                    {(!selected.invoices || selected.invoices.length === 0) && (
                      <div className="p-4 text-center text-xs text-slate-400">No invoices yet.</div>
                    )}
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-4 py-3 border-b bg-slate-50 font-semibold text-sm flex items-center gap-2">
                    <FileText className="w-4 h-4 text-blue-700" /> Quotation History ({selected.quotations?.length || 0})
                  </div>
                  <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                    {(selected.quotations || []).map((q: any) => (
                      <div key={q.id} className="px-4 py-2.5 flex justify-between text-sm">
                        <div>
                          <div className="font-medium text-navy-900">{q.quotation_number}</div>
                          <div className="text-xs text-slate-400">
                            {q.brand_name} • {q.price_list_name}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-semibold">{formatCurrency(q.grand_total, currencySymbol)}</div>
                          <div className="text-xs text-slate-500">{q.status}</div>
                        </div>
                      </div>
                    ))}
                    {(!selected.quotations || selected.quotations.length === 0) && (
                      <div className="p-4 text-center text-xs text-slate-400">No quotations yet.</div>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white p-10 rounded-xl border border-slate-200 text-center text-slate-400">
              Select a customer to view profile, discounts, and history.
            </div>
          )}
        </div>
      </div>

      {/* Add/Edit Customer Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex justify-between items-center">
              <h3 className="font-semibold">{editing ? 'Edit Customer' : 'Add Customer'}</h3>
              <button onClick={() => setShowModal(false)} className="text-slate-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
            <form onSubmit={saveCustomer} className="p-6 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Contact Name *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Company / Business Name</label>
                  <input
                    type="text"
                    value={form.company_name}
                    onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Opening Balance</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.opening_balance}
                    onChange={(e) => setForm({ ...form, opening_balance: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tax ID / NTN</label>
                  <input
                    type="text"
                    value={form.tax_id}
                    onChange={(e) => setForm({ ...form, tax_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-sm border rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-navy-800 text-white rounded-lg cursor-pointer">
                  Save Customer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
