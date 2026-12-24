import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  Sun,
  Sunset,
  Layers,
  TrendingUp,
  TrendingDown,
  Wallet,
  Banknote,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  DailySale,
  ExpenseRecord,
  Language,
  PartnerDrawing,
  ReportTab,
  SaleLineItem,
} from '@/src/types';
import {
  formatBDT,
  formatCount,
  formatDateDisplay,
  formatShortDate,
  getDhakaNowFormatted,
  getDhakaToday,
  getMonthLabel,
  getMonthName,
  getMonthRange,
  getWeekdayShort,
  getWeekRange,
  shiftDateKey,
} from '@/src/lib/dates';
import {
  fetchAllLineItems,
  fetchDailySaleByDate,
  fetchLineItemsInRange,
} from '@/src/lib/salesService';
import {
  buildExpenseCategoryBreakdown,
  buildPartnerDrawingSummary,
  buildProductBreakdown,
  computeShiftSummary,
  sumExpensesInRange,
  sumSalesInRange,
} from '@/src/lib/analytics';
import {
  exportReportCSV,
  exportReportExcel,
  exportReportPDF,
  type ExportReportPayload,
} from '@/src/lib/exporters';
import { extractFriendlyErrorMessage } from '@/src/lib/firebase';
import { getDisplayProductName, getExpenseCategoryLabel, useTranslations } from '@/src/lib/i18n';
import { GlassIcon } from './GlassIcon';

interface ReportsViewProps {
  lang: Language;
  sales: DailySale[];
  expenses: ExpenseRecord[];
  drawings: PartnerDrawing[];
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function ReportsView({
  lang,
  sales,
  expenses,
  drawings,
  onNotify,
}: ReportsViewProps) {
  const t = useTranslations(lang);
  const today = getDhakaToday();
  const [initY, initM] = today.split('-').map(Number);

  const [tab, setTab] = useState<ReportTab>('daily');
  const [dailyDate, setDailyDate] = useState(today);
  const [weekAnchor, setWeekAnchor] = useState(today);
  const [selectedYear, setSelectedYear] = useState(initY);
  const [selectedMonth, setSelectedMonth] = useState(initM);

  const [loadingItems, setLoadingItems] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);
  const [items, setItems] = useState<SaleLineItem[]>([]);
  const [dailySummaryDoc, setDailySummaryDoc] = useState<DailySale | null>(null);

  const weekRange = useMemo(() => getWeekRange(weekAnchor), [weekAnchor]);
  const prevWeekStart = shiftDateKey(weekRange.start, -7);
  const prevWeekEnd = shiftDateKey(prevWeekStart, 6);

  const monthRange = useMemo(
    () => getMonthRange(selectedYear, selectedMonth),
    [selectedYear, selectedMonth],
  );

  const prevMonthInfo = useMemo(() => {
    const dt = new Date(Date.UTC(selectedYear, selectedMonth - 2, 1));
    return getMonthRange(dt.getUTCFullYear(), dt.getUTCMonth() + 1);
  }, [selectedYear, selectedMonth]);

  const activeRange = useMemo(() => {
    if (tab === 'daily') return { start: dailyDate, end: dailyDate };
    if (tab === 'weekly') return { start: weekRange.start, end: weekRange.end };
    return { start: monthRange.start, end: monthRange.end };
  }, [tab, dailyDate, weekRange, monthRange]);

  // Fetch exact line items for the active report period
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoadingItems(true);
      try {
        if (tab === 'daily') {
          const res = await fetchDailySaleByDate(dailyDate);
          if (cancelled) return;
          setDailySummaryDoc(res.summary);
          setItems(res.items);
        } else if (tab === 'weekly') {
          const res = await fetchLineItemsInRange(weekRange.start, weekRange.end);
          if (cancelled) return;
          setDailySummaryDoc(null);
          setItems(res);
        } else {
          const res = await fetchLineItemsInRange(monthRange.start, monthRange.end);
          if (cancelled) return;
          setDailySummaryDoc(null);
          setItems(res);
        }
      } catch (err) {
        if (!cancelled) {
          onNotify('error', extractFriendlyErrorMessage(err, t.errorLoad));
        }
      } finally {
        if (!cancelled) setLoadingItems(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, dailyDate, weekRange.start, weekRange.end, monthRange.start, monthRange.end]);

  const breakdown = useMemo(() => buildProductBreakdown(items), [items]);

  const periodExpenses = useMemo(
    () =>
      expenses
        .filter((e) => e.dateKey >= activeRange.start && e.dateKey <= activeRange.end)
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    [expenses, activeRange],
  );

  const periodDrawings = useMemo(
    () =>
      drawings
        .filter((d) => d.dateKey >= activeRange.start && d.dateKey <= activeRange.end)
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    [drawings, activeRange],
  );

  const expenseBreakdown = useMemo(
    () => buildExpenseCategoryBreakdown(periodExpenses),
    [periodExpenses],
  );

  const partnerDrawingsSummary = useMemo(
    () => buildPartnerDrawingSummary(periodDrawings),
    [periodDrawings],
  );

  const periodTotals = useMemo(() => {
    const revenue = Math.round(breakdown.reduce((sum, r) => sum + r.revenue, 0) * 100) / 100;
    const quantity = breakdown.reduce((sum, r) => sum + r.quantity, 0);
    const totalExpenses =
      Math.round(periodExpenses.reduce((sum, e) => sum + e.amount, 0) * 100) / 100;
    const totalDrawings =
      Math.round(periodDrawings.reduce((sum, d) => sum + d.amount, 0) * 100) / 100;
    const profit = Math.round((revenue - totalExpenses) * 100) / 100;
    const margin = revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0;
    const netCash = Math.round((profit - totalDrawings) * 100) / 100;
    return { revenue, quantity, totalExpenses, totalDrawings, profit, margin, netCash };
  }, [breakdown, periodExpenses, periodDrawings]);

  const periodSummaries = useMemo(() => {
    if (tab === 'daily') {
      return dailySummaryDoc ? [dailySummaryDoc] : [];
    }
    return sales
      .filter((s) => s.dateKey >= activeRange.start && s.dateKey <= activeRange.end)
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  }, [tab, dailySummaryDoc, sales, activeRange]);

  const shiftTotals = useMemo(
    () =>
      computeShiftSummary(
        tab === 'daily' ? (dailySummaryDoc ? [dailySummaryDoc] : []) : sales,
        expenses,
        activeRange.start,
        activeRange.end,
      ),
    [tab, dailySummaryDoc, sales, expenses, activeRange],
  );

  const comparisonProfit = useMemo(() => {
    if (tab === 'weekly') {
      const s = sumSalesInRange(sales, prevWeekStart, prevWeekEnd).revenue;
      const e = sumExpensesInRange(expenses, prevWeekStart, prevWeekEnd).amount;
      return { revenue: s, expenses: e, profit: Math.round((s - e) * 100) / 100 };
    }
    if (tab === 'monthly') {
      const s = sumSalesInRange(sales, prevMonthInfo.start, prevMonthInfo.end).revenue;
      const e = sumExpensesInRange(expenses, prevMonthInfo.start, prevMonthInfo.end).amount;
      return { revenue: s, expenses: e, profit: Math.round((s - e) * 100) / 100 };
    }
    return null;
  }, [tab, sales, expenses, prevWeekStart, prevWeekEnd, prevMonthInfo]);

  const chartSeries = useMemo(() => {
    if (tab === 'daily') return [];
    const byDateSales = new Map(periodSummaries.map((s) => [s.dateKey, s]));
    const byDateExp = new Map<string, number>();
    for (const e of periodExpenses) {
      byDateExp.set(e.dateKey, (byDateExp.get(e.dateKey) || 0) + e.amount);
    }
    const days = tab === 'weekly' ? weekRange.days : monthRange.days;
    return days.map((dk) => {
      const rev = byDateSales.get(dk)?.totalRevenue || 0;
      const exp = Math.round((byDateExp.get(dk) || 0) * 100) / 100;
      return {
        dateKey: dk,
        label: tab === 'weekly' ? `${getWeekdayShort(dk)} ${dk.slice(8)}` : dk.slice(8),
        revenue: rev,
        expenses: exp,
        profit: Math.round((rev - exp) * 100) / 100,
      };
    });
  }, [tab, periodSummaries, periodExpenses, weekRange.days, monthRange.days]);

  const periodTitle = useMemo(() => {
    if (tab === 'daily') return formatDateDisplay(dailyDate);
    if (tab === 'weekly')
      return `${formatDateDisplay(weekRange.start)} – ${formatDateDisplay(weekRange.end)}`;
    return getMonthLabel(selectedYear, selectedMonth, 'en');
  }, [tab, dailyDate, weekRange, selectedYear, selectedMonth]);

  const reportPayload: ExportReportPayload = useMemo(
    () => ({
      reportTitle:
        tab === 'daily'
          ? 'Daily Profit Audit Report'
          : tab === 'weekly'
            ? 'Weekly Profit Audit Report (Mon-Sun)'
            : 'Monthly Profit Audit Report',
      periodLabel: periodTitle,
      fileSlug:
        tab === 'daily'
          ? `daily-audit-${dailyDate}`
          : tab === 'weekly'
            ? `weekly-audit-${weekRange.start}-to-${weekRange.end}`
            : `monthly-audit-${selectedYear}-${String(selectedMonth).padStart(2, '0')}`,
      breakdown,
      totalQuantity: periodTotals.quantity,
      totalRevenue: periodTotals.revenue,
      totalExpenses: periodTotals.totalExpenses,
      totalDrawings: periodTotals.totalDrawings,
      expenseBreakdown,
      expensesList: periodExpenses,
      drawingsList: periodDrawings,
      dailySummaries: periodSummaries,
      rawItems: items,
      shiftSummary: {
        morningSales: shiftTotals.morningSales,
        morningExpenses: shiftTotals.morningExpenses,
        afternoonSales: shiftTotals.afternoonSales,
        afternoonExpenses: shiftTotals.afternoonExpenses,
      },
      notes: tab === 'daily' ? dailySummaryDoc?.notes : undefined,
    }),
    [
      tab,
      periodTitle,
      dailyDate,
      weekRange,
      selectedYear,
      selectedMonth,
      breakdown,
      periodTotals,
      expenseBreakdown,
      periodExpenses,
      periodDrawings,
      periodSummaries,
      items,
      shiftTotals,
      dailySummaryDoc,
    ],
  );

  async function handleExportAllHistory(format: 'pdf' | 'xlsx' | 'csv') {
    setExportingAll(true);
    try {
      const allItems = await fetchAllLineItems();
      const allBreakdown = buildProductBreakdown(allItems);
      const totalQty = allBreakdown.reduce((s, r) => s + r.quantity, 0);
      const totalRev = Math.round(allBreakdown.reduce((s, r) => s + r.revenue, 0) * 100) / 100;
      const totalExp = Math.round(expenses.reduce((s, e) => s + e.amount, 0) * 100) / 100;
      const totalDrw = Math.round(drawings.reduce((s, d) => s + d.amount, 0) * 100) / 100;
      const sortedDates = [...sales, ...expenses].map((s) => s.dateKey).sort();
      const periodLabel =
        sortedDates.length > 0
          ? `${formatDateDisplay(sortedDates[0])} – ${formatDateDisplay(sortedDates[sortedDates.length - 1])}`
          : 'All Records';
      const allShiftTotals = computeShiftSummary(sales, expenses, '2020-01-01', '2099-12-31');
      const payload: ExportReportPayload = {
        reportTitle: 'Complete Profit Audit History',
        periodLabel,
        fileSlug: `all-audit-history-${today}`,
        breakdown: allBreakdown,
        totalQuantity: totalQty,
        totalRevenue: totalRev,
        totalExpenses: totalExp,
        totalDrawings: totalDrw,
        expenseBreakdown: buildExpenseCategoryBreakdown(expenses),
        expensesList: expenses,
        drawingsList: drawings,
        dailySummaries: sales,
        rawItems: allItems,
        shiftSummary: {
          morningSales: allShiftTotals.morningSales,
          morningExpenses: allShiftTotals.morningExpenses,
          afternoonSales: allShiftTotals.afternoonSales,
          afternoonExpenses: allShiftTotals.afternoonExpenses,
        },
      };
      if (format === 'pdf') exportReportPDF(payload);
      else if (format === 'xlsx') exportReportExcel(payload);
      else exportReportCSV(payload);
      onNotify('success', `Exported complete profit audit (${format.toUpperCase()}).`);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setExportingAll(false);
    }
  }

  const yearOptions = useMemo(() => {
    const years = new Set<number>([initY - 1, initY, initY + 1]);
    for (const s of sales) {
      const y = Number(s.dateKey.slice(0, 4));
      if (y) years.add(y);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [initY, sales]);

  return (
    <div className="space-y-5">
      {/* Print-Only Branded Header */}
      <div className="print-only border-b-2 border-[#143D2B] pb-4 mb-5">
        <h1 className="font-display text-2xl font-bold text-[#143D2B]">{t.brandFull}</h1>
        <p className="text-sm text-[#56655D]">
          {reportPayload.reportTitle} · {periodTitle}
        </p>
        <p className="text-xs text-[#56655D] mt-1">
          {t.reportGeneratedOn}: {getDhakaNowFormatted()} (Asia/Dhaka)
        </p>
      </div>

      {/* Screen Header */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143D2B] tracking-tight">
            {t.reportsTitle}
          </h1>
          <p className="mt-1 text-sm text-[#56655D]">{t.reportsSubtitle}</p>
        </div>

        <div className="flex items-center gap-1 p-1 glass-seg rounded-2xl self-start">
          {(['daily', 'weekly', 'monthly'] as ReportTab[]).map((rTab) => (
            <button
              key={rTab}
              type="button"
              onClick={() => setTab(rTab)}
              className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                tab === rTab
                  ? 'glass-seg-active text-[#143D2B]'
                  : 'text-[#52645A] hover:text-[#143D2B]'
              }`}
            >
              {rTab === 'daily' ? t.tabDaily : rTab === 'weekly' ? t.tabWeekly : t.tabMonthly}
            </button>
          ))}
        </div>
      </section>

      {/* Period Picker & Export Buttons */}
      <section className="glass-card rounded-3xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div className="flex flex-wrap items-center gap-2.5">
          {tab === 'daily' && (
            <>
              <button
                type="button"
                onClick={() => setDailyDate(shiftDateKey(dailyDate, -1))}
                aria-label="Previous day"
                className="w-10 h-10 rounded-xl bg-white/70 border border-white/85 shadow-xs hover:bg-white flex items-center justify-center text-[#143D2B] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="date"
                value={dailyDate}
                onChange={(e) => e.target.value && setDailyDate(e.target.value)}
                className="min-h-[40px] rounded-xl bg-white/75 border border-white/85 px-3 text-sm font-mono text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
              />
              <button
                type="button"
                onClick={() => setDailyDate(shiftDateKey(dailyDate, 1))}
                aria-label="Next day"
                className="w-10 h-10 rounded-xl bg-white/70 border border-white/85 shadow-xs hover:bg-white flex items-center justify-center text-[#143D2B] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}

          {tab === 'weekly' && (
            <>
              <button
                type="button"
                onClick={() => setWeekAnchor(shiftDateKey(weekAnchor, -7))}
                aria-label="Previous week"
                className="w-10 h-10 rounded-xl bg-white/70 border border-white/85 shadow-xs hover:bg-white flex items-center justify-center text-[#143D2B] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="px-3.5 py-2 rounded-xl bg-white/65 border border-white/85 text-sm font-mono font-medium text-[#1A2921] tabular-nums">
                {formatShortDate(weekRange.start)} – {formatShortDate(weekRange.end)} ({weekRange.end.slice(0, 4)})
              </div>
              <button
                type="button"
                onClick={() => setWeekAnchor(shiftDateKey(weekAnchor, 7))}
                aria-label="Next week"
                className="w-10 h-10 rounded-xl bg-white/70 border border-white/85 shadow-xs hover:bg-white flex items-center justify-center text-[#143D2B] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}

          {tab === 'monthly' && (
            <>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                aria-label={t.monthLabel}
                className="min-h-[40px] rounded-xl bg-white/75 border border-white/85 px-3 text-sm font-medium text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
              >
                {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                  <option key={m} value={m}>
                    {getMonthName(m, lang)}
                  </option>
                ))}
              </select>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                aria-label={t.yearLabel}
                className="min-h-[40px] rounded-xl bg-white/75 border border-white/85 px-3 text-sm font-mono font-medium text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingItems}
            onClick={() => exportReportPDF(reportPayload)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl btn-3d-forest text-white text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{t.exportPdf}</span>
          </button>
          <button
            type="button"
            disabled={loadingItems}
            onClick={() => exportReportExcel(reportPayload)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/75 border border-white/85 shadow-xs text-[#143D2B] text-xs font-semibold hover:bg-white transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{t.exportExcel}</span>
          </button>
          <button
            type="button"
            disabled={loadingItems}
            onClick={() => exportReportCSV(reportPayload)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/75 border border-white/85 shadow-xs text-[#1A2921] text-xs font-semibold hover:bg-white transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.exportCsv}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/75 border border-white/85 shadow-xs text-[#1A2921] text-xs font-semibold hover:bg-white transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t.printReport}</span>
          </button>
        </div>
      </section>

      {/* Financial Audit KPI Strip */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5 print-card">
        <div className="glass-card rounded-3xl p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#52645A]">{t.totalRevenue}</p>
            <GlassIcon icon={TrendingUp} tone="emerald" size="xs" />
          </div>
          <p className="mt-2.5 font-mono text-xl sm:text-2xl font-bold text-[#143D2B] tabular-nums">
            {formatBDT(periodTotals.revenue)}
          </p>
          <p className="mt-1 text-[11px] text-[#52645A] font-mono tabular-nums">
            {formatCount(periodTotals.quantity)} {t.pieces}
          </p>
        </div>

        <div className="glass-card rounded-3xl p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#52645A]">{t.totalExpensesLabel}</p>
            <GlassIcon icon={TrendingDown} tone="crimson" size="xs" />
          </div>
          <p className="mt-2.5 font-mono text-xl sm:text-2xl font-bold text-red-700 tabular-nums">
            {formatBDT(periodTotals.totalExpenses)}
          </p>
          <p className="mt-1 text-[11px] text-[#52645A] font-mono tabular-nums">
            {periodExpenses.length} {lang === 'bn' ? 'টি এন্ট্রি' : 'entries'}
          </p>
        </div>

        <div className="col-span-2 md:col-span-1 glass-dark text-white rounded-3xl p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#EBF2EE]/85">{t.businessProfitLabel}</p>
            <GlassIcon icon={Wallet} tone="frost" size="xs" />
          </div>
          <p
            className={`mt-2.5 font-mono text-2xl font-bold tabular-nums ${
              periodTotals.profit >= 0 ? 'text-[#FCD36A]' : 'text-red-300'
            }`}
          >
            {formatBDT(periodTotals.profit)}
          </p>
          <p className="mt-1 text-[11px] text-[#EBF2EE]/80 font-mono tabular-nums">
            {t.profitMargin}: {periodTotals.margin.toFixed(1)}%
            {comparisonProfit
              ? ` · ${tab === 'weekly' ? t.weekComparison : t.monthComparison}: ${formatBDT(comparisonProfit.profit)}`
              : ''}
          </p>
        </div>

        <div className="glass-card rounded-3xl p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#52645A]">{t.totalDrawingsLabel}</p>
            <GlassIcon icon={Banknote} tone="orange" size="xs" />
          </div>
          <p className="mt-2.5 font-mono text-xl sm:text-2xl font-bold text-[#D96B27] tabular-nums">
            {formatBDT(periodTotals.totalDrawings)}
          </p>
          <p className="mt-1 text-[11px] text-[#52645A]">
            {lang === 'bn' ? 'প্রফিট থেকে আলাদা' : 'Excluded from profit'}
          </p>
        </div>

        <div className="glass-card rounded-3xl p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#52645A]">{t.netCashBalance}</p>
            <GlassIcon icon={Wallet} tone="sky" size="xs" />
          </div>
          <p
            className={`mt-2.5 font-mono text-xl sm:text-2xl font-bold tabular-nums ${
              periodTotals.netCash >= 0 ? 'text-[#143D2B]' : 'text-red-700'
            }`}
          >
            {formatBDT(periodTotals.netCash)}
          </p>
          <p className="mt-1 text-[11px] text-[#52645A]">
            {lang === 'bn' ? 'প্রফিট − উত্তোলন' : 'Profit − Drawings'}
          </p>
        </div>
      </section>

      {/* Morning / Afternoon / End-of-Day Shift Summary */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3.5 print-card">
        <div className="glass-card rounded-3xl p-4 flex items-start gap-3.5">
          <GlassIcon icon={Sun} tone="amber" size="md" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-[#143D2B]">{t.shiftMorning}</p>
            <div className="mt-2 space-y-1 text-xs font-mono tabular-nums">
              <div className="flex justify-between gap-2">
                <span className="text-[#52645A] font-sans">{t.revenueLabel}</span>
                <span className="font-semibold text-[#143D2B]">{formatBDT(shiftTotals.morningSales)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#52645A] font-sans">{t.expensesLabel}</span>
                <span className="font-semibold text-red-700">{formatBDT(shiftTotals.morningExpenses)}</span>
              </div>
              <div className="flex justify-between gap-2 pt-1 border-t border-[#143D2B]/10">
                <span className="text-[#143D2B] font-semibold font-sans">{t.profitLabel}</span>
                <span className={`font-bold ${shiftTotals.morningProfit >= 0 ? 'text-[#D96B27]' : 'text-red-700'}`}>
                  {formatBDT(shiftTotals.morningProfit)}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="glass-card rounded-3xl p-4 flex items-start gap-3.5">
          <GlassIcon icon={Sunset} tone="orange" size="md" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-[#143D2B]">{t.shiftAfternoon}</p>
            <div className="mt-2 space-y-1 text-xs font-mono tabular-nums">
              <div className="flex justify-between gap-2">
                <span className="text-[#52645A] font-sans">{t.revenueLabel}</span>
                <span className="font-semibold text-[#143D2B]">{formatBDT(shiftTotals.afternoonSales)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#52645A] font-sans">{t.expensesLabel}</span>
                <span className="font-semibold text-red-700">{formatBDT(shiftTotals.afternoonExpenses)}</span>
              </div>
              <div className="flex justify-between gap-2 pt-1 border-t border-[#143D2B]/10">
                <span className="text-[#143D2B] font-semibold font-sans">{t.profitLabel}</span>
                <span className={`font-bold ${shiftTotals.afternoonProfit >= 0 ? 'text-[#D96B27]' : 'text-red-700'}`}>
                  {formatBDT(shiftTotals.afternoonProfit)}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="glass-dark text-white rounded-3xl p-4 flex items-start gap-3.5">
          <GlassIcon icon={Layers} tone="frost" size="md" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-white">{t.shiftDayTotal}</p>
            <div className="mt-2 space-y-1 text-xs font-mono tabular-nums">
              <div className="flex justify-between gap-2">
                <span className="text-white/75 font-sans">{t.revenueLabel}</span>
                <span className="font-semibold text-white">{formatBDT(shiftTotals.totalSales)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-white/75 font-sans">{t.expensesLabel}</span>
                <span className="font-semibold text-red-200">{formatBDT(shiftTotals.totalExpenses)}</span>
              </div>
              <div className="flex justify-between gap-2 pt-1 border-t border-white/15">
                <span className="text-white font-semibold font-sans">{t.profitLabel}</span>
                <span className={`font-bold ${shiftTotals.totalProfit >= 0 ? 'text-[#FCD36A]' : 'text-red-300'}`}>
                  {formatBDT(shiftTotals.totalProfit)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Day-by-Day Chart (Weekly / Monthly) */}
      {tab !== 'daily' && (
        <section className="glass-card rounded-3xl p-5 print-card">
          <h2 className="font-display text-base font-semibold text-[#143D2B] mb-4">
            {t.dailyBreakdown} · {periodTitle}
          </h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(20,61,43,0.1)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#52645A' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#52645A' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(val: unknown, name: unknown) => [formatBDT(Number(val) || 0), String(name)]}
                  contentStyle={{ borderRadius: 16, border: '1px solid rgba(255,255,255,0.8)', background: 'rgba(255,255,255,0.9)', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="revenue" name={t.revenueLabel} fill="#143D2B" radius={[4, 4, 0, 0]} maxBarSize={18} />
                <Bar dataKey="expenses" name={t.expensesLabel} fill="#B91C1C" radius={[4, 4, 0, 0]} maxBarSize={18} />
                <Bar dataKey="profit" name={t.profitLabel} fill="#D96B27" radius={[4, 4, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Product Breakdown Table */}
      <section className="glass-card rounded-3xl overflow-hidden print-card">
        <div className="px-5 py-4 border-b border-[#143D2B]/10 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-[#143D2B]">
            {t.productBreakdown}
          </h2>
          <span className="text-xs text-[#52645A] font-mono tabular-nums">{periodTitle}</span>
        </div>

        {loadingItems ? (
          <div className="p-10 text-center text-sm text-[#56655D]">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#143D2B]" />
            Loading report...
          </div>
        ) : breakdown.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#56655D]">{t.noDataForPeriod}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E6E0D4] bg-[#F9F7F2]/60 text-left text-xs font-semibold text-[#56655D]">
                  <th className="py-3 px-5">{t.product}</th>
                  <th className="py-3 px-4 text-right">{t.unitPrice}</th>
                  <th className="py-3 px-4 text-right">{t.quantity}</th>
                  <th className="py-3 px-4 text-right">{t.revenueLabel}</th>
                  <th className="py-3 px-5 text-right hidden sm:table-cell">{t.sharePercent}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE0]">
                {breakdown.map((row) => (
                  <tr key={row.productId} className="hover:bg-[#F9F7F2]/50">
                    <td className="py-3.5 px-5 font-medium text-[#1E2B24]">
                      {getDisplayProductName(
                        { name: row.productName, nameBn: row.productNameBn },
                        lang,
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-[#56655D] tabular-nums whitespace-nowrap">
                      {row.unitPriceDisplay}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-[#1E2B24] tabular-nums">
                      {formatCount(row.quantity)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold text-[#143D2B] tabular-nums">
                      {formatBDT(row.revenue)}
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono text-[#56655D] tabular-nums hidden sm:table-cell">
                      {row.sharePercent.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#E6E0D4] bg-[#EBF2EE]/60 font-semibold text-[#143D2B]">
                  <td className="py-3.5 px-5">Total</td>
                  <td className="py-3.5 px-4" />
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    {formatCount(periodTotals.quantity)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    {formatBDT(periodTotals.revenue)}
                  </td>
                  <td className="py-3.5 px-5 text-right font-mono tabular-nums hidden sm:table-cell">
                    100%
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* Expense Breakdown & Itemized Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 print-card">
        <section className="lg:col-span-5 glass-card rounded-3xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#143D2B]/10 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#143D2B]">
              {t.expenseBreakdown}
            </h2>
            <span className="font-mono text-xs font-bold text-red-700 tabular-nums">
              {formatBDT(periodTotals.totalExpenses)}
            </span>
          </div>
          {expenseBreakdown.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#52645A]">
              {t.noExpensesForPeriod}
            </div>
          ) : (
            <table className="w-full text-sm">
              <tbody className="divide-y divide-[#143D2B]/6">
                {expenseBreakdown.map((row) => (
                  <tr key={row.category}>
                    <td className="py-3 px-5 text-[#1A2921]">
                      {lang === 'bn' ? row.labelBn : row.labelEn}
                      <span className="text-xs text-[#52645A] ml-1.5">({row.count})</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-red-700 tabular-nums">
                      {formatBDT(row.amount)}
                    </td>
                    <td className="py-3 px-5 text-right font-mono text-xs text-[#52645A] tabular-nums">
                      {row.sharePercent.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="lg:col-span-7 glass-card rounded-3xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#143D2B]/10 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#143D2B]">
              {t.itemizedExpenses} ({periodExpenses.length})
            </h2>
          </div>
          {periodExpenses.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#56655D]">
              {t.noExpensesForPeriod}
            </div>
          ) : (
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E6E0D4] bg-[#F9F7F2]/60 text-left text-xs font-semibold text-[#56655D]">
                    <th className="py-2.5 px-4">{t.dateLabel}</th>
                    <th className="py-2.5 px-3">{t.expenseTitleLabel}</th>
                    <th className="py-2.5 px-4 text-right">{t.expensesLabel}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEAE0]">
                  {periodExpenses.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2.5 px-4 font-mono text-xs text-[#56655D] whitespace-nowrap">
                        {formatDateDisplay(e.dateKey)}
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-medium text-[#1E2B24]">{e.title}</p>
                        <p className="text-[11px] text-[#56655D]">
                          {getExpenseCategoryLabel(e.category, lang)}
                          {e.vendor ? ` · ${e.vendor}` : ''} · {e.partnerName}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold text-red-700 tabular-nums whitespace-nowrap">
                        {formatBDT(e.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Partner Personal Drawings in Period */}
      {periodDrawings.length > 0 && (
        <section className="glass-card rounded-3xl overflow-hidden print-card">
          <div className="px-5 py-4 border-b border-[#143D2B]/10 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#143D2B]">
              {t.partnerDrawingsBreakdown}
            </h2>
            <span className="font-mono text-sm font-bold text-[#D96B27] tabular-nums">
              {formatBDT(periodTotals.totalDrawings)}
            </span>
          </div>
          <div className="p-4 flex flex-wrap gap-4 border-b border-[#143D2B]/8 bg-[#FDF1E8]/45">
            {partnerDrawingsSummary.map((row) => (
              <div key={row.partnerId} className="text-xs">
                <span className="text-[#52645A]">{row.partnerName}:</span>{' '}
                <strong className="font-mono text-[#D96B27] tabular-nums">
                  {formatBDT(row.amount)}
                </strong>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-[#143D2B]/6">
                {periodDrawings.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5 px-5 font-mono text-xs text-[#52645A] whitespace-nowrap">
                      {formatDateDisplay(d.dateKey)}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-[#1A2921]">{d.partnerName}</td>
                    <td className="py-2.5 px-4 text-xs text-[#52645A]">{d.reason || '—'}</td>
                    <td className="py-2.5 px-5 text-right font-mono font-semibold text-[#D96B27] tabular-nums">
                      {formatBDT(d.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Export Complete History Strip */}
      <section className="glass-card rounded-3xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-3">
          <GlassIcon icon={Database} tone="violet" size="sm" />
          <div>
            <p className="text-sm font-semibold text-[#143D2B]">{t.exportAllHistory}</p>
            <p className="text-xs text-[#52645A] font-mono tabular-nums">
              {sales.length} sales days · {expenses.length} expenses · {drawings.length} drawings
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingAll || (sales.length === 0 && expenses.length === 0)}
            onClick={() => handleExportAllHistory('pdf')}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white/75 border border-white/85 shadow-xs text-xs font-semibold text-[#143D2B] hover:bg-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {exportingAll ? '...' : 'All PDF'}
          </button>
          <button
            type="button"
            disabled={exportingAll || (sales.length === 0 && expenses.length === 0)}
            onClick={() => handleExportAllHistory('xlsx')}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white/75 border border-white/85 shadow-xs text-xs font-semibold text-[#143D2B] hover:bg-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {exportingAll ? '...' : 'All Excel'}
          </button>
          <button
            type="button"
            disabled={exportingAll || (sales.length === 0 && expenses.length === 0)}
            onClick={() => handleExportAllHistory('csv')}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white/75 border border-white/85 shadow-xs text-xs font-semibold text-[#143D2B] hover:bg-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {exportingAll ? '...' : 'All CSV'}
          </button>
        </div>
      </section>
    </div>
  );
}
