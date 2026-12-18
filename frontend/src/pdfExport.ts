import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CompanySettings } from './types';

function money(val: number, symbol = 'Rs.') {
  return `${symbol} ${Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function drawSummaryRows(
  doc: jsPDF,
  rows: Array<{ label: string; value: string; bold?: boolean; fontSize?: number }>,
  startY: number
): number {
  let y = startY;
  if (y > 730) {
    doc.addPage();
    y = 50;
  }

  // Calculate the widest formatted amount so labels never collide with values
  let maxValWidth = 90;
  for (const r of rows) {
    doc.setFont('helvetica', r.bold ? 'bold' : 'normal');
    doc.setFontSize(r.fontSize || 10);
    maxValWidth = Math.max(maxValWidth, doc.getTextWidth(r.value));
  }
  const labelX = 555 - maxValWidth - 18;

  for (const r of rows) {
    doc.setFont('helvetica', r.bold ? 'bold' : 'normal');
    doc.setFontSize(r.fontSize || 10);
    doc.setTextColor(15, 23, 42);
    doc.text(r.label, labelX, y, { align: 'right' });
    doc.text(r.value, 555, y, { align: 'right' });
    y += r.fontSize && r.fontSize >= 12 ? 19 : 16;
  }
  return y;
}

/**
 * Generates Customer Invoice PDF.
 * CRITICAL BUSINESS RULE: NEVER shows discount percentage or discount amount.
 * Shows ONLY: Product Name, Quantity, Final Discounted Unit Price, Total Amount.
 */
export function exportInvoicePdf(
  invoice: {
    invoice_number: string;
    invoice_date: string;
    due_date?: string;
    customer_name: string;
    customer_company?: string;
    customer_phone?: string;
    customer_address?: string;
    customer_city?: string;
    brand_name: string;
    grand_total: number;
    paid_amount: number;
    payment_status: string;
    notes?: string;
  },
  items: Array<{
    product_name: string;
    unit: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>,
  company: CompanySettings
) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const sym = company.currency_symbol || 'Rs.';

  // Header Navy Bar
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, 595, 90, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.setFont('helvetica', 'bold');
  doc.text(company.company_name || 'ALHRSH Billing & Quotation System', 40, 38, { maxWidth: 380 });

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(company.tagline || 'Sanitary & Electrical Solutions', 40, 55, { maxWidth: 380 });
  doc.text(`${company.address || ''}  |  ${company.phone || ''}  |  ${company.email || ''}`, 40, 71, { maxWidth: 380 });

  doc.setFontSize(20);
  doc.setFont('helvetica', 'bold');
  doc.text('INVOICE', 555, 42, { align: 'right' });
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`#${invoice.invoice_number}`, 555, 60, { align: 'right' });
  doc.text(`Date: ${invoice.invoice_date}`, 555, 75, { align: 'right' });

  // Bill To & Invoice Meta
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('BILL TO:', 40, 118);
  doc.setFont('helvetica', 'normal');
  doc.text(invoice.customer_company || invoice.customer_name, 40, 134);
  if (invoice.customer_company && invoice.customer_name) {
    doc.text(`Attn: ${invoice.customer_name}`, 40, 148);
  }
  doc.text([invoice.customer_address, invoice.customer_city].filter(Boolean).join(', ') || '-', 40, 162);
  if (invoice.customer_phone) doc.text(`Phone: ${invoice.customer_phone}`, 40, 176);

  doc.setFont('helvetica', 'bold');
  doc.text('DETAILS:', 380, 118);
  doc.setFont('helvetica', 'normal');
  doc.text(`Brand: ${invoice.brand_name}`, 380, 134);
  doc.text(`Status: ${invoice.payment_status}`, 380, 148);
  if (invoice.due_date) doc.text(`Due Date: ${invoice.due_date}`, 380, 162);
  if (company.tax_number) doc.text(`Tax / NTN: ${company.tax_number}`, 380, 176);

  // Strict Customer Columns: NO discount % or discount amount!
  autoTable(doc, {
    startY: 198,
    head: [['#', 'Product Name', 'Unit', 'Qty', 'Unit Price', 'Total Amount']],
    body: items.map((it, idx) => [
      idx + 1,
      it.product_name,
      it.unit,
      it.quantity,
      money(it.unit_price, sym),
      money(it.line_total, sym),
    ]),
    theme: 'grid',
    headStyles: { fillColor: [18, 45, 82], textColor: 255, fontStyle: 'bold', fontSize: 9.5 },
    styles: { fontSize: 9, cellPadding: 6, textColor: [15, 23, 42] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 32 },
      3: { halign: 'right', cellWidth: 50 },
      4: { halign: 'right', cellWidth: 95 },
      5: { halign: 'right', cellWidth: 105 },
    },
  });

  const summaryRows: Array<{ label: string; value: string; bold?: boolean; fontSize?: number }> = [
    { label: 'Grand Total:', value: money(invoice.grand_total, sym), bold: true, fontSize: 12 },
  ];
  if (invoice.paid_amount > 0) {
    const bal = Math.max(0, invoice.grand_total - invoice.paid_amount);
    summaryRows.push({ label: 'Paid Amount:', value: money(invoice.paid_amount, sym), bold: false, fontSize: 9.5 });
    summaryRows.push({ label: 'Balance Due:', value: money(bal, sym), bold: true, fontSize: 10 });
  }
  const afterSummaryY = drawSummaryRows(doc, summaryRows, (doc as any).lastAutoTable.finalY + 20);

  if (invoice.notes) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(`Notes: ${invoice.notes}`, 40, afterSummaryY + 10, { maxWidth: 515 });
  }

  if (company.invoice_footer_note) {
    if (afterSummaryY > 750) {
      doc.addPage();
    }
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(company.invoice_footer_note, 297, 800, { align: 'center', maxWidth: 515 });
  }

  doc.save(`${invoice.invoice_number}.pdf`);
}

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Prints Customer Invoice using a clean isolated iframe document so fixed
 * React overlays / scroll containers never freeze or clip during print.
 */
export function printInvoiceHtml(
  invoice: {
    invoice_number: string;
    invoice_date: string;
    due_date?: string;
    customer_name: string;
    customer_company?: string;
    customer_phone?: string;
    customer_address?: string;
    customer_city?: string;
    brand_name: string;
    grand_total: number;
    paid_amount: number;
    payment_status: string;
    notes?: string;
  },
  items: Array<{
    product_name: string;
    unit: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>,
  company: CompanySettings
) {
  const sym = company.currency_symbol || 'Rs.';
  const addrCity = [invoice.customer_address, invoice.customer_city].filter(Boolean).join(', ');
  const balanceDue = Math.max(0, Number(invoice.grand_total || 0) - Number(invoice.paid_amount || 0));

  const rowsHtml = items
    .map(
      (it, idx) => `
      <tr>
        <td class="num center">${idx + 1}</td>
        <td class="name">${escapeHtml(it.product_name)}</td>
        <td class="center">${escapeHtml(it.unit)}</td>
        <td class="right">${Number(it.quantity)}</td>
        <td class="right">${escapeHtml(money(it.unit_price, sym))}</td>
        <td class="right bold">${escapeHtml(money(it.line_total, sym))}</td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Invoice ${escapeHtml(invoice.invoice_number)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0b1f3a;
      padding-bottom: 14px;
      margin-bottom: 18px;
    }
    .company-name { font-size: 22px; font-weight: 700; color: #0b1f3a; margin: 0; }
    .tagline { font-size: 12px; color: #475569; margin: 3px 0 0; }
    .meta-line { font-size: 11px; color: #64748b; margin: 4px 0 0; }
    .inv-title { font-size: 22px; font-weight: 700; color: #0b1f3a; text-align: right; letter-spacing: 0.5px; }
    .inv-meta { font-size: 12px; color: #475569; text-align: right; margin-top: 3px; }
    .inv-num { font-size: 14px; font-weight: 700; color: #1e293b; text-align: right; margin-top: 4px; }
    .info-grid {
      display: flex;
      justify-content: space-between;
      gap: 20px;
      margin-bottom: 18px;
      font-size: 13px;
    }
    .label { font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 4px; }
    .cust-name { font-weight: 700; font-size: 14px; color: #0f172a; }
    .cust-sub { font-size: 12px; color: #475569; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    thead { display: table-header-group; }
    thead th {
      background: #0b1f3a;
      color: #ffffff;
      font-size: 11px;
      text-transform: uppercase;
      padding: 8px 10px;
      border: 1px solid #0b1f3a;
    }
    tbody td {
      padding: 7px 10px;
      border: 1px solid #cbd5e1;
      vertical-align: top;
    }
    tr { page-break-inside: avoid; break-inside: avoid; }
    .center { text-align: center; }
    .right { text-align: right; white-space: nowrap; }
    .bold { font-weight: 700; }
    .name { font-weight: 500; }
    .totals-wrap { display: flex; justify-content: flex-end; margin-top: 16px; }
    .totals-box { width: 290px; font-size: 13px; }
    .total-row { display: flex; justify-content: space-between; padding: 4px 0; }
    .grand-row {
      display: flex;
      justify-content: space-between;
      border-top: 2px solid #0b1f3a;
      padding-top: 8px;
      margin-top: 4px;
      font-weight: 700;
      font-size: 15px;
      color: #0b1f3a;
    }
    .notes { margin-top: 14px; padding-top: 10px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #475569; }
    .footer { margin-top: 18px; padding-top: 12px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 11px; color: #64748b; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="company-name">${escapeHtml(company.company_name)}</h1>
      ${company.tagline ? `<p class="tagline">${escapeHtml(company.tagline)}</p>` : ''}
      ${company.address || company.phone ? `<p class="meta-line">${escapeHtml([company.address, company.phone].filter(Boolean).join(' • '))}</p>` : ''}
      ${company.tax_number ? `<p class="meta-line">Tax / NTN: ${escapeHtml(company.tax_number)}</p>` : ''}
    </div>
    <div>
      <div class="inv-title">INVOICE</div>
      <div class="inv-num">#${escapeHtml(invoice.invoice_number)}</div>
      <div class="inv-meta">Date: ${escapeHtml(invoice.invoice_date)}</div>
      <div class="inv-meta">Brand: ${escapeHtml(invoice.brand_name)}</div>
    </div>
  </div>

  <div class="info-grid">
    <div>
      <div class="label">Bill To</div>
      <div class="cust-name">${escapeHtml(invoice.customer_company || invoice.customer_name)}</div>
      ${invoice.customer_company && invoice.customer_name ? `<div class="cust-sub">Attn: ${escapeHtml(invoice.customer_name)}</div>` : ''}
      ${addrCity ? `<div class="cust-sub">${escapeHtml(addrCity)}</div>` : ''}
      ${invoice.customer_phone ? `<div class="cust-sub">Phone: ${escapeHtml(invoice.customer_phone)}</div>` : ''}
    </div>
    <div style="text-align:right">
      <div class="label">Payment Status</div>
      <div class="cust-name">${escapeHtml(invoice.payment_status)}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="center" style="width:36px">#</th>
        <th style="text-align:left">Product Name</th>
        <th class="center" style="width:70px">Unit</th>
        <th class="right" style="width:70px">Qty</th>
        <th class="right" style="width:115px">Unit Price</th>
        <th class="right" style="width:125px">Total Amount</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="totals-wrap">
    <div class="totals-box">
      <div class="grand-row">
        <span>Grand Total:</span>
        <span>${escapeHtml(money(invoice.grand_total, sym))}</span>
      </div>
      ${
        invoice.paid_amount > 0
          ? `<div class="total-row"><span>Paid Amount:</span><span>${escapeHtml(money(invoice.paid_amount, sym))}</span></div>
             <div class="total-row bold"><span>Balance Due:</span><span>${escapeHtml(money(balanceDue, sym))}</span></div>`
          : ''
      }
    </div>
  </div>

  ${invoice.notes ? `<div class="notes"><strong>Notes:</strong> ${escapeHtml(invoice.notes)}</div>` : ''}
  ${company.invoice_footer_note ? `<div class="footer">${escapeHtml(company.invoice_footer_note)}</div>` : ''}
</body>
</html>`;

  const existing = document.getElementById('alhrsh-print-frame');
  if (existing) existing.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'alhrsh-print-frame';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '0';
  iframe.style.width = '794px';
  iframe.style.height = '1123px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 500);
  };

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    cleanup();
    window.print();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const win = iframe.contentWindow;
  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    try {
      win.onafterprint = cleanup;
      win.focus();
      win.print();
      setTimeout(cleanup, 60000);
    } catch {
      cleanup();
      window.print();
    }
  };

  setTimeout(triggerPrint, 80);
}

export function exportQuotationPdf(
  quotation: {
    quotation_number: string;
    created_at: string;
    valid_until?: string;
    customer_name: string;
    customer_company?: string;
    customer_phone?: string;
    customer_address?: string;
    brand_name: string;
    price_list_name: string;
    grand_total: number;
    notes?: string;
  },
  items: Array<{
    product_name: string;
    brand_name?: string;
    unit: string;
    quantity: number;
    discounted_unit_price: number;
    line_total: number;
  }>,
  company: CompanySettings
) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const sym = company.currency_symbol || 'Rs.';

  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, 595, 90, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.setFont('helvetica', 'bold');
  doc.text(company.company_name || 'ALHRSH Billing & Quotation System', 40, 38, { maxWidth: 380 });

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(company.tagline || 'Sanitary & Electrical Solutions', 40, 55, { maxWidth: 380 });
  doc.text(`${company.address || ''}  |  ${company.phone || ''}`, 40, 71, { maxWidth: 380 });

  doc.setFontSize(19);
  doc.setFont('helvetica', 'bold');
  doc.text('QUOTATION', 555, 42, { align: 'right' });
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`#${quotation.quotation_number}`, 555, 60, { align: 'right' });
  doc.text(`Date: ${quotation.created_at.slice(0, 10)}`, 555, 75, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('PREPARED FOR:', 40, 118);
  doc.setFont('helvetica', 'normal');
  doc.text(quotation.customer_company || quotation.customer_name, 40, 134);
  if (quotation.customer_phone) doc.text(`Phone: ${quotation.customer_phone}`, 40, 148);
  if (quotation.customer_address) doc.text(quotation.customer_address, 40, 162);

  doc.setFont('helvetica', 'bold');
  doc.text('QUOTATION INFO:', 370, 118);
  doc.setFont('helvetica', 'normal');
  doc.text(`Brand: ${quotation.brand_name}`, 370, 134);
  doc.text(`Price List: ${quotation.price_list_name}`, 370, 148);
  if (quotation.valid_until) doc.text(`Valid Until: ${quotation.valid_until}`, 370, 162);

  autoTable(doc, {
    startY: 188,
    head: [['#', 'Product Description', 'Unit', 'Qty', 'Unit Rate', 'Total Amount']],
    body: items.map((it, idx) => [
      idx + 1,
      it.brand_name && it.brand_name !== quotation.brand_name ? `${it.product_name} (${it.brand_name})` : it.product_name,
      it.unit,
      it.quantity,
      money(it.discounted_unit_price, sym),
      money(it.line_total, sym),
    ]),
    theme: 'grid',
    headStyles: { fillColor: [18, 45, 82], textColor: 255, fontStyle: 'bold', fontSize: 9.5 },
    styles: { fontSize: 9, cellPadding: 6 },
    columnStyles: {
      0: { halign: 'center', cellWidth: 32 },
      3: { halign: 'right', cellWidth: 50 },
      4: { halign: 'right', cellWidth: 95 },
      5: { halign: 'right', cellWidth: 105 },
    },
  });

  const afterSummaryY = drawSummaryRows(
    doc,
    [{ label: 'Estimated Grand Total:', value: money(quotation.grand_total, sym), bold: true, fontSize: 12 }],
    (doc as any).lastAutoTable.finalY + 22
  );

  if (quotation.notes) {
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(`Notes: ${quotation.notes}`, 40, afterSummaryY + 10, { maxWidth: 515 });
  }

  if (company.quotation_footer_note) {
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(company.quotation_footer_note, 297, 800, { align: 'center', maxWidth: 515 });
  }

  doc.save(`${quotation.quotation_number}.pdf`);
}

export function exportReportPdf(title: string, rows: Array<Record<string, any>>, companyName = 'ALHRSH Billing & Quotation System') {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, 842, 64, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text(`${companyName} — ${title}`, 36, 36);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generated: ${new Date().toLocaleString()}`, 806, 36, { align: 'right' });

  if (!rows.length) {
    doc.setTextColor(30, 41, 59);
    doc.text('No records found for this report.', 36, 100);
    doc.save(`ALHRSH_${title.replace(/\s+/g, '_')}.pdf`);
    return;
  }

  const headers = Object.keys(rows[0]);
  const prettyHeaders = headers.map((h) => h.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
  const body = rows.map((r) => headers.map((h) => (r[h] === null || r[h] === undefined ? '-' : String(r[h]))));

  autoTable(doc, {
    startY: 82,
    head: [prettyHeaders],
    body,
    theme: 'striped',
    headStyles: { fillColor: [18, 45, 82], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 4.5 },
  });

  doc.save(`ALHRSH_${title.replace(/\s+/g, '_')}.pdf`);
}
