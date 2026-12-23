import type { Language } from '@/src/types';

export const APP_TIMEZONE = 'Asia/Dhaka';

const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTHS_SHORT_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const MONTHS_BN = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
];

/** Returns YYYY-MM-DD for current local moment in Asia/Dhaka */
export function getDhakaToday(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

/** Shifts a YYYY-MM-DD date key by `days` calendar days deterministically */
export function shiftDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** Returns DD/MM/YYYY format */
export function formatDateDisplay(dateKey: string): string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey || '—';
  const [y, m, d] = dateKey.split('-');
  return `${d}/${m}/${y}`;
}

/** Returns short day label like "23 Dec" */
export function formatShortDate(dateKey: string): string {
  const [, m, d] = dateKey.split('-').map(Number);
  return `${d} ${MONTHS_SHORT_EN[(m - 1) % 12]}`;
}

/** Returns weekday label like "Mon" */
export function getWeekdayShort(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getUTCDay()];
}

/** Returns Monday–Sunday date range containing `dateKey` */
export function getWeekRange(dateKey: string): { start: string; end: string; days: string[] } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = dt.getUTCDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const start = shiftDateKey(dateKey, diffToMonday);
  const days: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    days.push(shiftDateKey(start, i));
  }
  return { start, end: days[6], days };
}

/** Returns first and last YYYY-MM-DD of given year & 1-indexed month */
export function getMonthRange(year: number, month: number): { start: string; end: string; days: string[] } {
  const mm = String(month).padStart(2, '0');
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days: string[] = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    days.push(`${year}-${mm}-${String(d).padStart(2, '0')}`);
  }
  return { start: days[0], end: days[days.length - 1], days };
}

export function getMonthLabel(year: number, month: number, lang: Language = 'en'): string {
  const name = lang === 'bn' ? MONTHS_BN[(month - 1) % 12] : MONTHS_EN[(month - 1) % 12];
  return `${name} ${year}`;
}

export function getMonthName(month: number, lang: Language = 'en'): string {
  return lang === 'bn' ? MONTHS_BN[(month - 1) % 12] : MONTHS_EN[(month - 1) % 12];
}

export function getDhakaNowFormatted(): string {
  const now = new Date();
  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(now);
  const timePart = new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(now);
  return `${datePart} ${timePart}`;
}

/** Formats BDT currency cleanly using Bengali Taka symbol ৳ */
export function formatBDT(amount: number, showDecimals = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = safe.toLocaleString('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `৳${formatted}`;
}

/** Formats BDT plain numeric text for PDFs (since Helvetica lacks ৳ glyph) */
export function formatBDTAscii(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = safe.toLocaleString('en-IN', {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `BDT ${formatted}`;
}

export function formatCount(val: number): string {
  return (Number.isFinite(val) ? val : 0).toLocaleString('en-IN');
}

export function slugifyProductId(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  const suffix = Math.random().toString(36).slice(2, 6);
  return base ? `${base}-${suffix}` : `item-${Date.now().toString(36)}`;
}

export function enumerateDateKeys(start: string, end: string): string[] {
  const result: string[] = [];
  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard < 400) {
    result.push(cursor);
    cursor = shiftDateKey(cursor, 1);
    guard += 1;
  }
  return result;
}
