import {
  EXPENSE_CATEGORIES,
  type DailySale,
  type ExpenseCategoryBreakdownRow,
  type ExpenseRecord,
  type PartnerDrawing,
  type ProductBreakdownRow,
  type SaleLineItem,
} from '@/src/types';
import { formatBDT, formatShortDate, getMonthRange, getWeekRange, shiftDateKey } from './dates';

/**
 * Aggregates product-wise quantities and revenues from real SaleLineItem records.
 */
export function buildProductBreakdown(items: SaleLineItem[]): ProductBreakdownRow[] {
  const map = new Map<
    string,
    {
      productId: string;
      productName: string;
      productNameBn: string;
      prices: Set<number>;
      quantity: number;
      revenue: number;
    }
  >();

  let grandTotalRevenue = 0;

  for (const item of items) {
    grandTotalRevenue += item.subtotal;
    const prev = map.get(item.productId);
    if (prev) {
      prev.quantity += item.quantity;
      prev.revenue += item.subtotal;
      prev.prices.add(item.unitPrice);
      if (!prev.productNameBn && item.productNameBn) {
        prev.productNameBn = item.productNameBn;
      }
    } else {
      map.set(item.productId, {
        productId: item.productId,
        productName: item.productName,
        productNameBn: item.productNameBn || '',
        prices: new Set([item.unitPrice]),
        quantity: item.quantity,
        revenue: item.subtotal,
      });
    }
  }

  return Array.from(map.values())
    .map((entry) => {
      const avgUnitPrice = entry.quantity > 0 ? entry.revenue / entry.quantity : 0;
      const sortedPrices = Array.from(entry.prices).sort((a, b) => a - b);
      const unitPriceDisplay =
        sortedPrices.length === 1
          ? formatBDT(sortedPrices[0])
          : `${formatBDT(sortedPrices[0])}–${formatBDT(sortedPrices[sortedPrices.length - 1])}`;
      return {
        productId: entry.productId,
        productName: entry.productName,
        productNameBn: entry.productNameBn,
        avgUnitPrice: Math.round(avgUnitPrice * 100) / 100,
        unitPriceDisplay,
        quantity: entry.quantity,
        revenue: Math.round(entry.revenue * 100) / 100,
        sharePercent: grandTotalRevenue > 0 ? Math.round((entry.revenue / grandTotalRevenue) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity);
}

export function buildExpenseCategoryBreakdown(
  expenses: ExpenseRecord[],
): ExpenseCategoryBreakdownRow[] {
  const map = new Map<string, { amount: number; count: number }>();
  let total = 0;
  for (const exp of expenses) {
    total += exp.amount;
    const prev = map.get(exp.category) || { amount: 0, count: 0 };
    prev.amount += exp.amount;
    prev.count += 1;
    map.set(exp.category, prev);
  }

  return EXPENSE_CATEGORIES.map((cat) => {
    const entry = map.get(cat.id);
    if (!entry) return null;
    return {
      category: cat.id,
      labelEn: cat.en,
      labelBn: cat.bn,
      amount: Math.round(entry.amount * 100) / 100,
      count: entry.count,
      sharePercent: total > 0 ? Math.round((entry.amount / total) * 1000) / 10 : 0,
    };
  })
    .filter((row): row is ExpenseCategoryBreakdownRow => row !== null)
    .sort((a, b) => b.amount - a.amount);
}

export function buildPartnerDrawingSummary(drawings: PartnerDrawing[]) {
  const map = new Map<string, { partnerId: string; partnerName: string; amount: number; count: number }>();
  for (const d of drawings) {
    const prev = map.get(d.partnerId);
    if (prev) {
      prev.amount += d.amount;
      prev.count += 1;
    } else {
      map.set(d.partnerId, {
        partnerId: d.partnerId,
        partnerName: d.partnerName,
        amount: d.amount,
        count: 1,
      });
    }
  }
  return Array.from(map.values())
    .map((e) => ({ ...e, amount: Math.round(e.amount * 100) / 100 }))
    .sort((a, b) => b.amount - a.amount);
}

export function sumSalesInRange(
  sales: DailySale[],
  start: string,
  end: string,
): { revenue: number; items: number; daysCount: number } {
  let revenue = 0;
  let items = 0;
  let daysCount = 0;
  for (const s of sales) {
    if (s.dateKey >= start && s.dateKey <= end) {
      revenue += s.totalRevenue;
      items += s.totalItems;
      daysCount += 1;
    }
  }
  return { revenue: Math.round(revenue * 100) / 100, items, daysCount };
}

export function sumExpensesInRange(
  expenses: ExpenseRecord[],
  start: string,
  end: string,
): { amount: number; count: number } {
  let amount = 0;
  let count = 0;
  for (const e of expenses) {
    if (e.dateKey >= start && e.dateKey <= end) {
      amount += e.amount;
      count += 1;
    }
  }
  return { amount: Math.round(amount * 100) / 100, count };
}

export function sumDrawingsInRange(
  drawings: PartnerDrawing[],
  start: string,
  end: string,
): { amount: number; count: number } {
  let amount = 0;
  let count = 0;
  for (const d of drawings) {
    if (d.dateKey >= start && d.dateKey <= end) {
      amount += d.amount;
      count += 1;
    }
  }
  return { amount: Math.round(amount * 100) / 100, count };
}

export function buildDailySeries(
  sales: DailySale[],
  expenses: ExpenseRecord[],
  endDateKey: string,
  numDays = 14,
) {
  const byDateSales = new Map(sales.map((s) => [s.dateKey, s]));
  const byDateExpenses = new Map<string, number>();
  for (const e of expenses) {
    byDateExpenses.set(e.dateKey, (byDateExpenses.get(e.dateKey) || 0) + e.amount);
  }
  const result: Array<{
    dateKey: string;
    label: string;
    revenue: number;
    expenses: number;
    profit: number;
    items: number;
  }> = [];
  for (let i = numDays - 1; i >= 0; i -= 1) {
    const dk = shiftDateKey(endDateKey, -i);
    const rev = byDateSales.get(dk)?.totalRevenue || 0;
    const exp = Math.round((byDateExpenses.get(dk) || 0) * 100) / 100;
    result.push({
      dateKey: dk,
      label: formatShortDate(dk),
      revenue: rev,
      expenses: exp,
      profit: Math.round((rev - exp) * 100) / 100,
      items: byDateSales.get(dk)?.totalItems || 0,
    });
  }
  return result;
}

export function buildWeeklyTrend(
  sales: DailySale[],
  expenses: ExpenseRecord[],
  anchorDate: string,
  numWeeks = 8,
) {
  const currentWeek = getWeekRange(anchorDate);
  const result: Array<{
    label: string;
    start: string;
    end: string;
    revenue: number;
    expenses: number;
    profit: number;
    items: number;
  }> = [];
  for (let i = numWeeks - 1; i >= 0; i -= 1) {
    const wStart = shiftDateKey(currentWeek.start, -7 * i);
    const wEnd = shiftDateKey(wStart, 6);
    const sTotals = sumSalesInRange(sales, wStart, wEnd);
    const eTotals = sumExpensesInRange(expenses, wStart, wEnd);
    result.push({
      label: formatShortDate(wStart),
      start: wStart,
      end: wEnd,
      revenue: sTotals.revenue,
      expenses: eTotals.amount,
      profit: Math.round((sTotals.revenue - eTotals.amount) * 100) / 100,
      items: sTotals.items,
    });
  }
  return result;
}

export function buildMonthlyTrend(
  sales: DailySale[],
  expenses: ExpenseRecord[],
  anchorDate: string,
  numMonths = 6,
) {
  const [anchorY, anchorM] = anchorDate.split('-').map(Number);
  const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const result: Array<{
    label: string;
    year: number;
    month: number;
    revenue: number;
    expenses: number;
    profit: number;
    items: number;
  }> = [];
  for (let i = numMonths - 1; i >= 0; i -= 1) {
    const dt = new Date(Date.UTC(anchorY, anchorM - 1 - i, 1));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const range = getMonthRange(y, m);
    const sTotals = sumSalesInRange(sales, range.start, range.end);
    const eTotals = sumExpensesInRange(expenses, range.start, range.end);
    result.push({
      label: `${SHORT[m - 1]} ${String(y).slice(2)}`,
      year: y,
      month: m,
      revenue: sTotals.revenue,
      expenses: eTotals.amount,
      profit: Math.round((sTotals.revenue - eTotals.amount) * 100) / 100,
      items: sTotals.items,
    });
  }
  return result;
}

export interface ShiftSummaryTotals {
  morningSales: number;
  morningItems: number;
  morningExpenses: number;
  morningProfit: number;
  afternoonSales: number;
  afternoonItems: number;
  afternoonExpenses: number;
  afternoonProfit: number;
  totalSales: number;
  totalItems: number;
  totalExpenses: number;
  totalProfit: number;
}

/**
 * Computes morning, afternoon, and combined end-of-day totals for any date range.
 * Legacy DailySale records without shift splits are safely attributed to morning.
 */
export function computeShiftSummary(
  sales: DailySale[],
  expenses: ExpenseRecord[],
  start: string,
  end: string,
): ShiftSummaryTotals {
  let morningSales = 0;
  let morningItems = 0;
  let afternoonSales = 0;
  let afternoonItems = 0;

  for (const s of sales) {
    if (s.dateKey < start || s.dateKey > end) continue;
    const hasShiftSplit =
      typeof s.morningRevenue === 'number' || typeof s.afternoonRevenue === 'number';
    if (hasShiftSplit) {
      morningSales += s.morningRevenue || 0;
      morningItems += s.morningItems || 0;
      afternoonSales += s.afternoonRevenue || 0;
      afternoonItems += s.afternoonItems || 0;
    } else {
      morningSales += s.totalRevenue;
      morningItems += s.totalItems;
    }
  }

  let morningExpenses = 0;
  let afternoonExpenses = 0;
  for (const e of expenses) {
    if (e.dateKey < start || e.dateKey > end) continue;
    if (e.shift === 'afternoon') {
      afternoonExpenses += e.amount;
    } else {
      morningExpenses += e.amount;
    }
  }

  morningSales = Math.round(morningSales * 100) / 100;
  afternoonSales = Math.round(afternoonSales * 100) / 100;
  morningExpenses = Math.round(morningExpenses * 100) / 100;
  afternoonExpenses = Math.round(afternoonExpenses * 100) / 100;

  const morningProfit = Math.round((morningSales - morningExpenses) * 100) / 100;
  const afternoonProfit = Math.round((afternoonSales - afternoonExpenses) * 100) / 100;

  return {
    morningSales,
    morningItems,
    morningExpenses,
    morningProfit,
    afternoonSales,
    afternoonItems,
    afternoonExpenses,
    afternoonProfit,
    totalSales: Math.round((morningSales + afternoonSales) * 100) / 100,
    totalItems: morningItems + afternoonItems,
    totalExpenses: Math.round((morningExpenses + afternoonExpenses) * 100) / 100,
    totalProfit: Math.round((morningProfit + afternoonProfit) * 100) / 100,
  };
}

