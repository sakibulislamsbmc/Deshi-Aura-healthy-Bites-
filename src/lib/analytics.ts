import type { DailySale, ProductBreakdownRow, SaleLineItem } from '@/src/types';
import { formatBDT, formatShortDate, getMonthRange, getWeekRange, shiftDateKey } from './dates';

/**
 * Aggregates product-wise quantities and revenues from real SaleLineItem records.
 * Preserves multiple historical price points cleanly in unitPriceDisplay.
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

/** Sums revenue and items across daily sales within [start, end] */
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
  return {
    revenue: Math.round(revenue * 100) / 100,
    items,
    daysCount,
  };
}

/** Returns last N days series ending at `endDateKey` */
export function buildDailySeries(sales: DailySale[], endDateKey: string, numDays = 14) {
  const byDate = new Map(sales.map((s) => [s.dateKey, s]));
  const result: Array<{ dateKey: string; label: string; revenue: number; items: number }> = [];
  for (let i = numDays - 1; i >= 0; i -= 1) {
    const dk = shiftDateKey(endDateKey, -i);
    const found = byDate.get(dk);
    result.push({
      dateKey: dk,
      label: formatShortDate(dk),
      revenue: found ? found.totalRevenue : 0,
      items: found ? found.totalItems : 0,
    });
  }
  return result;
}

/** Returns last `numWeeks` Monday–Sunday weekly totals ending with the week of `anchorDate` */
export function buildWeeklyTrend(sales: DailySale[], anchorDate: string, numWeeks = 8) {
  const currentWeek = getWeekRange(anchorDate);
  const result: Array<{ label: string; start: string; end: string; revenue: number; items: number }> = [];
  for (let i = numWeeks - 1; i >= 0; i -= 1) {
    const wStart = shiftDateKey(currentWeek.start, -7 * i);
    const wEnd = shiftDateKey(wStart, 6);
    const totals = sumSalesInRange(sales, wStart, wEnd);
    result.push({
      label: formatShortDate(wStart),
      start: wStart,
      end: wEnd,
      revenue: totals.revenue,
      items: totals.items,
    });
  }
  return result;
}

/** Returns last `numMonths` monthly revenue totals ending at year/month of `anchorDate` */
export function buildMonthlyTrend(sales: DailySale[], anchorDate: string, numMonths = 6) {
  const [anchorY, anchorM] = anchorDate.split('-').map(Number);
  const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const result: Array<{ label: string; year: number; month: number; revenue: number; items: number }> = [];
  for (let i = numMonths - 1; i >= 0; i -= 1) {
    const dt = new Date(Date.UTC(anchorY, anchorM - 1 - i, 1));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const range = getMonthRange(y, m);
    const totals = sumSalesInRange(sales, range.start, range.end);
    result.push({
      label: `${SHORT[m - 1]} ${String(y).slice(2)}`,
      year: y,
      month: m,
      revenue: totals.revenue,
      items: totals.items,
    });
  }
  return result;
}
