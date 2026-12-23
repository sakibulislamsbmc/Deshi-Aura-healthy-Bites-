import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { DailySale, ProductBreakdownRow, SaleLineItem } from '@/src/types';
import { formatBDTAscii, formatDateDisplay, getDhakaNowFormatted } from './dates';

const BRAND_TITLE = 'Deshi Aura - Healthy Bites';
const BRAND_SUBTITLE = 'Daily Sales & Accounting Report';

export interface ExportReportPayload {
  reportTitle: string;
  periodLabel: string;
  fileSlug: string;
  breakdown: ProductBreakdownRow[];
  totalQuantity: number;
  totalRevenue: number;
  dailySummaries?: DailySale[];
  rawItems?: SaleLineItem[];
  notes?: string;
}

function sanitizeFilename(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/-+/g, '-');
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Professional printable PDF report download */
export function exportReportPDF(payload: ExportReportPayload) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const generatedAt = getDhakaNowFormatted();

  // Forest green brand header band
  doc.setFillColor(20, 61, 43); // #143D2B
  doc.rect(0, 0, 210, 32, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(BRAND_TITLE, 14, 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`${BRAND_SUBTITLE}  |  ${payload.reportTitle}`, 14, 23);

  // Subtle orange accent rule
  doc.setFillColor(217, 107, 39); // #D96B27
  doc.rect(0, 32, 210, 2, 'F');

  // Metadata strip
  doc.setTextColor(30, 43, 36);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Period: ${payload.periodLabel}`, 14, 44);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(86, 101, 93);
  doc.text(`Generated on: ${generatedAt} (Asia/Dhaka)`, 14, 50);

  // KPI summary boxes
  const kpiY = 56;
  const boxW = 58;
  const boxH = 18;
  const gap = 4;

  // Box 1: Total Revenue
  doc.setFillColor(249, 247, 242);
  doc.setDrawColor(230, 224, 212);
  doc.roundedRect(14, kpiY, boxW, boxH, 2, 2, 'FD');
  doc.setFontSize(8);
  doc.setTextColor(86, 101, 93);
  doc.text('TOTAL REVENUE', 18, kpiY + 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(217, 107, 39);
  doc.text(formatBDTAscii(payload.totalRevenue), 18, kpiY + 13.5);

  // Box 2: Total Quantity
  doc.setFillColor(249, 247, 242);
  doc.roundedRect(14 + boxW + gap, kpiY, boxW, boxH, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(86, 101, 93);
  doc.text('TOTAL QUANTITY SOLD', 18 + boxW + gap, kpiY + 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(20, 61, 43);
  doc.text(`${payload.totalQuantity.toLocaleString('en-IN')} pcs`, 18 + boxW + gap, kpiY + 13.5);

  // Box 3: Products Sold
  doc.setFillColor(249, 247, 242);
  doc.roundedRect(14 + (boxW + gap) * 2, kpiY, boxW, boxH, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(86, 101, 93);
  doc.text('AVG PRICE / ITEM', 18 + (boxW + gap) * 2, kpiY + 6);
  const avg = payload.totalQuantity > 0 ? payload.totalRevenue / payload.totalQuantity : 0;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(20, 61, 43);
  doc.text(formatBDTAscii(avg), 18 + (boxW + gap) * 2, kpiY + 13.5);

  // Product Breakdown Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(20, 61, 43);
  doc.text('Product-Wise Sales Breakdown', 14, 84);

  const productRows = payload.breakdown.map((row, idx) => [
    String(idx + 1),
    row.productName,
    row.unitPriceDisplay.replace(/৳/g, 'BDT '),
    row.quantity.toLocaleString('en-IN'),
    formatBDTAscii(row.revenue),
    `${row.sharePercent.toFixed(1)}%`,
  ]);

  autoTable(doc, {
    startY: 88,
    head: [['#', 'Product Name', 'Unit Price', 'Qty Sold', 'Revenue', 'Share']],
    body:
      productRows.length > 0
        ? productRows
        : [['—', 'No sales recorded for this period', '—', '0', 'BDT 0', '0%']],
    foot: [
      [
        '',
        'TOTAL',
        '',
        payload.totalQuantity.toLocaleString('en-IN'),
        formatBDTAscii(payload.totalRevenue),
        '100%',
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [20, 61, 43], textColor: 255, fontStyle: 'bold', fontSize: 9 },
    footStyles: { fillColor: [235, 242, 238], textColor: [20, 61, 43], fontStyle: 'bold', fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [30, 43, 36] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', cellWidth: 20 },
    },
    margin: { left: 14, right: 14 },
  });

  let nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;

  // Optional notes for daily reports
  if (payload.notes && payload.notes.trim()) {
    nextY += 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(20, 61, 43);
    doc.text('Daily Notes:', 14, nextY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(86, 101, 93);
    const wrapped = doc.splitTextToSize(payload.notes, 180);
    doc.text(wrapped, 14, nextY + 5);
    nextY += 5 + wrapped.length * 4.5;
  }

  // Optional Daily Summary table for Weekly / Monthly / All History
  if (payload.dailySummaries && payload.dailySummaries.length > 1) {
    nextY += 10;
    if (nextY > 240) {
      doc.addPage();
      nextY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(20, 61, 43);
    doc.text('Daily Summary Breakdown', 14, nextY);

    const dailyRows = [...payload.dailySummaries]
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .map((s) => [
        formatDateDisplay(s.dateKey),
        String(s.productCount),
        s.totalItems.toLocaleString('en-IN'),
        s.bestSellerName || '—',
        formatBDTAscii(s.totalRevenue),
      ]);

    autoTable(doc, {
      startY: nextY + 4,
      head: [['Date', 'Products', 'Qty Sold', 'Best Seller', 'Revenue']],
      body: dailyRows,
      theme: 'striped',
      headStyles: { fillColor: [20, 61, 43], textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5, textColor: [30, 43, 36] },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        4: { halign: 'right' },
      },
      margin: { left: 14, right: 14 },
    });
  }

  // Footer on all pages
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(130, 140, 134);
    doc.text(
      `${BRAND_TITLE}  ·  ${payload.periodLabel}  ·  Page ${i} of ${totalPages}`,
      105,
      290,
      { align: 'center' },
    );
  }

  doc.save(`${sanitizeFilename(`deshi-aura-${payload.fileSlug}`)}.pdf`);
}

/** Detailed multi-sheet Excel (.xlsx) report */
export function exportReportExcel(payload: ExportReportPayload) {
  const wb = XLSX.utils.book_new();
  const generatedAt = getDhakaNowFormatted();

  // Sheet 1: Product Summary
  const summaryRows: Array<Array<string | number>> = [
    [BRAND_TITLE],
    [payload.reportTitle],
    ['Period', payload.periodLabel],
    ['Generated On (Asia/Dhaka)', generatedAt],
    ['Currency', 'BDT (৳)'],
    [],
    ['Product Name', 'Unit Price (BDT)', 'Quantity Sold', 'Product Revenue (BDT)', 'Revenue Share (%)'],
    ...payload.breakdown.map((row) => [
      row.productName,
      row.avgUnitPrice,
      row.quantity,
      row.revenue,
      row.sharePercent,
    ]),
    [],
    ['TOTAL', '', payload.totalQuantity, payload.totalRevenue, 100],
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 28 },
    { wch: 18 },
    { wch: 16 },
    { wch: 22 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Product Summary');

  // Sheet 2: Daily Summaries (if provided)
  if (payload.dailySummaries && payload.dailySummaries.length > 0) {
    const dailyRows: Array<Array<string | number>> = [
      ['Date (DD/MM/YYYY)', 'Products Sold', 'Total Quantity', 'Total Revenue (BDT)', 'Best Seller', 'Notes'],
      ...[...payload.dailySummaries]
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
        .map((s) => [
          formatDateDisplay(s.dateKey),
          s.productCount,
          s.totalItems,
          s.totalRevenue,
          s.bestSellerName || '',
          s.notes || '',
        ]),
    ];
    const wsDaily = XLSX.utils.aoa_to_sheet(dailyRows);
    wsDaily['!cols'] = [
      { wch: 18 },
      { wch: 14 },
      { wch: 16 },
      { wch: 20 },
      { wch: 22 },
      { wch: 36 },
    ];
    XLSX.utils.book_append_sheet(wb, wsDaily, 'Daily Totals');
  }

  // Sheet 3: Raw Sales Line Items
  if (payload.rawItems && payload.rawItems.length > 0) {
    const rawRows: Array<Array<string | number>> = [
      ['Date (DD/MM/YYYY)', 'Product ID', 'Product Name', 'Unit Price (BDT)', 'Quantity Sold', 'Subtotal (BDT)'],
      ...[...payload.rawItems]
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.productName.localeCompare(b.productName))
        .map((item) => [
          formatDateDisplay(item.dateKey),
          item.productId,
          item.productName,
          item.unitPrice,
          item.quantity,
          item.subtotal,
        ]),
    ];
    const wsRaw = XLSX.utils.aoa_to_sheet(rawRows);
    wsRaw['!cols'] = [
      { wch: 18 },
      { wch: 20 },
      { wch: 24 },
      { wch: 16 },
      { wch: 14 },
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(wb, wsRaw, 'Raw Line Items');
  }

  XLSX.writeFile(wb, `${sanitizeFilename(`deshi-aura-${payload.fileSlug}`)}.xlsx`);
}

function csvEscape(val: string | number): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Raw CSV export including brand metadata, line items, and totals */
export function exportReportCSV(payload: ExportReportPayload) {
  const generatedAt = getDhakaNowFormatted();
  const lines: string[] = [
    `Brand,${csvEscape(BRAND_TITLE)}`,
    `Report,${csvEscape(payload.reportTitle)}`,
    `Period,${csvEscape(payload.periodLabel)}`,
    `Generated On (Asia/Dhaka),${csvEscape(generatedAt)}`,
    '',
  ];

  if (payload.rawItems && payload.rawItems.length > 0) {
    lines.push('Date (DD/MM/YYYY),Product ID,Product Name,Unit Price (BDT),Quantity Sold,Product Revenue (BDT)');
    const sorted = [...payload.rawItems].sort(
      (a, b) => a.dateKey.localeCompare(b.dateKey) || a.productName.localeCompare(b.productName),
    );
    for (const item of sorted) {
      lines.push(
        [
          csvEscape(formatDateDisplay(item.dateKey)),
          csvEscape(item.productId),
          csvEscape(item.productName),
          item.unitPrice,
          item.quantity,
          item.subtotal,
        ].join(','),
      );
    }
  } else {
    lines.push('Product Name,Unit Price (BDT),Quantity Sold,Product Revenue (BDT),Share (%)');
    for (const row of payload.breakdown) {
      lines.push(
        [
          csvEscape(row.productName),
          row.avgUnitPrice,
          row.quantity,
          row.revenue,
          row.sharePercent,
        ].join(','),
      );
    }
  }

  lines.push('');
  lines.push(`TOTAL QUANTITY,${payload.totalQuantity}`);
  lines.push(`TOTAL REVENUE (BDT),${payload.totalRevenue}`);

  // Prepend UTF-8 BOM so Excel displays Bengali/currency symbols cleanly
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, `${sanitizeFilename(`deshi-aura-${payload.fileSlug}`)}.csv`);
}
