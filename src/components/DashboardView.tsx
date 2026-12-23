import {
  ArrowRight,
  BarChart3,
  PlusCircle,
  TrendingUp,
  ShoppingBag,
  Award,
  Layers,
  Calculator,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Area,
  AreaChart,
} from 'recharts';
import type { DailySale, Language, SaleLineItem } from '@/src/types';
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
  buildMonthlyTrend,
  buildProductBreakdown,
  buildWeeklyTrend,
  sumSalesInRange,
} from '@/src/lib/analytics';
import { useTranslations, getDisplayProductName } from '@/src/lib/i18n';

interface DashboardViewProps {
  lang: Language;
  sales: DailySale[];
  currentMonthItems: SaleLineItem[];
  loading: boolean;
  onGoToEntry: (dateKey?: string) => void;
  onGoToHistory: () => void;
  onGoToReports: () => void;
}

export function DashboardView({
  lang,
  sales,
  currentMonthItems,
  loading,
  onGoToEntry,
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
  const weekTotals = sumSalesInRange(sales, weekRange.start, weekRange.end);
  const monthTotals = sumSalesInRange(sales, monthRange.start, monthRange.end);

  const todayRevenue = todaySale?.totalRevenue ?? 0;
  const todayItems = todaySale?.totalItems ?? 0;
  const todayProducts = todaySale?.productCount ?? 0;
  const todayBestSeller = todaySale?.bestSellerName || '—';
  const todayAvgPrice = todayItems > 0 ? todayRevenue / todayItems : 0;

  const dailySeries = buildDailySeries(sales, today, 14);
  const weeklyTrend = buildWeeklyTrend(sales, today, 8);
  const monthlyTrend = buildMonthlyTrend(sales, today, 6);
  const monthProductBreakdown = buildProductBreakdown(currentMonthItems).slice(0, 8);

  const chartProductData = monthProductBreakdown.map((p) => ({
    name: getDisplayProductName({ name: p.productName, nameBn: p.productNameBn }, lang),
    revenue: p.revenue,
    quantity: p.quantity,
  }));

  const recentSales = sales.slice(0, 7);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-44 rounded-2xl bg-[#EAE4D8]" />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-[#EAE4D8]" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-72 rounded-2xl bg-[#EAE4D8]" />
          <div className="h-72 rounded-2xl bg-[#EAE4D8]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Compact Editorial Hero Anchor */}
      <section className="relative overflow-hidden rounded-2xl bg-[#143D2B] text-white min-h-[168px] flex items-end">
        <img
          src="/src/assets/images/deshi_aura_hero_1798021399249.jpg"
          alt="Deshi Aura Healthy Bites Menu Spread"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0E2C1F]/92 via-[#143D2B]/78 to-[#143D2B]/35" />
        <div className="relative z-10 w-full p-6 sm:p-7 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="max-w-lg">
            <p className="text-xs font-medium text-[#F5D2B5] tracking-wide">
              {formatDateDisplay(today)} · Asia/Dhaka
            </p>
            <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance">
              {t.brandFull}
            </h1>
            <p className="mt-1 text-sm text-[#EBF2EE]/90">
              {t.brandSub}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onGoToEntry(today)}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D96B27] hover:bg-[#B85518] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <PlusCircle className="w-4 h-4" />
            <span>{t.recordTodaySales}</span>
          </button>
        </div>
      </section>

      {/* Today's Summary */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-[#143D2B]">
            {t.todaysSummary}
          </h2>
          <span className="text-xs text-[#56655D] font-mono tabular-nums">
            {formatDateDisplay(today)}
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
          {/* Today's Total Sales - Highlighted with Orange Number */}
          <div className="col-span-2 md:col-span-1 bg-white rounded-2xl border border-[#E6E0D4] p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[#56655D]">
              <span className="text-xs font-medium">{t.todaysSales}</span>
              <TrendingUp className="w-4 h-4 text-[#D96B27]" />
            </div>
            <p className="mt-3 font-mono text-2xl sm:text-3xl font-semibold text-[#D96B27] tabular-nums tracking-tight">
              {formatBDT(todayRevenue)}
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-[#E6E0D4] p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[#56655D]">
              <span className="text-xs font-medium">{t.totalItemsSold}</span>
              <ShoppingBag className="w-4 h-4 text-[#143D2B]" />
            </div>
            <p className="mt-3 font-mono text-2xl font-semibold text-[#143D2B] tabular-nums">
              {formatCount(todayItems)}
              <span className="ml-1.5 text-xs font-sans font-normal text-[#56655D]">
                {t.pieces}
              </span>
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-[#E6E0D4] p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[#56655D]">
              <span className="text-xs font-medium">{t.productsSoldCount}</span>
              <Layers className="w-4 h-4 text-[#143D2B]" />
            </div>
            <p className="mt-3 font-mono text-2xl font-semibold text-[#143D2B] tabular-nums">
              {formatCount(todayProducts)}
              <span className="ml-1.5 text-xs font-sans font-normal text-[#56655D]">
                {t.productsUnit}
              </span>
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-[#E6E0D4] p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[#56655D]">
              <span className="text-xs font-medium">{t.bestSeller}</span>
              <Award className="w-4 h-4 text-[#D96B27]" />
            </div>
            <div className="mt-3">
              <p className="text-base font-semibold text-[#143D2B] leading-snug truncate">
                {todayBestSeller}
              </p>
              {todaySale && todaySale.bestSellerQty > 0 && (
                <p className="text-xs text-[#56655D] font-mono tabular-nums mt-0.5">
                  {formatCount(todaySale.bestSellerQty)} {t.pieces}
                </p>
              )}
            </div>
          </div>

          <div className="col-span-2 md:col-span-1 bg-white rounded-2xl border border-[#E6E0D4] p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[#56655D]">
              <span className="text-xs font-medium">{t.avgSellingPrice}</span>
              <Calculator className="w-4 h-4 text-[#143D2B]" />
            </div>
            <p className="mt-3 font-mono text-2xl font-semibold text-[#143D2B] tabular-nums">
              {formatBDT(todayAvgPrice, todayAvgPrice % 1 !== 0)}
            </p>
          </div>
        </div>
      </section>

      {/* Sales Overview Strip */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-[#143D2B]">
          {t.salesOverview}
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 bg-white rounded-2xl border border-[#E6E0D4] divide-y lg:divide-y-0 lg:divide-x divide-[#E6E0D4]">
          <div className="p-5 border-r border-[#E6E0D4] lg:border-r-0">
            <p className="text-xs font-medium text-[#56655D]">{t.yesterdaySales}</p>
            <p className="mt-1.5 font-mono text-xl font-semibold text-[#1E2B24] tabular-nums">
              {formatBDT(yesterdaySale?.totalRevenue ?? 0)}
            </p>
            <p className="mt-1 text-xs text-[#56655D] font-mono tabular-nums">
              {formatCount(yesterdaySale?.totalItems ?? 0)} {t.pieces}
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-[#56655D]">{t.todaysSales}</p>
            <p className="mt-1.5 font-mono text-xl font-semibold text-[#D96B27] tabular-nums">
              {formatBDT(todayRevenue)}
            </p>
            <p className="mt-1 text-xs text-[#56655D] font-mono tabular-nums">
              {formatCount(todayItems)} {t.pieces}
            </p>
          </div>

          <div className="p-5 border-r border-[#E6E0D4] lg:border-r-0">
            <p className="text-xs font-medium text-[#56655D]">{t.thisWeekSales}</p>
            <p className="mt-1.5 font-mono text-xl font-semibold text-[#143D2B] tabular-nums">
              {formatBDT(weekTotals.revenue)}
            </p>
            <p className="mt-1 text-xs text-[#56655D] font-mono tabular-nums">
              {formatCount(weekTotals.items)} {t.pieces} · {weekTotals.daysCount}d
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-[#56655D]">{t.thisMonthSales}</p>
            <p className="mt-1.5 font-mono text-xl font-semibold text-[#143D2B] tabular-nums">
              {formatBDT(monthTotals.revenue)}
            </p>
            <p className="mt-1 text-xs text-[#56655D] font-mono tabular-nums">
              {formatCount(monthTotals.items)} {t.pieces} · {monthTotals.daysCount}d
            </p>
          </div>
        </div>
      </section>

      {/* Empty state if no sales exist at all */}
      {sales.length === 0 ? (
        <section className="bg-white rounded-2xl border border-[#E6E0D4] p-10 text-center">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#EBF2EE] text-[#143D2B] flex items-center justify-center mb-4">
            <BarChart3 className="w-6 h-6" />
          </div>
          <h3 className="font-display text-xl font-semibold text-[#143D2B]">
            {t.noSalesYet}
          </h3>
          <p className="mt-2 text-sm text-[#56655D] max-w-md mx-auto">
            {t.noSalesDesc}
          </p>
          <button
            type="button"
            onClick={() => onGoToEntry(today)}
            className="mt-6 min-h-[46px] px-6 py-2.5 rounded-xl bg-[#143D2B] text-white text-sm font-semibold hover:bg-[#1D523B] transition-colors inline-flex items-center gap-2 cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>{t.startFirstEntry}</span>
          </button>
        </section>
      ) : (
        <>
          {/* Interactive Analytics Charts */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 1. Daily Sales Bar Chart */}
            <div className="bg-white rounded-2xl border border-[#E6E0D4] p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-base font-semibold text-[#143D2B]">
                  {t.dailySalesChart}
                </h3>
                <span className="text-xs text-[#56655D] font-mono">BDT (৳)</span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFEAE0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#56655D' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#56655D' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(val: unknown) => [formatBDT(Number(val) || 0), 'Sales']}
                      contentStyle={{ borderRadius: 12, border: '1px solid #E6E0D4', fontSize: 12 }}
                    />
                    <Bar dataKey="revenue" fill="#143D2B" radius={[6, 6, 0, 0]} maxBarSize={32} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 2. Product-Wise Sales Chart */}
            <div className="bg-white rounded-2xl border border-[#E6E0D4] p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-base font-semibold text-[#143D2B]">
                  {t.productSalesChart}
                </h3>
                <span className="text-xs text-[#56655D] font-mono">BDT (৳)</span>
              </div>
              <div className="h-64 w-full">
                {chartProductData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-[#56655D]">
                    {t.noDataForPeriod}
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={chartProductData}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFEAE0" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#56655D' }} axisLine={false} tickLine={false} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={118}
                        tick={{ fontSize: 11, fill: '#1E2B24' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(val: unknown) => [formatBDT(Number(val) || 0), 'Revenue']}
                        contentStyle={{ borderRadius: 12, border: '1px solid #E6E0D4', fontSize: 12 }}
                      />
                      <Bar dataKey="revenue" fill="#D96B27" radius={[0, 6, 6, 0]} maxBarSize={24} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* 3. Weekly Sales Trend */}
            <div className="bg-white rounded-2xl border border-[#E6E0D4] p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-base font-semibold text-[#143D2B]">
                  {t.weeklyTrendChart}
                </h3>
                <span className="text-xs text-[#56655D]">Mon–Sun</span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={weeklyTrend} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFEAE0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#56655D' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#56655D' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(val: unknown) => [formatBDT(Number(val) || 0), 'Weekly Sales']}
                      contentStyle={{ borderRadius: 12, border: '1px solid #E6E0D4', fontSize: 12 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="revenue"
                      stroke="#143D2B"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: '#D96B27', strokeWidth: 0 }}
                      activeDot={{ r: 6, fill: '#D96B27' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 4. Monthly Revenue Trend */}
            <div className="bg-white rounded-2xl border border-[#E6E0D4] p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-base font-semibold text-[#143D2B]">
                  {t.monthlyTrendChart}
                </h3>
                <span className="text-xs text-[#56655D] font-mono">BDT (৳)</span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={monthlyTrend} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="monthlyRevenueFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#143D2B" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#143D2B" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFEAE0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#56655D' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#56655D' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(val: unknown) => [formatBDT(Number(val) || 0), 'Monthly Revenue']}
                      contentStyle={{ borderRadius: 12, border: '1px solid #E6E0D4', fontSize: 12 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      stroke="#143D2B"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#monthlyRevenueFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          {/* Recent Sales Days */}
          <section className="bg-white rounded-2xl border border-[#E6E0D4] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6E0D4] flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-[#143D2B]">
                {t.recentEntries}
              </h3>
              <button
                type="button"
                onClick={onGoToHistory}
                className="text-xs font-semibold text-[#143D2B] hover:text-[#D96B27] inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{t.viewAll}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E6E0D4] text-left text-xs font-medium text-[#56655D]">
                    <th className="py-3 px-5">{t.dateLabel}</th>
                    <th className="py-3 px-4 hidden sm:table-cell">{t.bestSeller}</th>
                    <th className="py-3 px-4 text-right">{t.itemsSold}</th>
                    <th className="py-3 px-5 text-right">{t.revenueLabel}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEAE0]">
                  {recentSales.map((s) => (
                    <tr
                      key={s.dateKey}
                      onClick={() => onGoToEntry(s.dateKey)}
                      className="hover:bg-[#F9F7F2] transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-5 font-mono text-sm font-medium text-[#1E2B24] tabular-nums">
                        {formatDateDisplay(s.dateKey)}
                      </td>
                      <td className="py-3.5 px-4 text-[#56655D] hidden sm:table-cell">
                        {s.bestSellerName || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-[#1E2B24] tabular-nums">
                        {formatCount(s.totalItems)} {t.pieces}
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono font-semibold text-[#D96B27] tabular-nums">
                        {formatBDT(s.totalRevenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
