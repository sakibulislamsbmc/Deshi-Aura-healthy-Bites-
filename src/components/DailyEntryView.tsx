import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Info,
  Loader2,
  Minus,
  Package,
  Plus,
  RotateCcw,
  Save,
  Sun,
  Sunset,
  Layers,
  Receipt,
} from 'lucide-react';
import type {
  ActivePartnerSession,
  DailySale,
  ExpenseRecord,
  Language,
  Product,
  SaleEntryDraftRow,
  SaleLineItem,
  SaleShift,
  SaveSaleMode,
} from '@/src/types';
import {
  formatBDT,
  formatCount,
  formatDateDisplay,
  getDhakaToday,
  shiftDateKey,
} from '@/src/lib/dates';
import { fetchDailySaleByDate, saveDailySale } from '@/src/lib/salesService';
import { extractFriendlyErrorMessage } from '@/src/lib/firebase';
import { getDisplayProductName, useTranslations } from '@/src/lib/i18n';
import { GlassIcon } from './GlassIcon';

type EntryTab = SaleShift | 'total';

interface DailyEntryViewProps {
  lang: Language;
  activePartner: ActivePartnerSession;
  products: Product[];
  expenses: ExpenseRecord[];
  selectedDate: string;
  onChangeDate: (dateKey: string) => void;
  onSaved: (summary: DailySale, items: SaleLineItem[]) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onGoToProducts: () => void;
}

export function DailyEntryView({
  lang,
  activePartner,
  products,
  expenses,
  selectedDate,
  onChangeDate,
  onSaved,
  onNotify,
  onGoToProducts,
}: DailyEntryViewProps) {
  const t = useTranslations(lang);
  const today = getDhakaToday();
  const yesterday = shiftDateKey(today, -1);

  const [entryTab, setEntryTab] = useState<EntryTab>('morning');
  const [loadingDate, setLoadingDate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [existingSummary, setExistingSummary] = useState<DailySale | null>(null);
  const [existingItems, setExistingItems] = useState<SaleLineItem[]>([]);
  const [mode, setMode] = useState<SaveSaleMode>('replace');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<SaleEntryDraftRow[]>([]);

  const activeShift: SaleShift = entryTab === 'afternoon' ? 'afternoon' : 'morning';

  // Load existing record whenever selectedDate or product catalog changes
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoadingDate(true);
      try {
        const { summary, items } = await fetchDailySaleByDate(selectedDate);
        if (cancelled) return;
        setExistingSummary(summary);
        setExistingItems(items);
        setNotes(summary?.notes || '');
        setMode('replace');
        buildRows('replace', activeShift, products, items);
      } catch (err) {
        if (!cancelled) {
          onNotify('error', extractFriendlyErrorMessage(err, t.errorLoad));
        }
      } finally {
        if (!cancelled) setLoadingDate(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, products]);

  function buildRows(
    targetMode: SaveSaleMode,
    targetShift: SaleShift,
    catalog: Product[],
    allSavedItems: SaleLineItem[],
  ) {
    const shiftSaved = allSavedItems.filter((i) => (i.shift || 'morning') === targetShift);
    const savedMap = new Map(shiftSaved.map((i) => [i.productId, i]));
    const activeCatalog = catalog.filter((p) => p.isActive);
    const activeIds = new Set(activeCatalog.map((p) => p.id));

    const nextRows: SaleEntryDraftRow[] = activeCatalog.map((p) => {
      const saved = savedMap.get(p.id);
      const unitPrice = saved ? saved.unitPrice : p.price;
      return {
        productId: p.id,
        productName: p.name,
        productNameBn: p.nameBn || '',
        unitPrice,
        catalogPrice: p.price,
        quantity: targetMode === 'replace' && saved ? saved.quantity : 0,
        isPreservedPrice: Boolean(saved && saved.unitPrice !== p.price),
      };
    });

    for (const saved of shiftSaved) {
      if (!activeIds.has(saved.productId)) {
        const foundCatalog = catalog.find((p) => p.id === saved.productId);
        nextRows.push({
          productId: saved.productId,
          productName: saved.productName,
          productNameBn: saved.productNameBn || foundCatalog?.nameBn || '',
          unitPrice: saved.unitPrice,
          catalogPrice: foundCatalog ? foundCatalog.price : saved.unitPrice,
          quantity: targetMode === 'replace' ? saved.quantity : 0,
          isPreservedPrice: Boolean(foundCatalog && saved.unitPrice !== foundCatalog.price),
          isInactive: true,
        });
      }
    }

    setRows(nextRows);
  }

  function handleTabSwitch(nextTab: EntryTab) {
    setEntryTab(nextTab);
    if (nextTab !== 'total') {
      setMode('replace');
      buildRows('replace', nextTab, products, existingItems);
    }
  }

  function handleModeSwitch(nextMode: SaveSaleMode) {
    setMode(nextMode);
    buildRows(nextMode, activeShift, products, existingItems);
  }

  function updateRowQty(productId: string, rawQty: number) {
    const qty = Math.max(0, Math.min(100000, Number.isFinite(rawQty) ? Math.floor(rawQty) : 0));
    setRows((prev) => prev.map((r) => (r.productId === productId ? { ...r, quantity: qty } : r)));
  }

  function applyCatalogPrice(productId: string) {
    setRows((prev) =>
      prev.map((r) =>
        r.productId === productId
          ? { ...r, unitPrice: r.catalogPrice, isPreservedPrice: false }
          : r,
      ),
    );
  }

  function resetAllQuantities() {
    setRows((prev) => prev.map((r) => ({ ...r, quantity: 0 })));
  }

  // Expenses for selected date split by shift
  const dayExpenses = useMemo(() => {
    let morning = 0;
    let afternoon = 0;
    for (const e of expenses) {
      if (e.dateKey !== selectedDate) continue;
      if (e.shift === 'afternoon') afternoon += e.amount;
      else morning += e.amount;
    }
    return {
      morning: Math.round(morning * 100) / 100,
      afternoon: Math.round(afternoon * 100) / 100,
      total: Math.round((morning + afternoon) * 100) / 100,
    };
  }, [expenses, selectedDate]);

  // Saved items split by shift
  const savedMorningStats = useMemo(() => {
    let revenue = 0;
    let pieces = 0;
    for (const i of existingItems) {
      if ((i.shift || 'morning') === 'morning') {
        revenue += i.subtotal;
        pieces += i.quantity;
      }
    }
    return { revenue: Math.round(revenue * 100) / 100, pieces };
  }, [existingItems]);

  const savedAfternoonStats = useMemo(() => {
    let revenue = 0;
    let pieces = 0;
    for (const i of existingItems) {
      if (i.shift === 'afternoon') {
        revenue += i.subtotal;
        pieces += i.quantity;
      }
    }
    return { revenue: Math.round(revenue * 100) / 100, pieces };
  }, [existingItems]);

  const batchTotals = useMemo(() => {
    let totalPieces = 0;
    let totalRevenue = 0;
    for (const r of rows) {
      totalPieces += r.quantity;
      totalRevenue += r.unitPrice * r.quantity;
    }
    return {
      totalPieces,
      totalRevenue: Math.round(totalRevenue * 100) / 100,
    };
  }, [rows]);

  const currentShiftSaved = activeShift === 'morning' ? savedMorningStats : savedAfternoonStats;
  const otherShiftSaved = activeShift === 'morning' ? savedAfternoonStats : savedMorningStats;

  const projectedShiftTotal = useMemo(() => {
    if (mode === 'add' && currentShiftSaved.pieces > 0) {
      return {
        pieces: currentShiftSaved.pieces + batchTotals.totalPieces,
        revenue: Math.round((currentShiftSaved.revenue + batchTotals.totalRevenue) * 100) / 100,
      };
    }
    return { pieces: batchTotals.totalPieces, revenue: batchTotals.totalRevenue };
  }, [mode, currentShiftSaved, batchTotals]);

  const projectedDayTotal = useMemo(
    () => ({
      pieces: projectedShiftTotal.pieces + otherShiftSaved.pieces,
      revenue: Math.round((projectedShiftTotal.revenue + otherShiftSaved.revenue) * 100) / 100,
    }),
    [projectedShiftTotal, otherShiftSaved],
  );

  // Combined product-wise End-of-Day reconciliation table
  const dayReconciliationRows = useMemo(() => {
    const map = new Map<
      string,
      {
        productId: string;
        productName: string;
        productNameBn: string;
        morningQty: number;
        morningRev: number;
        afternoonQty: number;
        afternoonRev: number;
      }
    >();
    for (const item of existingItems) {
      const prev = map.get(item.productId) || {
        productId: item.productId,
        productName: item.productName,
        productNameBn: item.productNameBn || '',
        morningQty: 0,
        morningRev: 0,
        afternoonQty: 0,
        afternoonRev: 0,
      };
      if ((item.shift || 'morning') === 'morning') {
        prev.morningQty += item.quantity;
        prev.morningRev += item.subtotal;
      } else {
        prev.afternoonQty += item.quantity;
        prev.afternoonRev += item.subtotal;
      }
      map.set(item.productId, prev);
    }
    return Array.from(map.values()).sort(
      (a, b) => b.morningRev + b.afternoonRev - (a.morningRev + a.afternoonRev),
    );
  }, [existingItems]);

  async function handleSave() {
    if (saving || entryTab === 'total') return;
    setSaving(true);
    try {
      const result = await saveDailySale({
        dateKey: selectedDate,
        shift: activeShift,
        draftRows: rows,
        notes,
        mode: currentShiftSaved.pieces > 0 ? mode : 'replace',
        existingSummary,
        existingItems,
        activePartner,
      });
      setExistingSummary(result.summary);
      setExistingItems(result.items);
      if (mode === 'add') {
        setMode('replace');
        buildRows('replace', activeShift, products, result.items);
      }
      onSaved(result.summary, result.items);
      const shiftLabel = activeShift === 'morning' ? t.shiftShortMorning : t.shiftShortAfternoon;
      onNotify(
        'success',
        result.syncedNow
          ? `${t.savedSuccess} (${shiftLabel} · ${formatDateDisplay(selectedDate)})`
          : lang === 'bn'
            ? `অফলাইনে সংরক্ষিত হয়েছে! অনলাইনে এলেই সিঙ্ক হবে (${shiftLabel})`
            : `Saved offline! Will auto-sync when online (${shiftLabel})`,
      );
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setSaving(false);
    }
  }

  const hasActiveProducts = products.some((p) => p.isActive);
  const dayNetSales = Math.round((savedMorningStats.revenue + savedAfternoonStats.revenue) * 100) / 100;
  const dayNetProfit = Math.round((dayNetSales - dayExpenses.total) * 100) / 100;

  return (
    <div className="space-y-5">
      {/* Header & Date Controls */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143D2B] tracking-tight">
            {t.dailyEntryTitle}
          </h1>
          <p className="mt-1 text-sm text-[#52645A]">{t.dailyEntrySubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center glass-card rounded-2xl px-3 min-h-[44px]">
            <Calendar className="w-4 h-4 text-[#143D2B] mr-2 shrink-0" />
            <input
              type="date"
              value={selectedDate}
              max="2099-12-31"
              min="2020-01-01"
              onChange={(e) => {
                if (e.target.value) onChangeDate(e.target.value);
              }}
              aria-label={t.selectDate}
              className="text-sm font-mono font-medium text-[#1A2921] bg-transparent outline-none cursor-pointer"
            />
          </div>
          <button
            type="button"
            onClick={() => onChangeDate(today)}
            className={`min-h-[44px] px-4 rounded-2xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              selectedDate === today
                ? 'btn-3d-forest text-white'
                : 'glass-card text-[#1A2921] hover:bg-white/80'
            }`}
          >
            {t.today}
          </button>
          <button
            type="button"
            onClick={() => onChangeDate(yesterday)}
            className={`min-h-[44px] px-4 rounded-2xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              selectedDate === yesterday
                ? 'btn-3d-forest text-white'
                : 'glass-card text-[#1A2921] hover:bg-white/80'
            }`}
          >
            {t.yesterday}
          </button>
        </div>
      </section>

      {/* Morning / Afternoon / End-of-Day Shift Switcher */}
      <section className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => handleTabSwitch('morning')}
          className={`p-3 sm:p-4 rounded-2xl flex items-center gap-3 transition-all cursor-pointer text-left ${
            entryTab === 'morning'
              ? 'glass-card ring-2 ring-[#E89B21]/50 bg-white/85'
              : 'glass-card opacity-85 hover:opacity-100'
          }`}
        >
          <GlassIcon icon={Sun} tone="amber" size="sm" />
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-[#143D2B] truncate">
              {t.shiftMorning}
            </p>
            <p className="font-mono text-xs font-semibold text-[#D96B27] tabular-nums">
              {formatBDT(savedMorningStats.revenue)}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleTabSwitch('afternoon')}
          className={`p-3 sm:p-4 rounded-2xl flex items-center gap-3 transition-all cursor-pointer text-left ${
            entryTab === 'afternoon'
              ? 'glass-card ring-2 ring-[#D96B27]/55 bg-white/85'
              : 'glass-card opacity-85 hover:opacity-100'
          }`}
        >
          <GlassIcon icon={Sunset} tone="orange" size="sm" />
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-[#143D2B] truncate">
              {t.shiftAfternoon}
            </p>
            <p className="font-mono text-xs font-semibold text-[#D96B27] tabular-nums">
              {formatBDT(savedAfternoonStats.revenue)}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleTabSwitch('total')}
          className={`p-3 sm:p-4 rounded-2xl flex items-center gap-3 transition-all cursor-pointer text-left ${
            entryTab === 'total'
              ? 'glass-dark text-white ring-2 ring-[#143D2B]/40'
              : 'glass-card opacity-85 hover:opacity-100'
          }`}
        >
          <GlassIcon icon={Layers} tone={entryTab === 'total' ? 'frost' : 'forest'} size="sm" />
          <div className="min-w-0">
            <p className={`text-xs sm:text-sm font-bold truncate ${entryTab === 'total' ? 'text-white' : 'text-[#143D2B]'}`}>
              {t.shiftDayTotal}
            </p>
            <p className={`font-mono text-xs font-semibold tabular-nums ${entryTab === 'total' ? 'text-[#F5D2B5]' : 'text-[#143D2B]'}`}>
              {formatBDT(dayNetSales)}
            </p>
          </div>
        </button>
      </section>

      {loadingDate ? (
        <div className="glass-card rounded-3xl p-12 flex flex-col items-center justify-center gap-3 text-[#52645A]">
          <Loader2 className="w-6 h-6 animate-spin text-[#143D2B]" />
          <p className="text-sm">{t.loadingDate}</p>
        </div>
      ) : entryTab === 'total' ? (
        /* End-of-Day Combined Summary Tab */
        <div className="space-y-5">
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="glass-card rounded-3xl p-5 space-y-2">
              <div className="flex items-center gap-2.5">
                <GlassIcon icon={Sun} tone="amber" size="sm" />
                <h3 className="font-display text-base font-bold text-[#143D2B]">{t.shiftMorning}</h3>
              </div>
              <div className="pt-2 space-y-1 text-sm font-mono tabular-nums">
                <div className="flex justify-between">
                  <span className="font-sans text-[#52645A]">{t.revenueLabel}</span>
                  <span className="font-bold text-[#143D2B]">{formatBDT(savedMorningStats.revenue)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-[#52645A]">{t.expensesLabel}</span>
                  <span className="font-bold text-red-700">{formatBDT(dayExpenses.morning)}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-[#143D2B]/10">
                  <span className="font-sans font-semibold text-[#143D2B]">{t.profitLabel}</span>
                  <span className="font-bold text-[#D96B27]">
                    {formatBDT(savedMorningStats.revenue - dayExpenses.morning)}
                  </span>
                </div>
              </div>
            </div>

            <div className="glass-card rounded-3xl p-5 space-y-2">
              <div className="flex items-center gap-2.5">
                <GlassIcon icon={Sunset} tone="orange" size="sm" />
                <h3 className="font-display text-base font-bold text-[#143D2B]">{t.shiftAfternoon}</h3>
              </div>
              <div className="pt-2 space-y-1 text-sm font-mono tabular-nums">
                <div className="flex justify-between">
                  <span className="font-sans text-[#52645A]">{t.revenueLabel}</span>
                  <span className="font-bold text-[#143D2B]">{formatBDT(savedAfternoonStats.revenue)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-[#52645A]">{t.expensesLabel}</span>
                  <span className="font-bold text-red-700">{formatBDT(dayExpenses.afternoon)}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-[#143D2B]/10">
                  <span className="font-sans font-semibold text-[#143D2B]">{t.profitLabel}</span>
                  <span className="font-bold text-[#D96B27]">
                    {formatBDT(savedAfternoonStats.revenue - dayExpenses.afternoon)}
                  </span>
                </div>
              </div>
            </div>

            <div className="glass-dark text-white rounded-3xl p-5 space-y-2">
              <div className="flex items-center gap-2.5">
                <GlassIcon icon={Layers} tone="frost" size="sm" />
                <h3 className="font-display text-base font-bold">{t.shiftDayTotal}</h3>
              </div>
              <div className="pt-2 space-y-1 text-sm font-mono tabular-nums">
                <div className="flex justify-between">
                  <span className="font-sans text-[#EBF2EE]/80">{t.totalRevenue}</span>
                  <span className="font-bold text-white">{formatBDT(dayNetSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-[#EBF2EE]/80">{t.totalExpensesLabel}</span>
                  <span className="font-bold text-red-300">{formatBDT(dayExpenses.total)}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-white/15">
                  <span className="font-sans font-semibold text-[#F5D2B5]">{t.profitLabel}</span>
                  <span className="font-bold text-lg text-[#F5D2B5]">{formatBDT(dayNetProfit)}</span>
                </div>
              </div>
            </div>
          </section>

          {/* Product-wise Morning + Afternoon Combined Table */}
          <section className="glass-card rounded-3xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#143D2B]/10 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#143D2B]">
                {lang === 'bn' ? 'পণ্যভিত্তিক সকাল + বিকাল মোট হিসাব' : 'Product-Wise Combined Day Total'}
              </h2>
              <span className="font-mono text-xs text-[#52645A]">{formatDateDisplay(selectedDate)}</span>
            </div>

            {dayReconciliationRows.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#52645A]">{t.noDataForPeriod}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#143D2B]/10 text-left text-xs font-semibold text-[#52645A]">
                      <th className="py-3 px-5">{t.product}</th>
                      <th className="py-3 px-3 text-right">{t.shiftShortMorning}</th>
                      <th className="py-3 px-3 text-right">{t.shiftShortAfternoon}</th>
                      <th className="py-3 px-5 text-right">{t.shiftDayTotal}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#143D2B]/8">
                    {dayReconciliationRows.map((row) => (
                      <tr key={row.productId} className="hover:bg-white/40">
                        <td className="py-3.5 px-5 font-medium text-[#1A2921]">
                          {getDisplayProductName({ name: row.productName, nameBn: row.productNameBn }, lang)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono text-xs text-[#52645A] tabular-nums">
                          {row.morningQty > 0 ? `${row.morningQty} · ${formatBDT(row.morningRev)}` : '—'}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono text-xs text-[#52645A] tabular-nums">
                          {row.afternoonQty > 0 ? `${row.afternoonQty} · ${formatBDT(row.afternoonRev)}` : '—'}
                        </td>
                        <td className="py-3.5 px-5 text-right font-mono font-bold text-[#143D2B] tabular-nums">
                          {row.morningQty + row.afternoonQty} · {formatBDT(row.morningRev + row.afternoonRev)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-[#143D2B]/15 bg-white/40 font-bold text-[#143D2B]">
                      <td className="py-3.5 px-5">{t.shiftDayTotal}</td>
                      <td className="py-3.5 px-3 text-right font-mono text-xs tabular-nums">
                        {savedMorningStats.pieces} · {formatBDT(savedMorningStats.revenue)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono text-xs tabular-nums">
                        {savedAfternoonStats.pieces} · {formatBDT(savedAfternoonStats.revenue)}
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono text-base text-[#D96B27] tabular-nums">
                        {savedMorningStats.pieces + savedAfternoonStats.pieces} · {formatBDT(dayNetSales)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : (
        <>
          {/* Existing Shift Record Notice */}
          {currentShiftSaved.pieces > 0 && (
            <section className="glass-card rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
              <div className="flex items-start gap-3">
                <Info className="w-5 h-5 text-[#143D2B] shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-[#143D2B]">
                    {activeShift === 'morning' ? t.shiftMorning : t.shiftAfternoon}: {t.existingRecordNotice}
                  </p>
                  <p className="text-xs text-[#52645A] mt-0.5 font-mono tabular-nums">
                    {formatBDT(currentShiftSaved.revenue)} · {formatCount(currentShiftSaved.pieces)} {t.pieces}
                    {existingSummary?.updatedByName ? ` · ${existingSummary.updatedByName}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 p-1 glass-seg rounded-2xl self-start lg:self-auto">
                <button
                  type="button"
                  onClick={() => handleModeSwitch('replace')}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    mode === 'replace' ? 'glass-seg-active text-[#143D2B]' : 'text-[#52645A]'
                  }`}
                >
                  {t.modeReplace}
                </button>
                <button
                  type="button"
                  onClick={() => handleModeSwitch('add')}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    mode === 'add' ? 'btn-3d-orange text-white' : 'text-[#52645A]'
                  }`}
                >
                  {t.modeAdd}
                </button>
              </div>
            </section>
          )}

          {!hasActiveProducts && rows.length === 0 ? (
            <div className="glass-card rounded-3xl p-10 text-center">
              <GlassIcon icon={Package} tone="forest" size="lg" className="mx-auto mb-4" />
              <p className="text-sm text-[#52645A] max-w-md mx-auto">{t.noActiveProducts}</p>
              <button
                type="button"
                onClick={onGoToProducts}
                className="mt-5 min-h-[44px] px-5 py-2 rounded-2xl btn-3d-forest text-white text-sm font-semibold cursor-pointer"
              >
                {t.goToProducts}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* Product Quantity Sheet */}
              <div className="xl:col-span-8 glass-card rounded-3xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#143D2B]/10 flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold text-[#143D2B] inline-flex items-center gap-2">
                    <GlassIcon
                      icon={activeShift === 'morning' ? Sun : Sunset}
                      tone={activeShift === 'morning' ? 'amber' : 'orange'}
                      size="xs"
                    />
                    <span>
                      {activeShift === 'morning' ? t.shiftMorning : t.shiftAfternoon} ·{' '}
                      {formatDateDisplay(selectedDate)}
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={resetAllQuantities}
                    className="text-xs font-medium text-[#52645A] hover:text-[#143D2B] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t.clearZeros}</span>
                  </button>
                </div>

                <div className="hidden sm:grid sm:grid-cols-12 px-5 py-3 border-b border-[#143D2B]/10 text-xs font-semibold text-[#52645A]">
                  <div className="col-span-5">{t.product}</div>
                  <div className="col-span-2 text-right">{t.unitPrice}</div>
                  <div className="col-span-3 text-center">{t.quantity}</div>
                  <div className="col-span-2 text-right">{t.totalAmount}</div>
                </div>

                <div className="divide-y divide-[#143D2B]/8">
                  {rows.map((row) => {
                    const subtotal = Math.round(row.unitPrice * row.quantity * 100) / 100;
                    const displayName = getDisplayProductName(
                      { name: row.productName, nameBn: row.productNameBn },
                      lang,
                    );
                    const secondaryName = lang === 'bn' ? row.productName : row.productNameBn;

                    return (
                      <div
                        key={row.productId}
                        className={`px-4 sm:px-5 py-3.5 flex flex-col sm:grid sm:grid-cols-12 sm:items-center gap-3 transition-colors ${
                          row.quantity > 0 ? 'bg-[#FDF1E8]/45' : 'hover:bg-white/40'
                        }`}
                      >
                        <div className="sm:col-span-5 min-w-0">
                          <div className="flex items-baseline gap-2">
                            <p className="font-semibold text-[#1A2921] truncate">{displayName}</p>
                            {row.isInactive && (
                              <span className="text-[11px] text-[#52645A]">· {t.statusInactive}</span>
                            )}
                          </div>
                          {secondaryName && (
                            <p className="text-xs text-[#52645A] truncate">{secondaryName}</p>
                          )}
                          {row.isPreservedPrice && (
                            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#D96B27]">
                              <span>{t.preservedPriceNote}</span>
                              <button
                                type="button"
                                onClick={() => applyCatalogPrice(row.productId)}
                                className="underline hover:text-[#B85518] cursor-pointer"
                              >
                                {t.useCurrentPrice} ({formatBDT(row.catalogPrice)})
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="hidden sm:block sm:col-span-2 text-right font-mono text-sm text-[#1A2921] tabular-nums">
                          {formatBDT(row.unitPrice)}
                        </div>

                        <div className="flex items-center justify-between gap-3 sm:contents">
                          <span className="sm:hidden font-mono text-sm text-[#52645A] tabular-nums shrink-0">
                            {formatBDT(row.unitPrice)}
                          </span>

                          <div className="sm:col-span-3 flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => updateRowQty(row.productId, row.quantity - 1)}
                              aria-label={`Decrease ${row.productName}`}
                              className="w-11 h-11 sm:w-9 sm:h-9 rounded-xl bg-white/80 border border-white/90 shadow-xs hover:bg-white active:scale-95 flex items-center justify-center text-[#143D2B] cursor-pointer shrink-0"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <input
                              type="number"
                              inputMode="numeric"
                              min={0}
                              max={100000}
                              value={row.quantity === 0 ? '' : row.quantity}
                              placeholder="0"
                              aria-label={`${row.productName} quantity`}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateRowQty(row.productId, val === '' ? 0 : parseInt(val, 10));
                              }}
                              className="w-16 h-11 sm:h-9 rounded-xl border border-white/90 bg-white/80 text-center font-mono text-base sm:text-sm font-semibold text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15 tabular-nums shadow-[inset_0_1px_2px_rgba(20,61,43,0.08)]"
                            />
                            <button
                              type="button"
                              onClick={() => updateRowQty(row.productId, row.quantity + 1)}
                              aria-label={`Increase ${row.productName}`}
                              className="w-11 h-11 sm:w-9 sm:h-9 rounded-xl bg-white/80 border border-white/90 shadow-xs hover:bg-[#EBF2EE] active:scale-95 flex items-center justify-center text-[#143D2B] cursor-pointer shrink-0"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="sm:col-span-2 text-right font-mono text-sm font-semibold tabular-nums min-w-[74px]">
                            <span className={subtotal > 0 ? 'text-[#D96B27]' : 'text-[#9AA59F]'}>
                              {formatBDT(subtotal)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Sticky Summary & Save Panel */}
              <aside className="xl:col-span-4 space-y-4 xl:sticky xl:top-20">
                <div className="glass-card rounded-3xl p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-[#143D2B]/10 pb-3">
                    <span className="text-xs font-semibold text-[#143D2B]">
                      {activeShift === 'morning' ? t.shiftMorning : t.shiftAfternoon}
                    </span>
                    <span className="font-mono text-xs font-semibold text-[#52645A] tabular-nums">
                      {formatDateDisplay(selectedDate)}
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm text-[#52645A]">{t.totalPiecesLabel}</span>
                      <span className="font-mono text-lg font-semibold text-[#143D2B] tabular-nums">
                        {formatCount(projectedShiftTotal.pieces)}{' '}
                        <span className="text-xs font-sans font-normal text-[#52645A]">{t.pieces}</span>
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between">
                      <span className="text-sm font-medium text-[#1A2921]">{t.shiftSalesLabel}</span>
                      <span className="font-mono text-2xl font-bold text-[#D96B27] tabular-nums">
                        {formatBDT(projectedShiftTotal.revenue)}
                      </span>
                    </div>

                    <div className="pt-2.5 border-t border-[#143D2B]/10 space-y-1.5 text-xs">
                      <div className="flex justify-between text-[#52645A]">
                        <span>
                          {activeShift === 'morning' ? t.shiftShortAfternoon : t.shiftShortMorning}
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatBDT(otherShiftSaved.revenue)}
                        </span>
                      </div>
                      <div className="flex justify-between text-sm font-bold text-[#143D2B]">
                        <span>{t.shiftDayTotal}</span>
                        <span className="font-mono tabular-nums">
                          {formatBDT(projectedDayTotal.revenue)}
                        </span>
                      </div>
                      <div className="flex justify-between text-[#52645A] pt-1">
                        <span className="inline-flex items-center gap-1">
                          <Receipt className="w-3 h-3 text-red-700" />
                          {t.expensesLabel} ({activeShift === 'morning' ? t.shiftShortMorning : t.shiftShortAfternoon})
                        </span>
                        <span className="font-mono text-red-700 tabular-nums">
                          {formatBDT(activeShift === 'morning' ? dayExpenses.morning : dayExpenses.afternoon)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="daily-sales-notes"
                      className="block text-xs font-medium text-[#52645A] mb-1.5"
                    >
                      {t.notesLabel}
                    </label>
                    <textarea
                      id="daily-sales-notes"
                      rows={2}
                      maxLength={500}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={t.notesPlaceholder}
                      className="w-full rounded-2xl border border-white/85 bg-white/70 px-3.5 py-2.5 text-sm text-[#1A2921] placeholder:text-[#8E9B94] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15 resize-none"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={saving || (mode === 'add' && currentShiftSaved.pieces > 0 && batchTotals.totalPieces === 0)}
                    onClick={handleSave}
                    className="w-full min-h-[50px] px-5 py-3 rounded-2xl btn-3d-forest text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-55 cursor-pointer"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t.saving}</span>
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        <span>
                          {lang === 'bn'
                            ? `${activeShift === 'morning' ? 'সকালের' : 'বিকালের'} বিক্রয় সেভ করুন`
                            : `Save ${activeShift === 'morning' ? 'Morning' : 'Afternoon'} Sales`}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </aside>
            </div>
          )}
        </>
      )}
    </div>
  );
}
