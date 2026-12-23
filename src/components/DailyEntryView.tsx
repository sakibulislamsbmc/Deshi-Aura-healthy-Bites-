import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Info,
  Minus,
  Plus,
  RotateCcw,
  Save,
  Loader2,
  Package,
} from 'lucide-react';
import type {
  DailySale,
  Language,
  Product,
  SaleEntryDraftRow,
  SaleLineItem,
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

interface DailyEntryViewProps {
  lang: Language;
  products: Product[];
  selectedDate: string;
  onChangeDate: (dateKey: string) => void;
  onSaved: (summary: DailySale, items: SaleLineItem[]) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onGoToProducts: () => void;
}

export function DailyEntryView({
  lang,
  products,
  selectedDate,
  onChangeDate,
  onSaved,
  onNotify,
  onGoToProducts,
}: DailyEntryViewProps) {
  const t = useTranslations(lang);
  const today = getDhakaToday();
  const yesterday = shiftDateKey(today, -1);

  const [loadingDate, setLoadingDate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [existingSummary, setExistingSummary] = useState<DailySale | null>(null);
  const [existingItems, setExistingItems] = useState<SaleLineItem[]>([]);
  const [mode, setMode] = useState<SaveSaleMode>('replace');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<SaleEntryDraftRow[]>([]);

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
        buildRows('replace', products, items);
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
    catalog: Product[],
    savedItems: SaleLineItem[],
  ) {
    const savedMap = new Map(savedItems.map((i) => [i.productId, i]));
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

    // Include historical items from this date whose product was deactivated or deleted
    for (const saved of savedItems) {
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

  function handleModeSwitch(nextMode: SaveSaleMode) {
    setMode(nextMode);
    buildRows(nextMode, products, existingItems);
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

  // Projected day totals when in "add" mode
  const projectedTotals = useMemo(() => {
    if (mode !== 'add' || !existingSummary) return batchTotals;
    return {
      totalPieces: existingSummary.totalItems + batchTotals.totalPieces,
      totalRevenue: Math.round((existingSummary.totalRevenue + batchTotals.totalRevenue) * 100) / 100,
    };
  }, [mode, existingSummary, batchTotals]);

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    try {
      const result = await saveDailySale({
        dateKey: selectedDate,
        draftRows: rows,
        notes,
        mode: existingSummary ? mode : 'replace',
        existingSummary,
        existingItems,
      });
      setExistingSummary(result.summary);
      setExistingItems(result.items);
      if (mode === 'add') {
        setMode('replace');
        buildRows('replace', products, result.items);
      }
      onSaved(result.summary, result.items);
      onNotify('success', `${t.savedSuccess} (${formatDateDisplay(selectedDate)})`);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setSaving(false);
    }
  }

  const hasActiveProducts = products.some((p) => p.isActive);

  return (
    <div className="space-y-5">
      {/* Header & Date Controls */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143D2B] tracking-tight">
            {t.dailyEntryTitle}
          </h1>
          <p className="mt-1 text-sm text-[#56655D]">
            {t.dailyEntrySubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center bg-white rounded-xl border border-[#E6E0D4] px-3 min-h-[44px]">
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
              className="text-sm font-mono font-medium text-[#1E2B24] bg-transparent outline-none cursor-pointer"
            />
          </div>
          <button
            type="button"
            onClick={() => onChangeDate(today)}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              selectedDate === today
                ? 'bg-[#143D2B] text-white'
                : 'bg-white border border-[#E6E0D4] text-[#1E2B24] hover:bg-[#EBF2EE]'
            }`}
          >
            {t.today}
          </button>
          <button
            type="button"
            onClick={() => onChangeDate(yesterday)}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              selectedDate === yesterday
                ? 'bg-[#143D2B] text-white'
                : 'bg-white border border-[#E6E0D4] text-[#1E2B24] hover:bg-[#EBF2EE]'
            }`}
          >
            {t.yesterday}
          </button>
        </div>
      </section>

      {/* Existing Record Notice & Duplicate Prevention Mode Switch */}
      {!loadingDate && existingSummary && (
        <section className="bg-[#EBF2EE] rounded-2xl border border-[#143D2B]/15 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="flex items-start gap-3">
            <Info className="w-5 h-5 text-[#143D2B] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[#143D2B]">
                {t.existingRecordNotice}: {formatDateDisplay(selectedDate)}
              </p>
              <p className="text-xs text-[#56655D] mt-0.5 font-mono tabular-nums">
                {formatBDT(existingSummary.totalRevenue)} · {formatCount(existingSummary.totalItems)} {t.pieces} · {t.savedTimes} {existingSummary.entriesCount} {t.timesLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-white rounded-xl border border-[#E6E0D4] self-start lg:self-auto">
            <button
              type="button"
              onClick={() => handleModeSwitch('replace')}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'replace'
                  ? 'bg-[#143D2B] text-white'
                  : 'text-[#56655D] hover:text-[#143D2B]'
              }`}
            >
              {t.modeReplace}
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('add')}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'add'
                  ? 'bg-[#D96B27] text-white'
                  : 'text-[#56655D] hover:text-[#143D2B]'
              }`}
            >
              {t.modeAdd}
            </button>
          </div>
        </section>
      )}

      {/* Main Entry Sheet */}
      {loadingDate ? (
        <div className="bg-white rounded-2xl border border-[#E6E0D4] p-12 flex flex-col items-center justify-center gap-3 text-[#56655D]">
          <Loader2 className="w-6 h-6 animate-spin text-[#143D2B]" />
          <p className="text-sm">{t.loadingDate}</p>
        </div>
      ) : !hasActiveProducts && rows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E6E0D4] p-10 text-center">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#EBF2EE] text-[#143D2B] flex items-center justify-center mb-4">
            <Package className="w-6 h-6" />
          </div>
          <p className="text-sm text-[#56655D] max-w-md mx-auto">
            {t.noActiveProducts}
          </p>
          <button
            type="button"
            onClick={onGoToProducts}
            className="mt-5 min-h-[44px] px-5 py-2 rounded-xl bg-[#143D2B] text-white text-sm font-semibold hover:bg-[#1D523B] transition-colors cursor-pointer"
          >
            {t.goToProducts}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Product Quantity Sheet */}
          <div className="xl:col-span-8 bg-white rounded-2xl border border-[#E6E0D4] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E6E0D4] flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-[#56655D]">
                {existingSummary
                  ? mode === 'add'
                    ? t.modeAddHint
                    : t.modeReplaceHint
                  : formatDateDisplay(selectedDate)}
              </p>
              <button
                type="button"
                onClick={resetAllQuantities}
                className="text-xs font-medium text-[#56655D] hover:text-[#143D2B] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t.clearZeros}</span>
              </button>
            </div>

            {/* Desktop Table Header */}
            <div className="hidden sm:grid sm:grid-cols-12 px-5 py-3 border-b border-[#E6E0D4] bg-[#F9F7F2]/60 text-xs font-semibold text-[#56655D]">
              <div className="col-span-5">{t.product}</div>
              <div className="col-span-2 text-right">{t.unitPrice}</div>
              <div className="col-span-3 text-center">{t.quantity}</div>
              <div className="col-span-2 text-right">{t.totalAmount}</div>
            </div>

            <div className="divide-y divide-[#EFEAE0]">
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
                      row.quantity > 0 ? 'bg-[#FDF1E8]/35' : 'hover:bg-[#F9F7F2]/50'
                    }`}
                  >
                    {/* Product Info */}
                    <div className="sm:col-span-5 min-w-0">
                      <div className="flex items-baseline gap-2">
                        <p className="font-medium text-[#1E2B24] truncate">{displayName}</p>
                        {row.isInactive && (
                          <span className="text-[11px] text-[#56655D] whitespace-nowrap">
                            · {t.statusInactive}
                          </span>
                        )}
                      </div>
                      {secondaryName && (
                        <p className="text-xs text-[#56655D] truncate">{secondaryName}</p>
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

                    {/* Unit Price */}
                    <div className="hidden sm:block sm:col-span-2 text-right font-mono text-sm text-[#1E2B24] tabular-nums">
                      {formatBDT(row.unitPrice)}
                    </div>

                    {/* Mobile row: price + stepper + subtotal */}
                    <div className="flex items-center justify-between gap-3 sm:contents">
                      <span className="sm:hidden font-mono text-sm text-[#56655D] tabular-nums shrink-0">
                        {formatBDT(row.unitPrice)}
                      </span>

                      <div className="sm:col-span-3 flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateRowQty(row.productId, row.quantity - 1)}
                          aria-label={`Decrease ${row.productName}`}
                          className="w-11 h-11 sm:w-9 sm:h-9 rounded-xl border border-[#E6E0D4] bg-white hover:bg-[#F9F7F2] active:scale-95 flex items-center justify-center text-[#143D2B] transition-all cursor-pointer shrink-0"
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
                          className="w-16 h-11 sm:h-9 rounded-xl border border-[#E6E0D4] bg-white text-center font-mono text-base sm:text-sm font-semibold text-[#1E2B24] focus:outline-none focus:border-[#143D2B] focus:ring-2 focus:ring-[#143D2B]/10 tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => updateRowQty(row.productId, row.quantity + 1)}
                          aria-label={`Increase ${row.productName}`}
                          className="w-11 h-11 sm:w-9 sm:h-9 rounded-xl border border-[#E6E0D4] bg-white hover:bg-[#EBF2EE] active:scale-95 flex items-center justify-center text-[#143D2B] transition-all cursor-pointer shrink-0"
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

          {/* Summary & Save Panel */}
          <aside className="xl:col-span-4 space-y-4 xl:sticky xl:top-20">
            <div className="bg-white rounded-2xl border border-[#E6E0D4] p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-[#E6E0D4] pb-3">
                <span className="text-xs font-medium text-[#56655D]">{t.selectDate}</span>
                <span className="font-mono text-sm font-semibold text-[#143D2B] tabular-nums">
                  {formatDateDisplay(selectedDate)}
                </span>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm text-[#56655D]">{t.totalPiecesLabel}</span>
                  <span className="font-mono text-lg font-semibold text-[#143D2B] tabular-nums">
                    {formatCount(batchTotals.totalPieces)}{' '}
                    <span className="text-xs font-sans font-normal text-[#56655D]">
                      {t.pieces}
                    </span>
                  </span>
                </div>

                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-medium text-[#1E2B24]">{t.totalRevenueLabel}</span>
                  <span className="font-mono text-2xl font-bold text-[#D96B27] tabular-nums">
                    {formatBDT(batchTotals.totalRevenue)}
                  </span>
                </div>

                {mode === 'add' && existingSummary && (
                  <div className="pt-2.5 border-t border-[#EFEAE0] flex items-baseline justify-between text-xs text-[#56655D]">
                    <span>New Day Total</span>
                    <span className="font-mono font-semibold text-[#143D2B] tabular-nums">
                      {formatCount(projectedTotals.totalPieces)} {t.pieces} ·{' '}
                      {formatBDT(projectedTotals.totalRevenue)}
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="daily-sales-notes"
                  className="block text-xs font-medium text-[#56655D] mb-1.5"
                >
                  {t.notesLabel}
                </label>
                <textarea
                  id="daily-sales-notes"
                  rows={3}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t.notesPlaceholder}
                  className="w-full rounded-xl border border-[#E6E0D4] bg-[#F9F7F2]/50 px-3.5 py-2.5 text-sm text-[#1E2B24] placeholder:text-[#8E9B94] focus:outline-none focus:border-[#143D2B] focus:ring-2 focus:ring-[#143D2B]/10 resize-none"
                />
                <p className="mt-1 text-right text-[11px] text-[#56655D] font-mono tabular-nums">
                  {notes.length}/500
                </p>
              </div>

              <button
                type="button"
                disabled={saving || (mode === 'add' && batchTotals.totalPieces === 0)}
                onClick={handleSave}
                className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-[#143D2B] hover:bg-[#1D523B] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all disabled:opacity-55 cursor-pointer"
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
                      {!existingSummary
                        ? t.saveDailySales
                        : mode === 'add'
                          ? t.addBatchSales
                          : t.updateDailySales}
                    </span>
                  </>
                )}
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
