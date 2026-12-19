import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet } from 'lucide-react';
import { apiFetch, downloadWithAuth } from '../api';
import { exportReportPdf } from '../pdfExport';
import { Brand, CompanySettings, Customer } from '../types';

interface Props {
  company: CompanySettings;
}

const REPORT_TYPES = [
  { id: 'brand-sales', label: 'Brand-wise Sales' },
  { id: 'product-sales', label: 'Product-wise Sales' },
  { id: 'customer-sales', label: 'Customer-wise Sales' },
  { id: 'invoices', label: 'Total Invoices' },
  { id: 'quotations', label: 'Quotation History' },
  { id: 'brand-comparison', label: 'Brand Price Comparisons' },
  { id: 'price-list-history', label: 'Price List History' },
  { id: 'price-changes', label: 'Product Price Changes' },
  { id: 'outstanding', label: 'Customer Outstanding Balances' },
  { id: 'discounted-prices', label: 'Discounted Selling Prices' },
];

export default function ReportsPage({ company }: Props) {
  const [activeReport, setActiveReport] = useState('brand-sales');
  const [brands, setBrands] = useState<Brand[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [brandFilter, setBrandFilter] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [title, setTitle] = useState('');
  const [rows, setRows] = useState<Array<Record<string, any>>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      apiFetch<{ brands: Brand[] }>('/api/catalog/brands', { signal: controller.signal }),
      apiFetch<{ customers: Customer[] }>('/api/customers', { signal: controller.signal }),
    ])
      .then(([bRes, cRes]) => {
        if (controller.signal.aborted) return;
        setBrands(bRes.brands);
        setCustomers(cRes.customers);
      })
      .catch((err: any) => {
        if (err?.name !== 'AbortError') setError(err.message);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams();
    if (brandFilter) params.set('brand_id', brandFilter);
    if (customerFilter) params.set('customer_id', customerFilter);
    apiFetch<{ title: string; rows: any[] }>(`/api/reports/${activeReport}?${params.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setTitle(res.title);
        setRows(res.rows);
      })
      .catch((err: any) => {
        if (err?.name !== 'AbortError') setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [activeReport, brandFilter, customerFilter]);

  const columns = useMemo(() => (rows.length > 0 ? Object.keys(rows[0]) : []), [rows]);

  function handleExportExcel() {
    const params = new URLSearchParams({ report_type: activeReport });
    if (brandFilter) params.set('brand_id', brandFilter);
    if (customerFilter) params.set('customer_id', customerFilter);
    downloadWithAuth(`/api/reports/export-excel?${params.toString()}`);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-navy-800" />
            Reports &amp; Analytics
          </h1>
          <p className="text-sm text-slate-500">
            Export sales, brand comparisons, historical price shifts, and discounted price sheets to Excel or PDF.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 px-3.5 py-2 rounded-lg text-sm font-medium cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            Export Excel
          </button>
          <button
            onClick={() => exportReportPdf(title, rows, company.company_name)}
            className="inline-flex items-center gap-1.5 bg-navy-800 hover:bg-navy-900 text-white px-3.5 py-2 rounded-lg text-sm font-medium cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export PDF
          </button>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>}

      {/* Report Selector Tabs */}
      <div className="flex flex-wrap gap-2 bg-white p-3 rounded-xl border border-slate-200">
        {REPORT_TYPES.map((r) => (
          <button
            key={r.id}
            onClick={() => setActiveReport(r.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
              activeReport === r.id ? 'bg-navy-800 text-white' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* Optional Filters for Discounted Prices / Price Changes */}
      {(activeReport === 'discounted-prices' || activeReport === 'price-changes') && (
        <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap gap-3 items-center">
          <span className="text-xs font-semibold uppercase text-slate-500">Filters:</span>
          <select
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
          >
            <option value="">All Brands</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {activeReport === 'discounted-prices' && (
            <select
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="">Default Brand Discounts</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  Customer Rates: {c.company_name || c.name}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* Report Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          <span className="text-xs text-slate-500">{rows.length} rows</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-navy-900 text-white text-xs uppercase">
              <tr>
                {columns.map((c) => (
                  <th key={c} className="px-4 py-3 text-left whitespace-nowrap">
                    {c.replace(/_/g, ' ')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={Math.max(columns.length, 1)} className="px-4 py-8 text-center text-slate-400">
                    Generating report...
                  </td>
                </tr>
              ) : rows.length > 0 ? (
                rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {columns.map((c) => (
                      <td key={c} className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                        {row[c] === null || row[c] === undefined ? '-' : String(row[c])}
                      </td>
                    ))}
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={1} className="px-4 py-8 text-center text-slate-400">
                    No records found for this report.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
