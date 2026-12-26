import { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Calendar,
  ChevronDown,
  CreditCard,
  Globe,
  Info,
  Layers,
  Loader2,
  Minus,
  Package,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Save,
  ShoppingBag,
  Smartphone,
  Store,
  Sun,
  Sunset,
  Trash2,
  User,
  UserCheck,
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
  type PosOrderItem,
  type Product,
  type SaleEntryDraftRow,
  type SaleLineItem,
  type SaleShift,
  type SaveSaleMode,
} from '@/src/types';
import {
  formatBDT,
  formatCount,
  formatDateDisplay,
  getDhakaToday,
  shiftDateKey,
} from '@/src/lib/dates';
import {
  createPosOrder,
  deletePosOrder,
  saveDailySale,
  subscribeToDailySaleByDate,
} from '@/src/lib/salesService';
import { extractFriendlyErrorMessage } from '@/src/lib/firebase';
import {
  getDisplayProductName,
  getOrderChannelLabel,
  getPaymentMethodLabel,
  useTranslations,
} from '@/src/lib/i18n';
import { GlassIcon } from './GlassIcon';
import { OrderLabelModal } from './OrderLabelModal';
import { ConfirmDialog } from './ConfirmDialog';

type EntryTab = SaleShift | 'total';
type ShiftSubView = 'pos' | 'bulk';

interface DailyEntryViewProps {
  lang: Language;
  activePartner: ActivePartnerSession;
  products: Product[];
  expenses: ExpenseRecord[];
  orders: PosOrder[];
  selectedDate: string;
  onChangeDate: (dateKey: string) => void;
  onSaved: (summary: DailySale, items: SaleLineItem[]) => void;
  onSaleDeleted: (dateKey: string) => void;
  onOrderCreated: (order: PosOrder, summary: DailySale, items: SaleLineItem[]) => void;
  onOrderDeleted: (orderId: string, summary: DailySale | null, items: SaleLineItem[]) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onGoToProducts: () => void;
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

export function DailyEntryView({
  lang,
  activePartner,
  products,
  expenses,
  orders,
  selectedDate,
  onChangeDate,
  onSaved,
  onSaleDeleted,
  onOrderCreated,
  onOrderDeleted,
  onNotify,
  onGoToProducts,
}: DailyEntryViewProps) {
  const t = useTranslations(lang);
  const today = getDhakaToday();
  const yesterday = shiftDateKey(today, -1);

  const [entryTab, setEntryTab] = useState<EntryTab>('morning');
  const [subView, setSubView] = useState<ShiftSubView>('pos');
  const [loadingDate, setLoadingDate] = useState(false);
  const [saving, setSaving] = useState(false);

  const [existingSummary, setExistingSummary] = useState<DailySale | null>(null);
  const [existingItems, setExistingItems] = useState<SaleLineItem[]>([]);

  // POS Multi-Item Customer Order Builder State
  const [selectedProductId, setSelectedProductId] = useState('');
  const [pickerQty, setPickerQty] = useState(1);
  const [pickerUnitPrice, setPickerUnitPrice] = useState(0);
  const [cart, setCart] = useState<PosOrderItem[]>([]);

  const [orderChannel, setOrderChannel] = useState<OrderChannel>('offline');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [customerName, setCustomerName] = useState('');
  const [customerDetails, setCustomerDetails] = useState('');
  const [orderNotes, setOrderNotes] = useState('');

  // Label print & delete modal state
  const [labelOrder, setLabelOrder] = useState<PosOrder | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PosOrder | null>(null);
  const [deletingOrder, setDeletingOrder] = useState(false);

  // Legacy bulk sheet state
  const [mode, setMode] = useState<SaveSaleMode>('replace');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<SaleEntryDraftRow[]>([]);

  const activeShift: SaleShift = entryTab === 'afternoon' ? 'afternoon' : 'morning';
  const activeProducts = useMemo(() => products.filter((p) => p.isActive), [products]);

  const selectedProduct = useMemo(
    () => activeProducts.find((p) => p.id === selectedProductId) || null,
    [activeProducts, selectedProductId],
  );

  // Live-subscribe to existing daily record whenever selectedDate changes
  useEffect(() => {
    setLoadingDate(true);
    let firstSnap = true;
    const unsub = subscribeToDailySaleByDate(
      selectedDate,
      ({ summary, items }) => {
        setExistingSummary(summary);
        setExistingItems(items);
        if (firstSnap) {
          setNotes(summary?.notes || '');
          setMode('replace');
          buildRows('replace', activeShift, products, items);
          setLoadingDate(false);
          firstSnap = false;
        }
      },
      (err) => {
        setLoadingDate(false);
        onNotify('error', extractFriendlyErrorMessage(err, t.errorLoad));
      },
    );
    return () => {
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  // Keep bulk sheet product catalog synced when products load/change
  useEffect(() => {
    if (subView === 'pos') {
      buildRows('replace', activeShift, products, existingItems);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products]);

  function handleSelectProduct(productId: string) {
    setSelectedProductId(productId);
    const found = activeProducts.find((p) => p.id === productId);
    setPickerUnitPrice(found ? found.price : 0);
    setPickerQty(1);
  }

  function handleAddToCart() {
    if (!selectedProduct) {
      onNotify(
        'error',
        lang === 'bn' ? 'প্রথমে ড্রপডাউন থেকে একটি পণ্য সিলেক্ট করুন।' : 'Please select a product first.',
      );
      return;
    }
    const qty = Math.max(1, Math.min(100000, Math.floor(pickerQty || 1)));
    const price = Number.isFinite(pickerUnitPrice) && pickerUnitPrice >= 0 ? pickerUnitPrice : selectedProduct.price;
    const addSubtotal = Math.round(price * qty * 100) / 100;

    setCart((prev) => {
      const idx = prev.findIndex((item) => item.productId === selectedProduct.id);
      if (idx >= 0) {
        const existing = prev[idx];
        const nextQty = Math.min(100000, existing.quantity + qty);
        const nextSubtotal = Math.round((existing.subtotal + addSubtotal) * 100) / 100;
        const effPrice = Math.round((nextSubtotal / nextQty) * 100) / 100;
        const copy = [...prev];
        copy[idx] = {
          ...existing,
          unitPrice: effPrice,
          quantity: nextQty,
          subtotal: Math.round(effPrice * nextQty * 100) / 100,
        };
        return copy;
      }
      return [
        ...prev,
        {
          productId: selectedProduct.id,
          productName: selectedProduct.name,
          productNameBn: selectedProduct.nameBn || '',
          unitPrice: price,
          quantity: qty,
          subtotal: addSubtotal,
        },
      ];
    });

    // Clear picker so next product can be picked smoothly
    setSelectedProductId('');
    setPickerQty(1);
    setPickerUnitPrice(0);
  }

  function updateCartQty(productId: string, nextQtyRaw: number) {
    const qty = Math.max(1, Math.min(100000, Number.isFinite(nextQtyRaw) ? Math.floor(nextQtyRaw) : 1));
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? {
              ...item,
              quantity: qty,
              subtotal: Math.round(item.unitPrice * qty * 100) / 100,
            }
          : item,
      ),
    );
  }

  function removeFromCart(productId: string) {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  }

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

  const ordersForDate = useMemo(
    () =>
      orders
        .filter((o) => o.dateKey === selectedDate)
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0)),
    [orders, selectedDate],
  );

  const ordersForActiveShift = useMemo(
    () => ordersForDate.filter((o) => o.shift === activeShift),
    [ordersForDate, activeShift],
  );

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

  // Compute effective items for the order preview & one-tap single-item save
  const pendingDraftItem = useMemo<PosOrderItem | null>(() => {
    if (!selectedProduct) return null;
    const qty = Math.max(1, Math.floor(pickerQty || 1));
    const price = Number.isFinite(pickerUnitPrice) && pickerUnitPrice >= 0 ? pickerUnitPrice : selectedProduct.price;
    return {
      productId: selectedProduct.id,
      productName: selectedProduct.name,
      productNameBn: selectedProduct.nameBn || '',
      unitPrice: price,
      quantity: qty,
      subtotal: Math.round(price * qty * 100) / 100,
    };
  }, [selectedProduct, pickerQty, pickerUnitPrice]);

  const cartSummary = useMemo(() => {
    const effectiveTotalQty = cart.reduce((s, i) => s + i.quantity, 0);
    const effectiveSubtotal = Math.round(cart.reduce((s, i) => s + i.subtotal, 0) * 100) / 100;
    // If cart is empty but user selected 1 product in the dropdown, preview its total!
    if (cart.length === 0 && pendingDraftItem) {
      return {
        qty: pendingDraftItem.quantity,
        total: pendingDraftItem.subtotal,
        count: 1,
      };
    }
    return { qty: effectiveTotalQty, total: effectiveSubtotal, count: cart.length };
  }, [cart, pendingDraftItem]);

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

  async function handleSaveOrder(openPrintAfter: boolean) {
    if (saving) return;

    // Allow 1-tap saving if cart is empty and a product is selected, OR save full cart (including if another item is still selected? Keep explicit: if cart has items, save cart + warn or auto-include pending item!)
    let itemsToSave: PosOrderItem[] = [...cart];
    if (pendingDraftItem) {
      // Auto-include the currently selected product so the user never loses a selection!
      const idx = itemsToSave.findIndex((i) => i.productId === pendingDraftItem.productId);
      if (idx >= 0) {
        const prev = itemsToSave[idx];
        const nextQty = prev.quantity + pendingDraftItem.quantity;
        const nextSubtotal = Math.round((prev.subtotal + pendingDraftItem.subtotal) * 100) / 100;
        const effPrice = Math.round((nextSubtotal / nextQty) * 100) / 100;
        itemsToSave[idx] = {
          ...prev,
          unitPrice: effPrice,
          quantity: nextQty,
          subtotal: Math.round(effPrice * nextQty * 100) / 100,
        };
      } else {
        itemsToSave.push(pendingDraftItem);
      }
    }

    if (itemsToSave.length === 0) {
      onNotify(
        'error',
        lang === 'bn'
          ? 'প্রথমে ড্রপডাউন থেকে অন্তত একটি পণ্য যোগ করুন।'
          : 'Please add at least one product to the order.',
      );
      return;
    }

    setSaving(true);
    try {
      const result = await createPosOrder({
        input: {
          dateKey: selectedDate,
          shift: activeShift,
          items: itemsToSave,
          channel: orderChannel,
          paymentMethod,
          customerName,
          customerDetails,
          notes: orderNotes,
        },
        activePartner,
        existingSummary,
        existingItems,
        existingOrdersForDate: ordersForDate,
      });

      setExistingSummary(result.summary);
      setExistingItems(result.items);
      buildRows('replace', activeShift, products, result.items);
      onOrderCreated(result.order, result.summary, result.items);

      // Reset form cleanly for next customer order
      setCart([]);
      setSelectedProductId('');
      setPickerQty(1);
      setPickerUnitPrice(0);
      setCustomerName('');
      setCustomerDetails('');
      setOrderNotes('');

      const shiftLabel = activeShift === 'morning' ? t.shiftShortMorning : t.shiftShortAfternoon;
      onNotify(
        'success',
        result.syncedNow
          ? `${t.orderSavedSuccess} (#${result.order.orderNumber} · ${shiftLabel})`
          : lang === 'bn'
            ? `অফলাইনে অর্ডার সেভ হয়েছে! (#${result.order.orderNumber})`
            : `Order saved offline! (#${result.order.orderNumber})`,
      );

      if (openPrintAfter) {
        setLabelOrder(result.order);
      }
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDeleteOrder() {
    if (!deleteTarget || deletingOrder) return;
    setDeletingOrder(true);
    try {
      const result = await deletePosOrder({
        order: deleteTarget,
        existingSummary,
        existingItems,
        activePartner,
      });
      const removedId = deleteTarget.id;
      const dateKey = deleteTarget.dateKey;
      setExistingSummary(result.summary);
      setExistingItems(result.items);
      buildRows('replace', activeShift, products, result.items);
      onOrderDeleted(removedId, result.summary, result.items);
      if (!result.summary) {
        onSaleDeleted(dateKey);
      }
      setDeleteTarget(null);
      onNotify('success', t.orderDeletedSuccess);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setDeletingOrder(false);
    }
  }

  async function handleSaveBulk() {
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

  const hasActiveProducts = activeProducts.length > 0;
  const dayNetSales = Math.round((savedMorningStats.revenue + savedAfternoonStats.revenue) * 100) / 100;
  const dayNetProfit = Math.round((dayNetSales - dayExpenses.total) * 100) / 100;
  const canSaveOrder = cart.length > 0 || Boolean(pendingDraftItem);

  const previewTotalAmount = useMemo(() => {
    const base = cart.reduce((s, i) => s + i.subtotal, 0);
    const extra = pendingDraftItem ? pendingDraftItem.subtotal : 0;
    return Math.round((base + extra) * 100) / 100;
  }, [cart, pendingDraftItem]);

  return (
    <div className="space-y-5">
      {/* Header & Date Controls */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143D2B] tracking-tight">
            {t.dailyEntryTitle}
          </h1>
          <p className="mt-1 text-sm text-[#52645A]">
            {lang === 'bn'
              ? 'একজন কাস্টমারের জন্য একটি বা একাধিক পণ্য যোগ করে সেভ করুন এবং সরাসরি প্রাইস ট্যাগ লেবেল প্রিন্ট করুন।'
              : 'Add one or multiple menu products for a customer order, save to the dashboard, and print a sticker price tag.'}
          </p>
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
            <p
              className={`text-xs sm:text-sm font-bold truncate ${
                entryTab === 'total' ? 'text-white' : 'text-[#143D2B]'
              }`}
            >
              {t.shiftDayTotal}
            </p>
            <p
              className={`font-mono text-xs font-semibold tabular-nums ${
                entryTab === 'total' ? 'text-[#F5D2B5]' : 'text-[#143D2B]'
              }`}
            >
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
          {/* Compact Sub-View Toggle */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="inline-flex p-1 glass-seg rounded-2xl gap-1">
              <button
                type="button"
                onClick={() => setSubView('pos')}
                className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  subView === 'pos' ? 'glass-seg-active text-[#143D2B]' : 'text-[#52645A]'
                }`}
              >
                {t.posQuickOrder}
              </button>
              <button
                type="button"
                onClick={() => setSubView('bulk')}
                className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  subView === 'bulk' ? 'glass-seg-active text-[#143D2B]' : 'text-[#52645A]'
                }`}
              >
                {t.posBulkSheet}
              </button>
            </div>

            <div className="text-xs font-mono text-[#52645A] tabular-nums">
              {activeShift === 'morning' ? t.shiftShortMorning : t.shiftShortAfternoon}:{' '}
              <span className="font-bold text-[#143D2B]">{formatBDT(currentShiftSaved.revenue)}</span>
              {' · '}
              <span className="text-red-700">
                −{formatBDT(activeShift === 'morning' ? dayExpenses.morning : dayExpenses.afternoon)}
              </span>
            </div>
          </div>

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
          ) : subView === 'pos' ? (
            /* -------------------- MULTI-ITEM CUSTOMER ORDER BUILDER -------------------- */
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              <section className="xl:col-span-6 glass-card rounded-3xl p-5 sm:p-6 space-y-5">
                <div className="flex items-center justify-between border-b border-[#143D2B]/10 pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <GlassIcon
                      icon={activeShift === 'morning' ? Sun : Sunset}
                      tone={activeShift === 'morning' ? 'amber' : 'orange'}
                      size="sm"
                    />
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#143D2B] leading-tight">
                        {lang === 'bn' ? 'কাস্টমার অর্ডার তৈরি' : 'Build Customer Order'}
                      </h2>
                      <p className="text-xs text-[#52645A]">
                        {activeShift === 'morning' ? t.shiftMorning : t.shiftAfternoon} ·{' '}
                        {formatDateDisplay(selectedDate)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Optional Customer Profile at Top for Fast Tagging */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="pos-customer-name"
                      className="block text-xs font-semibold text-[#143D2B] mb-1"
                    >
                      <span className="inline-flex items-center gap-1">
                        <User className="w-3.5 h-3.5" />
                        {t.customerNameLabel}
                      </span>
                    </label>
                    <input
                      id="pos-customer-name"
                      type="text"
                      maxLength={100}
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder={t.customerNamePlaceholder}
                      className="w-full min-h-[44px] rounded-2xl bg-white/80 border border-white/90 px-3.5 text-sm text-[#1A2921] placeholder:text-[#8E9B94] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pos-customer-details"
                      className="block text-xs font-medium text-[#52645A] mb-1"
                    >
                      {t.customerDetailsLabel}
                    </label>
                    <input
                      id="pos-customer-details"
                      type="text"
                      maxLength={240}
                      value={customerDetails}
                      onChange={(e) => setCustomerDetails(e.target.value)}
                      placeholder={t.customerDetailsPlaceholder}
                      className="w-full min-h-[44px] rounded-2xl bg-white/80 border border-white/90 px-3.5 text-sm text-[#1A2921] placeholder:text-[#8E9B94] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
                    />
                  </div>
                </div>

                {/* Step 1: Product Dropdown Picker + Add to Order Cart */}
                <div className="rounded-2xl bg-white/55 border border-white/90 p-3.5 sm:p-4 space-y-3">
                  <div>
                    <label
                      htmlFor="pos-product-select"
                      className="block text-xs font-semibold text-[#143D2B] mb-1.5"
                    >
                      {t.selectProductLabel}
                    </label>
                    <div className="relative">
                      <select
                        id="pos-product-select"
                        value={selectedProductId}
                        onChange={(e) => handleSelectProduct(e.target.value)}
                        className="w-full appearance-none min-h-[48px] pl-4 pr-10 rounded-2xl bg-white border border-[#143D2B]/12 shadow-xs text-sm sm:text-base font-semibold text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/20 cursor-pointer"
                      >
                        <option value="">{t.selectProductPlaceholder}</option>
                        {activeProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {getDisplayProductName(p, lang)} — {formatBDT(p.price)}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-[#52645A] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  <div className="grid grid-cols-12 gap-2.5 items-end">
                    <div className="col-span-4">
                      <label
                        htmlFor="pos-order-qty"
                        className="block text-[11px] font-semibold text-[#52645A] mb-1"
                      >
                        {t.quantity}
                      </label>
                      <input
                        id="pos-order-qty"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={100000}
                        value={pickerQty}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          setPickerQty(Number.isFinite(v) && v >= 1 ? Math.min(100000, v) : 1);
                        }}
                        className="w-full min-h-[44px] rounded-xl bg-white border border-[#143D2B]/12 px-2 text-center font-mono text-base font-bold text-[#143D2B] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/20 tabular-nums"
                      />
                    </div>

                    <div className="col-span-4">
                      <label
                        htmlFor="pos-unit-price"
                        className="block text-[11px] font-semibold text-[#52645A] mb-1"
                      >
                        {t.unitPrice} (৳)
                      </label>
                      <input
                        id="pos-unit-price"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={100000}
                        value={pickerUnitPrice || ''}
                        placeholder="0"
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          setPickerUnitPrice(Number.isFinite(v) && v >= 0 ? Math.min(100000, v) : 0);
                        }}
                        className="w-full min-h-[44px] rounded-xl bg-white border border-[#143D2B]/12 px-2 text-center font-mono text-base font-bold text-[#D96B27] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/20 tabular-nums"
                      />
                    </div>

                    <div className="col-span-4">
                      <button
                        type="button"
                        onClick={handleAddToCart}
                        disabled={!selectedProduct}
                        className="w-full min-h-[44px] px-2.5 rounded-xl btn-3d-orange text-white text-xs font-bold inline-flex items-center justify-center gap-1 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-4 h-4 shrink-0" />
                        <span>{lang === 'bn' ? 'যোগ করুন' : 'Add'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Live Customer Order Basket */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#143D2B]">
                    <span className="inline-flex items-center gap-1.5">
                      <ShoppingBag className="w-4 h-4" />
                      {lang === 'bn' ? 'অর্ডারের পণ্য তালিকা' : 'Order Items'} ({cartSummary.count})
                    </span>
                    {cart.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCart([])}
                        className="text-[11px] font-medium text-red-700 hover:underline cursor-pointer"
                      >
                        {lang === 'bn' ? 'সব মুছুন' : 'Clear all'}
                      </button>
                    )}
                  </div>

                  {cart.length === 0 ? (
                    <p className="text-xs text-[#6B7B72] rounded-2xl bg-white/45 border border-dashed border-[#143D2B]/20 px-4 py-3 text-center">
                      {selectedProduct
                        ? lang === 'bn'
                          ? `সিলেক্ট করা: ${getDisplayProductName(selectedProduct, lang)} ×${pickerQty} — আরও পণ্য নিতে "যোগ করুন" চাপুন অথবা সরাসরি সেভ করুন।`
                          : `Selected: ${getDisplayProductName(selectedProduct, lang)} ×${pickerQty} — tap "Add" for more items, or save directly.`
                        : lang === 'bn'
                          ? 'একটি বা একাধিক পণ্য সিলেক্ট করে "যোগ করুন" চাপুন।'
                          : 'Pick one or more products and tap "Add" to build this customer order.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[#143D2B]/10 rounded-2xl bg-white/75 border border-white/95 overflow-hidden">
                      {cart.map((item) => (
                        <div
                          key={item.productId}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-[#1A2921] truncate">
                              {getDisplayProductName(item, lang)}
                            </p>
                            <p className="font-mono text-[11px] text-[#52645A] tabular-nums">
                              {formatBDT(item.unitPrice)} × {formatCount(item.quantity)}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                item.quantity <= 1
                                  ? removeFromCart(item.productId)
                                  : updateCartQty(item.productId, item.quantity - 1)
                              }
                              aria-label="Decrease"
                              className="w-8 h-8 rounded-lg bg-[#F2F5F2] hover:bg-[#E4ECE6] text-[#143D2B] flex items-center justify-center cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-7 text-center font-mono text-xs font-bold text-[#143D2B] tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.productId, item.quantity + 1)}
                              aria-label="Increase"
                              className="w-8 h-8 rounded-lg bg-[#F2F5F2] hover:bg-[#E4ECE6] text-[#143D2B] flex items-center justify-center cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 min-w-[78px] justify-end">
                            <span className="font-mono text-sm font-bold text-[#D96B27] tabular-nums">
                              {formatBDT(item.subtotal)}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeFromCart(item.productId)}
                              aria-label="Remove item"
                              className="p-1.5 rounded-lg text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Order Channel & Payment Method */}
                <div className="grid grid-cols-1 gap-3.5 pt-1 border-t border-[#143D2B]/10">
                  <div>
                    <span className="block text-xs font-semibold text-[#143D2B] mb-1.5">
                      {t.orderChannelLabel}
                    </span>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setOrderChannel('offline')}
                        className={`min-h-[44px] px-4 rounded-2xl flex items-center justify-center gap-2 text-sm font-semibold transition-all cursor-pointer ${
                          orderChannel === 'offline'
                            ? 'btn-3d-forest text-white'
                            : 'bg-white/75 border border-white/90 text-[#1A2921] hover:bg-white'
                        }`}
                      >
                        <Store className="w-4 h-4" />
                        <span>{t.channelOffline}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setOrderChannel('online')}
                        className={`min-h-[44px] px-4 rounded-2xl flex items-center justify-center gap-2 text-sm font-semibold transition-all cursor-pointer ${
                          orderChannel === 'online'
                            ? 'btn-3d-orange text-white'
                            : 'bg-white/75 border border-white/90 text-[#1A2921] hover:bg-white'
                        }`}
                      >
                        <Globe className="w-4 h-4" />
                        <span>{t.channelOnline}</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-[#143D2B] mb-1.5">
                      {t.paymentMethodLabel}
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {PAYMENT_METHODS.map((pm) => {
                        const active = paymentMethod === pm.id;
                        const Icon =
                          pm.id === 'cash'
                            ? Banknote
                            : pm.id === 'card'
                              ? CreditCard
                              : Smartphone;
                        return (
                          <button
                            key={pm.id}
                            type="button"
                            onClick={() => setPaymentMethod(pm.id)}
                            className={`min-h-[42px] px-2.5 rounded-2xl flex items-center justify-center gap-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                              active
                                ? 'btn-3d-forest text-white'
                                : 'bg-white/75 border border-white/90 text-[#1A2921] hover:bg-white'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span>{lang === 'bn' ? pm.bn : pm.en}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="pos-order-note"
                      className="block text-xs font-medium text-[#52645A] mb-1"
                    >
                      {t.orderNoteLabel}
                    </label>
                    <input
                      id="pos-order-note"
                      type="text"
                      maxLength={300}
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder={t.orderNotePlaceholder}
                      className="w-full min-h-[42px] rounded-2xl bg-white/75 border border-white/90 px-3.5 text-sm text-[#1A2921] placeholder:text-[#8E9B94] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
                    />
                  </div>
                </div>

                {/* Grand Total & Action Buttons */}
                <div className="rounded-2xl bg-white/75 border border-white/95 px-4 py-3 flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#143D2B]">{t.orderTotalLabel}</span>
                  <span className="font-mono text-2xl font-bold text-[#D96B27] tabular-nums">
                    {formatBDT(previewTotalAmount)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={saving || !canSaveOrder}
                    onClick={() => handleSaveOrder(false)}
                    className="min-h-[50px] px-4 rounded-2xl btn-3d-forest text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer active:scale-[0.99]"
                  >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    <span>{t.saveOrderBtn}</span>
                  </button>

                  <button
                    type="button"
                    disabled={saving || !canSaveOrder}
                    onClick={() => handleSaveOrder(true)}
                    className="min-h-[50px] px-4 rounded-2xl btn-3d-orange text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer active:scale-[0.99]"
                  >
                    <Printer className="w-4 h-4" />
                    <span>{t.saveAndPrintBtn}</span>
                  </button>
                </div>
              </section>

              {/* Selected Shift Saved Orders List */}
              <section className="xl:col-span-6 glass-card rounded-3xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#143D2B]/10 flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#143D2B]">
                      {t.todaysOrdersTitle} ({activeShift === 'morning' ? t.shiftShortMorning : t.shiftShortAfternoon})
                    </h2>
                    <p className="text-xs text-[#52645A] font-mono tabular-nums">
                      {formatCount(ordersForActiveShift.length)} {lang === 'bn' ? 'অর্ডার' : 'orders'} ·{' '}
                      {formatBDT(ordersForActiveShift.reduce((s, o) => s + o.subtotal, 0))}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-[#52645A]">{formatDateDisplay(selectedDate)}</span>
                </div>

                {ordersForActiveShift.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <GlassIcon icon={Package} tone="forest" size="md" className="mx-auto opacity-80" />
                    <p className="text-sm text-[#52645A]">{t.noOrdersForDate}</p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#143D2B]/8 max-h-[680px] overflow-y-auto">
                    {ordersForActiveShift.map((ord) => {
                      const items = getOrderItems(ord);
                      return (
                        <div
                          key={ord.id}
                          className="px-5 py-3.5 hover:bg-white/45 transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center flex-wrap gap-2">
                              <span className="font-mono text-xs font-bold text-[#143D2B]">
                                #{ord.orderNumber}
                              </span>
                              {ord.customerName && (
                                <span className="text-sm font-bold text-[#143D2B]">
                                  {ord.customerName}
                                </span>
                              )}
                              {ord.createdAtMs > 0 && (
                                <span className="font-mono text-[11px] text-[#6B7B72]">
                                  {formatTimeShort(ord.createdAtMs)}
                                </span>
                              )}
                            </div>

                            <div className="space-y-0.5">
                              {items.map((it, idx) => (
                                <p key={`${it.productId}-${idx}`} className="text-xs sm:text-sm font-semibold text-[#1A2921]">
                                  {getDisplayProductName(it, lang)}{' '}
                                  <span className="font-mono text-xs font-normal text-[#52645A] tabular-nums">
                                    ×{formatCount(it.quantity)} ({formatBDT(it.subtotal)})
                                  </span>
                                </p>
                              ))}
                            </div>

                            <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-[#52645A]">
                              <span
                                className={`font-semibold ${
                                  ord.channel === 'online' ? 'text-[#D96B27]' : 'text-[#143D2B]'
                                }`}
                              >
                                {getOrderChannelLabel(ord.channel, lang)}
                              </span>
                              <span>·</span>
                              <span className="font-medium text-[#1A2921]">
                                {getPaymentMethodLabel(ord.paymentMethod, lang)}
                              </span>
                              {(ord.customerDetails || ord.notes) && (
                                <>
                                  <span>·</span>
                                  <span className="text-[#6B7B72] truncate">
                                    {[ord.customerDetails, ord.notes].filter(Boolean).join(' · ')}
                                  </span>
                                </>
                              )}
                            </div>

                            {(ord.createdByName || ord.partnerName) && (
                              <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#143D2B]/85">
                                <UserCheck className="w-3 h-3 shrink-0" />
                                <span>
                                  {t.addedBy}: {ord.createdByName || ord.partnerName}
                                </span>
                              </p>
                            )}
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pt-0.5">
                            <span className="font-mono text-base font-bold text-[#D96B27] tabular-nums">
                              {formatBDT(ord.subtotal)}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setLabelOrder(ord)}
                                title={t.printLabel}
                                aria-label={`${t.printLabel} ${ord.orderNumber}`}
                                className="min-w-[38px] min-h-[38px] rounded-xl bg-white/80 border border-white/95 shadow-xs hover:bg-[#EBF2EE] text-[#143D2B] flex items-center justify-center cursor-pointer"
                              >
                                <Printer className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(ord)}
                                title={t.delete}
                                aria-label={`${t.delete} ${ord.orderNumber}`}
                                className="min-w-[38px] min-h-[38px] rounded-xl bg-white/80 border border-white/95 shadow-xs hover:bg-red-50 text-red-700 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          ) : (
            /* -------------------- LEGACY BULK SHIFT TOTALS MODE -------------------- */
            <>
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

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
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
                                className="w-16 h-11 sm:h-9 rounded-xl border border-white/90 bg-white/80 text-center font-mono text-base sm:text-sm font-semibold text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15 tabular-nums"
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
                          <span>{activeShift === 'morning' ? t.shiftShortAfternoon : t.shiftShortMorning}</span>
                          <span className="font-mono tabular-nums">{formatBDT(otherShiftSaved.revenue)}</span>
                        </div>
                        <div className="flex justify-between text-sm font-bold text-[#143D2B]">
                          <span>{t.shiftDayTotal}</span>
                          <span className="font-mono tabular-nums">{formatBDT(projectedDayTotal.revenue)}</span>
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
                      <label htmlFor="daily-sales-notes" className="block text-xs font-medium text-[#52645A] mb-1.5">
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
                      onClick={handleSaveBulk}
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
            </>
          )}
        </>
      )}

      {/* Thermal Label Preview & Print Modal */}
      <OrderLabelModal
        order={labelOrder}
        lang={lang}
        onClose={() => setLabelOrder(null)}
      />

      {/* Delete Order Confirm */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t.confirmDeleteOrderTitle}
        description={
          deleteTarget
            ? `#${deleteTarget.orderNumber} (${formatBDT(deleteTarget.subtotal)}) — ${t.confirmDeleteOrderDesc}`
            : ''
        }
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
        busy={deletingOrder}
        onConfirm={handleConfirmDeleteOrder}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
