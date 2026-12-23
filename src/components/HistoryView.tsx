import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Eye,
  Pencil,
  Trash2,
  X,
  Loader2,
  FileDown,
} from 'lucide-react';
import type { DailySale, Language, Product, SaleLineItem } from '@/src/types';
import { formatBDT, formatCount, formatDateDisplay } from '@/src/lib/dates';
import {
  deleteDailySale,
  fetchDailySaleByDate,
  fetchLineItemsInRange,
} from '@/src/lib/salesService';
import { buildProductBreakdown } from '@/src/lib/analytics';
import { exportReportPDF } from '@/src/lib/exporters';
import { extractFriendlyErrorMessage } from '@/src/lib/firebase';
import { getDisplayProductName, useTranslations } from '@/src/lib/i18n';
import { ConfirmDialog } from './ConfirmDialog';

interface HistoryViewProps {
  lang: Language;
  sales: DailySale[];
  products: Product[];
  loading: boolean;
  onEditDate: (dateKey: string) => void;
  onDeleted: (dateKey: string) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function HistoryView({
  lang,
  sales,
  products,
  loading,
  onEditDate,
  onDeleted,
  onNotify,
}: HistoryViewProps) {
  const t = useTranslations(lang);
  const [dateSearch, setDateSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [productFilter, setProductFilter] = useState('all');

  const [matchingDatesByProduct, setMatchingDatesByProduct] = useState<Set<string> | null>(null);
  const [loadingProductFilter, setLoadingProductFilter] = useState(false);

  const [inspectDate, setInspectDate] = useState<string | null>(null);
  const [inspectSummary, setInspectSummary] = useState<DailySale | null>(null);
  const [inspectItems, setInspectItems] = useState<SaleLineItem[]>([]);
  const [loadingInspect, setLoadingInspect] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DailySale | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Query line items when filtering by a specific product
  useEffect(() => {
    if (productFilter === 'all') {
      setMatchingDatesByProduct(null);
      return;
    }
    let cancelled = false;
    async function loadDates() {
      setLoadingProductFilter(true);
      try {
        const start = fromDate || '2020-01-01';
        const end = toDate || '2099-12-31';
        const allRangeItems = await fetchLineItemsInRange(start, end, 3000);
        if (cancelled) return;
        const dates = new Set<string>();
        for (const item of allRangeItems) {
          if (item.productId === productFilter && item.quantity > 0) {
            dates.add(item.dateKey);
          }
        }
        setMatchingDatesByProduct(dates);
      } catch (err) {
        if (!cancelled) {
          onNotify('error', extractFriendlyErrorMessage(err, t.errorLoad));
        }
      } finally {
        if (!cancelled) setLoadingProductFilter(false);
      }
    }
    loadDates();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productFilter, fromDate, toDate]);

  const filtered = useMemo(() => {
    const q = dateSearch.trim().toLowerCase();
    return sales.filter((s) => {
      if (fromDate && s.dateKey < fromDate) return false;
      if (toDate && s.dateKey > toDate) return false;
      if (matchingDatesByProduct && !matchingDatesByProduct.has(s.dateKey)) return false;
      if (q) {
        const disp = formatDateDisplay(s.dateKey).toLowerCase();
        if (!disp.includes(q) && !s.dateKey.includes(q) && !(s.notes || '').toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [sales, dateSearch, fromDate, toDate, matchingDatesByProduct]);

  async function openInspect(dateKey: string) {
    setInspectDate(dateKey);
    setLoadingInspect(true);
    try {
      const res = await fetchDailySaleByDate(dateKey);
      setInspectSummary(res.summary);
      setInspectItems(res.items);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorLoad));
    } finally {
      setLoadingInspect(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDailySale(deleteTarget.dateKey);
      const removedDate = deleteTarget.dateKey;
      setDeleteTarget(null);
      if (inspectDate === removedDate) {
        setInspectDate(null);
      }
      onDeleted(removedDate);
      onNotify('success', t.saleDeleted);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setDeleting(false);
    }
  }

  function clearFilters() {
    setDateSearch('');
    setFromDate('');
    setToDate('');
    setProductFilter('all');
  }

  const hasFilters = Boolean(dateSearch || fromDate || toDate || productFilter !== 'all');

  const filteredRevenue = useMemo(
    () => filtered.reduce((sum, s) => sum + s.totalRevenue, 0),
    [filtered],
  );
  const filteredItems = useMemo(
    () => filtered.reduce((sum, s) => sum + s.totalItems, 0),
    [filtered],
  );

  return (
    <div className="space-y-5">
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143D2B] tracking-tight">
            {t.historyTitle}
          </h1>
          <p className="mt-1 text-sm text-[#56655D]">
            {t.historySubtitle}
          </p>
        </div>

        <div className="text-right font-mono tabular-nums">
          <p className="text-lg font-bold text-[#D96B27]">{formatBDT(filteredRevenue)}</p>
          <p className="text-xs text-[#56655D]">
            {filtered.length} days · {formatCount(filteredItems)} {t.pieces}
          </p>
        </div>
      </section>

      {/* Filter Bar */}
      <section className="bg-white rounded-2xl border border-[#E6E0D4] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
        <div className="lg:col-span-3">
          <label className="block text-[11px] font-medium text-[#56655D] mb-1">
            {t.searchByDate}
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-[#56655D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={dateSearch}
              onChange={(e) => setDateSearch(e.target.value)}
              placeholder="23/12/2026"
              className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-[#E6E0D4] text-sm font-mono text-[#1E2B24] focus:outline-none focus:border-[#143D2B]"
            />
          </div>
        </div>

        <div className="lg:col-span-2">
          <label className="block text-[11px] font-medium text-[#56655D] mb-1">
            {t.fromDate}
          </label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-[#E6E0D4] px-3 text-sm font-mono text-[#1E2B24] focus:outline-none focus:border-[#143D2B]"
          />
        </div>

        <div className="lg:col-span-2">
          <label className="block text-[11px] font-medium text-[#56655D] mb-1">
            {t.toDate}
          </label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-[#E6E0D4] px-3 text-sm font-mono text-[#1E2B24] focus:outline-none focus:border-[#143D2B]"
          />
        </div>

        <div className="lg:col-span-3">
          <label className="block text-[11px] font-medium text-[#56655D] mb-1">
            {t.filterProduct}
          </label>
          <select
            value={productFilter}
            onChange={(e) => setProductFilter(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-[#E6E0D4] bg-white px-3 text-sm text-[#1E2B24] focus:outline-none focus:border-[#143D2B]"
          >
            <option value="all">{t.allProducts}</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {getDisplayProductName(p, lang)}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2 flex justify-end">
          <button
            type="button"
            disabled={!hasFilters}
            onClick={clearFilters}
            className="w-full min-h-[42px] px-3 rounded-xl border border-[#E6E0D4] text-xs font-semibold text-[#1E2B24] hover:bg-[#F9F7F2] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            {t.clearFilters}
          </button>
        </div>
      </section>

      {/* Sales History Table */}
      <section className="bg-white rounded-2xl border border-[#E6E0D4] overflow-hidden">
        {loading || loadingProductFilter ? (
          <div className="p-10 text-center text-sm text-[#56655D]">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#143D2B]" />
            Loading history...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#56655D]">
            {t.noHistoryMatch}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E6E0D4] bg-[#F9F7F2]/60 text-left text-xs font-semibold text-[#56655D]">
                  <th className="py-3.5 px-5">{t.dateLabel}</th>
                  <th className="py-3.5 px-4 hidden md:table-cell">{t.bestSeller}</th>
                  <th className="py-3.5 px-4 text-right">{t.itemsSold}</th>
                  <th className="py-3.5 px-4 text-right">{t.revenueLabel}</th>
                  <th className="py-3.5 px-4 hidden lg:table-cell">{t.entriesCountLabel}</th>
                  <th className="py-3.5 px-5 text-right">{t.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE0]">
                {filtered.map((s) => (
                  <tr key={s.dateKey} className="hover:bg-[#F9F7F2]/60 transition-colors">
                    <td className="py-3.5 px-5">
                      <button
                        type="button"
                        onClick={() => openInspect(s.dateKey)}
                        className="font-mono font-semibold text-[#143D2B] hover:text-[#D96B27] tabular-nums cursor-pointer"
                      >
                        {formatDateDisplay(s.dateKey)}
                      </button>
                      {s.notes && (
                        <p className="text-xs text-[#56655D] truncate max-w-[180px] mt-0.5">
                          {s.notes}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-[#56655D] hidden md:table-cell">
                      {s.bestSellerName || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-[#1E2B24] tabular-nums">
                      {formatCount(s.totalItems)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold text-[#D96B27] tabular-nums">
                      {formatBDT(s.totalRevenue)}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-mono text-[#56655D] hidden lg:table-cell tabular-nums">
                      {s.entriesCount}x
                    </td>
                    <td className="py-3.5 px-5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openInspect(s.dateKey)}
                          title={t.viewBreakdown}
                          aria-label={`View breakdown for ${formatDateDisplay(s.dateKey)}`}
                          className="min-w-[38px] min-h-[38px] rounded-lg border border-[#E6E0D4] bg-white hover:bg-[#EBF2EE] text-[#143D2B] flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditDate(s.dateKey)}
                          title={t.edit}
                          aria-label={`Edit ${formatDateDisplay(s.dateKey)}`}
                          className="min-w-[38px] min-h-[38px] rounded-lg border border-[#E6E0D4] bg-white hover:bg-[#F9F7F2] text-[#1E2B24] flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          title={t.delete}
                          aria-label={`Delete ${formatDateDisplay(s.dateKey)}`}
                          className="min-w-[38px] min-h-[38px] rounded-lg border border-[#E6E0D4] bg-white hover:bg-red-50 text-red-700 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Daily Breakdown Modal */}
      {inspectDate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl bg-white rounded-2xl border border-[#E6E0D4] overflow-hidden max-h-[88vh] flex flex-col">
            <div className="px-6 py-4 border-b border-[#E6E0D4] flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#143D2B]">
                  {formatDateDisplay(inspectDate)}
                </h2>
                {inspectSummary && (
                  <p className="text-xs text-[#56655D] font-mono tabular-nums mt-0.5">
                    {formatBDT(inspectSummary.totalRevenue)} · {formatCount(inspectSummary.totalItems)} {t.pieces} · {t.savedTimes} {inspectSummary.entriesCount}x
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInspectDate(null)}
                aria-label={t.close}
                className="p-1.5 rounded-lg text-[#56655D] hover:bg-[#F9F7F2] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1">
              {loadingInspect ? (
                <div className="p-10 text-center text-sm text-[#56655D]">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#143D2B]" />
                  Loading breakdown...
                </div>
              ) : (
                <>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E6E0D4] bg-[#F9F7F2]/60 text-left text-xs font-semibold text-[#56655D]">
                        <th className="py-3 px-6">{t.product}</th>
                        <th className="py-3 px-3 text-right">{t.unitPrice}</th>
                        <th className="py-3 px-3 text-right">{t.quantity}</th>
                        <th className="py-3 px-6 text-right">{t.totalAmount}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFEAE0]">
                      {inspectItems.map((item) => (
                        <tr key={item.productId}>
                          <td className="py-3 px-6 font-medium text-[#1E2B24]">
                            {getDisplayProductName(item, lang)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-[#56655D] tabular-nums">
                            {formatBDT(item.unitPrice)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-[#1E2B24] tabular-nums">
                            {formatCount(item.quantity)}
                          </td>
                          <td className="py-3 px-6 text-right font-mono font-semibold text-[#D96B27] tabular-nums">
                            {formatBDT(item.subtotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {inspectSummary?.notes && (
                    <div className="px-6 py-3.5 border-t border-[#EFEAE0] bg-[#F9F7F2]/50 text-xs text-[#56655D]">
                      <span className="font-semibold text-[#143D2B]">{t.notesLabel}:</span>{' '}
                      {inspectSummary.notes}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-[#E6E0D4] flex flex-wrap items-center justify-between gap-2 bg-[#F9F7F2]/50">
              <button
                type="button"
                disabled={loadingInspect || !inspectSummary}
                onClick={() => {
                  if (!inspectSummary) return;
                  const bd = buildProductBreakdown(inspectItems);
                  exportReportPDF({
                    reportTitle: 'Daily Sales Report',
                    periodLabel: formatDateDisplay(inspectDate),
                    fileSlug: `daily-${inspectDate}`,
                    breakdown: bd,
                    totalQuantity: inspectSummary.totalItems,
                    totalRevenue: inspectSummary.totalRevenue,
                    rawItems: inspectItems,
                    notes: inspectSummary.notes,
                  });
                }}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[#143D2B]/25 bg-white text-xs font-semibold text-[#143D2B] hover:bg-[#EBF2EE] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>{t.exportPdf}</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const dk = inspectDate;
                    setInspectDate(null);
                    onEditDate(dk);
                  }}
                  className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#143D2B] text-white text-xs font-semibold hover:bg-[#1D523B] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{t.edit}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t.confirmDeleteSaleTitle}
        description={`${deleteTarget ? formatDateDisplay(deleteTarget.dateKey) : ''} — ${t.confirmDeleteSaleDesc}`}
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
