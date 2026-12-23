import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  Loader2,
  Database,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DailySale, Language, ReportTab, SaleLineItem } from '@/src/types';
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
import { buildProductBreakdown, sumSalesInRange } from '@/src/lib/analytics';
import {
  exportReportCSV,
  exportReportExcel,
  exportReportPDF,
  type ExportReportPayload,
} from '@/src/lib/exporters';
import { extractFriendlyErrorMessage } from '@/src/lib/firebase';
import { getDisplayProductName, useTranslations } from '@/src/lib/i18n';

interface ReportsViewProps {
  lang: Language;
  sales: DailySale[];
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function ReportsView({ lang, sales, onNotify }: ReportsViewProps) {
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

  const periodTotals = useMemo(() => {
    const revenue = Math.round(breakdown.reduce((sum, r) => sum + r.revenue, 0) * 100) / 100;
    const quantity = breakdown.reduce((sum, r) => sum + r.quantity, 0);
    return { revenue, quantity };
  }, [breakdown]);

  const bestSeller = breakdown[0] || null;

  const periodSummaries = useMemo(() => {
    if (tab === 'daily') {
      return dailySummaryDoc ? [dailySummaryDoc] : [];
    }
    const start = tab === 'weekly' ? weekRange.start : monthRange.start;
    const end = tab === 'weekly' ? weekRange.end : monthRange.end;
    return sales
      .filter((s) => s.dateKey >= start && s.dateKey <= end)
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  }, [tab, dailySummaryDoc, sales, weekRange, monthRange]);

  const comparisonTotals = useMemo(() => {
    if (tab === 'weekly') {
      return sumSalesInRange(sales, prevWeekStart, prevWeekEnd);
    }
    if (tab === 'monthly') {
      return sumSalesInRange(sales, prevMonthInfo.start, prevMonthInfo.end);
    }
    return null;
  }, [tab, sales, prevWeekStart, prevWeekEnd, prevMonthInfo]);

  const comparisonDelta = useMemo(() => {
    if (!comparisonTotals || comparisonTotals.revenue <= 0) return null;
    const diff = periodTotals.revenue - comparisonTotals.revenue;
    const pct = (diff / comparisonTotals.revenue) * 100;
    return { diff, pct };
  }, [comparisonTotals, periodTotals.revenue]);

  const chartSeries = useMemo(() => {
    if (tab === 'daily') return [];
    const byDate = new Map(periodSummaries.map((s) => [s.dateKey, s]));
    const days = tab === 'weekly' ? weekRange.days : monthRange.days;
    return days.map((dk) => {
      const found = byDate.get(dk);
      return {
        dateKey: dk,
        label: tab === 'weekly' ? `${getWeekdayShort(dk)} ${dk.slice(8)}` : dk.slice(8),
        revenue: found ? found.totalRevenue : 0,
        items: found ? found.totalItems : 0,
      };
    });
  }, [tab, periodSummaries, weekRange.days, monthRange.days]);

  const periodTitle = useMemo(() => {
    if (tab === 'daily') return formatDateDisplay(dailyDate);
    if (tab === 'weekly') return `${formatDateDisplay(weekRange.start)} – ${formatDateDisplay(weekRange.end)}`;
    return getMonthLabel(selectedYear, selectedMonth, 'en');
  }, [tab, dailyDate, weekRange, selectedYear, selectedMonth]);

  const reportPayload: ExportReportPayload = useMemo(
    () => ({
      reportTitle:
        tab === 'daily'
          ? 'Daily Sales Report'
          : tab === 'weekly'
            ? 'Weekly Sales Report (Mon-Sun)'
            : 'Monthly Sales Report',
      periodLabel: periodTitle,
      fileSlug:
        tab === 'daily'
          ? `daily-${dailyDate}`
          : tab === 'weekly'
            ? `weekly-${weekRange.start}-to-${weekRange.end}`
            : `monthly-${selectedYear}-${String(selectedMonth).padStart(2, '0')}`,
      breakdown,
      totalQuantity: periodTotals.quantity,
      totalRevenue: periodTotals.revenue,
      dailySummaries: periodSummaries,
      rawItems: items,
      notes: tab === 'daily' ? dailySummaryDoc?.notes : undefined,
    }),
    [tab, periodTitle, dailyDate, weekRange, selectedYear, selectedMonth, breakdown, periodTotals, periodSummaries, items, dailySummaryDoc],
  );

  async function handleExportAllHistory(format: 'pdf' | 'xlsx' | 'csv') {
    setExportingAll(true);
    try {
      const allItems = await fetchAllLineItems();
      const allBreakdown = buildProductBreakdown(allItems);
      const totalQty = allBreakdown.reduce((s, r) => s + r.quantity, 0);
      const totalRev = Math.round(allBreakdown.reduce((s, r) => s + r.revenue, 0) * 100) / 100;
      const sortedDates = [...sales].map((s) => s.dateKey).sort();
      const periodLabel =
        sortedDates.length > 0
          ? `${formatDateDisplay(sortedDates[0])} – ${formatDateDisplay(sortedDates[sortedDates.length - 1])}`
          : 'All Records';
      const payload: ExportReportPayload = {
        reportTitle: 'Complete Sales History Report',
        periodLabel,
        fileSlug: `all-history-${today}`,
        breakdown: allBreakdown,
        totalQuantity: totalQty,
        totalRevenue: totalRev,
        dailySummaries: sales,
        rawItems: allItems,
      };
      if (format === 'pdf') exportReportPDF(payload);
      else if (format === 'xlsx') exportReportExcel(payload);
      else exportReportCSV(payload);
      onNotify('success', `Exported complete sales history (${format.toUpperCase()}).`);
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
          <p className="mt-1 text-sm text-[#56655D]">
            {t.reportsSubtitle}
          </p>
        </div>

        {/* Report Tab Switch */}
        <div className="flex items-center gap-1 p-1 bg-[#F1EDE4] rounded-xl self-start">
          {(['daily', 'weekly', 'monthly'] as ReportTab[]).map((rTab) => (
            <button
              key={rTab}
              type="button"
              onClick={() => setTab(rTab)}
              className={`min-h-[40px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                tab === rTab
                  ? 'bg-white text-[#143D2B] shadow-xs'
                  : 'text-[#56655D] hover:text-[#143D2B]'
              }`}
            >
              {rTab === 'daily' ? t.tabDaily : rTab === 'weekly' ? t.tabWeekly : t.tabMonthly}
            </button>
          ))}
        </div>
      </section>

      {/* Period Picker & Export Buttons */}
      <section className="bg-white rounded-2xl border border-[#E6E0D4] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        {/* Picker by Tab */}
        <div className="flex flex-wrap items-center gap-2.5">
          {tab === 'daily' && (
            <>
              <button
                type="button"
                onClick={() => setDailyDate(shiftDateKey(dailyDate, -1))}
                aria-label="Previous day"
                className="w-10 h-10 rounded-xl border border-[#E6E0D4] hover:bg-[#F9F7F2] flex items-center justify-center text-[#143D2B] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="date"
                value={dailyDate}
                onChange={(e) => e.target.value && setDailyDate(e.target.value)}
                className="min-h-[40px] rounded-xl border border-[#E6E0D4] px-3 text-sm font-mono text-[#1E2B24] focus:outline-none focus:border-[#143D2B]"
              />
              <button
                type="button"
                onClick={() => setDailyDate(shiftDateKey(dailyDate, 1))}
                aria-label="Next day"
                className="w-10 h-10 rounded-xl border border-[#E6E0D4] hover:bg-[#F9F7F2] flex items-center justify-center text-[#143D2B] cursor-pointer"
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
                className="w-10 h-10 rounded-xl border border-[#E6E0D4] hover:bg-[#F9F7F2] flex items-center justify-center text-[#143D2B] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="px-3.5 py-2 rounded-xl border border-[#E6E0D4] bg-[#F9F7F2]/60 text-sm font-mono font-medium text-[#1E2B24] tabular-nums">
                {formatShortDate(weekRange.start)} – {formatShortDate(weekRange.end)} ({weekRange.end.slice(0, 4)})
              </div>
              <button
                type="button"
                onClick={() => setWeekAnchor(shiftDateKey(weekAnchor, 7))}
                aria-label="Next week"
                className="w-10 h-10 rounded-xl border border-[#E6E0D4] hover:bg-[#F9F7F2] flex items-center justify-center text-[#143D2B] cursor-pointer"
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
                className="min-h-[40px] rounded-xl border border-[#E6E0D4] bg-white px-3 text-sm font-medium text-[#1E2B24] focus:outline-none focus:border-[#143D2B]"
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
                className="min-h-[40px] rounded-xl border border-[#E6E0D4] bg-white px-3 text-sm font-mono font-medium text-[#1E2B24] focus:outline-none focus:border-[#143D2B]"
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

        {/* Export Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingItems}
            onClick={() => exportReportPDF(reportPayload)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#143D2B] text-white text-xs font-semibold hover:bg-[#1D523B] transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{t.exportPdf}</span>
          </button>
          <button
            type="button"
            disabled={loadingItems}
            onClick={() => exportReportExcel(reportPayload)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#143D2B]/25 bg-white text-[#143D2B] text-xs font-semibold hover:bg-[#EBF2EE] transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{t.exportExcel}</span>
          </button>
          <button
            type="button"
            disabled={loadingItems}
            onClick={() => exportReportCSV(reportPayload)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#E6E0D4] bg-white text-[#1E2B24] text-xs font-semibold hover:bg-[#F9F7F2] transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.exportCsv}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#E6E0D4] bg-white text-[#1E2B24] text-xs font-semibold hover:bg-[#F9F7F2] transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t.printReport}</span>
          </button>
        </div>
      </section>

      {/* Summary KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 print-card">
        <div className="bg-white rounded-2xl border border-[#E6E0D4] p-5">
          <p className="text-xs font-medium text-[#56655D]">{t.totalRevenue}</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#D96B27] tabular-nums">
            {formatBDT(periodTotals.revenue)}
          </p>
          {comparisonTotals && (
            <p className="mt-1 text-xs text-[#56655D] font-mono tabular-nums">
              {tab === 'weekly' ? t.weekComparison : t.monthComparison}: {formatBDT(comparisonTotals.revenue)}
              {comparisonDelta && (
                <span className={comparisonDelta.pct >= 0 ? ' text-[#143D2B] font-semibold' : ' text-red-700 font-semibold'}>
                  {' '}({comparisonDelta.pct >= 0 ? '+' : ''}{comparisonDelta.pct.toFixed(1)}%)
                </span>
              )}
            </p>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-[#E6E0D4] p-5">
          <p className="text-xs font-medium text-[#56655D]">{t.itemsSold}</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#143D2B] tabular-nums">
            {formatCount(periodTotals.quantity)}
            <span className="ml-1.5 text-xs font-sans font-normal text-[#56655D]">{t.pieces}</span>
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E6E0D4] p-5">
          <p className="text-xs font-medium text-[#56655D]">{t.bestSeller}</p>
          <p className="mt-2 text-base font-semibold text-[#143D2B] leading-snug truncate">
            {bestSeller
              ? getDisplayProductName(
                  { name: bestSeller.productName, nameBn: bestSeller.productNameBn },
                  lang,
                )
              : '—'}
          </p>
          {bestSeller && (
            <p className="mt-0.5 text-xs text-[#56655D] font-mono tabular-nums">
              {formatCount(bestSeller.quantity)} {t.pieces} · {formatBDT(bestSeller.revenue)}
            </p>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-[#E6E0D4] p-5">
          <p className="text-xs font-medium text-[#56655D]">
            {tab === 'daily' ? t.productsSoldCount : t.avgPerDay}
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#143D2B] tabular-nums">
            {tab === 'daily'
              ? formatCount(breakdown.length)
              : formatBDT(
                  periodSummaries.length > 0 ? periodTotals.revenue / periodSummaries.length : 0,
                )}
          </p>
          {tab !== 'daily' && (
            <p className="mt-1 text-xs text-[#56655D] font-mono tabular-nums">
              {t.activeDays}: {periodSummaries.length}
            </p>
          )}
        </div>
      </section>

      {/* Chart for Weekly / Monthly */}
      {tab !== 'daily' && (
        <section className="bg-white rounded-2xl border border-[#E6E0D4] p-5 print-card">
          <h2 className="font-display text-base font-semibold text-[#143D2B] mb-4">
            {t.dailyBreakdown} · {periodTitle}
          </h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFEAE0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#56655D' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#56655D' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(val: unknown) => [formatBDT(Number(val) || 0), 'Sales']}
                  contentStyle={{ borderRadius: 12, border: '1px solid #E6E0D4', fontSize: 12 }}
                />
                <Bar dataKey="revenue" fill="#143D2B" radius={[5, 5, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Product Breakdown Table */}
      <section className="bg-white rounded-2xl border border-[#E6E0D4] overflow-hidden print-card">
        <div className="px-5 py-4 border-b border-[#E6E0D4] flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-[#143D2B]">
            {t.productBreakdown}
          </h2>
          <span className="text-xs text-[#56655D] font-mono tabular-nums">{periodTitle}</span>
        </div>

        {loadingItems ? (
          <div className="p-10 text-center text-sm text-[#56655D]">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#143D2B]" />
            Loading report...
          </div>
        ) : breakdown.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#56655D]">
            {t.noDataForPeriod}
          </div>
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
                    <td className="py-3.5 px-4 text-right font-mono font-semibold text-[#D96B27] tabular-nums">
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

        {tab === 'daily' && dailySummaryDoc?.notes && (
          <div className="px-5 py-3.5 border-t border-[#EFEAE0] bg-[#F9F7F2]/50 text-xs text-[#56655D]">
            <span className="font-semibold text-[#143D2B]">{t.notesLabel}:</span>{' '}
            {dailySummaryDoc.notes}
          </div>
        )}
      </section>

      {/* Export Complete History Strip */}
      <section className="bg-white rounded-2xl border border-[#E6E0D4] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#EBF2EE] text-[#143D2B] flex items-center justify-center shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#143D2B]">{t.exportAllHistory}</p>
            <p className="text-xs text-[#56655D] font-mono tabular-nums">
              {sales.length} days saved in Firestore
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingAll || sales.length === 0}
            onClick={() => handleExportAllHistory('pdf')}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E6E0D4] text-xs font-semibold text-[#143D2B] hover:bg-[#EBF2EE] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {exportingAll ? '...' : 'All PDF'}
          </button>
          <button
            type="button"
            disabled={exportingAll || sales.length === 0}
            onClick={() => handleExportAllHistory('xlsx')}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E6E0D4] text-xs font-semibold text-[#143D2B] hover:bg-[#EBF2EE] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {exportingAll ? '...' : 'All Excel'}
          </button>
          <button
            type="button"
            disabled={exportingAll || sales.length === 0}
            onClick={() => handleExportAllHistory('csv')}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E6E0D4] text-xs font-semibold text-[#143D2B] hover:bg-[#EBF2EE] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {exportingAll ? '...' : 'All CSV'}
          </button>
        </div>
      </section>
    </div>
  );
}
