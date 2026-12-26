import { useMemo } from 'react';
import {
  ArrowRight,
  BarChart3,
  HandCoins,
  Layers,
  PlusCircle,
  Receipt,
  Sun,
  Sunset,
  TrendingUp,
  UserCheck,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  getOrderItems,
  type DailySale,
  type ExpenseRecord,
  type Language,
  type PartnerDrawing,
  type PosOrder,
  type SaleLineItem,
} from '@/src/types';
import {
  formatBDT,
  formatCount,
  formatDateDisplay,
  getDhakaToday,
  getMonthRange,
  getWeekRange,
  shiftDateKey,
} from '@/src/lib/dates';
import {
  buildDailySeries,
  buildExpenseCategoryBreakdown,
  buildMonthlyTrend,
  buildProductBreakdown,
  buildWeeklyTrend,
  computeShiftSummary,
  sumDrawingsInRange,
  sumExpensesInRange,
  sumSalesInRange,
} from '@/src/lib/analytics';
import { getDisplayProductName, useTranslations } from '@/src/lib/i18n';
import { GlassIcon } from './GlassIcon';

interface DashboardViewProps {
  lang: Language;
  sales: DailySale[];
  orders?: PosOrder[];
  expenses: ExpenseRecord[];
  drawings: PartnerDrawing[];
  currentMonthItems: SaleLineItem[];
  loading: boolean;
  onGoToEntry: (dateKey?: string) => void;
  onGoToExpenses: () => void;
  onGoToHistory: () => void;
  onGoToReports: () => void;
}

export function DashboardView({
  lang,
  sales,
  orders = [],
  expenses,
  drawings,
  currentMonthItems,
  loading,
  onGoToEntry,
  onGoToExpenses,
  onGoToHistory,
}: DashboardViewProps) {
  const t = useTranslations(lang);
  const today = getDhakaToday();
  const yesterday = shiftDateKey(today, -1);
  const weekRange = getWeekRange(today);
  const [curYear, curMonth] = today.split('-').map(Number);
  const monthRange = getMonthRange(curYear, curMonth);

  const todaySale = sales.find((s) => s.dateKey === today) || null;
  const yesterdaySale = sales.find((s) => s.dateKey === yesterday) || null;
  const todayExp = sumExpensesInRange(expenses, today, today).amount;
  const yesterdayExp = sumExpensesInRange(expenses, yesterday, yesterday).amount;
  const todayRev = todaySale?.totalRevenue ?? 0;
  const todayProfit = Math.round((todayRev - todayExp) * 100) / 100;
  const yesterdayProfit = Math.round(((yesterdaySale?.totalRevenue ?? 0) - yesterdayExp) * 100) / 100;

  const todayShifts = useMemo(
    () => computeShiftSummary(sales, expenses, today, today),
    [sales, expenses, today],
  );

  const weekSales = sumSalesInRange(sales, weekRange.start, weekRange.end);
  const weekExp = sumExpensesInRange(expenses, weekRange.start, weekRange.end).amount;
  const weekProfit = Math.round((weekSales.revenue - weekExp) * 100) / 100;

  const monthSales = sumSalesInRange(sales, monthRange.start, monthRange.end);
  const monthExp = sumExpensesInRange(expenses, monthRange.start, monthRange.end).amount;
  const monthProfit = Math.round((monthSales.revenue - monthExp) * 100) / 100;
  const monthDrawings = sumDrawingsInRange(drawings, monthRange.start, monthRange.end).amount;
  const monthNetCash = Math.round((monthProfit - monthDrawings) * 100) / 100;

  const expByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of expenses) {
      map.set(e.dateKey, (map.get(e.dateKey) || 0) + e.amount);
    }
    return map;
  }, [expenses]);

  const dailySeries = buildDailySeries(sales, expenses, today, 14);
  const weeklyTrend = buildWeeklyTrend(sales, expenses, today, 8);
  const monthlyTrend = buildMonthlyTrend(sales, expenses, today, 6);
  const monthProductBreakdown = buildProductBreakdown(currentMonthItems).slice(0, 8);

  const monthExpenses = useMemo(
    () => expenses.filter((e) => e.dateKey >= monthRange.start && e.dateKey <= monthRange.end),
    [expenses, monthRange],
  );
  const expenseCategories = useMemo(
    () => buildExpenseCategoryBreakdown(monthExpenses),
    [monthExpenses],
  );

  const chartProductData = monthProductBreakdown.map((p) => ({
    name: getDisplayProductName({ name: p.productName, nameBn: p.productNameBn }, lang),
    revenue: p.revenue,
    quantity: p.quantity,
  }));

  const chartExpenseData = expenseCategories.map((c) => ({
    name: lang === 'bn' ? c.labelBn : c.labelEn,
    amount: c.amount,
  }));

  const recentSales = sales.slice(0, 7);

  const recentActivity = useMemo(() => {
    type ActivityRow = {
      key: string;
      kind: 'order' | 'expense';
      dateKey: string;
      title: string;
      amount: number;
      addedBy: string;
      sortScore: number;
    };
    const items: ActivityRow[] = [];
    for (const o of orders.slice(0, 12)) {
      const ordItems = getOrderItems(o);
      const summaryName = ordItems
        .map((it) => `${getDisplayProductName(it, lang)} ×${it.quantity}`)
        .join(', ');
      items.push({
        key: `ord-${o.id}`,
        kind: 'order',
        dateKey: o.dateKey,
        title: `#${o.orderNumber} · ${summaryName}`,
        amount: o.subtotal,
        addedBy: o.createdByName || o.partnerName || '',
        sortScore: o.createdAtMs || 0,
      });
    }
    for (const e of expenses.slice(0, 12)) {
      const approxMs = Date.parse(`${e.dateKey}T12:00:00Z`) || 0;
      const tsMs =
        e.createdAt && typeof (e.createdAt as { toMillis?: () => number }).toMillis === 'function'
          ? (e.createdAt as { toMillis: () => number }).toMillis()
          : approxMs;
      items.push({
        key: `exp-${e.id}`,
        kind: 'expense',
        dateKey: e.dateKey,
        title: e.title,
        amount: e.amount,
        addedBy: e.createdByName || e.partnerName || '',
        sortScore: tsMs,
      });
    }
    return items.sort((a, b) => b.sortScore - a.sortScore).slice(0, 8);
  }, [orders, expenses, lang]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-44 rounded-3xl bg-white/60" />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-28 rounded-3xl bg-white/60" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Liquid Glass Editorial Hero */}
      <section className="relative overflow-hidden rounded-[28px] bg-[#143D2B] text-white min-h-[172px] flex items-end shadow-[0_20px_42px_-16px_rgba(20,61,43,0.45)] border border-white/25">
        <img
          src="/src/assets/images/deshi_aura_hero_1798021399249.jpg"
          alt="Deshi Aura Healthy Bites Menu Spread"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0E2C1F]/90 via-[#143D2B]/74 to-[#143D2B]/32" />
        <div className="relative z-10 w-full p-6 sm:p-7 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="max-w-lg">
            <p className="text-xs font-medium text-[#F5D2B5] tracking-wide">
              {formatDateDisplay(today)} · Asia/Dhaka
            </p>
            <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance">
              {t.brandFull}
            </h1>
            <p className="mt-1 text-sm text-[#EBF2EE]/90">{t.brandSub}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onGoToExpenses}
              className="min-h-[44px] px-4 py-2 rounded-2xl bg-white/18 hover:bg-white/26 backdrop-blur-md border border-white/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap"
            >
              <Receipt className="w-4 h-4" />
              <span>{t.recordExpense}</span>
            </button>
            <button
              type="button"
              onClick={() => onGoToEntry(today)}
              className="min-h-[44px] px-5 py-2 rounded-2xl btn-3d-orange active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap"
            >
              <PlusCircle className="w-4 h-4" />
              <span>{t.recordTodaySales}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Today's Financial Summary (Apple 3D Glass KPI Cards) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-[#143D2B]">
            {t.todaysSummary}
          </h2>
          <span className="text-xs text-[#52645A] font-mono tabular-nums">
            {formatDateDisplay(today)}
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
          <div className="glass-card rounded-3xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#52645A]">{t.todaysSales}</span>
              <GlassIcon icon={TrendingUp} tone="emerald" size="sm" />
            </div>
            <p className="mt-3 font-mono text-2xl font-bold text-[#143D2B] tabular-nums tracking-tight">
              {formatBDT(todayRev)}
            </p>
            <p className="mt-1 text-[11px] text-[#52645A] font-mono tabular-nums">
              {formatCount(todaySale?.totalItems ?? 0)} {t.pieces}
            </p>
          </div>

          <div className="glass-card rounded-3xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#52645A]">{t.todaysExpenses}</span>
              <GlassIcon icon={Receipt} tone="crimson" size="sm" />
            </div>
            <p className="mt-3 font-mono text-2xl font-bold text-red-700 tabular-nums tracking-tight">
              {formatBDT(todayExp)}
            </p>
            <p className="mt-1 text-[11px] text-[#52645A]">
              {lang === 'bn' ? 'দৈনিক বাজার ও খরচ' : 'Daily business cost'}
            </p>
          </div>

          <div className="col-span-2 md:col-span-1 glass-dark text-white rounded-3xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#EBF2EE]/80">{t.todaysProfit}</span>
              <GlassIcon icon={TrendingUp} tone="orange" size="sm" />
            </div>
            <p
              className={`mt-3 font-mono text-2xl sm:text-3xl font-bold tabular-nums tracking-tight ${
                todayProfit >= 0 ? 'text-[#F5D2B5]' : 'text-red-300'
              }`}
            >
              {formatBDT(todayProfit)}
            </p>
            <p className="mt-1 text-[11px] text-[#EBF2EE]/75">
              {lang === 'bn' ? 'বিক্রয় − খরচ' : 'Sales − Expenses'}
            </p>
          </div>

          <div className="glass-card rounded-3xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#52645A]">{t.todaysDrawings}</span>
              <GlassIcon icon={HandCoins} tone="amber" size="sm" />
            </div>
            <p className="mt-3 font-mono text-2xl font-bold text-[#D96B27] tabular-nums">
              {formatBDT(monthDrawings)}
            </p>
            <p className="mt-1 text-[11px] text-[#52645A]">
              {lang === 'bn' ? 'এই মাসে ব্যক্তিগত' : 'This month (separate)'}
            </p>
          </div>

          <div className="glass-card rounded-3xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#52645A]">{t.netCashBalance}</span>
              <GlassIcon icon={Wallet} tone="sky" size="sm" />
            </div>
            <p
              className={`mt-3 font-mono text-2xl font-bold tabular-nums ${
                monthNetCash >= 0 ? 'text-[#143D2B]' : 'text-red-700'
              }`}
            >
              {formatBDT(monthNetCash)}
            </p>
            <p className="mt-1 text-[11px] text-[#52645A]">
              {lang === 'bn' ? 'এই মাস: প্রফিট − উত্তোলন' : 'Month profit − drawings'}
            </p>
          </div>
        </div>
      </section>

      {/* Today's Morning & Afternoon Shift Breakdown */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-[#143D2B]">
          {lang === 'bn' ? 'আজকের সকাল ও বিকাল শিফট' : "Today's Morning & Afternoon Shifts"}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <button
            type="button"
            onClick={() => onGoToEntry(today)}
            className="glass-card rounded-3xl p-5 text-left hover:bg-white/85 transition-all cursor-pointer space-y-2.5"
          >
            <div className="flex items-center gap-2.5">
              <GlassIcon icon={Sun} tone="amber" size="sm" />
              <p className="font-display text-sm font-bold text-[#143D2B]">{t.shiftMorning}</p>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-xs tabular-nums">
              <div>
                <p className="font-sans text-[10px] text-[#52645A]">{t.revenueLabel}</p>
                <p className="font-bold text-[#143D2B]">{formatBDT(todayShifts.morningSales)}</p>
              </div>
              <div>
                <p className="font-sans text-[10px] text-[#52645A]">{t.expensesLabel}</p>
                <p className="font-bold text-red-700">{formatBDT(todayShifts.morningExpenses)}</p>
              </div>
              <div className="text-right">
                <p className="font-sans text-[10px] text-[#52645A]">{t.profitLabel}</p>
                <p className="font-bold text-[#D96B27]">{formatBDT(todayShifts.morningProfit)}</p>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onGoToEntry(today)}
            className="glass-card rounded-3xl p-5 text-left hover:bg-white/85 transition-all cursor-pointer space-y-2.5"
          >
            <div className="flex items-center gap-2.5">
              <GlassIcon icon={Sunset} tone="orange" size="sm" />
              <p className="font-display text-sm font-bold text-[#143D2B]">{t.shiftAfternoon}</p>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-xs tabular-nums">
              <div>
                <p className="font-sans text-[10px] text-[#52645A]">{t.revenueLabel}</p>
                <p className="font-bold text-[#143D2B]">{formatBDT(todayShifts.afternoonSales)}</p>
              </div>
              <div>
                <p className="font-sans text-[10px] text-[#52645A]">{t.expensesLabel}</p>
                <p className="font-bold text-red-700">{formatBDT(todayShifts.afternoonExpenses)}</p>
              </div>
              <div className="text-right">
                <p className="font-sans text-[10px] text-[#52645A]">{t.profitLabel}</p>
                <p className="font-bold text-[#D96B27]">{formatBDT(todayShifts.afternoonProfit)}</p>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onGoToEntry(today)}
            className="glass-dark text-white rounded-3xl p-5 text-left hover:opacity-95 transition-all cursor-pointer space-y-2.5"
          >
            <div className="flex items-center gap-2.5">
              <GlassIcon icon={Layers} tone="frost" size="sm" />
              <p className="font-display text-sm font-bold">{t.shiftDayTotal}</p>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-xs tabular-nums">
              <div>
                <p className="font-sans text-[10px] text-[#EBF2EE]/75">{t.revenueLabel}</p>
                <p className="font-bold text-white">{formatBDT(todayShifts.totalSales)}</p>
              </div>
              <div>
                <p className="font-sans text-[10px] text-[#EBF2EE]/75">{t.expensesLabel}</p>
                <p className="font-bold text-red-300">{formatBDT(todayShifts.totalExpenses)}</p>
              </div>
              <div className="text-right">
                <p className="font-sans text-[10px] text-[#F5D2B5]/90">{t.profitLabel}</p>
                <p className="font-bold text-[#F5D2B5]">{formatBDT(todayShifts.totalProfit)}</p>
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* Profit & Loss Overview Strip */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-[#143D2B]">
          {t.salesOverview}
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 glass-card rounded-3xl divide-y lg:divide-y-0 lg:divide-x divide-[#143D2B]/10 overflow-hidden">
          {[
            { label: t.yesterdaySales, rev: yesterdaySale?.totalRevenue ?? 0, exp: yesterdayExp, profit: yesterdayProfit, borderR: true },
            { label: t.today, rev: todayRev, exp: todayExp, profit: todayProfit, borderR: false },
            { label: t.thisWeekSales, rev: weekSales.revenue, exp: weekExp, profit: weekProfit, borderR: true },
            { label: t.thisMonthSales, rev: monthSales.revenue, exp: monthExp, profit: monthProfit, borderR: false },
          ].map((col) => (
            <div key={col.label} className={`p-5 ${col.borderR ? 'border-r border-[#143D2B]/10 lg:border-r-0' : ''}`}>
              <p className="text-xs font-medium text-[#52645A]">{col.label}</p>
              <p className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${col.profit >= 0 ? 'text-[#143D2B]' : 'text-red-700'}`}>
                {formatBDT(col.profit)}
              </p>
              <div className="mt-1.5 space-y-0.5 text-[11px] font-mono text-[#52645A] tabular-nums">
                <p>{t.revenueLabel}: {formatBDT(col.rev)}</p>
                <p>{t.expensesLabel}: {formatBDT(col.exp)}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {sales.length === 0 && expenses.length === 0 ? (
        <section className="glass-card rounded-3xl p-10 text-center">
          <GlassIcon icon={BarChart3} tone="forest" size="xl" className="mx-auto mb-4" />
          <h3 className="font-display text-xl font-semibold text-[#143D2B]">{t.noSalesYet}</h3>
          <p className="mt-2 text-sm text-[#52645A] max-w-md mx-auto">{t.noSalesDesc}</p>
          <button
            type="button"
            onClick={() => onGoToEntry(today)}
            className="mt-6 min-h-[46px] px-6 py-2.5 rounded-2xl btn-3d-forest text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>{t.startFirstEntry}</span>
          </button>
        </section>
      ) : (
        <>
          {/* Interactive Glass Charts */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="glass-card rounded-3xl p-5 lg:col-span-2">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-base font-semibold text-[#143D2B]">
                  {t.dailySalesChart}
                </h3>
                <span className="text-xs text-[#52645A] font-mono">BDT (৳)</span>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(20,61,43,0.1)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#52645A' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#52645A' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(val: unknown, name: unknown) => [formatBDT(Number(val) || 0), String(name)]}
                      contentStyle={{ borderRadius: 14, border: '1px solid rgba(255,255,255,0.8)', background: 'rgba(255,255,255,0.9)', backdropFilter: 'blur(12px)', fontSize: 12 }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="revenue" name={t.revenueLabel} fill="#143D2B" radius={[4, 4, 0, 0]} maxBarSize={18} />
                    <Bar dataKey="expenses" name={t.expensesLabel} fill="#C93030" radius={[4, 4, 0, 0]} maxBarSize={18} />
                    <Bar dataKey="profit" name={t.profitLabel} fill="#D96B27" radius={[4, 4, 0, 0]} maxBarSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="glass-card rounded-3xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-base font-semibold text-[#143D2B]">{t.productSalesChart}</h3>
                <span className="text-xs text-[#52645A] font-mono">BDT (৳)</span>
              </div>
              <div className="h-64 w-full">
                {chartProductData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-[#52645A]">{t.noDataForPeriod}</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartProductData} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(20,61,43,0.1)" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#52645A' }} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="name" width={118} tick={{ fontSize: 11, fill: '#1A2921' }} axisLine={false} tickLine={false} />
                      <Tooltip formatter={(val: unknown) => [formatBDT(Number(val) || 0), t.revenueLabel]} contentStyle={{ borderRadius: 14, border: '1px solid rgba(255,255,255,0.8)', fontSize: 12 }} />
                      <Bar dataKey="revenue" fill="#D96B27" radius={[0, 6, 6, 0]} maxBarSize={24} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="glass-card rounded-3xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-base font-semibold text-[#143D2B]">{t.expenseCategoryChart}</h3>
                <span className="text-xs text-[#52645A] font-mono">BDT (৳)</span>
              </div>
              <div className="h-64 w-full">
                {chartExpenseData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-[#52645A]">{t.noExpensesForPeriod}</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartExpenseData} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(20,61,43,0.1)" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#52645A' }} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="name" width={128} tick={{ fontSize: 11, fill: '#1A2921' }} axisLine={false} tickLine={false} />
                      <Tooltip formatter={(val: unknown) => [formatBDT(Number(val) || 0), t.expensesLabel]} contentStyle={{ borderRadius: 14, border: '1px solid rgba(255,255,255,0.8)', fontSize: 12 }} />
                      <Bar dataKey="amount" fill="#C93030" radius={[0, 6, 6, 0]} maxBarSize={24} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="glass-card rounded-3xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-base font-semibold text-[#143D2B]">{t.weeklyTrendChart}</h3>
                <span className="text-xs text-[#52645A]">Mon–Sun</span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={weeklyTrend} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(20,61,43,0.1)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#52645A' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#52645A' }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(val: unknown, name: unknown) => [formatBDT(Number(val) || 0), String(name)]} contentStyle={{ borderRadius: 14, border: '1px solid rgba(255,255,255,0.8)', fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line type="monotone" dataKey="revenue" name={t.revenueLabel} stroke="#143D2B" strokeWidth={2.5} dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="profit" name={t.profitLabel} stroke="#D96B27" strokeWidth={2.5} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="glass-card rounded-3xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-base font-semibold text-[#143D2B]">{t.monthlyTrendChart}</h3>
                <span className="text-xs text-[#52645A] font-mono">BDT (৳)</span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={monthlyTrend} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="monthlyRevenueFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#143D2B" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#143D2B" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(20,61,43,0.1)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#52645A' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#52645A' }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(val: unknown, name: unknown) => [formatBDT(Number(val) || 0), String(name)]} contentStyle={{ borderRadius: 14, border: '1px solid rgba(255,255,255,0.8)', fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Area type="monotone" dataKey="revenue" name={t.revenueLabel} stroke="#143D2B" strokeWidth={2.5} fillOpacity={1} fill="url(#monthlyRevenueFill)" />
                    <Area type="monotone" dataKey="profit" name={t.profitLabel} stroke="#D96B27" strokeWidth={2} fillOpacity={0} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          {/* Recent Live Activity (Who added what) */}
          {recentActivity.length > 0 && (
            <section className="glass-card rounded-3xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#143D2B]/10 flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-[#143D2B]">
                  {t.liveActivityTitle}
                </h3>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#143D2B]">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  {t.liveSyncedLabel}
                </span>
              </div>
              <div className="divide-y divide-[#143D2B]/8">
                {recentActivity.map((row) => (
                  <div
                    key={row.key}
                    onClick={() =>
                      row.kind === 'order' ? onGoToEntry(row.dateKey) : onGoToExpenses()
                    }
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-white/45 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1A2921] truncate">{row.title}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#52645A]">
                        <span className="font-mono tabular-nums">{formatDateDisplay(row.dateKey)}</span>
                        <span>·</span>
                        <span className={row.kind === 'order' ? 'text-[#143D2B] font-semibold' : 'text-red-700 font-semibold'}>
                          {row.kind === 'order'
                            ? lang === 'bn' ? 'অর্ডার' : 'Sale'
                            : lang === 'bn' ? 'খরচ' : 'Expense'}
                        </span>
                        {row.addedBy && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1 font-medium text-[#143D2B]">
                              <UserCheck className="w-3 h-3 shrink-0" />
                              {t.addedBy}: {row.addedBy}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-sm font-bold tabular-nums shrink-0 ${
                        row.kind === 'order' ? 'text-[#143D2B]' : 'text-red-700'
                      }`}
                    >
                      {row.kind === 'order' ? '+' : '−'}
                      {formatBDT(row.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Recent Sales & Profit Days */}
          <section className="glass-card rounded-3xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#143D2B]/10 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-[#143D2B]">{t.recentEntries}</h3>
              <button
                type="button"
                onClick={onGoToHistory}
                className="text-xs font-semibold text-[#143D2B] hover:text-[#D96B27] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <span>{t.viewAll}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#143D2B]/10 text-left text-xs font-medium text-[#52645A]">
                    <th className="py-3 px-5">{t.dateLabel}</th>
                    <th className="py-3 px-4 text-right">{t.revenueLabel}</th>
                    <th className="py-3 px-4 text-right">{t.expensesLabel}</th>
                    <th className="py-3 px-5 text-right">{t.profitLabel}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#143D2B]/8">
                  {recentSales.map((s) => {
                    const dayExp = expByDate.get(s.dateKey) || 0;
                    const dayProfit = s.totalRevenue - dayExp;
                    const creator = s.updatedByName || s.createdByName || '';
                    return (
                      <tr
                        key={s.dateKey}
                        onClick={() => onGoToEntry(s.dateKey)}
                        className="hover:bg-white/45 transition-colors cursor-pointer"
                      >
                        <td className="py-3.5 px-5">
                          <span className="font-mono text-sm font-medium text-[#1A2921] tabular-nums">
                            {formatDateDisplay(s.dateKey)}
                          </span>
                          {creator && (
                            <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-[#52645A] sm:ml-2">
                              <UserCheck className="w-3 h-3 shrink-0 text-[#143D2B]" />
                              {t.addedBy}: {creator}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-[#143D2B] tabular-nums">
                          {formatBDT(s.totalRevenue)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-red-700 tabular-nums">
                          {formatBDT(dayExp)}
                        </td>
                        <td className={`py-3.5 px-5 text-right font-mono font-bold tabular-nums ${dayProfit >= 0 ? 'text-[#D96B27]' : 'text-red-700'}`}>
                          {formatBDT(dayProfit)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
