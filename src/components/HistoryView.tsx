import { useEffect, useMemo, useState } from 'react';
import {
  Eye,
  FileDown,
  Layers,
  Loader2,
  Pencil,
  Printer,
  Search,
  Sun,
  Sunset,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  PAYMENT_METHODS,
  getOrderItems,
  type ActivePartnerSession,
  type DailySale,
  type ExpenseRecord,
  type Language,
  type OrderChannel,
  type PaymentMethod,
  type PosOrder,
  type Product,
  type SaleLineItem,
  type SaleShift,
} from '@/src/types';
import { formatBDT, formatCount, formatDateDisplay } from '@/src/lib/dates';
import {
  deleteDailySale,
  deletePosOrder,
  fetchDailySaleByDate,
  fetchLineItemsInRange,
} from '@/src/lib/salesService';
import {
  buildExpenseCategoryBreakdown,
  buildProductBreakdown,
  computeShiftSummary,
} from '@/src/lib/analytics';
import { exportReportPDF } from '@/src/lib/exporters';
import { extractFriendlyErrorMessage } from '@/src/lib/firebase';
import {
  getDisplayProductName,
  getOrderChannelLabel,
  getPaymentMethodLabel,
  useTranslations,
} from '@/src/lib/i18n';
import { ConfirmDialog } from './ConfirmDialog';
import { GlassIcon } from './GlassIcon';
import { OrderLabelModal } from './OrderLabelModal';

type HistoryTab = 'orders' | 'daily';

interface HistoryViewProps {
  lang: Language;
  isOwner: boolean;
  activePartner: ActivePartnerSession;
  sales: DailySale[];
  orders: PosOrder[];
  expenses: ExpenseRecord[];
  products: Product[];
  loading: boolean;
  onEditDate: (dateKey: string) => void;
  onDeleted: (dateKey: string) => void;
  onOrderDeleted: (orderId: string, summary: DailySale | null, items: SaleLineItem[]) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function formatTimeShort(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

export function HistoryView({
  lang,
  isOwner,
  activePartner,
  sales,
  orders,
  expenses,
  products,
  loading,
  onEditDate,
  onDeleted,
  onOrderDeleted,
  onNotify,
}: HistoryViewProps) {
  const t = useTranslations(lang);
  const [tab, setTab] = useState<HistoryTab>('orders');

  // Shared & daily filters
  const [dateSearch, setDateSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [productFilter, setProductFilter] = useState('all');

  // Individual order filters
  const [channelFilter, setChannelFilter] = useState<'all' | OrderChannel>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentMethod>('all');
  const [shiftFilter, setShiftFilter] = useState<'all' | SaleShift>('all');

  const [matchingDatesByProduct, setMatchingDatesByProduct] = useState<Set<string> | null>(null);
  const [loadingProductFilter, setLoadingProductFilter] = useState(false);

  const [inspectDate, setInspectDate] = useState<string | null>(null);
  const [inspectSummary, setInspectSummary] = useState<DailySale | null>(null);
  const [inspectItems, setInspectItems] = useState<SaleLineItem[]>([]);
  const [loadingInspect, setLoadingInspect] = useState(false);

  const [labelOrder, setLabelOrder] = useState<PosOrder | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DailySale | null>(null);
  const [deleteOrderTarget, setDeleteOrderTarget] = useState<PosOrder | null>(null);
  const [deleting, setDeleting] = useState(false);

  const expensesByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of expenses) {
      map.set(e.dateKey, (map.get(e.dateKey) || 0) + e.amount);
    }
    return map;
  }, [expenses]);

  // Query line items when filtering daily summaries by a specific product
  useEffect(() => {
    if (tab !== 'daily' || productFilter === 'all') {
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
  }, [tab, productFilter, fromDate, toDate]);

  const filteredOrders = useMemo(() => {
    const q = dateSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (fromDate && o.dateKey < fromDate) return false;
      if (toDate && o.dateKey > toDate) return false;
      const ordItems = getOrderItems(o);
      if (productFilter !== 'all' && !ordItems.some((it) => it.productId === productFilter)) {
        return false;
      }
      if (channelFilter !== 'all' && o.channel !== channelFilter) return false;
      if (paymentFilter !== 'all' && o.paymentMethod !== paymentFilter) return false;
      if (shiftFilter !== 'all' && o.shift !== shiftFilter) return false;
      if (q) {
        const disp = formatDateDisplay(o.dateKey).toLowerCase();
        const itemNames = ordItems.map((it) => `${it.productName} ${it.productNameBn}`).join(' ');
        const hay = [
          o.orderNumber,
          disp,
          o.dateKey,
          itemNames,
          o.customerName,
          o.customerDetails,
          o.notes,
          o.partnerName,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, dateSearch, fromDate, toDate, productFilter, channelFilter, paymentFilter, shiftFilter]);

  const orderTotals = useMemo(() => {
    let total = 0;
    let online = 0;
    let offline = 0;
    let qty = 0;
    for (const o of filteredOrders) {
      total += o.subtotal;
      const ordItems = getOrderItems(o);
      qty += o.totalQty || ordItems.reduce((s, it) => s + it.quantity, 0);
      if (o.channel === 'online') online += o.subtotal;
      else offline += o.subtotal;
    }
    return {
      total: Math.round(total * 100) / 100,
      online: Math.round(online * 100) / 100,
      offline: Math.round(offline * 100) / 100,
      qty,
    };
  }, [filteredOrders]);

  const filteredDaily = useMemo(() => {
    const q = dateSearch.trim().toLowerCase();
    return sales.filter((s) => {
      if (fromDate && s.dateKey < fromDate) return false;
      if (toDate && s.dateKey > toDate) return false;
      if (matchingDatesByProduct && !matchingDatesByProduct.has(s.dateKey)) return false;
      if (q) {
        const disp = formatDateDisplay(s.dateKey).toLowerCase();
        if (
          !disp.includes(q) &&
          !s.dateKey.includes(q) &&
          !(s.notes || '').toLowerCase().includes(q) &&
          !(s.updatedByName || '').toLowerCase().includes(q)
        ) {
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

  async function handleConfirmDeleteDaily() {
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

  async function handleConfirmDeleteOrder() {
    if (!deleteOrderTarget) return;
    setDeleting(true);
    try {
      const { summary, items } = await fetchDailySaleByDate(deleteOrderTarget.dateKey);
      const res = await deletePosOrder({
        order: deleteOrderTarget,
        existingSummary: summary,
        existingItems: items,
        activePartner,
      });
      const removedId = deleteOrderTarget.id;
      const dateKey = deleteOrderTarget.dateKey;
      setDeleteOrderTarget(null);
      onOrderDeleted(removedId, res.summary, res.items);
      if (!res.summary) {
        onDeleted(dateKey);
      }
      onNotify('success', t.orderDeletedSuccess);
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
    setChannelFilter('all');
    setPaymentFilter('all');
    setShiftFilter('all');
  }

  const hasFilters = Boolean(
    dateSearch ||
      fromDate ||
      toDate ||
      productFilter !== 'all' ||
      channelFilter !== 'all' ||
      paymentFilter !== 'all' ||
      shiftFilter !== 'all',
  );

  const filteredRevenue = useMemo(
    () => filteredDaily.reduce((sum, s) => sum + s.totalRevenue, 0),
    [filteredDaily],
  );
  const filteredExpenses = useMemo(
    () => filteredDaily.reduce((sum, s) => sum + (expensesByDate.get(s.dateKey) || 0), 0),
    [filteredDaily, expensesByDate],
  );
  const filteredProfit = Math.round((filteredRevenue - filteredExpenses) * 100) / 100;
  const filteredItems = useMemo(
    () => filteredDaily.reduce((sum, s) => sum + s.totalItems, 0),
    [filteredDaily],
  );

  const inspectExpenses = useMemo(
    () => (inspectDate ? expenses.filter((e) => e.dateKey === inspectDate) : []),
    [expenses, inspectDate],
  );

  const inspectShiftTotals = useMemo(
    () =>
      inspectDate
        ? computeShiftSummary(
            inspectSummary ? [inspectSummary] : [],
            inspectExpenses,
            inspectDate,
            inspectDate,
          )
        : null,
    [inspectDate, inspectSummary, inspectExpenses],
  );

  return (
    <div className="space-y-5">
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143D2B] tracking-tight">
            {t.historyTitle}
          </h1>
          <p className="mt-1 text-sm text-[#56655D]">
            {lang === 'bn'
              ? 'প্রতিটি একক অর্ডার দেখুন, লেবেল প্রিন্ট করুন অথবা দৈনিক সারসংক্ষেপ যাচাই করুন।'
              : 'Preview individual orders, print thermal labels, or audit daily summaries.'}
          </p>
        </div>

        <div className="text-right font-mono tabular-nums">
          {tab === 'orders' ? (
            <>
              <p className="text-lg font-bold text-[#143D2B]">
                {formatBDT(orderTotals.total)}
              </p>
              <p className="text-xs text-[#56655D]">
                {t.channelOffline}: {formatBDT(orderTotals.offline)} · {t.channelOnline}:{' '}
                {formatBDT(orderTotals.online)}
              </p>
            </>
          ) : (
            <>
              <p className={`text-lg font-bold ${filteredProfit >= 0 ? 'text-[#143D2B]' : 'text-red-700'}`}>
                {t.profitLabel}: {formatBDT(filteredProfit)}
              </p>
              <p className="text-xs text-[#56655D]">
                {formatBDT(filteredRevenue)} − {formatBDT(filteredExpenses)} · {formatCount(filteredItems)} {t.pieces}
              </p>
            </>
          )}
        </div>
      </section>

      {/* Segmented Switcher: Individual Orders vs Daily Summary */}
      <div className="inline-flex p-1 glass-seg rounded-2xl gap-1">
        <button
          type="button"
          onClick={() => setTab('orders')}
          className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
            tab === 'orders' ? 'glass-seg-active text-[#143D2B]' : 'text-[#52645A]'
          }`}
        >
          {t.orderHistoryTab} ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('daily')}
          className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
            tab === 'daily' ? 'glass-seg-active text-[#143D2B]' : 'text-[#52645A]'
          }`}
        >
          {t.dailySummaryTab} ({sales.length})
        </button>
      </div>

      {/* Filter Bar */}
      <section className="glass-card rounded-3xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-3">
            <label className="block text-[11px] font-medium text-[#52645A] mb-1">
              {tab === 'orders' ? t.searchOrdersPlaceholder : t.searchByDate}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-[#52645A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={dateSearch}
                onChange={(e) => setDateSearch(e.target.value)}
                placeholder={tab === 'orders' ? t.searchOrdersPlaceholder : '23/12/2026'}
                className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-white/75 border border-white/85 text-sm text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
              />
            </div>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-medium text-[#52645A] mb-1">{t.fromDate}</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full min-h-[42px] rounded-xl bg-white/75 border border-white/85 px-3 text-sm font-mono text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-medium text-[#52645A] mb-1">{t.toDate}</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full min-h-[42px] rounded-xl bg-white/75 border border-white/85 px-3 text-sm font-mono text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
            />
          </div>

          <div className="lg:col-span-3">
            <label className="block text-[11px] font-medium text-[#52645A] mb-1">{t.filterProduct}</label>
            <select
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
              className="w-full min-h-[42px] rounded-xl bg-white/75 border border-white/85 px-3 text-sm text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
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
              className="w-full min-h-[42px] px-3 rounded-xl bg-white/75 border border-white/85 shadow-xs text-xs font-semibold text-[#1A2921] hover:bg-white disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              {t.clearFilters}
            </button>
          </div>
        </div>

        {tab === 'orders' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <select
              value={shiftFilter}
              onChange={(e) => setShiftFilter(e.target.value as 'all' | SaleShift)}
              className="min-h-[40px] rounded-xl bg-white/75 border border-white/85 px-3 text-xs font-semibold text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
            >
              <option value="all">{lang === 'bn' ? 'সকল শিফট (সকাল + বিকাল)' : 'All Shifts'}</option>
              <option value="morning">{t.shiftMorning}</option>
              <option value="afternoon">{t.shiftAfternoon}</option>
            </select>

            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value as 'all' | OrderChannel)}
              className="min-h-[40px] rounded-xl bg-white/75 border border-white/85 px-3 text-xs font-semibold text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
            >
              <option value="all">{t.allChannels}</option>
              <option value="offline">{t.channelOffline}</option>
              <option value="online">{t.channelOnline}</option>
            </select>

            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value as 'all' | PaymentMethod)}
              className="min-h-[40px] rounded-xl bg-white/75 border border-white/85 px-3 text-xs font-semibold text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
            >
              <option value="all">{t.allPayments}</option>
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm.id} value={pm.id}>
                  {lang === 'bn' ? pm.bn : pm.en}
                </option>
              ))}
            </select>
          </div>
        )}
      </section>

      {/* Main Content Table */}
      {tab === 'orders' ? (
        <section className="glass-card rounded-3xl overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm text-[#52645A]">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#143D2B]" />
              Loading orders...
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#56655D]">{t.noHistoryMatch}</div>
          ) : (
            <div className="divide-y divide-[#143D2B]/8">
              {filteredOrders.map((ord) => {
                const ordItems = getOrderItems(ord);
                return (
                  <div
                    key={ord.id}
                    className="px-5 py-4 hover:bg-white/45 transition-colors flex flex-col md:flex-row md:items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex items-center flex-wrap gap-2">
                        <span className="font-mono text-xs font-bold text-[#143D2B]">
                          #{ord.orderNumber}
                        </span>
                        {ord.customerName && (
                          <span className="text-sm sm:text-base font-bold text-[#143D2B]">
                            {ord.customerName}
                          </span>
                        )}
                      </div>

                      <div className="space-y-0.5">
                        {ordItems.map((it, idx) => (
                          <p key={`${it.productId}-${idx}`} className="text-sm font-semibold text-[#1A2921]">
                            {getDisplayProductName(it, lang)}{' '}
                            <span className="font-mono text-xs font-normal text-[#52645A] tabular-nums">
                              ×{formatCount(it.quantity)} ({formatBDT(it.unitPrice)}) = {formatBDT(it.subtotal)}
                            </span>
                          </p>
                        ))}
                      </div>

                      <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-xs text-[#52645A]">
                        <span className="font-mono">{formatDateDisplay(ord.dateKey)}</span>
                        {ord.createdAtMs > 0 && (
                          <>
                            <span>·</span>
                            <span className="font-mono">{formatTimeShort(ord.createdAtMs)}</span>
                          </>
                        )}
                        <span>·</span>
                        <span className="font-medium text-[#143D2B]">
                          {ord.shift === 'afternoon' ? t.shiftShortAfternoon : t.shiftShortMorning}
                        </span>
                        <span>·</span>
                        <span
                          className={`font-semibold ${
                            ord.channel === 'online' ? 'text-[#D96B27]' : 'text-[#143D2B]'
                          }`}
                        >
                          {getOrderChannelLabel(ord.channel, lang)}
                        </span>
                        <span>·</span>
                        <span className="font-semibold text-[#1A2921]">
                          {getPaymentMethodLabel(ord.paymentMethod, lang)}
                        </span>
                      </div>

                      {(ord.customerDetails || ord.notes) && (
                        <p className="text-xs text-[#6B7B72] break-words">
                          {[ord.customerDetails, ord.notes].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      {(ord.createdByName || ord.partnerName) && (
                        <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#143D2B]/85">
                          <UserCheck className="w-3 h-3 shrink-0" />
                          <span>
                            {t.addedBy}: {ord.createdByName || ord.partnerName}
                          </span>
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between md:justify-end gap-3 shrink-0 pt-0.5">
                      <span className="font-mono text-lg font-bold text-[#D96B27] tabular-nums">
                        {formatBDT(ord.subtotal)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setLabelOrder(ord)}
                          title={t.printLabel}
                          aria-label={`${t.printLabel} ${ord.orderNumber}`}
                          className="min-h-[38px] px-3 rounded-xl bg-white/80 border border-white/95 shadow-xs hover:bg-[#EBF2EE] text-[#143D2B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{t.printLabel}</span>
                        </button>
                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => setDeleteOrderTarget(ord)}
                            title={t.delete}
                            aria-label={`${t.delete} ${ord.orderNumber}`}
                            className="min-w-[38px] min-h-[38px] rounded-xl bg-white/80 border border-white/95 shadow-xs hover:bg-red-50 text-red-700 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <section className="glass-card rounded-3xl overflow-hidden">
          {loading || loadingProductFilter ? (
            <div className="p-10 text-center text-sm text-[#52645A]">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#143D2B]" />
              Loading history...
            </div>
          ) : filteredDaily.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#56655D]">{t.noHistoryMatch}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#143D2B]/10 bg-white/40 text-left text-xs font-semibold text-[#52645A]">
                    <th className="py-3.5 px-5">{t.dateLabel}</th>
                    <th className="py-3.5 px-4 text-right">{t.revenueLabel}</th>
                    <th className="py-3.5 px-4 text-right hidden sm:table-cell">{t.expensesLabel}</th>
                    <th className="py-3.5 px-4 text-right">{t.profitLabel}</th>
                    <th className="py-3.5 px-4 text-right hidden lg:table-cell">{t.itemsSold}</th>
                    <th className="py-3.5 px-5 text-right">{t.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#143D2B]/6">
                  {filteredDaily.map((s) => {
                    const dayExp = expensesByDate.get(s.dateKey) || 0;
                    const dayProfit = s.totalRevenue - dayExp;
                    return (
                      <tr key={s.dateKey} className="hover:bg-white/45 transition-colors">
                        <td className="py-3.5 px-5">
                          <button
                            type="button"
                            onClick={() => openInspect(s.dateKey)}
                            className="font-mono font-semibold text-[#143D2B] hover:text-[#D96B27] tabular-nums cursor-pointer"
                          >
                            {formatDateDisplay(s.dateKey)}
                          </button>
                          {(s.createdByName || s.updatedByName) && (
                            <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#143D2B]/85">
                              <UserCheck className="w-3 h-3 shrink-0" />
                              <span>
                                {t.addedBy}: {s.createdByName || s.updatedByName}
                              </span>
                            </p>
                          )}
                          {s.notes && (
                            <p className="text-[11px] text-[#56655D] truncate max-w-[200px] mt-0.5">
                              {s.notes}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-[#143D2B] tabular-nums">
                          {formatBDT(s.totalRevenue)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-red-700 tabular-nums hidden sm:table-cell">
                          {formatBDT(dayExp)}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono font-bold tabular-nums ${
                            dayProfit >= 0 ? 'text-[#D96B27]' : 'text-red-700'
                          }`}
                        >
                          {formatBDT(dayProfit)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-[#56655D] hidden lg:table-cell tabular-nums">
                          {formatCount(s.totalItems)}
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openInspect(s.dateKey)}
                              title={t.viewBreakdown}
                              aria-label={`View breakdown for ${formatDateDisplay(s.dateKey)}`}
                              className="min-w-[38px] min-h-[38px] rounded-xl bg-white/70 border border-white/85 shadow-xs hover:bg-[#EBF2EE] text-[#143D2B] flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditDate(s.dateKey)}
                              title={t.edit}
                              aria-label={`Edit ${formatDateDisplay(s.dateKey)}`}
                              className="min-w-[38px] min-h-[38px] rounded-xl bg-white/70 border border-white/85 shadow-xs hover:bg-white text-[#1A2921] flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            {isOwner && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(s)}
                                title={t.delete}
                                aria-label={`Delete ${formatDateDisplay(s.dateKey)}`}
                                className="min-w-[38px] min-h-[38px] rounded-xl bg-white/70 border border-white/85 shadow-xs hover:bg-red-50 text-red-700 flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Daily Breakdown Modal */}
      {inspectDate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0E2419]/35 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl glass-card rounded-3xl overflow-hidden max-h-[88vh] flex flex-col">
            <div className="px-6 py-4 border-b border-[#143D2B]/10 flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#143D2B]">
                  {formatDateDisplay(inspectDate)}
                </h2>
                {inspectSummary && (
                  <p className="text-xs text-[#52645A] font-mono tabular-nums mt-0.5">
                    {formatBDT(inspectSummary.totalRevenue)} · {t.expensesLabel}:{' '}
                    {formatBDT(expensesByDate.get(inspectDate) || 0)} · {t.profitLabel}:{' '}
                    {formatBDT(inspectSummary.totalRevenue - (expensesByDate.get(inspectDate) || 0))}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInspectDate(null)}
                aria-label={t.close}
                className="p-2 rounded-xl bg-white/60 text-[#52645A] hover:bg-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1">
              {loadingInspect ? (
                <div className="p-10 text-center text-sm text-[#52645A]">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#143D2B]" />
                  Loading breakdown...
                </div>
              ) : (
                <>
                  {inspectShiftTotals && (
                    <div className="px-5 py-3.5 grid grid-cols-3 gap-2.5 border-b border-[#143D2B]/10 bg-white/35">
                      <div className="rounded-2xl bg-white/65 border border-white/85 p-2.5">
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#52645A]">
                          <GlassIcon icon={Sun} tone="amber" size="xs" />
                          <span className="truncate">{t.shiftShortMorning}</span>
                        </div>
                        <p className="mt-1.5 font-mono text-xs font-bold text-[#143D2B] tabular-nums">
                          {formatBDT(inspectShiftTotals.morningSales)}
                        </p>
                        <p className="text-[10px] font-mono text-red-700 tabular-nums">
                          −{formatBDT(inspectShiftTotals.morningExpenses)}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-white/65 border border-white/85 p-2.5">
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#52645A]">
                          <GlassIcon icon={Sunset} tone="orange" size="xs" />
                          <span className="truncate">{t.shiftShortAfternoon}</span>
                        </div>
                        <p className="mt-1.5 font-mono text-xs font-bold text-[#143D2B] tabular-nums">
                          {formatBDT(inspectShiftTotals.afternoonSales)}
                        </p>
                        <p className="text-[10px] font-mono text-red-700 tabular-nums">
                          −{formatBDT(inspectShiftTotals.afternoonExpenses)}
                        </p>
                      </div>
                      <div className="rounded-2xl glass-dark text-white p-2.5">
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-white/85">
                          <GlassIcon icon={Layers} tone="frost" size="xs" />
                          <span className="truncate">{t.shiftDayTotal}</span>
                        </div>
                        <p className="mt-1.5 font-mono text-xs font-bold text-[#FCD36A] tabular-nums">
                          {formatBDT(inspectShiftTotals.totalProfit)}
                        </p>
                        <p className="text-[10px] font-mono text-white/75 tabular-nums">
                          {formatBDT(inspectShiftTotals.totalSales)}
                        </p>
                      </div>
                    </div>
                  )}

                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#143D2B]/10 bg-white/40 text-left text-xs font-semibold text-[#52645A]">
                        <th className="py-3 px-6">{t.product}</th>
                        <th className="py-3 px-3 text-right">{t.unitPrice}</th>
                        <th className="py-3 px-3 text-right">{t.quantity}</th>
                        <th className="py-3 px-6 text-right">{t.totalAmount}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#143D2B]/6">
                      {inspectItems.map((item, idx) => (
                        <tr key={`${item.shift || 'morning'}-${item.productId}-${idx}`}>
                          <td className="py-3 px-6 font-medium text-[#1A2921]">
                            <span>{getDisplayProductName(item, lang)}</span>
                            <span className="ml-2 text-[10px] font-semibold text-[#52645A]">
                              {item.shift === 'afternoon' ? t.shiftShortAfternoon : t.shiftShortMorning}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-[#52645A] tabular-nums">
                            {formatBDT(item.unitPrice)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-[#1A2921] tabular-nums">
                            {formatCount(item.quantity)}
                          </td>
                          <td className="py-3 px-6 text-right font-mono font-semibold text-[#D96B27] tabular-nums">
                            {formatBDT(item.subtotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {inspectExpenses.length > 0 && (
                    <div className="px-6 py-3.5 border-t border-[#143D2B]/10 bg-red-50/55 space-y-1.5">
                      <p className="text-xs font-semibold text-red-800">{t.expensesLabel}</p>
                      {inspectExpenses.map((e) => (
                        <div key={e.id} className="flex items-center justify-between text-xs text-[#1A2921]">
                          <span>
                            {e.title}{' '}
                            <span className="text-[10px] text-[#52645A]">
                              ({e.shift === 'afternoon' ? t.shiftShortAfternoon : t.shiftShortMorning})
                            </span>
                          </span>
                          <span className="font-mono font-semibold text-red-700 tabular-nums">
                            {formatBDT(e.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {inspectSummary?.notes && (
                    <div className="px-6 py-3.5 border-t border-[#143D2B]/10 bg-white/35 text-xs text-[#52645A]">
                      <span className="font-semibold text-[#143D2B]">{t.notesLabel}:</span>{' '}
                      {inspectSummary.notes}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-[#143D2B]/10 flex flex-wrap items-center justify-between gap-2 bg-white/40">
              <button
                type="button"
                disabled={loadingInspect || !inspectSummary}
                onClick={() => {
                  if (!inspectSummary) return;
                  const bd = buildProductBreakdown(inspectItems);
                  const expTotal = inspectExpenses.reduce((s, e) => s + e.amount, 0);
                  const ss = computeShiftSummary([inspectSummary], inspectExpenses, inspectDate, inspectDate);
                  exportReportPDF({
                    reportTitle: 'Daily Profit Audit Report',
                    periodLabel: formatDateDisplay(inspectDate),
                    fileSlug: `daily-${inspectDate}`,
                    breakdown: bd,
                    totalQuantity: inspectSummary.totalItems,
                    totalRevenue: inspectSummary.totalRevenue,
                    totalExpenses: expTotal,
                    expenseBreakdown: buildExpenseCategoryBreakdown(inspectExpenses),
                    expensesList: inspectExpenses,
                    rawItems: inspectItems,
                    shiftSummary: {
                      morningSales: ss.morningSales,
                      morningExpenses: ss.morningExpenses,
                      afternoonSales: ss.afternoonSales,
                      afternoonExpenses: ss.afternoonExpenses,
                    },
                    notes: inspectSummary.notes,
                  });
                }}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-white/75 border border-white/85 shadow-xs text-xs font-semibold text-[#143D2B] hover:bg-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>{t.exportPdf}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const dk = inspectDate;
                  setInspectDate(null);
                  onEditDate(dk);
                }}
                className="min-h-[40px] px-4 py-1.5 rounded-xl btn-3d-forest text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>{t.edit}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Thermal Label Preview & Print Modal */}
      <OrderLabelModal
        order={labelOrder}
        lang={lang}
        onClose={() => setLabelOrder(null)}
      />

      {/* Delete Daily Summary Confirm */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t.confirmDeleteSaleTitle}
        description={`${deleteTarget ? formatDateDisplay(deleteTarget.dateKey) : ''} — ${t.confirmDeleteSaleDesc}`}
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
        busy={deleting}
        onConfirm={handleConfirmDeleteDaily}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Delete Individual Order Confirm */}
      <ConfirmDialog
        open={Boolean(deleteOrderTarget)}
        title={t.confirmDeleteOrderTitle}
        description={
          deleteOrderTarget
            ? `#${deleteOrderTarget.orderNumber} (${formatBDT(deleteOrderTarget.subtotal)}) — ${t.confirmDeleteOrderDesc}`
            : ''
        }
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
        busy={deleting}
        onConfirm={handleConfirmDeleteOrder}
        onCancel={() => setDeleteOrderTarget(null)}
      />
    </div>
  );
}
