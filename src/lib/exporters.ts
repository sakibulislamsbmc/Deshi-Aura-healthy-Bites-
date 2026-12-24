import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type {
  DailySale,
  ExpenseCategoryBreakdownRow,
  ExpenseRecord,
  PartnerDrawing,
  ProductBreakdownRow,
  SaleLineItem,
} from '@/src/types';
import { formatBDTAscii, formatDateDisplay, getDhakaNowFormatted } from './dates';
import { getExpenseCategoryLabel } from './i18n';

const BRAND_TITLE = 'Deshi Aura - Healthy Bites';
const BRAND_SUBTITLE = 'Sales, Expenses & Profit Audit Report';

export interface ExportReportPayload {
  reportTitle: string;
  periodLabel: string;
  fileSlug: string;
  breakdown: ProductBreakdownRow[];
  totalQuantity: number;
  totalRevenue: number;
  totalExpenses?: number;
  totalDrawings?: number;
  expenseBreakdown?: ExpenseCategoryBreakdownRow[];
  expensesList?: ExpenseRecord[];
  drawingsList?: PartnerDrawing[];
  dailySummaries?: DailySale[];
  rawItems?: SaleLineItem[];
  shiftSummary?: {
    morningSales: number;
    morningExpenses: number;
    afternoonSales: number;
    afternoonExpenses: number;
  };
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

/** Professional printable PDF profit audit report */
export function exportReportPDF(payload: ExportReportPayload) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const generatedAt = getDhakaNowFormatted();
  const totalExpenses = payload.totalExpenses ?? 0;
  const totalDrawings = payload.totalDrawings ?? 0;
  const businessProfit = Math.round((payload.totalRevenue - totalExpenses) * 100) / 100;
  const netCash = Math.round((businessProfit - totalDrawings) * 100) / 100;

  // Forest green brand header
  doc.setFillColor(20, 61, 43);
  doc.rect(0, 0, 210, 32, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(BRAND_TITLE, 14, 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`${BRAND_SUBTITLE}  |  ${payload.reportTitle}`, 14, 23);

  doc.setFillColor(217, 107, 39);
  doc.rect(0, 32, 210, 2, 'F');

  doc.setTextColor(30, 43, 36);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Period: ${payload.periodLabel}`, 14, 44);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(86, 101, 93);
  doc.text(`Generated on: ${generatedAt} (Asia/Dhaka)`, 14, 50);

  // 4-box Financial Audit KPI Strip
  const kpiY = 56;
  const boxW = 43.5;
  const boxH = 18;
  const gap = 2.6;

  const boxes = [
    { label: 'TOTAL SALES', value: formatBDTAscii(payload.totalRevenue), color: [20, 61, 43] as [number, number, number] },
    { label: 'EXPENSES', value: formatBDTAscii(totalExpenses), color: [185, 28, 28] as [number, number, number] },
    {
      label: 'PROFIT',
      value: formatBDTAscii(businessProfit),
      color: businessProfit >= 0 ? ([217, 107, 39] as [number, number, number]) : ([185, 28, 28] as [number, number, number]),
    },
    { label: 'NET CASH', value: formatBDTAscii(netCash), color: [20, 61, 43] as [number, number, number] },
  ];

  boxes.forEach((b, i) => {
    const x = 14 + i * (boxW + gap);
    doc.setFillColor(249, 247, 242);
    doc.setDrawColor(230, 224, 212);
    doc.roundedRect(x, kpiY, boxW, boxH, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(86, 101, 93);
    doc.text(b.label, x + 3.5, kpiY + 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(b.color[0], b.color[1], b.color[2]);
    doc.text(b.value, x + 3.5, kpiY + 13.5);
  });

  if (totalDrawings > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(86, 101, 93);
    doc.text(
      `Partner Personal Drawings (excluded from business profit): ${formatBDTAscii(totalDrawings)}   |   Total Items Sold: ${payload.totalQuantity.toLocaleString('en-IN')} pcs`,
      14,
      80,
    );
  }

  let nextY = totalDrawings > 0 ? 88 : 84;

  // Optional Morning / Afternoon Shift Summary
  if (payload.shiftSummary) {
    const ss = payload.shiftSummary;
    const mProfit = ss.morningSales - ss.morningExpenses;
    const aProfit = ss.afternoonSales - ss.afternoonExpenses;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(20, 61, 43);
    doc.text('Shift-Wise Summary (Morning & Afternoon)', 14, nextY);
    autoTable(doc, {
      startY: nextY + 3,
      head: [['Shift', 'Sales', 'Expenses', 'Profit']],
      body: [
        ['Morning Shift', formatBDTAscii(ss.morningSales), formatBDTAscii(ss.morningExpenses), formatBDTAscii(mProfit)],
        ['Afternoon Shift', formatBDTAscii(ss.afternoonSales), formatBDTAscii(ss.afternoonExpenses), formatBDTAscii(aProfit)],
      ],
      foot: [['END OF DAY TOTAL', formatBDTAscii(ss.morningSales + ss.afternoonSales), formatBDTAscii(ss.morningExpenses + ss.afternoonExpenses), formatBDTAscii(mProfit + aProfit)]],
      theme: 'grid',
      headStyles: { fillColor: [20, 61, 43], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
      footStyles: { fillColor: [235, 242, 238], textColor: [20, 61, 43], fontStyle: 'bold', fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5, textColor: [30, 43, 36] },
      columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
      margin: { left: 14, right: 14 },
    });
    nextY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 28) + 8;
  }

  // Product Breakdown
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(20, 61, 43);
  doc.text('Product-Wise Sales Breakdown', 14, nextY);

  const productRows = payload.breakdown.map((row, idx) => [
    String(idx + 1),
    row.productName,
    row.unitPriceDisplay.replace(/৳/g, 'BDT '),
    row.quantity.toLocaleString('en-IN'),
    formatBDTAscii(row.revenue),
    `${row.sharePercent.toFixed(1)}%`,
  ]);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['#', 'Product Name', 'Unit Price', 'Qty Sold', 'Sales Revenue', 'Share']],
    body: productRows.length > 0 ? productRows : [['—', 'No sales recorded for this period', '—', '0', 'BDT 0', '0%']],
    foot: [['', 'TOTAL', '', payload.totalQuantity.toLocaleString('en-IN'), formatBDTAscii(payload.totalRevenue), '100%']],
    theme: 'grid',
    headStyles: { fillColor: [20, 61, 43], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
    footStyles: { fillColor: [235, 242, 238], textColor: [20, 61, 43], fontStyle: 'bold', fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 43, 36] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', cellWidth: 18 },
    },
    margin: { left: 14, right: 14 },
  });

  nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 28;

  // Expense Category Breakdown Table
  if (payload.expenseBreakdown && payload.expenseBreakdown.length > 0) {
    nextY += 9;
    if (nextY > 240) {
      doc.addPage();
      nextY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(20, 61, 43);
    doc.text('Expenses by Category', 14, nextY);

    autoTable(doc, {
      startY: nextY + 3,
      head: [['Category', 'Entries', 'Amount', 'Share']],
      body: payload.expenseBreakdown.map((row) => [
        row.labelEn,
        String(row.count),
        formatBDTAscii(row.amount),
        `${row.sharePercent.toFixed(1)}%`,
      ]),
      foot: [['TOTAL EXPENSES', String(payload.expensesList?.length ?? ''), formatBDTAscii(totalExpenses), '100%']],
      theme: 'grid',
      headStyles: { fillColor: [185, 28, 28], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
      footStyles: { fillColor: [254, 242, 242], textColor: [153, 27, 27], fontStyle: 'bold', fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5, textColor: [30, 43, 36] },
      columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right', cellWidth: 18 } },
      margin: { left: 14, right: 14 },
    });
    nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 28;
  }

  // Itemized Expenses Table
  if (payload.expensesList && payload.expensesList.length > 0) {
    nextY += 9;
    if (nextY > 235) {
      doc.addPage();
      nextY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(20, 61, 43);
    doc.text('Itemized Expense Audit', 14, nextY);

    autoTable(doc, {
      startY: nextY + 3,
      head: [['Date', 'Shift', 'Category', 'Description', 'By', 'Amount']],
      body: [...payload.expensesList]
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
        .map((e) => [
          formatDateDisplay(e.dateKey),
          e.shift === 'afternoon' ? 'Afternoon' : 'Morning',
          getExpenseCategoryLabel(e.category, 'en'),
          e.vendor ? `${e.title} (${e.vendor})` : e.title,
          e.partnerName,
          formatBDTAscii(e.amount),
        ]),
      theme: 'striped',
      headStyles: { fillColor: [20, 61, 43], textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 8, textColor: [30, 43, 36] },
      columnStyles: { 5: { halign: 'right' } },
      margin: { left: 14, right: 14 },
    });
    nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 28;
  }

  // Partner Drawings Table
  if (payload.drawingsList && payload.drawingsList.length > 0) {
    nextY += 9;
    if (nextY > 240) {
      doc.addPage();
      nextY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(20, 61, 43);
    doc.text('Partner Personal Withdrawals', 14, nextY);

    autoTable(doc, {
      startY: nextY + 3,
      head: [['Date', 'Partner', 'Reason / Note', 'Amount']],
      body: [...payload.drawingsList]
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
        .map((d) => [formatDateDisplay(d.dateKey), d.partnerName, d.reason || '—', formatBDTAscii(d.amount)]),
      foot: [['', 'TOTAL DRAWINGS', '', formatBDTAscii(totalDrawings)]],
      theme: 'striped',
      headStyles: { fillColor: [217, 107, 39], textColor: 255, fontSize: 8 },
      footStyles: { fillColor: [253, 241, 232], textColor: [184, 85, 24], fontStyle: 'bold', fontSize: 8 },
      bodyStyles: { fontSize: 8, textColor: [30, 43, 36] },
      columnStyles: { 3: { halign: 'right' } },
      margin: { left: 14, right: 14 },
    });
    nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 24;
  }

  // Daily Summary Breakdown (with Expenses & Profit per day!)
  if (payload.dailySummaries && payload.dailySummaries.length > 1) {
    nextY += 9;
    if (nextY > 235) {
      doc.addPage();
      nextY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(20, 61, 43);
    doc.text('Day-by-Day Sales, Expenses & Profit', 14, nextY);

    const expByDate = new Map<string, number>();
    for (const e of payload.expensesList || []) {
      expByDate.set(e.dateKey, (expByDate.get(e.dateKey) || 0) + e.amount);
    }

    autoTable(doc, {
      startY: nextY + 3,
      head: [['Date', 'Qty', 'Sales', 'Expenses', 'Profit']],
      body: [...payload.dailySummaries]
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
        .map((s) => {
          const dayExp = expByDate.get(s.dateKey) || 0;
          return [
            formatDateDisplay(s.dateKey),
            s.totalItems.toLocaleString('en-IN'),
            formatBDTAscii(s.totalRevenue),
            formatBDTAscii(dayExp),
            formatBDTAscii(s.totalRevenue - dayExp),
          ];
        }),
      theme: 'striped',
      headStyles: { fillColor: [20, 61, 43], textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5, textColor: [30, 43, 36] },
      columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
      margin: { left: 14, right: 14 },
    });
  }

  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(130, 140, 134);
    doc.text(`${BRAND_TITLE}  ·  ${payload.periodLabel}  ·  Page ${i} of ${totalPages}`, 105, 290, { align: 'center' });
  }

  doc.save(`${sanitizeFilename(`deshi-aura-${payload.fileSlug}`)}.pdf`);
}

/** Detailed multi-sheet Excel (.xlsx) profit audit report */
export function exportReportExcel(payload: ExportReportPayload) {
  const wb = XLSX.utils.book_new();
  const generatedAt = getDhakaNowFormatted();
  const totalExpenses = payload.totalExpenses ?? 0;
  const totalDrawings = payload.totalDrawings ?? 0;
  const businessProfit = Math.round((payload.totalRevenue - totalExpenses) * 100) / 100;
  const netCash = Math.round((businessProfit - totalDrawings) * 100) / 100;

  // Sheet 1: Financial Summary & Products
  const summaryRows: Array<Array<string | number>> = [
    [BRAND_TITLE],
    [payload.reportTitle],
    ['Period', payload.periodLabel],
    ['Generated On (Asia/Dhaka)', generatedAt],
    ['Currency', 'BDT'],
    [],
    ['FINANCIAL SUMMARY', 'Amount (BDT)'],
    ['Total Sales', payload.totalRevenue],
    ['Total Business Expenses', totalExpenses],
    ['Business Profit (Sales - Expenses)', businessProfit],
    ['Partner Personal Drawings', totalDrawings],
    ['Net Cash in Hand (Profit - Drawings)', netCash],
    ['Total Items Sold (pcs)', payload.totalQuantity],
    ...(payload.shiftSummary
      ? [
          [],
          ['SHIFT BREAKDOWN', 'Sales (BDT)', 'Expenses (BDT)', 'Profit (BDT)'],
          [
            'Morning Shift',
            payload.shiftSummary.morningSales,
            payload.shiftSummary.morningExpenses,
            Math.round((payload.shiftSummary.morningSales - payload.shiftSummary.morningExpenses) * 100) / 100,
          ],
          [
            'Afternoon Shift',
            payload.shiftSummary.afternoonSales,
            payload.shiftSummary.afternoonExpenses,
            Math.round((payload.shiftSummary.afternoonSales - payload.shiftSummary.afternoonExpenses) * 100) / 100,
          ],
          [
            'End of Day Total',
            Math.round((payload.shiftSummary.morningSales + payload.shiftSummary.afternoonSales) * 100) / 100,
            Math.round((payload.shiftSummary.morningExpenses + payload.shiftSummary.afternoonExpenses) * 100) / 100,
            Math.round(
              (payload.shiftSummary.morningSales +
                payload.shiftSummary.afternoonSales -
                payload.shiftSummary.morningExpenses -
                payload.shiftSummary.afternoonExpenses) *
                100,
            ) / 100,
          ],
        ]
      : []),
    [],
    ['Product Name', 'Unit Price (BDT)', 'Quantity Sold', 'Product Revenue (BDT)', 'Revenue Share (%)'],
    ...payload.breakdown.map((row) => [
      row.productName,
      row.avgUnitPrice,
      row.quantity,
      row.revenue,
      row.sharePercent,
    ]),
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 34 }, { wch: 18 }, { wch: 16 }, { wch: 22 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Profit Summary');

  // Sheet 2: Expenses
  if (payload.expensesList && payload.expensesList.length > 0) {
    const expRows: Array<Array<string | number>> = [
      ['Date (DD/MM/YYYY)', 'Shift', 'Category', 'Description', 'Shop / Vendor', 'Amount (BDT)', 'Recorded By', 'Notes'],
      ...[...payload.expensesList]
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
        .map((e) => [
          formatDateDisplay(e.dateKey),
          e.shift === 'afternoon' ? 'Afternoon' : 'Morning',
          getExpenseCategoryLabel(e.category, 'en'),
          e.title,
          e.vendor || '',
          e.amount,
          e.partnerName,
          e.notes || '',
        ]),
      [],
      ['TOTAL EXPENSES', '', '', '', totalExpenses],
    ];
    const wsExp = XLSX.utils.aoa_to_sheet(expRows);
    wsExp['!cols'] = [{ wch: 16 }, { wch: 22 }, { wch: 28 }, { wch: 20 }, { wch: 14 }, { wch: 22 }, { wch: 28 }];
    XLSX.utils.book_append_sheet(wb, wsExp, 'Expenses');
  }

  // Sheet 3: Partner Drawings
  if (payload.drawingsList && payload.drawingsList.length > 0) {
    const drawRows: Array<Array<string | number>> = [
      ['Date (DD/MM/YYYY)', 'Partner Name', 'Amount (BDT)', 'Reason', 'Recorded By'],
      ...[...payload.drawingsList]
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
        .map((d) => [formatDateDisplay(d.dateKey), d.partnerName, d.amount, d.reason || '', d.recordedByName]),
      [],
      ['TOTAL DRAWINGS', '', totalDrawings],
    ];
    const wsDraw = XLSX.utils.aoa_to_sheet(drawRows);
    wsDraw['!cols'] = [{ wch: 16 }, { wch: 24 }, { wch: 14 }, { wch: 28 }, { wch: 24 }];
    XLSX.utils.book_append_sheet(wb, wsDraw, 'Partner Drawings');
  }

  // Sheet 4: Raw Sales Line Items
  if (payload.rawItems && payload.rawItems.length > 0) {
    const rawRows: Array<Array<string | number>> = [
      ['Date (DD/MM/YYYY)', 'Shift', 'Product ID', 'Product Name', 'Unit Price (BDT)', 'Quantity Sold', 'Subtotal (BDT)'],
      ...[...payload.rawItems]
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.productName.localeCompare(b.productName))
        .map((item) => [
          formatDateDisplay(item.dateKey),
          item.shift === 'afternoon' ? 'Afternoon' : 'Morning',
          item.productId,
          item.productName,
          item.unitPrice,
          item.quantity,
          item.subtotal,
        ]),
    ];
    const wsRaw = XLSX.utils.aoa_to_sheet(rawRows);
    wsRaw['!cols'] = [{ wch: 16 }, { wch: 12 }, { wch: 20 }, { wch: 24 }, { wch: 16 }, { wch: 14 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, wsRaw, 'Sales Line Items');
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

/** Raw CSV export including Sales, Expenses, Profit, and Partner Drawings */
export function exportReportCSV(payload: ExportReportPayload) {
  const generatedAt = getDhakaNowFormatted();
  const totalExpenses = payload.totalExpenses ?? 0;
  const totalDrawings = payload.totalDrawings ?? 0;
  const businessProfit = Math.round((payload.totalRevenue - totalExpenses) * 100) / 100;
  const netCash = Math.round((businessProfit - totalDrawings) * 100) / 100;

  const lines: string[] = [
    `Brand,${csvEscape(BRAND_TITLE)}`,
    `Report,${csvEscape(payload.reportTitle)}`,
    `Period,${csvEscape(payload.periodLabel)}`,
    `Generated On (Asia/Dhaka),${csvEscape(generatedAt)}`,
    `Total Sales (BDT),${payload.totalRevenue}`,
    `Total Expenses (BDT),${totalExpenses}`,
    `Business Profit (BDT),${businessProfit}`,
    `Partner Drawings (BDT),${totalDrawings}`,
    `Net Cash (BDT),${netCash}`,
    `Total Quantity,${payload.totalQuantity}`,
    ...(payload.shiftSummary
      ? [
          `Morning Sales (BDT),${payload.shiftSummary.morningSales}`,
          `Morning Expenses (BDT),${payload.shiftSummary.morningExpenses}`,
          `Afternoon Sales (BDT),${payload.shiftSummary.afternoonSales}`,
          `Afternoon Expenses (BDT),${payload.shiftSummary.afternoonExpenses}`,
        ]
      : []),
    '',
  ];

  if (payload.rawItems && payload.rawItems.length > 0) {
    lines.push('SALES LINE ITEMS');
    lines.push('Date (DD/MM/YYYY),Shift,Product ID,Product Name,Unit Price (BDT),Quantity Sold,Subtotal (BDT)');
    for (const item of [...payload.rawItems].sort((a, b) => a.dateKey.localeCompare(b.dateKey))) {
      lines.push([
        csvEscape(formatDateDisplay(item.dateKey)),
        csvEscape(item.shift === 'afternoon' ? 'Afternoon' : 'Morning'),
        csvEscape(item.productId),
        csvEscape(item.productName),
        item.unitPrice,
        item.quantity,
        item.subtotal,
      ].join(','));
    }
    lines.push('');
  }

  if (payload.expensesList && payload.expensesList.length > 0) {
    lines.push('EXPENSES');
    lines.push('Date (DD/MM/YYYY),Shift,Category,Description,Vendor,Amount (BDT),Recorded By');
    for (const e of [...payload.expensesList].sort((a, b) => a.dateKey.localeCompare(b.dateKey))) {
      lines.push([
        csvEscape(formatDateDisplay(e.dateKey)),
        csvEscape(e.shift === 'afternoon' ? 'Afternoon' : 'Morning'),
        csvEscape(getExpenseCategoryLabel(e.category, 'en')),
        csvEscape(e.title),
        csvEscape(e.vendor || ''),
        e.amount,
        csvEscape(e.partnerName),
      ].join(','));
    }
    lines.push('');
  }

  if (payload.drawingsList && payload.drawingsList.length > 0) {
    lines.push('PARTNER DRAWINGS');
    lines.push('Date (DD/MM/YYYY),Partner Name,Amount (BDT),Reason,Recorded By');
    for (const d of [...payload.drawingsList].sort((a, b) => a.dateKey.localeCompare(b.dateKey))) {
      lines.push([
        csvEscape(formatDateDisplay(d.dateKey)),
        csvEscape(d.partnerName),
        d.amount,
        csvEscape(d.reason || ''),
        csvEscape(d.recordedByName),
      ].join(','));
    }
  }

  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, `${sanitizeFilename(`deshi-aura-${payload.fileSlug}`)}.csv`);
}
