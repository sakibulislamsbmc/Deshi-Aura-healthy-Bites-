import { useMemo, useState } from 'react';
import {
  Calendar,
  HandCoins,
  Info,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  Search,
  Sun,
  Sunset,
  Trash2,
  TrendingUp,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  SCHEMA_BOUNDS,
  type ActivePartnerSession,
  type DailySale,
  type ExpenseCategory,
  type ExpenseInput,
  type ExpenseRecord,
  type Language,
  type PartnerDrawing,
  type PartnerProfile,
  type SaleShift,
} from '@/src/types';
import {
  formatBDT,
  formatDateDisplay,
  getDhakaToday,
  getMonthRange,
} from '@/src/lib/dates';
import {
  buildExpenseCategoryBreakdown,
  buildPartnerDrawingSummary,
  sumDrawingsInRange,
  sumExpensesInRange,
  sumSalesInRange,
} from '@/src/lib/analytics';
import {
  createDrawing,
  createExpense,
  deleteDrawing,
  deleteExpense,
  updateExpense,
} from '@/src/lib/salesService';
import { extractFriendlyErrorMessage } from '@/src/lib/firebase';
import { getExpenseCategoryLabel, useTranslations } from '@/src/lib/i18n';
import { ConfirmDialog } from './ConfirmDialog';
import { GlassIcon } from './GlassIcon';

interface ExpensesViewProps {
  lang: Language;
  activePartner: ActivePartnerSession;
  partners: PartnerProfile[];
  sales: DailySale[];
  expenses: ExpenseRecord[];
  drawings: PartnerDrawing[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type ExpensesTab = 'expenses' | 'drawings';

export function ExpensesView({
  lang,
  activePartner,
  partners,
  sales,
  expenses,
  drawings,
  loading,
  onRefresh,
  onNotify,
}: ExpensesViewProps) {
  const t = useTranslations(lang);
  const today = getDhakaToday();
  const [curYear, curMonth] = today.split('-').map(Number);
  const monthRange = useMemo(() => getMonthRange(curYear, curMonth), [curYear, curMonth]);
  const isOwner = activePartner.role === 'owner';

  const [tab, setTab] = useState<ExpensesTab>('expenses');

  // Expense form state
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [expDate, setExpDate] = useState(today);
  const [expShift, setExpShift] = useState<SaleShift>('morning');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('groceries');
  const [expTitle, setExpTitle] = useState('');
  const [expVendor, setExpVendor] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expNotes, setExpNotes] = useState('');
  const [savingExpense, setSavingExpense] = useState(false);

  // Expense filters
  const [searchExp, setSearchExp] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterShift, setFilterShift] = useState<'all' | SaleShift>('all');
  const [filterFrom, setFilterFrom] = useState(monthRange.start);
  const [filterTo, setFilterTo] = useState(monthRange.end);

  // Drawing form state
  const [drawDate, setDrawDate] = useState(today);
  const [drawPartnerId, setDrawPartnerId] = useState(activePartner.partnerId);
  const [drawAmount, setDrawAmount] = useState('');
  const [drawReason, setDrawReason] = useState('');
  const [savingDrawing, setSavingDrawing] = useState(false);

  // Delete confirm dialogs
  const [deleteExpTarget, setDeleteExpTarget] = useState<ExpenseRecord | null>(null);
  const [deleteDrawTarget, setDeleteDrawTarget] = useState<PartnerDrawing | null>(null);
  const [deleting, setDeleting] = useState(false);

  // KPIs
  const todayExpenseTotal = useMemo(
    () => sumExpensesInRange(expenses, today, today).amount,
    [expenses, today],
  );
  const monthExpenseTotal = useMemo(
    () => sumExpensesInRange(expenses, monthRange.start, monthRange.end).amount,
    [expenses, monthRange],
  );
  const monthSalesTotal = useMemo(
    () => sumSalesInRange(sales, monthRange.start, monthRange.end).revenue,
    [sales, monthRange],
  );
  const monthDrawingsTotal = useMemo(
    () => sumDrawingsInRange(drawings, monthRange.start, monthRange.end).amount,
    [drawings, monthRange],
  );
  const monthProfit = Math.round((monthSalesTotal - monthExpenseTotal) * 100) / 100;

  // Today shift expenses
  const todayShiftExpenses = useMemo(() => {
    let morning = 0;
    let afternoon = 0;
    for (const e of expenses) {
      if (e.dateKey !== today) continue;
      if (e.shift === 'afternoon') afternoon += e.amount;
      else morning += e.amount;
    }
    return { morning, afternoon };
  }, [expenses, today]);

  // Filtered expenses
  const filteredExpenses = useMemo(() => {
    const q = searchExp.trim().toLowerCase();
    return expenses.filter((e) => {
      if (filterFrom && e.dateKey < filterFrom) return false;
      if (filterTo && e.dateKey > filterTo) return false;
      if (filterCategory !== 'all' && e.category !== filterCategory) return false;
      if (filterShift !== 'all' && (e.shift || 'morning') !== filterShift) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        (e.vendor || '').toLowerCase().includes(q) ||
        (e.notes || '').toLowerCase().includes(q) ||
        e.partnerName.toLowerCase().includes(q) ||
        formatDateDisplay(e.dateKey).includes(q)
      );
    });
  }, [expenses, filterFrom, filterTo, filterCategory, filterShift, searchExp]);

  const filteredExpensesSum = useMemo(
    () => Math.round(filteredExpenses.reduce((acc, e) => acc + e.amount, 0) * 100) / 100,
    [filteredExpenses],
  );

  const categoryBreakdown = useMemo(
    () => buildExpenseCategoryBreakdown(filteredExpenses),
    [filteredExpenses],
  );

  // Neutral partner totals — no role labels shown!
  const drawingSummary = useMemo(() => {
    const raw = buildPartnerDrawingSummary(drawings);
    const byId = new Map(raw.map((r) => [r.partnerId, r]));
    return partners.map((p) => ({
      partnerId: p.partnerId,
      partnerName: p.displayName,
      amount: byId.get(p.partnerId)?.amount || 0,
      count: byId.get(p.partnerId)?.count || 0,
    }));
  }, [drawings, partners]);

  const totalAllDrawings = useMemo(
    () => Math.round(drawings.reduce((acc, d) => acc + d.amount, 0) * 100) / 100,
    [drawings],
  );

  function resetExpenseForm() {
    setEditingExpense(null);
    setExpDate(today);
    setExpShift('morning');
    setExpCategory('groceries');
    setExpTitle('');
    setExpVendor('');
    setExpAmount('');
    setExpNotes('');
  }

  function startEditExpense(exp: ExpenseRecord) {
    setEditingExpense(exp);
    setExpDate(exp.dateKey);
    setExpShift(exp.shift === 'afternoon' ? 'afternoon' : 'morning');
    setExpCategory(exp.category);
    setExpTitle(exp.title);
    setExpVendor(exp.vendor || '');
    setExpAmount(String(exp.amount));
    setExpNotes(exp.notes || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSaveExpense(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = Number(expAmount);
    if (!expTitle.trim() || !Number.isFinite(numericAmount) || numericAmount <= 0) return;

    const payload: ExpenseInput = {
      dateKey: expDate,
      shift: expShift,
      category: expCategory,
      title: expTitle.trim(),
      vendor: expVendor.trim(),
      amount: numericAmount,
      notes: expNotes.trim(),
    };

    setSavingExpense(true);
    try {
      const res = editingExpense
        ? await updateExpense(editingExpense.id, payload, activePartner)
        : await createExpense(payload, activePartner);
      resetExpenseForm();
      await onRefresh();
      onNotify(
        'success',
        res.syncedNow
          ? t.expenseSaved
          : lang === 'bn'
            ? 'খরচ অফলাইনে সংরক্ষিত হয়েছে — অনলাইনে সিঙ্ক হবে।'
            : 'Expense saved offline — will sync when online.',
      );
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setSavingExpense(false);
    }
  }

  async function handleSaveDrawing(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = Number(drawAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) return;

    const chosenId = isOwner ? drawPartnerId : activePartner.partnerId;
    const chosenPartner = partners.find((p) => p.partnerId === chosenId);
    const chosenName = chosenPartner?.displayName || activePartner.displayName;

    setSavingDrawing(true);
    try {
      const res = await createDrawing(
        {
          dateKey: drawDate,
          partnerId: chosenId,
          partnerName: chosenName,
          amount: numericAmount,
          reason: drawReason.trim(),
        },
        activePartner,
      );
      setDrawAmount('');
      setDrawReason('');
      await onRefresh();
      onNotify(
        'success',
        res.syncedNow
          ? t.drawingSaved
          : lang === 'bn'
            ? 'উত্তোলন অফলাইনে সংরক্ষিত হয়েছে — অনলাইনে সিঙ্ক হবে।'
            : 'Withdrawal saved offline — will sync when online.',
      );
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setSavingDrawing(false);
    }
  }

  async function handleConfirmDeleteExpense() {
    if (!deleteExpTarget) return;
    setDeleting(true);
    try {
      await deleteExpense(deleteExpTarget.id);
      if (editingExpense?.id === deleteExpTarget.id) resetExpenseForm();
      setDeleteExpTarget(null);
      await onRefresh();
      onNotify('success', t.expenseDeleted);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setDeleting(false);
    }
  }

  async function handleConfirmDeleteDrawing() {
    if (!deleteDrawTarget) return;
    setDeleting(true);
    try {
      await deleteDrawing(deleteDrawTarget.id);
      setDeleteDrawTarget(null);
      await onRefresh();
      onNotify('success', t.drawingDeleted);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header + Segmented Tab Switch */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143D2B] tracking-tight">
            {t.expensesTitle}
          </h1>
          <p className="mt-1 text-sm text-[#52645A] max-w-2xl">{t.expensesSubtitle}</p>
        </div>

        <div className="flex items-center gap-1 p-1 glass-seg rounded-2xl self-start">
          <button
            type="button"
            onClick={() => setTab('expenses')}
            className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              tab === 'expenses' ? 'glass-seg-active text-[#143D2B]' : 'text-[#52645A]'
            }`}
          >
            <Receipt className="w-4 h-4" />
            <span>{t.tabBusinessExpenses}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('drawings')}
            className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              tab === 'drawings' ? 'glass-seg-active text-[#143D2B]' : 'text-[#52645A]'
            }`}
          >
            <HandCoins className="w-4 h-4" />
            <span>{t.tabPartnerDrawings}</span>
          </button>
        </div>
      </section>

      {/* Summary KPI Strip with 3D Glass Icons */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glass-card rounded-3xl p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52645A]">{t.todaysExpenses}</span>
            <GlassIcon icon={Receipt} tone="crimson" size="sm" />
          </div>
          <p className="mt-2 font-mono text-xl sm:text-2xl font-bold text-red-700 tabular-nums">
            {formatBDT(todayExpenseTotal)}
          </p>
          <p className="mt-1 text-[11px] font-mono text-[#52645A] tabular-nums">
            {t.shiftShortMorning}: {formatBDT(todayShiftExpenses.morning)} · {t.shiftShortAfternoon}: {formatBDT(todayShiftExpenses.afternoon)}
          </p>
        </div>

        <div className="glass-card rounded-3xl p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52645A]">
              {t.thisMonthSales} · {t.expensesLabel}
            </span>
            <GlassIcon icon={Wallet} tone="slate" size="sm" />
          </div>
          <p className="mt-2 font-mono text-xl sm:text-2xl font-bold text-[#1A2921] tabular-nums">
            {formatBDT(monthExpenseTotal)}
          </p>
        </div>

        <div className="glass-card rounded-3xl p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52645A]">{t.businessProfitLabel}</span>
            <GlassIcon icon={TrendingUp} tone="emerald" size="sm" />
          </div>
          <p
            className={`mt-2 font-mono text-xl sm:text-2xl font-bold tabular-nums ${
              monthProfit >= 0 ? 'text-[#143D2B]' : 'text-red-700'
            }`}
          >
            {formatBDT(monthProfit)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#52645A]">
            {lang === 'bn' ? 'এই মাসের বিক্রয় − খরচ' : 'This month sales − expenses'}
          </p>
        </div>

        <div className="glass-card rounded-3xl p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52645A]">{t.todaysDrawings}</span>
            <GlassIcon icon={HandCoins} tone="orange" size="sm" />
          </div>
          <p className="mt-2 font-mono text-xl sm:text-2xl font-bold text-[#D96B27] tabular-nums">
            {formatBDT(monthDrawingsTotal)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#52645A]">
            {lang === 'bn' ? 'প্রফিট থেকে আলাদা' : 'Excluded from profit'}
          </p>
        </div>
      </section>

      {tab === 'expenses' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left: Add / Edit Expense Form with Shift Picker */}
          <form
            onSubmit={handleSaveExpense}
            className="xl:col-span-4 glass-card rounded-3xl p-5 space-y-4 xl:sticky xl:top-20"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#143D2B]">
                {editingExpense
                  ? lang === 'bn'
                    ? 'খরচ সম্পাদনা করুন'
                    : 'Edit Expense'
                  : t.addExpenseTitle}
              </h2>
              {editingExpense && (
                <button
                  type="button"
                  onClick={resetExpenseForm}
                  className="p-1.5 rounded-xl text-[#52645A] hover:bg-white/60 cursor-pointer"
                  aria-label="Cancel edit"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Morning / Afternoon Shift Picker */}
            <div className="grid grid-cols-2 gap-1.5 p-1 glass-seg rounded-2xl">
              <button
                type="button"
                onClick={() => setExpShift('morning')}
                className={`min-h-[40px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  expShift === 'morning' ? 'glass-seg-active text-[#143D2B]' : 'text-[#52645A]'
                }`}
              >
                <Sun className="w-3.5 h-3.5 text-[#E89B21]" />
                <span>{t.shiftMorning}</span>
              </button>
              <button
                type="button"
                onClick={() => setExpShift('afternoon')}
                className={`min-h-[40px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  expShift === 'afternoon' ? 'glass-seg-active text-[#143D2B]' : 'text-[#52645A]'
                }`}
              >
                <Sunset className="w-3.5 h-3.5 text-[#D96B27]" />
                <span>{t.shiftAfternoon}</span>
              </button>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#52645A] mb-1">
                    {t.dateLabel}
                  </label>
                  <input
                    type="date"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full min-h-[42px] rounded-2xl border border-white/85 bg-white/75 px-3 text-xs sm:text-sm font-mono text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#52645A] mb-1">
                    {t.amountBdtLabel} *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={SCHEMA_BOUNDS.maxAmount}
                    step="0.01"
                    inputMode="decimal"
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="0"
                    className="w-full min-h-[42px] rounded-2xl border border-white/85 bg-white/75 px-3 text-sm font-mono font-semibold text-[#1A2921] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#52645A] mb-1">
                  {t.expenseCategoryLabel}
                </label>
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                  className="w-full min-h-[42px] rounded-2xl border border-white/85 bg-white/80 px-3 text-sm text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
                >
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {lang === 'bn' ? cat.bn : cat.en}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#52645A] mb-1">
                  {t.expenseTitleLabel} *
                </label>
                <input
                  type="text"
                  required
                  maxLength={SCHEMA_BOUNDS.maxTitle}
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  placeholder={t.expenseTitlePlaceholder}
                  className="w-full min-h-[42px] rounded-2xl border border-white/85 bg-white/75 px-3.5 text-sm text-[#1A2921] placeholder:text-[#8E9B94] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#52645A] mb-1">
                  {t.expenseVendorLabel}
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_BOUNDS.maxName}
                  value={expVendor}
                  onChange={(e) => setExpVendor(e.target.value)}
                  placeholder={t.expenseVendorPlaceholder}
                  className="w-full min-h-[42px] rounded-2xl border border-white/85 bg-white/75 px-3.5 text-sm text-[#1A2921] placeholder:text-[#8E9B94] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#52645A] mb-1">
                  {t.notesLabel}
                </label>
                <textarea
                  rows={2}
                  maxLength={SCHEMA_BOUNDS.maxNotes}
                  value={expNotes}
                  onChange={(e) => setExpNotes(e.target.value)}
                  placeholder={lang === 'bn' ? 'অতিরিক্ত তথ্য (ঐচ্ছিক)...' : 'Extra detail (optional)...'}
                  className="w-full rounded-2xl border border-white/85 bg-white/75 px-3.5 py-2 text-sm text-[#1A2921] placeholder:text-[#8E9B94] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15 resize-none"
                />
              </div>
            </div>

            <div className="pt-1 text-[11px] text-[#52645A]">
              {t.recordedBy}: <strong className="text-[#143D2B]">{activePartner.displayName}</strong>
            </div>

            <button
              type="submit"
              disabled={savingExpense}
              className="w-full min-h-[48px] px-5 rounded-2xl btn-3d-forest text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-60 cursor-pointer"
            >
              {savingExpense ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>{editingExpense ? t.edit : t.saveExpense}</span>
            </button>
          </form>

          {/* Right: Breakdown + Filterable Expense List */}
          <div className="xl:col-span-8 space-y-4">
            {/* Filters including Shift Filter */}
            <section className="glass-card rounded-3xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-3">
                <label className="block text-[11px] font-medium text-[#52645A] mb-1">
                  {lang === 'bn' ? 'খরচ খুঁজুন' : 'Search'}
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-[#52645A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchExp}
                    onChange={(e) => setSearchExp(e.target.value)}
                    placeholder={lang === 'bn' ? 'বাজার, নাম...' : 'Market, item...'}
                    className="w-full min-h-[40px] pl-9 pr-3 rounded-2xl border border-white/85 bg-white/75 text-sm text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
                  />
                </div>
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-[#52645A] mb-1">
                  {lang === 'bn' ? 'শিফট' : 'Shift'}
                </label>
                <select
                  value={filterShift}
                  onChange={(e) => setFilterShift(e.target.value as 'all' | SaleShift)}
                  className="w-full min-h-[40px] rounded-2xl border border-white/85 bg-white/80 px-2.5 text-xs text-[#1A2921] focus:outline-none"
                >
                  <option value="all">{t.allCategories}</option>
                  <option value="morning">{t.shiftShortMorning}</option>
                  <option value="afternoon">{t.shiftShortAfternoon}</option>
                </select>
              </div>
              <div className="lg:col-span-3">
                <label className="block text-[11px] font-medium text-[#52645A] mb-1">
                  {t.filterByCategory}
                </label>
                <select
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                  className="w-full min-h-[40px] rounded-2xl border border-white/85 bg-white/80 px-2.5 text-xs text-[#1A2921] focus:outline-none"
                >
                  <option value="all">{t.allCategories}</option>
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {lang === 'bn' ? cat.bn : cat.en}
                    </option>
                  ))}
                </select>
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-[#52645A] mb-1">
                  {t.fromDate}
                </label>
                <input
                  type="date"
                  value={filterFrom}
                  onChange={(e) => setFilterFrom(e.target.value)}
                  className="w-full min-h-[40px] rounded-2xl border border-white/85 bg-white/75 px-2 text-xs font-mono text-[#1A2921] focus:outline-none"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-[#52645A] mb-1">
                  {t.toDate}
                </label>
                <input
                  type="date"
                  value={filterTo}
                  onChange={(e) => setFilterTo(e.target.value)}
                  className="w-full min-h-[40px] rounded-2xl border border-white/85 bg-white/75 px-2 text-xs font-mono text-[#1A2921] focus:outline-none"
                />
              </div>
            </section>

            {/* Category Breakdown Bars */}
            {categoryBreakdown.length > 0 && (
              <section className="glass-card rounded-3xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-[#143D2B]">
                    {t.expenseBreakdown}
                  </h3>
                  <span className="font-mono text-sm font-bold text-red-700 tabular-nums">
                    {formatBDT(filteredExpensesSum)}
                  </span>
                </div>
                <div className="space-y-2.5">
                  {categoryBreakdown.map((row) => (
                    <div key={row.category} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#1A2921]">
                          {lang === 'bn' ? row.labelBn : row.labelEn} ({row.count})
                        </span>
                        <span className="font-mono text-[#52645A] tabular-nums">
                          <strong className="text-[#1A2921]">{formatBDT(row.amount)}</strong> ·{' '}
                          {row.sharePercent.toFixed(1)}%
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#143D2B]/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#E89B21] to-[#D96B27]"
                          style={{ width: `${Math.min(100, Math.max(3, row.sharePercent))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Expenses List */}
            <section className="glass-card rounded-3xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#143D2B]/10 flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#143D2B]">
                  {t.itemizedExpenses} ({filteredExpenses.length})
                </h3>
                <span className="font-mono text-xs font-semibold text-[#52645A] tabular-nums">
                  {formatBDT(filteredExpensesSum)}
                </span>
              </div>

              {loading ? (
                <div className="p-10 text-center text-sm text-[#52645A]">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#143D2B]" />
                  Loading...
                </div>
              ) : filteredExpenses.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#52645A]">
                  {t.noExpensesForPeriod}
                </div>
              ) : (
                <div className="divide-y divide-[#143D2B]/8">
                  {filteredExpenses.map((exp) => (
                    <div
                      key={exp.id}
                      className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-white/45"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-sm text-[#1A2921]">{exp.title}</p>
                          <span className="text-[11px] font-medium text-[#52645A]">
                            · {exp.shift === 'afternoon' ? t.shiftShortAfternoon : t.shiftShortMorning}
                            {' · '}
                            {getExpenseCategoryLabel(exp.category, lang)}
                          </span>
                        </div>
                        <p className="text-xs text-[#52645A] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono tabular-nums inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {formatDateDisplay(exp.dateKey)}
                          </span>
                          {exp.vendor && <span>· {exp.vendor}</span>}
                          {(exp.createdByName || exp.partnerName) && (
                            <span className="inline-flex items-center gap-1 font-medium text-[#143D2B]/85">
                              · <UserCheck className="w-3 h-3 shrink-0" />
                              {t.addedBy}: {exp.createdByName || exp.partnerName}
                            </span>
                          )}
                        </p>
                        {exp.notes && <p className="text-xs text-[#6B7E74]">{exp.notes}</p>}
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                        <span className="font-mono text-base font-bold text-red-700 tabular-nums">
                          {formatBDT(exp.amount)}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEditExpense(exp)}
                            aria-label={`Edit ${exp.title}`}
                            className="min-w-[36px] min-h-[36px] rounded-xl bg-white/80 border border-white/90 text-[#1A2921] flex items-center justify-center cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {isOwner && (
                            <button
                              type="button"
                              onClick={() => setDeleteExpTarget(exp)}
                              aria-label={`Delete ${exp.title}`}
                              className="min-w-[36px] min-h-[36px] rounded-xl bg-white/80 border border-white/90 hover:bg-red-50 text-red-700 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="glass-card rounded-2xl p-4 flex items-start gap-3">
            <Info className="w-5 h-5 text-[#143D2B] shrink-0 mt-0.5" />
            <p className="text-xs sm:text-sm text-[#143D2B] leading-relaxed">{t.drawingsNotice}</p>
          </div>

          {/* Neutral Partner Totals Cards — NO role labels */}
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {drawingSummary.map((row) => (
              <div key={row.partnerId} className="glass-card rounded-3xl p-5 flex flex-col justify-between">
                <div>
                  <p className="text-xs font-medium text-[#52645A]">
                    {lang === 'bn' ? 'ব্যক্তিগত উত্তোলন' : 'Personal Drawings'}
                  </p>
                  <p className="font-display text-base font-semibold text-[#143D2B] mt-0.5 truncate">
                    {row.partnerName}
                  </p>
                </div>
                <div className="mt-3 flex items-baseline justify-between">
                  <span className="font-mono text-2xl font-bold text-[#D96B27] tabular-nums">
                    {formatBDT(row.amount)}
                  </span>
                  <span className="text-xs text-[#52645A] font-mono tabular-nums">{row.count}x</span>
                </div>
              </div>
            ))}
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <form onSubmit={handleSaveDrawing} className="xl:col-span-4 glass-card rounded-3xl p-5 space-y-4">
              <h2 className="font-display text-lg font-semibold text-[#143D2B]">{t.addDrawingTitle}</h2>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[#52645A] mb-1">{t.dateLabel}</label>
                  <input
                    type="date"
                    required
                    value={drawDate}
                    onChange={(e) => setDrawDate(e.target.value)}
                    className="w-full min-h-[42px] rounded-2xl border border-white/85 bg-white/75 px-3 text-sm font-mono text-[#1A2921] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#52645A] mb-1">
                    {t.drawingPartnerLabel}
                  </label>
                  {isOwner ? (
                    <select
                      value={drawPartnerId}
                      onChange={(e) => setDrawPartnerId(e.target.value)}
                      className="w-full min-h-[42px] rounded-2xl border border-white/85 bg-white/80 px-3 text-sm text-[#1A2921] focus:outline-none"
                    >
                      {partners.map((p) => (
                        <option key={p.partnerId} value={p.partnerId}>
                          {p.displayName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="min-h-[42px] px-3.5 rounded-2xl border border-white/85 bg-white/55 flex items-center text-sm font-medium text-[#143D2B]">
                      {activePartner.displayName}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#52645A] mb-1">
                    {t.amountBdtLabel} *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={SCHEMA_BOUNDS.maxAmount}
                    step="0.01"
                    inputMode="decimal"
                    value={drawAmount}
                    onChange={(e) => setDrawAmount(e.target.value)}
                    placeholder="0"
                    className="w-full min-h-[42px] rounded-2xl border border-white/85 bg-white/75 px-3 text-sm font-mono font-semibold text-[#1A2921] tabular-nums focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#52645A] mb-1">
                    {t.drawingReasonLabel}
                  </label>
                  <input
                    type="text"
                    maxLength={SCHEMA_BOUNDS.maxReason}
                    value={drawReason}
                    onChange={(e) => setDrawReason(e.target.value)}
                    placeholder={t.drawingReasonPlaceholder}
                    className="w-full min-h-[42px] rounded-2xl border border-white/85 bg-white/75 px-3.5 text-sm text-[#1A2921] placeholder:text-[#8E9B94] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingDrawing}
                className="w-full min-h-[48px] px-5 rounded-2xl btn-3d-orange text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                {savingDrawing ? <Loader2 className="w-4 h-4 animate-spin" /> : <HandCoins className="w-4 h-4" />}
                <span>{t.saveDrawing}</span>
              </button>
            </form>

            <section className="xl:col-span-8 glass-card rounded-3xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#143D2B]/10 flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#143D2B]">
                  {t.partnerDrawingsBreakdown} ({drawings.length})
                </h3>
                <span className="font-mono text-sm font-bold text-[#D96B27] tabular-nums">
                  {formatBDT(totalAllDrawings)}
                </span>
              </div>

              {drawings.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#52645A]">{t.noDrawingsForPeriod}</div>
              ) : (
                <div className="divide-y divide-[#143D2B]/8">
                  {drawings.map((d) => (
                    <div
                      key={d.id}
                      className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-white/45"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-sm text-[#1A2921]">{d.partnerName}</p>
                        <p className="text-xs text-[#52645A] flex flex-wrap items-center gap-x-2">
                          <span className="font-mono tabular-nums">{formatDateDisplay(d.dateKey)}</span>
                          {d.reason && <span>· {d.reason}</span>}
                          {(d.createdByName || d.recordedByName) && (
                            <span className="inline-flex items-center gap-1 font-medium text-[#143D2B]/85">
                              · <UserCheck className="w-3 h-3 shrink-0" />
                              {t.addedBy}: {d.createdByName || d.recordedByName}
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                        <span className="font-mono text-base font-bold text-[#D96B27] tabular-nums">
                          {formatBDT(d.amount)}
                        </span>
                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => setDeleteDrawTarget(d)}
                            aria-label={`Delete withdrawal by ${d.partnerName}`}
                            className="min-w-[36px] min-h-[36px] rounded-xl bg-white/80 border border-white/90 hover:bg-red-50 text-red-700 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteExpTarget)}
        title={lang === 'bn' ? 'খরচ মুছে ফেলবেন?' : 'Delete Expense?'}
        description={`${deleteExpTarget?.title || ''} (${deleteExpTarget ? formatBDT(deleteExpTarget.amount) : ''})`}
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
        busy={deleting}
        onConfirm={handleConfirmDeleteExpense}
        onCancel={() => setDeleteExpTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteDrawTarget)}
        title={lang === 'bn' ? 'উত্তোলন রেকর্ড মুছে ফেলবেন?' : 'Delete Withdrawal Record?'}
        description={`${deleteDrawTarget?.partnerName || ''} (${deleteDrawTarget ? formatBDT(deleteDrawTarget.amount) : ''})`}
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
        busy={deleting}
        onConfirm={handleConfirmDeleteDrawing}
        onCancel={() => setDeleteDrawTarget(null)}
      />
    </div>
  );
}
