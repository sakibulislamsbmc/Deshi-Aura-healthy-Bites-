import type {
  ApprovalRequest,
  DailySale,
  ExpenseRecord,
  PartnerDrawing,
  PartnerProfile,
  PosOrder,
  Product,
  SaleLineItem,
} from '@/src/types';

const SNAPSHOT_KEY = 'deshi_aura_offline_snapshot_v1';
const PENDING_KEY = 'deshi_aura_pending_sync_count_v1';
const AUTH_HINT_KEY = 'deshi_aura_offline_auth_hint_v1';

export interface OfflineSnapshot {
  partners: PartnerProfile[];
  products: Product[];
  sales: DailySale[];
  orders: PosOrder[];
  expenses: ExpenseRecord[];
  drawings: PartnerDrawing[];
  approvalRequests: ApprovalRequest[];
  lineItemsByDate: Record<string, SaleLineItem[]>;
  updatedAt: number;
}

const EMPTY_SNAPSHOT: OfflineSnapshot = {
  partners: [],
  products: [],
  sales: [],
  orders: [],
  expenses: [],
  drawings: [],
  approvalRequests: [],
  lineItemsByDate: {},
  updatedAt: 0,
};

export function loadOfflineSnapshot(): OfflineSnapshot {
  try {
    const raw = window.localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return { ...EMPTY_SNAPSHOT, lineItemsByDate: {} };
    const parsed = JSON.parse(raw) as Partial<OfflineSnapshot>;
    return {
      partners: Array.isArray(parsed.partners) ? parsed.partners : [],
      products: Array.isArray(parsed.products) ? parsed.products : [],
      sales: Array.isArray(parsed.sales) ? parsed.sales : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      drawings: Array.isArray(parsed.drawings) ? parsed.drawings : [],
      approvalRequests: Array.isArray(parsed.approvalRequests) ? parsed.approvalRequests : [],
      lineItemsByDate:
        parsed.lineItemsByDate && typeof parsed.lineItemsByDate === 'object'
          ? parsed.lineItemsByDate
          : {},
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return { ...EMPTY_SNAPSHOT, lineItemsByDate: {} };
  }
}

export function saveOfflineSnapshot(patch: Partial<OfflineSnapshot>): void {
  try {
    const current = loadOfflineSnapshot();
    const next: OfflineSnapshot = {
      ...current,
      ...patch,
      lineItemsByDate: patch.lineItemsByDate
        ? { ...current.lineItemsByDate, ...patch.lineItemsByDate }
        : current.lineItemsByDate,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function upsertCachedDailySale(summary: DailySale, items: SaleLineItem[]): void {
  const current = loadOfflineSnapshot();
  const nextSales = [...current.sales.filter((s) => s.dateKey !== summary.dateKey), summary].sort(
    (a, b) => b.dateKey.localeCompare(a.dateKey),
  );
  saveOfflineSnapshot({
    sales: nextSales,
    lineItemsByDate: { [summary.dateKey]: items },
  });
}

export function removeCachedDailySale(dateKey: string): void {
  const current = loadOfflineSnapshot();
  const nextMap = { ...current.lineItemsByDate };
  delete nextMap[dateKey];
  try {
    const next: OfflineSnapshot = {
      ...current,
      sales: current.sales.filter((s) => s.dateKey !== dateKey),
      lineItemsByDate: nextMap,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
}

export function upsertCachedOrder(order: PosOrder): void {
  const current = loadOfflineSnapshot();
  const nextOrders = [order, ...current.orders.filter((o) => o.id !== order.id)].sort(
    (a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0),
  );
  saveOfflineSnapshot({ orders: nextOrders });
}

export function removeCachedOrder(orderId: string): void {
  const current = loadOfflineSnapshot();
  saveOfflineSnapshot({
    orders: current.orders.filter((o) => o.id !== orderId),
  });
}

export function getCachedLineItemsInRange(start: string, end: string): SaleLineItem[] {
  const snap = loadOfflineSnapshot();
  const out: SaleLineItem[] = [];
  for (const [dk, list] of Object.entries(snap.lineItemsByDate)) {
    if (dk >= start && dk <= end && Array.isArray(list)) {
      out.push(...list);
    }
  }
  return out;
}

export function getPendingSyncCount(): number {
  try {
    const val = Number(window.localStorage.getItem(PENDING_KEY) || '0');
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
  } catch {
    return 0;
  }
}

export function incrementPendingSyncCount(): void {
  try {
    const next = getPendingSyncCount() + 1;
    window.localStorage.setItem(PENDING_KEY, String(next));
    window.dispatchEvent(new CustomEvent('deshi-aura-sync-change', { detail: next }));
  } catch {
    // Ignore
  }
}

export function clearPendingSyncCount(): void {
  try {
    window.localStorage.setItem(PENDING_KEY, '0');
    window.dispatchEvent(new CustomEvent('deshi-aura-sync-change', { detail: 0 }));
  } catch {
    // Ignore
  }
}

/** Non-sensitive hint so an already-connected device can open cleanly offline before Auth finishes */
export function setOfflineAuthHint(email: string | null): void {
  try {
    if (email) {
      window.localStorage.setItem(AUTH_HINT_KEY, JSON.stringify({ email, authorized: true }));
    } else {
      window.localStorage.removeItem(AUTH_HINT_KEY);
    }
  } catch {
    // Ignore
  }
}

export function getOfflineAuthHint(): { email: string; authorized: boolean } | null {
  try {
    const raw = window.localStorage.getItem(AUTH_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { email?: string; authorized?: boolean };
    if (parsed?.email && parsed?.authorized === true) {
      return { email: parsed.email, authorized: true };
    }
    return null;
  } catch {
    return null;
  }
}

function dispatchWriteError(err: unknown): void {
  try {
    window.dispatchEvent(new CustomEvent('deshi-aura-write-error', { detail: err }));
  } catch {
    // Ignore
  }
}

/**
 * When offline, Firestore write promises stay pending until network ack even though
 * IndexedDB writes succeed immediately (only when already authenticated). Race against
 * a short grace timer so the UI stays responsive, while still surfacing any real write
 * rejection (such as permission-denied) via event or thrown error.
 */
export async function withOfflineGrace<T>(
  promise: Promise<T>,
  graceMs = 350,
): Promise<{ syncedNow: boolean }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    incrementPendingSyncCount();
    promise.catch((err) => {
      console.error('Queued offline write failed on sync:', err);
      dispatchWriteError(err);
    });
    await new Promise((resolve) => window.setTimeout(resolve, graceMs));
    return { syncedNow: false };
  }

  // Also protect against flaky slow mobile connections that drop mid-write
  let settled = false;
  const raceResult = await Promise.race([
    promise.then(() => {
      settled = true;
      return 'synced' as const;
    }),
    new Promise<'timeout'>((resolve) => {
      window.setTimeout(() => resolve('timeout'), 4500);
    }),
  ]);

  if (raceResult === 'timeout' && !settled) {
    incrementPendingSyncCount();
    promise
      .then(() => {
        // Synced shortly after timeout
      })
      .catch((err) => {
        console.error('Deferred write rejected by central database:', err);
        dispatchWriteError(err);
      });
    return { syncedNow: false };
  }

  return { syncedNow: true };
}
