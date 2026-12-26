import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { apiFetch, formatCurrency } from '../api';
import { FlushTankIcon, PipeElbowIcon, WaterTankIcon } from './SupplierIcons';
import {
  SupplierAccount,
  SupplierIncentive,
  SupplierInvoice,
  SupplierPayment,
  SupplierReconciliationStatus,
} from '../types';

export function SupplierAccountModal({
  initial,
  onClose,
  onSaved,
}: {
  initial?: SupplierAccount | null;
  onClose: () => void;
  onSaved: (id?: number) => void;
}) {
  const [name, setName] = useState(initial?.name || '');
  const [code, setCode] = useState(initial?.code || '');
  const [defaultDisc, setDefaultDisc] = useState(String(initial?.default_fixed_discount_pct ?? 20));
  const [openingBal, setOpeningBal] = useState(String(initial?.opening_balance ?? 0));
  const [eligibleLabel, setEligibleLabel] = useState(initial?.eligible_categories_label || 'uPVC & PPRC Items');
  const [nonEligibleLabel, setNonEligibleLabel] = useState(
    initial?.non_eligible_categories_label || 'Water Tanks, Flush Tanks, Manhole Covers, Garden Pipes, Other Items'
  );
  const [notes, setNotes] = useState(initial?.notes || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const payload = {
        name,
        code: code || name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase(),
        default_fixed_discount_pct: Number(defaultDisc || 0),
        opening_balance: Number(openingBal || 0),
        eligible_categories_label: eligibleLabel,
        non_eligible_categories_label: nonEligibleLabel,
        notes,
      };
      if (initial) {
        await apiFetch(`/api/suppliers/${initial.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        onSaved(initial.id);
      } else {
        const res = await apiFetch<{ id: number }>('/api/suppliers', { method: 'POST', body: JSON.stringify(payload) });
        onSaved(res.id);
      }
    } catch (e: any) {
      setErr(e.message || 'Failed to save supplier account');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="px-5 py-4 bg-navy-900 text-white flex justify-between items-center">
          <h3 className="font-semibold text-sm">{initial ? `Edit ${initial.name} Account` : 'Add Company / Supplier Account'}</h3>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-sm">
          {err && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-xs">{err}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Company / Supplier Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Popular Pipes"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Account Code *</label>
              <input
                type="text"
                required
                disabled={Boolean(initial)}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g., POPULAR"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono disabled:bg-slate-100"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Default Fixed Discount (%)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={defaultDisc}
                onChange={(e) => setDefaultDisc(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Opening / Previous Balance (Purana Khata)</label>
              <input
                type="number"
                step="0.01"
                value={openingBal}
                onChange={(e) => setOpeningBal(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Incentive-Eligible Categories</label>
            <input
              type="text"
              value={eligibleLabel}
              onChange={(e) => setEligibleLabel(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Non-Eligible Categories</label>
            <input
              type="text"
              value={nonEligibleLabel}
              onChange={(e) => setNonEligibleLabel(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer">
              {busy ? 'Saving...' : 'Save Supplier Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function SupplierOpeningBalanceModal({
  supplier,
  currencySymbol = 'Rs.',
  onClose,
  onSaved,
}: {
  supplier: SupplierAccount;
  currencySymbol?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [openingBal, setOpeningBal] = useState(String(supplier.opening_balance ?? 0));
  const [notes, setNotes] = useState(supplier.notes || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await apiFetch(`/api/suppliers/${supplier.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          opening_balance: Number(openingBal || 0),
          notes,
        }),
      });
      onSaved();
    } catch (e: any) {
      setErr(e.message || 'Failed to save opening balance');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-5 py-4 bg-[#0b1f3a] text-white flex justify-between items-center">
          <h3 className="font-semibold text-sm">Opening / Previous Balance — {supplier.name}</h3>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-sm">
          {err && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-xs">{err}</div>}
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900">
            Enter your carried-forward previous khata balance owed to <strong>{supplier.name}</strong> before recording invoices here.
            Use a negative value if you have advance credit with the company.
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Previous / Opening Payable Balance ({currencySymbol})
            </label>
            <input
              type="number"
              step="0.01"
              required
              value={openingBal}
              onChange={(e) => setOpeningBal(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-base font-bold text-[#0b1f3a]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Account / Khata Reference Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Old khata balance verified up to 30 Nov 2026..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-[#0b1f3a] hover:bg-[#13325c] text-white text-xs font-semibold cursor-pointer">
              {busy ? 'Saving...' : 'Save Opening Balance'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export type InvoiceCategoryMode = 'upvc_pprc' | 'water_tanks' | 'other_items';

export function SupplierInvoiceModal({
  supplier,
  initial,
  defaultMode = 'upvc_pprc',
  currencySymbol = 'Rs.',
  onClose,
  onSaved,
}: {
  supplier: SupplierAccount;
  initial?: SupplierInvoice | null;
  defaultMode?: InvoiceCategoryMode;
  currencySymbol?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const nonZeroCount = initial
    ? [initial.upvc_pprc_amount, initial.water_tanks_amount, initial.other_items_amount].filter((v) => Number(v || 0) > 0).length
    : 0;
  const isLegacyMixed = Boolean(initial && nonZeroCount > 1);

  function detectInitialMode(): InvoiceCategoryMode | 'mixed' {
    if (!initial) return defaultMode;
    if (isLegacyMixed) return 'mixed';
    if (Number(initial.water_tanks_amount || 0) > 0) return 'water_tanks';
    if (Number(initial.other_items_amount || 0) > 0) return 'other_items';
    return 'upvc_pprc';
  }

  const [invoiceMode, setInvoiceMode] = useState<InvoiceCategoryMode | 'mixed'>(detectInitialMode);

  const [invoiceDate, setInvoiceDate] = useState(initial?.invoice_date || new Date().toISOString().slice(0, 10));
  const [invoiceNumber, setInvoiceNumber] = useState(initial?.invoice_number || '');
  const [grossAmount, setGrossAmount] = useState(initial ? String(initial.gross_amount) : '');

  const [upvcAmt, setUpvcAmt] = useState(initial ? String(initial.upvc_pprc_amount) : '0');
  const [upvcDiscPct, setUpvcDiscPct] = useState(initial ? String(initial.upvc_pprc_discount_pct) : String(supplier.default_fixed_discount_pct ?? 20));
  const [upvcDiscAmt, setUpvcDiscAmt] = useState(initial ? String(initial.upvc_pprc_discount_amount) : '0');

  const [tanksAmt, setTanksAmt] = useState(initial ? String(initial.water_tanks_amount) : '0');
  const [tanksDiscPct, setTanksDiscPct] = useState(initial ? String(initial.water_tanks_discount_pct) : '0');
  const [tanksDiscAmt, setTanksDiscAmt] = useState(initial ? String(initial.water_tanks_discount_amount) : '0');

  const [otherAmt, setOtherAmt] = useState(initial ? String(initial.other_items_amount) : '0');
  const [otherDiscPct, setOtherDiscPct] = useState(initial ? String(initial.other_items_discount_pct) : '0');
  const [otherDiscAmt, setOtherDiscAmt] = useState(initial ? String(initial.other_items_discount_amount) : '0');
  const [otherSubtype, setOtherSubtype] = useState(initial?.other_items_subtype || '');

  const [deliveryMethod, setDeliveryMethod] = useState<'Company Delivered' | 'Self Pickup' | 'Site Delivery'>(
    initial?.delivery_method || 'Company Delivered'
  );
  const [deliveryDate, setDeliveryDate] = useState(initial?.delivery_date || '');
  const [deliveryCharges, setDeliveryCharges] = useState(initial ? String(initial.delivery_charges || 0) : '0');
  const [deliveryNotes, setDeliveryNotes] = useState(initial?.delivery_notes || '');

  const [issueStatus, setIssueStatus] = useState(initial?.issue_status || 'Clear');
  const [ledgerMatched, setLedgerMatched] = useState(Boolean(initial?.ledger_matched));
  const [reconcilStatus, setReconcilStatus] = useState<SupplierReconciliationStatus>(initial?.reconciliation_status || 'Pending Verification');
  const [notes, setNotes] = useState(initial?.notes || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const gross = Number(grossAmount || 0);
  const nUpvc = invoiceMode === 'upvc_pprc' ? gross : invoiceMode === 'mixed' ? Number(upvcAmt || 0) : 0;
  const nTanks = invoiceMode === 'water_tanks' ? gross : invoiceMode === 'mixed' ? Number(tanksAmt || 0) : 0;
  const nOther = invoiceMode === 'other_items' ? gross : invoiceMode === 'mixed' ? Number(otherAmt || 0) : 0;
  const catSum = Math.round((nUpvc + nTanks + nOther) * 100) / 100;
  const diff = Math.round((gross - catSum) * 100) / 100;
  const isMatchedSum = gross > 0 && (invoiceMode !== 'mixed' || Math.abs(diff) <= 1);

  const effUpvcDiscAmt = invoiceMode === 'upvc_pprc' || invoiceMode === 'mixed' ? Number(upvcDiscAmt || 0) : 0;
  const effTanksDiscAmt = invoiceMode === 'water_tanks' || invoiceMode === 'mixed' ? Number(tanksDiscAmt || 0) : 0;
  const effOtherDiscAmt = invoiceMode === 'other_items' || invoiceMode === 'mixed' ? Number(otherDiscAmt || 0) : 0;

  const totalDiscAmt = Math.round((effUpvcDiscAmt + effTanksDiscAmt + effOtherDiscAmt) * 100) / 100;
  const fixedDiscPct = gross > 0 ? Math.round((totalDiscAmt / gross) * 10000) / 100 : 0;
  const netAmt = Math.max(0, Math.round((gross - totalDiscAmt) * 100) / 100);

  function syncSingleModeAmounts(mode: InvoiceCategoryMode, g: number) {
    const round2 = (x: number) => String(Math.round(x * 100) / 100);
    if (mode === 'upvc_pprc') {
      const p = Number(upvcDiscPct || 0);
      setUpvcAmt(g > 0 ? String(g) : '0');
      setUpvcDiscAmt(round2((g * p) / 100));
      setTanksAmt('0');
      setTanksDiscAmt('0');
      setOtherAmt('0');
      setOtherDiscAmt('0');
    } else if (mode === 'water_tanks') {
      const p = Number(tanksDiscPct || 0);
      setTanksAmt(g > 0 ? String(g) : '0');
      setTanksDiscAmt(round2((g * p) / 100));
      setUpvcAmt('0');
      setUpvcDiscAmt('0');
      setOtherAmt('0');
      setOtherDiscAmt('0');
    } else {
      const p = Number(otherDiscPct || 0);
      setOtherAmt(g > 0 ? String(g) : '0');
      setOtherDiscAmt(round2((g * p) / 100));
      setUpvcAmt('0');
      setUpvcDiscAmt('0');
      setTanksAmt('0');
      setTanksDiscAmt('0');
    }
  }

  function switchInvoiceMode(nextMode: InvoiceCategoryMode) {
    setInvoiceMode(nextMode);
    syncSingleModeAmounts(nextMode, gross);
  }

  function handleGrossChange(rawVal: string) {
    setGrossAmount(rawVal);
    if (invoiceMode !== 'mixed') {
      syncSingleModeAmounts(invoiceMode, Number(rawVal || 0));
    }
  }

  function updateCategoryAmount(cat: 'upvc' | 'tanks' | 'other', rawVal: string) {
    const num = Number(rawVal || 0);
    if (cat === 'upvc') {
      setUpvcAmt(rawVal);
      const p = Number(upvcDiscPct || 0);
      setUpvcDiscAmt(String(Math.round(((num * p) / 100) * 100) / 100));
    } else if (cat === 'tanks') {
      setTanksAmt(rawVal);
      const p = Number(tanksDiscPct || 0);
      setTanksDiscAmt(String(Math.round(((num * p) / 100) * 100) / 100));
    } else {
      setOtherAmt(rawVal);
      const p = Number(otherDiscPct || 0);
      setOtherDiscAmt(String(Math.round(((num * p) / 100) * 100) / 100));
    }
  }

  function updateCategoryPct(cat: 'upvc' | 'tanks' | 'other', rawPct: string) {
    const p = Number(rawPct || 0);
    if (cat === 'upvc') {
      const base = invoiceMode === 'upvc_pprc' ? gross : nUpvc;
      setUpvcDiscPct(rawPct);
      setUpvcDiscAmt(String(Math.round(((base * p) / 100) * 100) / 100));
    } else if (cat === 'tanks') {
      const base = invoiceMode === 'water_tanks' ? gross : nTanks;
      setTanksDiscPct(rawPct);
      setTanksDiscAmt(String(Math.round(((base * p) / 100) * 100) / 100));
    } else {
      const base = invoiceMode === 'other_items' ? gross : nOther;
      setOtherDiscPct(rawPct);
      setOtherDiscAmt(String(Math.round(((base * p) / 100) * 100) / 100));
    }
  }

  function updateCategoryDiscAmt(cat: 'upvc' | 'tanks' | 'other', rawAmt: string) {
    const d = Number(rawAmt || 0);
    if (cat === 'upvc') {
      const base = invoiceMode === 'upvc_pprc' ? gross : nUpvc;
      setUpvcDiscAmt(rawAmt);
      setUpvcDiscPct(base > 0 ? String(Math.round((d / base) * 10000) / 100) : '0');
    } else if (cat === 'tanks') {
      const base = invoiceMode === 'water_tanks' ? gross : nTanks;
      setTanksDiscAmt(rawAmt);
      setTanksDiscPct(base > 0 ? String(Math.round((d / base) * 10000) / 100) : '0');
    } else {
      const base = invoiceMode === 'other_items' ? gross : nOther;
      setOtherDiscAmt(rawAmt);
      setOtherDiscPct(base > 0 ? String(Math.round((d / base) * 10000) / 100) : '0');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isMatchedSum) {
      setErr(`Category amounts total (${catSum}) must equal Invoice Total Amount (${gross}).`);
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const payload = {
        invoice_date: invoiceDate,
        invoice_number: invoiceNumber.trim(),
        gross_amount: gross,
        fixed_discount_pct: fixedDiscPct,
        fixed_discount_amount: totalDiscAmt,
        upvc_pprc_amount: nUpvc,
        upvc_pprc_discount_pct: invoiceMode === 'upvc_pprc' || invoiceMode === 'mixed' ? Number(upvcDiscPct || 0) : 0,
        upvc_pprc_discount_amount: effUpvcDiscAmt,
        water_tanks_amount: nTanks,
        water_tanks_discount_pct: invoiceMode === 'water_tanks' || invoiceMode === 'mixed' ? Number(tanksDiscPct || 0) : 0,
        water_tanks_discount_amount: effTanksDiscAmt,
        other_items_amount: nOther,
        other_items_discount_pct: invoiceMode === 'other_items' || invoiceMode === 'mixed' ? Number(otherDiscPct || 0) : 0,
        other_items_discount_amount: effOtherDiscAmt,
        other_items_subtype: invoiceMode === 'other_items' || invoiceMode === 'mixed' ? otherSubtype : '',
        delivery_method: deliveryMethod,
        delivery_date: deliveryDate,
        delivery_charges: Number(deliveryCharges || 0),
        delivery_notes: deliveryNotes,
        issue_status: issueStatus,
        ledger_matched: ledgerMatched,
        reconciliation_status: ledgerMatched ? 'Matched' : reconcilStatus,
        notes,
      };
      if (initial) {
        await apiFetch(`/api/suppliers/${supplier.id}/invoices/${initial.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch(`/api/suppliers/${supplier.id}/invoices`, { method: 'POST', body: JSON.stringify(payload) });
      }
      onSaved();
    } catch (e: any) {
      setErr(e.message || 'Failed to save invoice');
    } finally {
      setBusy(false);
    }
  }

  const modeLabel =
    invoiceMode === 'water_tanks'
      ? 'Water Tanks'
      : invoiceMode === 'other_items'
        ? 'Other Items'
        : invoiceMode === 'upvc_pprc'
          ? 'uPVC & PPRC'
          : 'Combined';

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden my-6">
        <div className="px-6 py-4 bg-navy-900 text-white flex justify-between items-center">
          <div>
            <h3 className="font-bold text-base">
              {initial
                ? `Edit ${modeLabel} Invoice #${initial.invoice_number}`
                : `Add ${supplier.name} ${modeLabel} Invoice`}
            </h3>
            <p className="text-xs text-blue-200">
              {invoiceMode === 'upvc_pprc'
                ? 'Dedicated uPVC & PPRC invoice (100% eligible for fixed discount + sales incentives)'
                : invoiceMode === 'water_tanks'
                  ? 'Separate Water Tanks invoice (tracked outside incentive-eligible uPVC & PPRC sales)'
                  : invoiceMode === 'other_items'
                    ? 'Separate Other Items invoice — Flush Tanks, Manhole Covers, Garden Pipes (Non-Eligible)'
                    : 'Combined multi-category invoice breakdown'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto text-sm">
          {err && <div className="bg-red-50 border border-red-200 text-red-700 px-3.5 py-2.5 rounded-lg text-xs">{err}</div>}

          {/* Top 3-Way Invoice Section Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-slate-100 p-1.5 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => switchInvoiceMode('upvc_pprc')}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                invoiceMode === 'upvc_pprc'
                  ? 'bg-[#0b1f3a] text-white shadow-sm'
                  : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
              }`}
            >
              <PipeElbowIcon className="w-4 h-4" />
              1. uPVC &amp; PPRC Invoice
            </button>
            <button
              type="button"
              onClick={() => switchInvoiceMode('water_tanks')}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                invoiceMode === 'water_tanks'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-white/70 hover:text-sky-900'
              }`}
            >
              <WaterTankIcon className="w-4 h-4" />
              2. Water Tanks Invoice
            </button>
            <button
              type="button"
              onClick={() => switchInvoiceMode('other_items')}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                invoiceMode === 'other_items'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-white/70 hover:text-violet-900'
              }`}
            >
              <FlushTankIcon className="w-4 h-4" />
              3. Other Items Invoice
            </button>
          </div>

          {/* A. Invoice Information */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-navy-900 mb-2.5">A. Invoice Information</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Date *</label>
                <input type="date" required value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unique Invoice Number *</label>
                <input
                  type="text"
                  required
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder={
                    invoiceMode === 'water_tanks'
                      ? 'e.g., WT-2026-001'
                      : invoiceMode === 'other_items'
                        ? 'e.g., OT-2026-001'
                        : 'e.g., DF-2026-001'
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Total Amount ({currencySymbol}) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={grossAmount}
                  onChange={(e) => handleGrossChange(e.target.value)}
                  placeholder="Gross invoice total"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold"
                />
              </div>
            </div>
          </div>

          {invoiceMode === 'upvc_pprc' ? (
            /* Section 1: Dedicated uPVC & PPRC Invoice */
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-[#0b1f3a] text-white flex items-center justify-center">
                    <PipeElbowIcon className="w-4 h-4" />
                  </span>
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-950">uPVC &amp; PPRC Discount &amp; Net Amount</h4>
                    <p className="text-[11px] text-emerald-700">100% of this invoice is recorded under uPVC &amp; PPRC (Incentive Eligible).</p>
                  </div>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold border border-emerald-200">
                  uPVC &amp; PPRC Only • Incentive Eligible
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">uPVC &amp; PPRC Discount %</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={upvcDiscPct}
                    onChange={(e) => updateCategoryPct('upvc', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Discount Amount ({currencySymbol})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={upvcDiscAmt}
                    onChange={(e) => updateCategoryDiscAmt('upvc', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white font-semibold"
                  />
                </div>
                <div className="bg-white border border-emerald-200 rounded-lg px-3 py-2 flex flex-col justify-center">
                  <span className="text-[11px] text-slate-500">Net uPVC &amp; PPRC Invoice</span>
                  <strong className="text-sm text-[#0b1f3a]">{formatCurrency(netAmt, currencySymbol)}</strong>
                </div>
              </div>
            </div>
          ) : invoiceMode === 'water_tanks' ? (
            /* Section 2: Separate Water Tanks Invoice */
            <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-sky-600 text-white flex items-center justify-center">
                    <WaterTankIcon className="w-4 h-4" />
                  </span>
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-sky-950">Water Tanks Discount &amp; Net Amount</h4>
                    <p className="text-[11px] text-sky-700">100% of this invoice is recorded under Water Tanks (Non-Eligible for uPVC/PPRC incentives).</p>
                  </div>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-bold border border-sky-200">
                  Water Tanks Only
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Water Tanks Discount %</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={tanksDiscPct}
                    onChange={(e) => updateCategoryPct('tanks', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Discount Amount ({currencySymbol})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={tanksDiscAmt}
                    onChange={(e) => updateCategoryDiscAmt('tanks', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white font-semibold"
                  />
                </div>
                <div className="bg-white border border-sky-200 rounded-lg px-3 py-2 flex flex-col justify-center">
                  <span className="text-[11px] text-slate-500">Net Water Tanks Invoice</span>
                  <strong className="text-sm text-[#0b1f3a]">{formatCurrency(netAmt, currencySymbol)}</strong>
                </div>
              </div>
            </div>
          ) : invoiceMode === 'other_items' ? (
            /* Section 3: Separate Other Items Invoice */
            <div className="bg-violet-50/70 border border-violet-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-violet-600 text-white flex items-center justify-center">
                    <FlushTankIcon className="w-4 h-4" />
                  </span>
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-violet-950">Other Items Discount &amp; Net Amount</h4>
                    <p className="text-[11px] text-violet-700">100% of this invoice is recorded under Other Items (Flush Tanks, Manhole Covers, Garden Pipes — Non-Eligible).</p>
                  </div>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 font-bold border border-violet-200">
                  Other Items Only
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Other Items Discount %</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={otherDiscPct}
                    onChange={(e) => updateCategoryPct('other', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Discount Amount ({currencySymbol})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={otherDiscAmt}
                    onChange={(e) => updateCategoryDiscAmt('other', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white font-semibold"
                  />
                </div>
                <div className="bg-white border border-violet-200 rounded-lg px-3 py-2 flex flex-col justify-center">
                  <span className="text-[11px] text-slate-500">Net Other Items Invoice</span>
                  <strong className="text-sm text-[#0b1f3a]">{formatCurrency(netAmt, currencySymbol)}</strong>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Other Items Details (Optional)</label>
                <input
                  type="text"
                  value={otherSubtype}
                  onChange={(e) => setOtherSubtype(e.target.value)}
                  placeholder="Flush Tanks, Manhole Covers, Garden Pipe..."
                  className="w-full px-3 py-2 border border-violet-200 rounded-lg text-xs bg-white"
                />
              </div>
            </div>
          ) : (
            /* Legacy mixed multi-category invoice editor (only for older combined records) */
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-navy-900">Combined Category Breakdown (Legacy Invoice)</h4>
                <p className="text-[11px] text-slate-500">Zero discount (0%) is allowed per category. Sum must match Invoice Total Amount.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="bg-white border border-emerald-200 rounded-lg p-3 space-y-2">
                  <span className="text-xs font-bold text-emerald-900">1. uPVC &amp; PPRC</span>
                  <input type="number" min="0" step="0.01" value={upvcAmt} onChange={(e) => updateCategoryAmount('upvc', e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs font-semibold" />
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" min="0" max="100" step="0.01" value={upvcDiscPct} onChange={(e) => updateCategoryPct('upvc', e.target.value)} className="w-full px-2 py-1 border border-slate-300 rounded text-xs" />
                    <input type="number" min="0" step="0.01" value={upvcDiscAmt} onChange={(e) => updateCategoryDiscAmt('upvc', e.target.value)} className="w-full px-2 py-1 border border-slate-300 rounded text-xs" />
                  </div>
                </div>
                <div className="bg-white border border-sky-200 rounded-lg p-3 space-y-2">
                  <span className="text-xs font-bold text-sky-900">2. Water Tanks</span>
                  <input type="number" min="0" step="0.01" value={tanksAmt} onChange={(e) => updateCategoryAmount('tanks', e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs font-semibold" />
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" min="0" max="100" step="0.01" value={tanksDiscPct} onChange={(e) => updateCategoryPct('tanks', e.target.value)} className="w-full px-2 py-1 border border-slate-300 rounded text-xs" />
                    <input type="number" min="0" step="0.01" value={tanksDiscAmt} onChange={(e) => updateCategoryDiscAmt('tanks', e.target.value)} className="w-full px-2 py-1 border border-slate-300 rounded text-xs" />
                  </div>
                </div>
                <div className="bg-white border border-violet-200 rounded-lg p-3 space-y-2">
                  <span className="text-xs font-bold text-violet-950">3. Other Items</span>
                  <input type="number" min="0" step="0.01" value={otherAmt} onChange={(e) => updateCategoryAmount('other', e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs font-semibold" />
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" min="0" max="100" step="0.01" value={otherDiscPct} onChange={(e) => updateCategoryPct('other', e.target.value)} className="w-full px-2 py-1 border border-slate-300 rounded text-xs" />
                    <input type="number" min="0" step="0.01" value={otherDiscAmt} onChange={(e) => updateCategoryDiscAmt('other', e.target.value)} className="w-full px-2 py-1 border border-slate-300 rounded text-xs" />
                  </div>
                </div>
              </div>
              <div className={`rounded-lg px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 border ${isMatchedSum ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                <div className="flex items-center gap-1.5 font-semibold">
                  {isMatchedSum ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-amber-600" />}
                  {isMatchedSum ? `Categories match Invoice Total (${formatCurrency(gross, currencySymbol)})` : `Category Total: ${formatCurrency(catSum, currencySymbol)} vs Invoice Total: ${formatCurrency(gross, currencySymbol)}`}
                </div>
                <span>Net Invoice: <strong className="text-navy-900">{formatCurrency(netAmt, currencySymbol)}</strong></span>
              </div>
            </div>
          )}

          {/* D. Delivery Information */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-navy-900 mb-2">D. Delivery Information</h4>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Delivery Method</label>
                <select value={deliveryMethod} onChange={(e) => setDeliveryMethod(e.target.value as any)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white">
                  <option value="Company Delivered">Company Delivered (Delivered to our shop / warehouse)</option>
                  <option value="Site Delivery">Direct Site Delivery (Delivered directly to working site)</option>
                  <option value="Self Pickup">Self Pickup (Picked up from company shop / warehouse)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Delivery Date</label>
                <input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Delivery Charges ({currencySymbol})</label>
                <input type="number" min="0" step="0.01" value={deliveryCharges} onChange={(e) => setDeliveryCharges(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs" />
              </div>
            </div>
            <input
              type="text"
              value={deliveryNotes}
              onChange={(e) => setDeliveryNotes(e.target.value)}
              placeholder={
                deliveryMethod === 'Site Delivery'
                  ? 'Working site name / location / vehicle / receiver (recommended)...'
                  : 'Delivery notes / vehicle / gate pass (optional)...'
              }
              className="mt-2 w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs"
            />
          </div>

          {/* E. Notes & Ledger Verification */}
          <div className="space-y-2.5 border-t border-slate-200 pt-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-navy-900">E. Notes &amp; Ledger Verification</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Issue Status</label>
                <select value={issueStatus} onChange={(e) => setIssueStatus(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white">
                  <option value="Clear">Clear (No Issues)</option>
                  <option value="Pending Review">Pending Review</option>
                  <option value="Issue Reported">Issue / Claim Reported</option>
                  <option value="Resolved">Resolved</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reconciliation Status</label>
                <select value={reconcilStatus} onChange={(e) => setReconcilStatus(e.target.value as any)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white">
                  <option value="Matched">Matched</option>
                  <option value="Pending Verification">Pending Verification</option>
                  <option value="Not Matched">Not Matched</option>
                  <option value="Disputed">Disputed</option>
                </select>
              </div>
            </div>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Invoice notes or remarks..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
            />
            <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={ledgerMatched}
                onChange={(e) => {
                  setLedgerMatched(e.target.checked);
                  if (e.target.checked) setReconcilStatus('Matched');
                }}
              />
              <span>Invoice amount and details matched with {supplier.name}&apos;s ledger.</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !isMatchedSum}
              className="px-5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {busy ? 'Saving...' : initial ? 'Update Invoice' : 'Save Purchase Invoice'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function SupplierPaymentModal({
  supplier,
  initial,
  currencySymbol = 'Rs.',
  onClose,
  onSaved,
}: {
  supplier: SupplierAccount;
  initial?: SupplierPayment | null;
  currencySymbol?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [paymentDate, setPaymentDate] = useState(initial?.payment_date || new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [method, setMethod] = useState<'Bank Transfer' | 'Cash'>(initial?.payment_method || 'Bank Transfer');
  const [reference, setReference] = useState(initial?.reference_number || '');
  const [notes, setNotes] = useState(initial?.notes || '');
  const [ledgerDeducted, setLedgerDeducted] = useState(Boolean(initial?.ledger_deducted));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const payload = {
        payment_date: paymentDate,
        amount: Number(amount),
        payment_method: method,
        reference_number: reference,
        notes,
        ledger_deducted: ledgerDeducted,
      };
      if (initial) {
        await apiFetch(`/api/suppliers/${supplier.id}/payments/${initial.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch(`/api/suppliers/${supplier.id}/payments`, { method: 'POST', body: JSON.stringify(payload) });
      }
      onSaved();
    } catch (e: any) {
      setErr(e.message || 'Failed to save payment');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-5 py-4 bg-navy-900 text-white flex justify-between items-center">
          <h3 className="font-semibold text-sm">{initial ? 'Edit Payment Record' : `Record Payment to ${supplier.name}`}</h3>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-sm">
          {err && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-xs">{err}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Payment Date *</label>
              <input type="date" required value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Amount ({currencySymbol}) *</label>
              <input type="number" required min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Payment Method *</label>
              <select value={method} onChange={(e) => setMethod(e.target.value as any)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cash">Cash</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Transaction / Ref # (Optional)</label>
              <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="HBL-99210..." className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Payment Notes</label>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs" />
          </div>
          <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2.5 cursor-pointer">
            <input type="checkbox" checked={ledgerDeducted} onChange={(e) => setLedgerDeducted(e.target.checked)} />
            <span>Payment amount has been deducted from {supplier.name}&apos;s ledger.</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer">
              {busy ? 'Saving...' : 'Save Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function derivePeriodLabel(periodType: 'Month' | 'Quarter' | 'Year', dateStr: string) {
  const dt = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
  if (Number.isNaN(dt.getTime())) return periodType;
  const year = dt.getFullYear();
  if (periodType === 'Year') return String(year);
  if (periodType === 'Quarter') {
    const q = Math.floor(dt.getMonth() / 3) + 1;
    return `Q${q} ${year}`;
  }
  return dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export function SupplierIncentiveModal({
  supplier,
  invoices,
  initial,
  currencySymbol = 'Rs.',
  onClose,
  onSaved,
}: {
  supplier: SupplierAccount;
  invoices: SupplierInvoice[];
  initial?: SupplierIncentive | null;
  currencySymbol?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [incentiveDate, setIncentiveDate] = useState(initial?.incentive_date || new Date().toISOString().slice(0, 10));
  const [periodType, setPeriodType] = useState<'Month' | 'Quarter' | 'Year'>(initial?.period_type || 'Month');
  const [periodStart, setPeriodStart] = useState(initial?.period_start || '');
  const [periodEnd, setPeriodEnd] = useState(initial?.period_end || '');
  const [linkedInvoiceId, setLinkedInvoiceId] = useState(initial?.linked_invoice_id ? String(initial.linked_invoice_id) : '');
  const [eligibleSales, setEligibleSales] = useState(initial ? String(initial.eligible_sales_snapshot) : '0');
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [reference, setReference] = useState(initial?.reference_number || '');
  const [status, setStatus] = useState<'Received' | 'Pending' | 'Adjusted in Account'>(initial?.status || 'Received');
  const [notes, setNotes] = useState(initial?.notes || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!periodStart && !periodEnd) return;
    apiFetch<{ eligible_upvc_pprc_sales: number }>(
      `/api/suppliers/${supplier.id}/incentives/eligible-preview?period_start=${periodStart}&period_end=${periodEnd}`
    )
      .then((r) => setEligibleSales(String(r.eligible_upvc_pprc_sales || 0)))
      .catch(() => {});
  }, [periodStart, periodEnd, supplier.id]);

  useEffect(() => {
    if (!linkedInvoiceId) return;
    const inv = invoices.find((i) => String(i.id) === linkedInvoiceId);
    if (inv) setEligibleSales(String(inv.upvc_pprc_amount || 0));
  }, [linkedInvoiceId, invoices]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const payload = {
        incentive_date: incentiveDate,
        period_type: periodType,
        period_label: derivePeriodLabel(periodType, incentiveDate),
        period_start: periodStart,
        period_end: periodEnd,
        linked_invoice_id: linkedInvoiceId ? Number(linkedInvoiceId) : null,
        eligible_sales_snapshot: Number(eligibleSales || 0),
        amount: Number(amount),
        reference_number: reference,
        status,
        notes,
      };
      if (initial) {
        await apiFetch(`/api/suppliers/${supplier.id}/incentives/${initial.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch(`/api/suppliers/${supplier.id}/incentives`, { method: 'POST', body: JSON.stringify(payload) });
      }
      onSaved();
    } catch (e: any) {
      setErr(e.message || 'Failed to save incentive');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="px-5 py-4 bg-navy-900 text-white flex justify-between items-center">
          <h3 className="font-semibold text-sm">{initial ? 'Edit Incentive Record' : `Record ${supplier.name} Incentive (uPVC & PPRC)`}</h3>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-sm">
          {err && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-xs">{err}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Incentive Date *</label>
              <input type="date" required value={incentiveDate} onChange={(e) => setIncentiveDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Incentive Amount ({currencySymbol}) *</label>
              <input type="number" required min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Incentive Period</label>
            <select value={periodType} onChange={(e) => setPeriodType(e.target.value as any)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="Month">Monthly</option>
              <option value="Quarter">Quarterly</option>
              <option value="Year">Annual</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Period Sales From (Optional)</label>
              <input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Period Sales To (Optional)</label>
              <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Link Specific Invoice (Optional)</label>
              <select value={linkedInvoiceId} onChange={(e) => setLinkedInvoiceId(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
                <option value="">-- Match by Period Dates --</option>
                {invoices.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.invoice_number} ({i.invoice_date})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Eligible uPVC/PPRC Sales</label>
              <input type="number" min="0" step="0.01" value={eligibleSales} onChange={(e) => setEligibleSales(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status *</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as any)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="Received">Received</option>
                <option value="Pending">Pending</option>
                <option value="Adjusted in Account">Adjusted in Account</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reference #</label>
              <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Credit note / transfer ref" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
          </div>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Incentive notes..." className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs" />
          <div className="text-[11px] bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 text-blue-900">
            Choosing <strong>Adjusted in Account</strong> automatically posts a separate Credit adjustment in the Supplier Ledger.
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer">
              {busy ? 'Saving...' : 'Save Incentive'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function SupplierAdjustmentModal({
  supplier,
  currencySymbol = 'Rs.',
  onClose,
  onSaved,
}: {
  supplier: SupplierAccount;
  currencySymbol?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [type, setType] = useState<'Credit' | 'Debit'>('Credit');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await apiFetch(`/api/suppliers/${supplier.id}/adjustments`, {
        method: 'POST',
        body: JSON.stringify({ adjustment_date: date, adjustment_type: type, amount: Number(amount), reference_number: reference, description, notes }),
      });
      onSaved();
    } catch (e: any) {
      setErr(e.message || 'Failed to save adjustment');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-5 py-4 bg-navy-900 text-white flex justify-between items-center">
          <h3 className="font-semibold text-sm">Record {supplier.name} Account Adjustment</h3>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-sm">
          {err && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-xs">{err}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
              <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Direction *</label>
              <select value={type} onChange={(e) => setType(e.target.value as any)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="Credit">Credit (Reduces Payable Balance)</option>
                <option value="Debit">Debit (Increases Payable Balance)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Amount ({currencySymbol}) *</label>
              <input type="number" required min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reference #</label>
              <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description *</label>
            <input type="text" required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g., Broken goods claim credit note" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-navy-900 text-white text-xs font-semibold cursor-pointer">
              {busy ? 'Saving...' : 'Post Adjustment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
