import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  INITIAL_HEALTHY_BITES_MENU,
  INITIAL_PARTNERS_SEED,
  OperationType,
  SCHEMA_BOUNDS,
  VALID_DATE_KEY_REGEX,
  VALID_ID_REGEX,
  type ActivePartnerSession,
  type ApprovalRequest,
  type ApprovalRequestType,
  type AuthorizedEmail,
  type DailySale,
  type DrawingInput,
  type ExpenseInput,
  type ExpenseRecord,
  getOrderItems,
  type PartnerDrawing,
  type PartnerProfile,
  type PartnerRole,
  type PosOrder,
  type PosOrderInput,
  type PosOrderItem,
  type Product,
  type ProductInput,
  type SaleEntryDraftRow,
  type SaleLineItem,
  type SaleShift,
  type SaveSaleMode,
} from '@/src/types';
import { auth, db, handleFirestoreError } from './firebase';
import { slugifyProductId } from './dates';
import { createRandomSaltHex, formatPatternSecret, hashSecretWithSalt } from './crypto';
import {
  getCachedLineItemsInRange,
  loadOfflineSnapshot,
  removeCachedDailySale,
  removeCachedOrder,
  saveOfflineSnapshot,
  upsertCachedDailySale,
  upsertCachedOrder,
  withOfflineGrace,
} from './offlineCache';

function requireVerifiedUid(): string {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required.');
  }
  return user.uid;
}

function getCurrentCloudUid(): string | null {
  return auth.currentUser?.uid || null;
}

export function getDefaultSeedPartners(): PartnerProfile[] {
  return INITIAL_PARTNERS_SEED.map((p) => ({
    ...p,
    patternSalt: '',
    patternHash: '',
    hasPattern: false,
    isActive: true,
    updatedBy: 'seed',
    updatedAt: null,
  }));
}

export function getDefaultSeedProducts(): Product[] {
  return INITIAL_HEALTHY_BITES_MENU.map((item) => ({
    id: item.id,
    name: item.name,
    nameBn: item.nameBn,
    category: item.category,
    price: item.price,
    isActive: true,
    sortOrder: item.sortOrder,
    createdBy: 'seed',
    updatedBy: 'seed',
    createdAt: null,
    updatedAt: null,
  }));
}

function clampString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

function sanitizeNumber(value: number, min: number, max: number): number {
  const safe = Number.isFinite(value) ? value : min;
  return Math.min(max, Math.max(min, Math.round(safe * 100) / 100));
}

function sanitizeInt(value: number, min: number, max: number): number {
  const safe = Number.isFinite(value) ? Math.round(value) : min;
  return Math.min(max, Math.max(min, safe));
}

function makeShortId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`.slice(0, SCHEMA_BOUNDS.maxProductId);
}

export function makeShiftItemDocId(shift: SaleShift, productId: string): string {
  const raw = `${shift}__${productId}`;
  return raw.slice(0, SCHEMA_BOUNDS.maxProductId);
}

/** Checks if the signed-in verified Google account is strictly the Super Admin */
export async function checkIsAuthorizedAdmin(
  _uid: string,
  email: string | null,
  emailVerified: boolean,
): Promise<boolean> {
  if (!emailVerified) return false;
  const lowerEmail = (email || '').trim().toLowerCase();
  return lowerEmail === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase();
}

/**
 * Ensures initial Healthy Bites menu products and the 3 partner profiles
 * are seeded once via persisted sentinel fields in `/settings/shop`.
 * Skips safely when offline so offline startup never stalls.
 */
export async function ensureInitialWorkspaceSeeded(): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  if ((user.email || '').trim().toLowerCase() !== BOOTSTRAPPED_OWNER_EMAIL.toLowerCase()) return;
  const uid = user.uid;
  const settingsRef = doc(db, 'settings', 'shop');

  try {
    const snap = await getDoc(settingsRef);
    const data = snap.exists() ? snap.data() : null;
    const menuDone = data?.menuSeeded === true;
    const partnersDone = data?.partnersSeeded === true;
    const partnerPinsV2Done = data?.partnerDefaultPinsV2 === true;

    if (menuDone && partnersDone && partnerPinsV2Done) return;

    const batch = writeBatch(db);

    if (!menuDone) {
      const existingProducts = await getDocs(query(collection(db, 'products'), limit(5)));
      if (existingProducts.empty) {
        for (const item of INITIAL_HEALTHY_BITES_MENU) {
          batch.set(doc(db, 'products', item.id), {
            id: item.id,
            name: clampString(item.name, SCHEMA_BOUNDS.maxName),
            nameBn: clampString(item.nameBn, SCHEMA_BOUNDS.maxName),
            category: clampString(item.category, SCHEMA_BOUNDS.maxCategory),
            price: sanitizeNumber(item.price, 0, SCHEMA_BOUNDS.maxPrice),
            isActive: true,
            sortOrder: item.sortOrder,
            createdBy: uid,
            updatedBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    if (!partnersDone || !partnerPinsV2Done) {
      for (const p of INITIAL_PARTNERS_SEED) {
        const pRef = doc(db, 'partners', p.partnerId);
        const existingP = await getDoc(pRef);
        if (!existingP.exists()) {
          batch.set(pRef, {
            partnerId: p.partnerId,
            displayName: p.displayName,
            role: p.role,
            titleBn: p.titleBn,
            pinSalt: p.pinSalt,
            pinHash: p.pinHash,
            patternSalt: '',
            patternHash: '',
            hasPattern: false,
            isActive: true,
            sortOrder: p.sortOrder,
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          });
        } else if (!partnerPinsV2Done && p.role === 'partner') {
          // One-time migration applying precomputed salted PBKDF2 hashes (zero plaintext)
          batch.update(pRef, {
            pinSalt: p.pinSalt,
            pinHash: p.pinHash,
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    batch.set(settingsRef, {
      brandName: 'Deshi Aura – Healthy Bites',
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      menuSeeded: true,
      partnersSeeded: true,
      partnerDefaultPinsV2: true,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    handleFirestoreError(error, OperationType.WRITE, 'settings/shop');
  }
}

export async function seedDefaultMenuItems(): Promise<number> {
  const uid = requireVerifiedUid();
  const existingSnap = await fetchProducts();
  const existingIds = new Set(existingSnap.map((p) => p.id));
  const missing = INITIAL_HEALTHY_BITES_MENU.filter((m) => !existingIds.has(m.id));
  if (missing.length === 0) return 0;

  try {
    const batch = writeBatch(db);
    const addedProducts: Product[] = [];
    for (const item of missing) {
      const payload = {
        id: item.id,
        name: clampString(item.name, SCHEMA_BOUNDS.maxName),
        nameBn: clampString(item.nameBn, SCHEMA_BOUNDS.maxName),
        category: clampString(item.category, SCHEMA_BOUNDS.maxCategory),
        price: sanitizeNumber(item.price, 0, SCHEMA_BOUNDS.maxPrice),
        isActive: true,
        sortOrder: item.sortOrder,
        createdBy: uid,
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'products', item.id), payload);
      addedProducts.push({ ...payload, createdAt: null, updatedAt: null });
    }
    await withOfflineGrace(batch.commit());
    saveOfflineSnapshot({
      products: [...existingSnap, ...addedProducts].sort((a, b) => a.sortOrder - b.sortOrder),
    });
    return missing.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'products');
  }
}

// ---------------------------------------------------------------------------
// Partners & Access Security
// ---------------------------------------------------------------------------
export async function fetchPartners(): Promise<PartnerProfile[]> {
  if (!getCurrentCloudUid()) {
    const cached = loadOfflineSnapshot().partners;
    return cached.length > 0 ? cached : getDefaultSeedPartners();
  }
  try {
    const q = query(collection(db, 'partners'), orderBy('sortOrder', 'asc'), limit(20));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => d.data() as PartnerProfile);
    if (list.length > 0) {
      saveOfflineSnapshot({ partners: list });
      return list;
    }
    const cached = loadOfflineSnapshot().partners;
    return cached.length > 0 ? cached : getDefaultSeedPartners();
  } catch {
    const cached = loadOfflineSnapshot().partners;
    return cached.length > 0 ? cached : getDefaultSeedPartners();
  }
}

export async function updatePartnerPin(partnerId: string, newPin: string): Promise<void> {
  const uid = requireVerifiedUid();
  const trimmed = newPin.trim();
  if (trimmed.length < 4 || trimmed.length > 32) {
    throw new Error('Password/PIN must be between 4 and 32 characters.');
  }
  const pinSalt = createRandomSaltHex(16);
  const pinHash = await hashSecretWithSalt(trimmed, pinSalt);
  try {
    await withOfflineGrace(
      updateDoc(doc(db, 'partners', partnerId), {
        pinSalt,
        pinHash,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      }),
    );
    const cached = loadOfflineSnapshot().partners.map((p) =>
      p.partnerId === partnerId ? { ...p, pinSalt, pinHash, updatedBy: uid } : p,
    );
    if (cached.length > 0) saveOfflineSnapshot({ partners: cached });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `partners/${partnerId}`);
  }
}

export async function updatePartnerPattern(partnerId: string, nodes: number[]): Promise<void> {
  const uid = requireVerifiedUid();
  if (nodes.length < 4) {
    throw new Error('Pattern must connect at least 4 dots.');
  }
  const patternSalt = createRandomSaltHex(16);
  const patternHash = await hashSecretWithSalt(formatPatternSecret(nodes), patternSalt);
  try {
    await withOfflineGrace(
      updateDoc(doc(db, 'partners', partnerId), {
        patternSalt,
        patternHash,
        hasPattern: true,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      }),
    );
    const cached = loadOfflineSnapshot().partners.map((p) =>
      p.partnerId === partnerId
        ? { ...p, patternSalt, patternHash, hasPattern: true, updatedBy: uid }
        : p,
    );
    if (cached.length > 0) saveOfflineSnapshot({ partners: cached });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `partners/${partnerId}`);
  }
}

export async function clearPartnerPattern(partnerId: string): Promise<void> {
  const uid = requireVerifiedUid();
  try {
    await withOfflineGrace(
      updateDoc(doc(db, 'partners', partnerId), {
        patternSalt: '',
        patternHash: '',
        hasPattern: false,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      }),
    );
    const cached = loadOfflineSnapshot().partners.map((p) =>
      p.partnerId === partnerId
        ? { ...p, patternSalt: '', patternHash: '', hasPattern: false, updatedBy: uid }
        : p,
    );
    if (cached.length > 0) saveOfflineSnapshot({ partners: cached });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `partners/${partnerId}`);
  }
}

export async function fetchAuthorizedEmails(): Promise<AuthorizedEmail[]> {
  try {
    const q = query(collection(db, 'authorizedEmails'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AuthorizedEmail);
  } catch (error) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return [];
    handleFirestoreError(error, OperationType.LIST, 'authorizedEmails');
  }
}

export async function addAuthorizedEmail(
  rawEmail: string,
  partnerName: string,
  role: PartnerRole = 'partner',
): Promise<void> {
  const uid = requireVerifiedUid();
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Please enter a valid Gmail / email address.');
  }
  try {
    await withOfflineGrace(
      setDoc(doc(db, 'authorizedEmails', email), {
        email,
        partnerName: clampString(partnerName || email, SCHEMA_BOUNDS.maxName),
        role,
        addedBy: uid,
        createdAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `authorizedEmails/${email}`);
  }
}

export async function deleteAuthorizedEmail(email: string): Promise<void> {
  requireVerifiedUid();
  const lower = email.trim().toLowerCase();
  try {
    await withOfflineGrace(deleteDoc(doc(db, 'authorizedEmails', lower)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `authorizedEmails/${lower}`);
  }
}

// ---------------------------------------------------------------------------
// Products CRUD
// ---------------------------------------------------------------------------
export async function fetchProducts(): Promise<Product[]> {
  if (!getCurrentCloudUid()) {
    const cached = loadOfflineSnapshot().products;
    return cached.length > 0 ? cached : getDefaultSeedProducts();
  }
  try {
    const q = query(collection(db, 'products'), orderBy('sortOrder', 'asc'), limit(200));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => d.data() as Product);
    if (list.length > 0) {
      saveOfflineSnapshot({ products: list });
      return list;
    }
    const cached = loadOfflineSnapshot().products;
    return cached.length > 0 ? cached : getDefaultSeedProducts();
  } catch {
    const cached = loadOfflineSnapshot().products;
    return cached.length > 0 ? cached : getDefaultSeedProducts();
  }
}

export async function createProduct(input: ProductInput): Promise<Product> {
  const uid = requireVerifiedUid();
  const id = slugifyProductId(input.name);
  if (!VALID_ID_REGEX.test(id) || id.length > SCHEMA_BOUNDS.maxProductId) {
    throw new Error('Generated product ID is invalid.');
  }
  const cleanName = clampString(input.name, SCHEMA_BOUNDS.maxName);
  if (!cleanName) throw new Error('Product name is required.');

  const payload = {
    id,
    name: cleanName,
    nameBn: clampString(input.nameBn || '', SCHEMA_BOUNDS.maxName),
    category: clampString(input.category || 'Other', SCHEMA_BOUNDS.maxCategory),
    price: sanitizeNumber(input.price, 0, SCHEMA_BOUNDS.maxPrice),
    isActive: Boolean(input.isActive),
    sortOrder: sanitizeInt(input.sortOrder, 0, SCHEMA_BOUNDS.maxSortOrder),
    createdBy: uid,
    updatedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'products', id), payload);
    await withOfflineGrace(batch.commit());
    const created: Product = { ...payload, createdAt: null, updatedAt: null };
    const cached = loadOfflineSnapshot().products.filter((p) => p.id !== id);
    saveOfflineSnapshot({ products: [...cached, created].sort((a, b) => a.sortOrder - b.sortOrder) });
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `products/${id}`);
  }
}

export async function updateProduct(productId: string, input: ProductInput): Promise<void> {
  const uid = requireVerifiedUid();
  if (!VALID_ID_REGEX.test(productId) || productId.length > SCHEMA_BOUNDS.maxProductId) {
    throw new Error('Invalid product ID.');
  }
  const cleanName = clampString(input.name, SCHEMA_BOUNDS.maxName);
  if (!cleanName) throw new Error('Product name is required.');

  try {
    const patch = {
      name: cleanName,
      nameBn: clampString(input.nameBn || '', SCHEMA_BOUNDS.maxName),
      category: clampString(input.category || 'Other', SCHEMA_BOUNDS.maxCategory),
      price: sanitizeNumber(input.price, 0, SCHEMA_BOUNDS.maxPrice),
      isActive: Boolean(input.isActive),
      sortOrder: sanitizeInt(input.sortOrder, 0, SCHEMA_BOUNDS.maxSortOrder),
      updatedBy: uid,
    };
    await withOfflineGrace(
      updateDoc(doc(db, 'products', productId), {
        ...patch,
        updatedAt: serverTimestamp(),
      }),
    );
    const cached = loadOfflineSnapshot().products.map((p) =>
      p.id === productId ? { ...p, ...patch } : p,
    );
    saveOfflineSnapshot({ products: cached.sort((a, b) => a.sortOrder - b.sortOrder) });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function toggleProductActive(productId: string, isActive: boolean): Promise<void> {
  const uid = requireVerifiedUid();
  try {
    await withOfflineGrace(
      updateDoc(doc(db, 'products', productId), {
        isActive: Boolean(isActive),
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      }),
    );
    const cached = loadOfflineSnapshot().products.map((p) =>
      p.id === productId ? { ...p, isActive: Boolean(isActive), updatedBy: uid } : p,
    );
    saveOfflineSnapshot({ products: cached });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function deleteProduct(productId: string): Promise<void> {
  requireVerifiedUid();
  try {
    await withOfflineGrace(deleteDoc(doc(db, 'products', productId)));
    const cached = loadOfflineSnapshot().products.filter((p) => p.id !== productId);
    saveOfflineSnapshot({ products: cached });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
  }
}

// ---------------------------------------------------------------------------
// Daily Sales CRUD & Shift-Aware Queries
// ---------------------------------------------------------------------------
export async function fetchDailySales(maxDocs = 400): Promise<DailySale[]> {
  if (!getCurrentCloudUid()) return loadOfflineSnapshot().sales;
  try {
    const q = query(collection(db, 'dailySales'), orderBy('dateKey', 'desc'), limit(maxDocs));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => d.data() as DailySale);
    if (list.length > 0) {
      saveOfflineSnapshot({ sales: list });
      return list;
    }
    return loadOfflineSnapshot().sales;
  } catch {
    return loadOfflineSnapshot().sales;
  }
}

export async function fetchDailySaleByDate(
  dateKey: string,
): Promise<{ summary: DailySale | null; items: SaleLineItem[] }> {
  if (!VALID_DATE_KEY_REGEX.test(dateKey)) {
    throw new Error('Invalid date format.');
  }
  if (!getCurrentCloudUid()) {
    const snap = loadOfflineSnapshot();
    return {
      summary: snap.sales.find((s) => s.dateKey === dateKey) || null,
      items: snap.lineItemsByDate[dateKey] || [],
    };
  }
  try {
    const [summarySnap, itemsSnap] = await Promise.all([
      getDoc(doc(db, 'dailySales', dateKey)),
      getDocs(query(collection(db, 'dailySales', dateKey, 'items'), limit(400))),
    ]);
    const summary = summarySnap.exists() ? (summarySnap.data() as DailySale) : null;
    const items = itemsSnap.docs.map((d) => d.data() as SaleLineItem);
    if (summary || items.length > 0) {
      saveOfflineSnapshot({
        lineItemsByDate: { [dateKey]: items },
      });
      return { summary, items };
    }
    const snap = loadOfflineSnapshot();
    return {
      summary: snap.sales.find((s) => s.dateKey === dateKey) || null,
      items: snap.lineItemsByDate[dateKey] || [],
    };
  } catch {
    const snap = loadOfflineSnapshot();
    return {
      summary: snap.sales.find((s) => s.dateKey === dateKey) || null,
      items: snap.lineItemsByDate[dateKey] || [],
    };
  }
}

export async function fetchLineItemsInRange(
  startDateKey: string,
  endDateKey: string,
  maxDocs = 2000,
): Promise<SaleLineItem[]> {
  if (!VALID_DATE_KEY_REGEX.test(startDateKey) || !VALID_DATE_KEY_REGEX.test(endDateKey)) {
    throw new Error('Invalid date range.');
  }
  if (!getCurrentCloudUid()) return getCachedLineItemsInRange(startDateKey, endDateKey);
  try {
    const q = query(
      collectionGroup(db, 'items'),
      where('dateKey', '>=', startDateKey),
      where('dateKey', '<=', endDateKey),
      limit(maxDocs),
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as SaleLineItem);
    if (items.length > 0) {
      const byDate: Record<string, SaleLineItem[]> = {};
      for (const item of items) {
        if (!byDate[item.dateKey]) byDate[item.dateKey] = [];
        byDate[item.dateKey].push(item);
      }
      saveOfflineSnapshot({ lineItemsByDate: byDate });
      return items;
    }
    return getCachedLineItemsInRange(startDateKey, endDateKey);
  } catch {
    return getCachedLineItemsInRange(startDateKey, endDateKey);
  }
}

export async function fetchAllLineItems(maxDocs = 3000): Promise<SaleLineItem[]> {
  if (!getCurrentCloudUid()) return getCachedLineItemsInRange('0000-01-01', '9999-12-31');
  try {
    const q = query(collectionGroup(db, 'items'), limit(maxDocs));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as SaleLineItem);
    if (items.length > 0) {
      const byDate: Record<string, SaleLineItem[]> = {};
      for (const item of items) {
        if (!byDate[item.dateKey]) byDate[item.dateKey] = [];
        byDate[item.dateKey].push(item);
      }
      saveOfflineSnapshot({ lineItemsByDate: byDate });
      return items;
    }
    return getCachedLineItemsInRange('0000-01-01', '9999-12-31');
  } catch {
    return getCachedLineItemsInRange('0000-01-01', '9999-12-31');
  }
}

/**
 * Shift-aware daily sale save: updates ONLY the active shift (`morning` or `afternoon`)
 * while preserving the other shift's saved items and recomputing End-of-Day totals.
 * Legacy items without a `shift` field are treated as `morning` so no history is lost.
 */
export async function saveDailySale(params: {
  dateKey: string;
  shift: SaleShift;
  draftRows: SaleEntryDraftRow[];
  notes: string;
  mode: SaveSaleMode;
  existingSummary: DailySale | null;
  existingItems: SaleLineItem[];
  activePartner?: ActivePartnerSession | null;
}): Promise<{ summary: DailySale; items: SaleLineItem[]; syncedNow: boolean }> {
  const cloudUid = getCurrentCloudUid();
  const uid = cloudUid || `local-${params.activePartner?.partnerId || 'partner'}`;
  const {
    dateKey,
    shift,
    draftRows,
    notes,
    mode,
    existingSummary,
    existingItems,
    activePartner,
  } = params;

  if (!VALID_DATE_KEY_REGEX.test(dateKey)) {
    throw new Error('Invalid date key. Use YYYY-MM-DD.');
  }

  // Separate existing items into this shift vs the other shift
  const currentShiftExisting = existingItems.filter((item) => (item.shift || 'morning') === shift);
  const otherShiftExisting = existingItems.filter((item) => (item.shift || 'morning') !== shift);

  // Build updated items for the active shift
  const shiftMap = new Map<
    string,
    {
      productId: string;
      productName: string;
      productNameBn: string;
      shift: SaleShift;
      unitPrice: number;
      quantity: number;
      subtotal: number;
    }
  >();

  if (mode === 'add' && currentShiftExisting.length > 0) {
    for (const item of currentShiftExisting) {
      shiftMap.set(item.productId, {
        productId: item.productId,
        productName: clampString(item.productName, SCHEMA_BOUNDS.maxName),
        productNameBn: clampString(item.productNameBn || '', SCHEMA_BOUNDS.maxName),
        shift,
        unitPrice: sanitizeNumber(item.unitPrice, 0, SCHEMA_BOUNDS.maxPrice),
        quantity: sanitizeInt(item.quantity, 0, SCHEMA_BOUNDS.maxQty),
        subtotal: 0,
      });
    }
    for (const row of draftRows) {
      const addQty = sanitizeInt(row.quantity, 0, SCHEMA_BOUNDS.maxQty);
      if (addQty <= 0) continue;
      const prev = shiftMap.get(row.productId);
      const unitPrice = prev ? prev.unitPrice : sanitizeNumber(row.unitPrice, 0, SCHEMA_BOUNDS.maxPrice);
      const nextQty = sanitizeInt((prev?.quantity || 0) + addQty, 1, SCHEMA_BOUNDS.maxQty);
      shiftMap.set(row.productId, {
        productId: row.productId,
        productName: clampString(prev?.productName || row.productName, SCHEMA_BOUNDS.maxName),
        productNameBn: clampString(prev?.productNameBn || row.productNameBn || '', SCHEMA_BOUNDS.maxName),
        shift,
        unitPrice,
        quantity: nextQty,
        subtotal: Math.round(unitPrice * nextQty * 100) / 100,
      });
    }
  } else {
    for (const row of draftRows) {
      const qty = sanitizeInt(row.quantity, 0, SCHEMA_BOUNDS.maxQty);
      if (qty <= 0) continue;
      const unitPrice = sanitizeNumber(row.unitPrice, 0, SCHEMA_BOUNDS.maxPrice);
      shiftMap.set(row.productId, {
        productId: row.productId,
        productName: clampString(row.productName, SCHEMA_BOUNDS.maxName),
        productNameBn: clampString(row.productNameBn || '', SCHEMA_BOUNDS.maxName),
        shift,
        unitPrice,
        quantity: qty,
        subtotal: Math.round(unitPrice * qty * 100) / 100,
      });
    }
  }

  const activeShiftItems = Array.from(shiftMap.values())
    .filter((i) => i.quantity >= 1)
    .map((i) => ({ ...i, subtotal: Math.round(i.unitPrice * i.quantity * 100) / 100 }));

  const combinedAllItems: SaleLineItem[] = [
    ...otherShiftExisting.map((item) => ({
      ...item,
      shift: (item.shift || 'morning') as SaleShift,
      subtotal: Math.round(item.unitPrice * item.quantity * 100) / 100,
    })),
    ...activeShiftItems.map((i) => ({
      dateKey,
      productId: i.productId,
      productName: i.productName,
      productNameBn: i.productNameBn,
      shift: i.shift,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
      subtotal: i.subtotal,
      updatedBy: uid,
      updatedAt: null,
    })),
  ];

  // Recompute morning, afternoon, and combined end-of-day totals
  let morningRevenue = 0;
  let morningItems = 0;
  let afternoonRevenue = 0;
  let afternoonItems = 0;
  const qtyByProduct = new Map<string, { name: string; qty: number }>();

  for (const item of combinedAllItems) {
    if ((item.shift || 'morning') === 'morning') {
      morningRevenue += item.subtotal;
      morningItems += item.quantity;
    } else {
      afternoonRevenue += item.subtotal;
      afternoonItems += item.quantity;
    }
    const prev = qtyByProduct.get(item.productId) || { name: item.productName, qty: 0 };
    prev.qty += item.quantity;
    qtyByProduct.set(item.productId, prev);
  }

  morningRevenue = Math.round(morningRevenue * 100) / 100;
  afternoonRevenue = Math.round(afternoonRevenue * 100) / 100;
  const totalRevenue = Math.round((morningRevenue + afternoonRevenue) * 100) / 100;
  const totalItems = morningItems + afternoonItems;

  let bestSellerName = '';
  let bestSellerQty = 0;
  for (const entry of qtyByProduct.values()) {
    if (
      entry.qty > bestSellerQty ||
      (entry.qty === bestSellerQty && entry.name.localeCompare(bestSellerName) < 0)
    ) {
      bestSellerQty = entry.qty;
      bestSellerName = entry.name;
    }
  }

  const cleanNotes = clampString(notes || '', SCHEMA_BOUNDS.maxNotes);
  const summaryRef = doc(db, 'dailySales', dateKey);
  const nextEntriesCount = Math.min(10000, (existingSummary?.entriesCount || 0) + 1);
  const updatedByPartnerId = activePartner?.partnerId || '';
  const updatedByName = activePartner?.displayName || '';

  const resultingSummary: DailySale = {
    dateKey,
    totalRevenue,
    totalItems,
    productCount: qtyByProduct.size,
    morningRevenue,
    morningItems,
    afternoonRevenue,
    afternoonItems,
    bestSellerName,
    bestSellerQty,
    notes: cleanNotes,
    entriesCount: nextEntriesCount,
    updatedByPartnerId,
    updatedByName,
    createdBy: existingSummary?.createdBy || uid,
    updatedBy: uid,
    createdAt: existingSummary?.createdAt || null,
    updatedAt: null,
  };

  if (!cloudUid) {
    upsertCachedDailySale(resultingSummary, combinedAllItems);
    return { summary: resultingSummary, items: combinedAllItems, syncedNow: false };
  }

  try {
    const batch = writeBatch(db);

    if (existingSummary) {
      batch.update(summaryRef, {
        totalRevenue,
        totalItems,
        productCount: qtyByProduct.size,
        morningRevenue,
        morningItems,
        afternoonRevenue,
        afternoonItems,
        bestSellerName: clampString(bestSellerName, SCHEMA_BOUNDS.maxName),
        bestSellerQty,
        notes: cleanNotes,
        entriesCount: nextEntriesCount,
        updatedByPartnerId,
        updatedByName,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(summaryRef, {
        dateKey,
        totalRevenue,
        totalItems,
        productCount: qtyByProduct.size,
        morningRevenue,
        morningItems,
        afternoonRevenue,
        afternoonItems,
        bestSellerName: clampString(bestSellerName, SCHEMA_BOUNDS.maxName),
        bestSellerQty,
        notes: cleanNotes,
        entriesCount: 1,
        updatedByPartnerId,
        updatedByName,
        createdBy: uid,
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Write shift-keyed docs for active shift items
    for (const item of activeShiftItems) {
      const docId = makeShiftItemDocId(shift, item.productId);
      const itemRef = doc(db, 'dailySales', dateKey, 'items', docId);
      batch.set(itemRef, {
        dateKey,
        productId: item.productId,
        productName: item.productName,
        productNameBn: item.productNameBn,
        shift,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        subtotal: item.subtotal,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    }

    // Clean up removed items from this shift + legacy unshifted doc IDs replaced by morning__ doc
    for (const prevItem of currentShiftExisting) {
      const legacyId = prevItem.productId;
      const shiftId = makeShiftItemDocId(shift, prevItem.productId);
      if (!prevItem.shift && shift === 'morning') {
        batch.delete(doc(db, 'dailySales', dateKey, 'items', legacyId));
      } else if (!shiftMap.has(prevItem.productId)) {
        batch.delete(doc(db, 'dailySales', dateKey, 'items', shiftId));
      }
    }

    const { syncedNow } = await withOfflineGrace(batch.commit());
    upsertCachedDailySale(resultingSummary, combinedAllItems);
    return { summary: resultingSummary, items: combinedAllItems, syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `dailySales/${dateKey}`);
  }
}

export async function deleteDailySale(dateKey: string): Promise<void> {
  if (!VALID_DATE_KEY_REGEX.test(dateKey)) {
    throw new Error('Invalid date key.');
  }
  if (!getCurrentCloudUid()) {
    removeCachedDailySale(dateKey);
    return;
  }
  try {
    let docsToDelete: Array<{ ref: ReturnType<typeof doc> }> = [];
    try {
      const itemsSnap = await getDocs(query(collection(db, 'dailySales', dateKey, 'items'), limit(400)));
      docsToDelete = itemsSnap.docs;
    } catch {
      // Offline fallback: delete cached shift IDs + summary
    }
    const batch = writeBatch(db);
    for (const d of docsToDelete) {
      batch.delete(d.ref);
    }
    batch.delete(doc(db, 'dailySales', dateKey));
    await withOfflineGrace(batch.commit());
    removeCachedDailySale(dateKey);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `dailySales/${dateKey}`);
  }
}

// ---------------------------------------------------------------------------
// Daily Business Expenses CRUD (with Shift)
// ---------------------------------------------------------------------------
export async function fetchExpenses(maxDocs = 1000): Promise<ExpenseRecord[]> {
  if (!getCurrentCloudUid()) return loadOfflineSnapshot().expenses;
  try {
    const q = query(collection(db, 'expenses'), orderBy('dateKey', 'desc'), limit(maxDocs));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => d.data() as ExpenseRecord);
    if (list.length > 0) {
      saveOfflineSnapshot({ expenses: list });
      return list;
    }
    return loadOfflineSnapshot().expenses;
  } catch {
    return loadOfflineSnapshot().expenses;
  }
}

export async function createExpense(
  input: ExpenseInput,
  activePartner: ActivePartnerSession,
): Promise<{ record: ExpenseRecord; syncedNow: boolean }> {
  const cloudUid = getCurrentCloudUid();
  const uid = cloudUid || `local-${activePartner.partnerId}`;
  if (!VALID_DATE_KEY_REGEX.test(input.dateKey)) {
    throw new Error('Invalid date format.');
  }
  const cleanTitle = clampString(input.title, SCHEMA_BOUNDS.maxTitle);
  if (!cleanTitle) throw new Error('Expense description is required.');
  const amount = sanitizeNumber(input.amount, 0.01, SCHEMA_BOUNDS.maxAmount);
  const id = makeShortId('exp');

  const payload = {
    id,
    dateKey: input.dateKey,
    shift: input.shift || 'morning',
    category: input.category,
    title: cleanTitle,
    vendor: clampString(input.vendor || '', SCHEMA_BOUNDS.maxName),
    amount,
    notes: clampString(input.notes || '', SCHEMA_BOUNDS.maxNotes),
    partnerId: activePartner.partnerId,
    partnerName: clampString(activePartner.displayName, SCHEMA_BOUNDS.maxName),
    createdBy: uid,
    updatedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const record: ExpenseRecord = { ...payload, createdAt: null, updatedAt: null };
  const saveLocal = () => {
    const cached = [record, ...loadOfflineSnapshot().expenses.filter((e) => e.id !== id)].sort(
      (a, b) => b.dateKey.localeCompare(a.dateKey),
    );
    saveOfflineSnapshot({ expenses: cached });
  };

  if (!cloudUid) {
    saveLocal();
    return { record, syncedNow: false };
  }

  try {
    const { syncedNow } = await withOfflineGrace(setDoc(doc(db, 'expenses', id), payload));
    saveLocal();
    return { record, syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `expenses/${id}`);
  }
}

export async function updateExpense(
  expenseId: string,
  input: ExpenseInput,
  activePartner: ActivePartnerSession,
): Promise<{ syncedNow: boolean }> {
  const cloudUid = getCurrentCloudUid();
  const uid = cloudUid || `local-${activePartner.partnerId}`;
  if (!VALID_DATE_KEY_REGEX.test(input.dateKey)) {
    throw new Error('Invalid date format.');
  }
  const cleanTitle = clampString(input.title, SCHEMA_BOUNDS.maxTitle);
  if (!cleanTitle) throw new Error('Expense description is required.');

  const patch = {
    dateKey: input.dateKey,
    shift: input.shift || 'morning',
    category: input.category,
    title: cleanTitle,
    vendor: clampString(input.vendor || '', SCHEMA_BOUNDS.maxName),
    amount: sanitizeNumber(input.amount, 0.01, SCHEMA_BOUNDS.maxAmount),
    notes: clampString(input.notes || '', SCHEMA_BOUNDS.maxNotes),
    partnerId: activePartner.partnerId,
    partnerName: clampString(activePartner.displayName, SCHEMA_BOUNDS.maxName),
    updatedBy: uid,
  };

  const saveLocal = () => {
    const cached = loadOfflineSnapshot()
      .expenses.map((e) => (e.id === expenseId ? { ...e, ...patch } : e))
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    saveOfflineSnapshot({ expenses: cached });
  };

  if (!cloudUid) {
    saveLocal();
    return { syncedNow: false };
  }

  try {
    const { syncedNow } = await withOfflineGrace(
      updateDoc(doc(db, 'expenses', expenseId), {
        ...patch,
        updatedAt: serverTimestamp(),
      }),
    );
    saveLocal();
    return { syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `expenses/${expenseId}`);
  }
}

export async function deleteExpense(expenseId: string): Promise<void> {
  const removeLocal = () => {
    saveOfflineSnapshot({
      expenses: loadOfflineSnapshot().expenses.filter((e) => e.id !== expenseId),
    });
  };
  if (!getCurrentCloudUid()) {
    removeLocal();
    return;
  }
  try {
    await withOfflineGrace(deleteDoc(doc(db, 'expenses', expenseId)));
    removeLocal();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `expenses/${expenseId}`);
  }
}

// ---------------------------------------------------------------------------
// Partner Personal Drawings CRUD
// ---------------------------------------------------------------------------
export async function fetchDrawings(maxDocs = 500): Promise<PartnerDrawing[]> {
  if (!getCurrentCloudUid()) return loadOfflineSnapshot().drawings;
  try {
    const q = query(collection(db, 'drawings'), orderBy('dateKey', 'desc'), limit(maxDocs));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => d.data() as PartnerDrawing);
    if (list.length > 0) {
      saveOfflineSnapshot({ drawings: list });
      return list;
    }
    return loadOfflineSnapshot().drawings;
  } catch {
    return loadOfflineSnapshot().drawings;
  }
}

export async function createDrawing(
  input: DrawingInput,
  activePartner: ActivePartnerSession,
): Promise<{ record: PartnerDrawing; syncedNow: boolean }> {
  const cloudUid = getCurrentCloudUid();
  const uid = cloudUid || `local-${activePartner.partnerId}`;
  if (!VALID_DATE_KEY_REGEX.test(input.dateKey)) {
    throw new Error('Invalid date format.');
  }
  const amount = sanitizeNumber(input.amount, 0.01, SCHEMA_BOUNDS.maxAmount);
  const id = makeShortId('drw');

  const payload = {
    id,
    dateKey: input.dateKey,
    partnerId: clampString(input.partnerId, SCHEMA_BOUNDS.maxProductId),
    partnerName: clampString(input.partnerName, SCHEMA_BOUNDS.maxName),
    amount,
    reason: clampString(input.reason || '', SCHEMA_BOUNDS.maxReason),
    recordedByPartnerId: activePartner.partnerId,
    recordedByName: clampString(activePartner.displayName, SCHEMA_BOUNDS.maxName),
    createdBy: uid,
    updatedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const record: PartnerDrawing = { ...payload, createdAt: null, updatedAt: null };
  const saveLocal = () => {
    const cached = [record, ...loadOfflineSnapshot().drawings.filter((d) => d.id !== id)].sort(
      (a, b) => b.dateKey.localeCompare(a.dateKey),
    );
    saveOfflineSnapshot({ drawings: cached });
  };

  if (!cloudUid) {
    saveLocal();
    return { record, syncedNow: false };
  }

  try {
    const { syncedNow } = await withOfflineGrace(setDoc(doc(db, 'drawings', id), payload));
    saveLocal();
    return { record, syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `drawings/${id}`);
  }
}

export async function deleteDrawing(drawingId: string): Promise<void> {
  const removeLocal = () => {
    saveOfflineSnapshot({
      drawings: loadOfflineSnapshot().drawings.filter((d) => d.id !== drawingId),
    });
  };
  if (!getCurrentCloudUid()) {
    removeLocal();
    return;
  }
  try {
    await withOfflineGrace(deleteDoc(doc(db, 'drawings', drawingId)));
    removeLocal();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `drawings/${drawingId}`);
  }
}

// ---------------------------------------------------------------------------
// Individual POS Orders CRUD (auto-synced with dailySales & shift items)
// ---------------------------------------------------------------------------
function computeSummaryMetrics(items: SaleLineItem[]) {
  let morningRevenue = 0;
  let morningItems = 0;
  let afternoonRevenue = 0;
  let afternoonItems = 0;
  const qtyByProduct = new Map<string, { name: string; qty: number }>();

  for (const item of items) {
    if ((item.shift || 'morning') === 'morning') {
      morningRevenue += item.subtotal;
      morningItems += item.quantity;
    } else {
      afternoonRevenue += item.subtotal;
      afternoonItems += item.quantity;
    }
    const prev = qtyByProduct.get(item.productId) || { name: item.productName, qty: 0 };
    prev.qty += item.quantity;
    qtyByProduct.set(item.productId, prev);
  }

  morningRevenue = Math.round(morningRevenue * 100) / 100;
  afternoonRevenue = Math.round(afternoonRevenue * 100) / 100;
  const totalRevenue = Math.round((morningRevenue + afternoonRevenue) * 100) / 100;
  const totalItems = morningItems + afternoonItems;

  let bestSellerName = '';
  let bestSellerQty = 0;
  for (const entry of qtyByProduct.values()) {
    if (
      entry.qty > bestSellerQty ||
      (entry.qty === bestSellerQty && entry.name.localeCompare(bestSellerName) < 0)
    ) {
      bestSellerQty = entry.qty;
      bestSellerName = entry.name;
    }
  }

  return {
    morningRevenue,
    morningItems,
    afternoonRevenue,
    afternoonItems,
    totalRevenue,
    totalItems,
    productCount: qtyByProduct.size,
    bestSellerName,
    bestSellerQty,
  };
}

function generateOrderNumber(dateKey: string, existingOrdersForDate: PosOrder[]): string {
  const parts = dateKey.split('-');
  const day = parts[2] || '00';
  const month = parts[1] || '00';
  const prefix = `${day}${month}-`;
  let maxSeq = 0;
  for (const ord of existingOrdersForDate) {
    if (ord.orderNumber?.startsWith(prefix)) {
      const seqStr = ord.orderNumber.slice(prefix.length);
      const num = parseInt(seqStr, 10);
      if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
    }
  }
  const nextSeq = Math.max(maxSeq + 1, existingOrdersForDate.length + 1);
  return `${prefix}${String(nextSeq).padStart(3, '0')}`;
}

export async function fetchOrders(maxDocs = 1000): Promise<PosOrder[]> {
  if (!getCurrentCloudUid()) return loadOfflineSnapshot().orders;
  try {
    const q = query(collection(db, 'orders'), orderBy('createdAtMs', 'desc'), limit(maxDocs));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => d.data() as PosOrder);
    if (list.length > 0) {
      saveOfflineSnapshot({ orders: list });
      return list;
    }
    return loadOfflineSnapshot().orders;
  } catch {
    return loadOfflineSnapshot().orders;
  }
}

export async function createPosOrder(params: {
  input: PosOrderInput;
  activePartner: ActivePartnerSession;
  existingSummary: DailySale | null;
  existingItems: SaleLineItem[];
  existingOrdersForDate: PosOrder[];
}): Promise<{
  order: PosOrder;
  summary: DailySale;
  items: SaleLineItem[];
  syncedNow: boolean;
}> {
  const cloudUid = getCurrentCloudUid();
  const uid = cloudUid || `local-${params.activePartner.partnerId}`;
  const { input, activePartner, existingSummary, existingItems, existingOrdersForDate } = params;

  if (!VALID_DATE_KEY_REGEX.test(input.dateKey)) {
    throw new Error('Invalid date format.');
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('Please add at least one product to this order.');
  }

  // Merge duplicate productIds inside the same order cleanly
  const mergedOrderItemsMap = new Map<string, PosOrderItem>();
  for (const rawItem of input.items) {
    if (!VALID_ID_REGEX.test(rawItem.productId) || rawItem.productId.length > SCHEMA_BOUNDS.maxProductId) {
      throw new Error('Invalid product in order.');
    }
    const unitPrice = sanitizeNumber(rawItem.unitPrice, 0, SCHEMA_BOUNDS.maxPrice);
    const quantity = sanitizeInt(rawItem.quantity, 1, SCHEMA_BOUNDS.maxQty);
    const lineSubtotal = Math.round(unitPrice * quantity * 100) / 100;
    const prev = mergedOrderItemsMap.get(rawItem.productId);
    if (prev) {
      const nextQty = sanitizeInt(prev.quantity + quantity, 1, SCHEMA_BOUNDS.maxQty);
      const nextSubtotal = Math.round((prev.subtotal + lineSubtotal) * 100) / 100;
      const effPrice = Math.round((nextSubtotal / nextQty) * 100) / 100;
      mergedOrderItemsMap.set(rawItem.productId, {
        ...prev,
        unitPrice: effPrice,
        quantity: nextQty,
        subtotal: Math.round(effPrice * nextQty * 100) / 100,
      });
    } else {
      mergedOrderItemsMap.set(rawItem.productId, {
        productId: rawItem.productId,
        productName: clampString(rawItem.productName, SCHEMA_BOUNDS.maxName),
        productNameBn: clampString(rawItem.productNameBn || '', SCHEMA_BOUNDS.maxName),
        unitPrice,
        quantity,
        subtotal: lineSubtotal,
      });
    }
  }

  const normalizedItems = Array.from(mergedOrderItemsMap.values());
  const firstItem = normalizedItems[0];
  const totalQty = normalizedItems.reduce((sum, item) => sum + item.quantity, 0);
  const grandTotal = Math.round(normalizedItems.reduce((sum, item) => sum + item.subtotal, 0) * 100) / 100;

  const orderId = makeShortId('ord');
  const orderNumber = generateOrderNumber(input.dateKey, existingOrdersForDate);
  const createdAtMs = Date.now();
  const shift: SaleShift = input.shift === 'afternoon' ? 'afternoon' : 'morning';

  const orderPayload = {
    id: orderId,
    orderNumber,
    dateKey: input.dateKey,
    shift,
    // Keep primary product fields populated for backward compatibility
    productId: firstItem.productId,
    productName: firstItem.productName,
    productNameBn: firstItem.productNameBn,
    unitPrice: firstItem.unitPrice,
    quantity: firstItem.quantity,
    totalQty,
    items: normalizedItems,
    subtotal: grandTotal,
    channel: input.channel === 'online' ? ('online' as const) : ('offline' as const),
    paymentMethod: input.paymentMethod,
    customerName: clampString(input.customerName || '', SCHEMA_BOUNDS.maxName),
    customerDetails: clampString(input.customerDetails || '', 240),
    notes: clampString(input.notes || '', 300),
    partnerId: activePartner.partnerId,
    partnerName: clampString(activePartner.displayName, SCHEMA_BOUNDS.maxName),
    createdAtMs,
    createdBy: uid,
    updatedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  // Merge every item in the customer order into dailySales shift line items
  const nextItems: SaleLineItem[] = [...existingItems];
  const touchedDocs: Array<{ item: SaleLineItem; legacyDocToDelete?: string }> = [];

  for (const ordItem of normalizedItems) {
    const matchIdx = nextItems.findIndex(
      (item) => (item.shift || 'morning') === shift && item.productId === ordItem.productId,
    );
    if (matchIdx >= 0) {
      const prev = nextItems[matchIdx];
      const mergedQty = sanitizeInt(prev.quantity + ordItem.quantity, 1, SCHEMA_BOUNDS.maxQty);
      const mergedSubtotal = Math.round((prev.subtotal + ordItem.subtotal) * 100) / 100;
      const effectiveUnitPrice = Math.round((mergedSubtotal / mergedQty) * 100) / 100;
      const updatedItemDoc: SaleLineItem = {
        dateKey: input.dateKey,
        productId: ordItem.productId,
        productName: clampString(prev.productName || ordItem.productName, SCHEMA_BOUNDS.maxName),
        productNameBn: clampString(prev.productNameBn || ordItem.productNameBn || '', SCHEMA_BOUNDS.maxName),
        shift,
        unitPrice: effectiveUnitPrice,
        quantity: mergedQty,
        subtotal: Math.round(effectiveUnitPrice * mergedQty * 100) / 100,
        updatedBy: uid,
        updatedAt: null,
      };
      const legacyToDelete = !prev.shift && shift === 'morning' ? ordItem.productId : undefined;
      nextItems[matchIdx] = updatedItemDoc;
      touchedDocs.push({ item: updatedItemDoc, legacyDocToDelete: legacyToDelete });
    } else {
      const createdItemDoc: SaleLineItem = {
        dateKey: input.dateKey,
        productId: ordItem.productId,
        productName: ordItem.productName,
        productNameBn: ordItem.productNameBn,
        shift,
        unitPrice: ordItem.unitPrice,
        quantity: ordItem.quantity,
        subtotal: ordItem.subtotal,
        updatedBy: uid,
        updatedAt: null,
      };
      nextItems.push(createdItemDoc);
      touchedDocs.push({ item: createdItemDoc });
    }
  }

  const metrics = computeSummaryMetrics(nextItems);
  const nextEntriesCount = Math.min(10000, (existingSummary?.entriesCount || 0) + 1);
  const cleanNotes = clampString(existingSummary?.notes || '', SCHEMA_BOUNDS.maxNotes);
  const summaryRef = doc(db, 'dailySales', input.dateKey);

  const order: PosOrder = { ...orderPayload, createdAt: null, updatedAt: null };
  const summary: DailySale = {
    dateKey: input.dateKey,
    totalRevenue: metrics.totalRevenue,
    totalItems: metrics.totalItems,
    productCount: metrics.productCount,
    morningRevenue: metrics.morningRevenue,
    morningItems: metrics.morningItems,
    afternoonRevenue: metrics.afternoonRevenue,
    afternoonItems: metrics.afternoonItems,
    bestSellerName: metrics.bestSellerName,
    bestSellerQty: metrics.bestSellerQty,
    notes: cleanNotes,
    entriesCount: nextEntriesCount,
    updatedByPartnerId: activePartner.partnerId,
    updatedByName: activePartner.displayName,
    createdBy: existingSummary?.createdBy || uid,
    updatedBy: uid,
    createdAt: existingSummary?.createdAt || null,
    updatedAt: null,
  };

  if (!cloudUid) {
    upsertCachedOrder(order);
    upsertCachedDailySale(summary, nextItems);
    return { order, summary, items: nextItems, syncedNow: false };
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'orders', orderId), orderPayload);

    if (existingSummary) {
      batch.update(summaryRef, {
        totalRevenue: metrics.totalRevenue,
        totalItems: metrics.totalItems,
        productCount: metrics.productCount,
        morningRevenue: metrics.morningRevenue,
        morningItems: metrics.morningItems,
        afternoonRevenue: metrics.afternoonRevenue,
        afternoonItems: metrics.afternoonItems,
        bestSellerName: clampString(metrics.bestSellerName, SCHEMA_BOUNDS.maxName),
        bestSellerQty: metrics.bestSellerQty,
        notes: cleanNotes,
        entriesCount: nextEntriesCount,
        updatedByPartnerId: activePartner.partnerId,
        updatedByName: clampString(activePartner.displayName, SCHEMA_BOUNDS.maxName),
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(summaryRef, {
        dateKey: input.dateKey,
        totalRevenue: metrics.totalRevenue,
        totalItems: metrics.totalItems,
        productCount: metrics.productCount,
        morningRevenue: metrics.morningRevenue,
        morningItems: metrics.morningItems,
        afternoonRevenue: metrics.afternoonRevenue,
        afternoonItems: metrics.afternoonItems,
        bestSellerName: clampString(metrics.bestSellerName, SCHEMA_BOUNDS.maxName),
        bestSellerQty: metrics.bestSellerQty,
        notes: cleanNotes,
        entriesCount: 1,
        updatedByPartnerId: activePartner.partnerId,
        updatedByName: clampString(activePartner.displayName, SCHEMA_BOUNDS.maxName),
        createdBy: uid,
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const touched of touchedDocs) {
      const itemDocId = makeShiftItemDocId(shift, touched.item.productId);
      const itemRef = doc(db, 'dailySales', input.dateKey, 'items', itemDocId);
      batch.set(itemRef, {
        dateKey: touched.item.dateKey,
        productId: touched.item.productId,
        productName: touched.item.productName,
        productNameBn: touched.item.productNameBn || '',
        shift,
        unitPrice: touched.item.unitPrice,
        quantity: touched.item.quantity,
        subtotal: touched.item.subtotal,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
      if (touched.legacyDocToDelete) {
        batch.delete(doc(db, 'dailySales', input.dateKey, 'items', touched.legacyDocToDelete));
      }
    }

    const { syncedNow } = await withOfflineGrace(batch.commit());
    upsertCachedOrder(order);
    upsertCachedDailySale(summary, nextItems);

    return { order, summary, items: nextItems, syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orders/${orderId}`);
  }
}

export async function deletePosOrder(params: {
  order: PosOrder;
  existingSummary: DailySale | null;
  existingItems: SaleLineItem[];
}): Promise<{
  summary: DailySale | null;
  items: SaleLineItem[];
  syncedNow: boolean;
}> {
  const cloudUid = getCurrentCloudUid();
  const uid = cloudUid || 'local-partner';
  const { order, existingSummary, existingItems } = params;
  const shift: SaleShift = order.shift === 'afternoon' ? 'afternoon' : 'morning';
  const orderItems = getOrderItems(order);

  const nextItems: SaleLineItem[] = [...existingItems];
  const ops: Array<{
    productId: string;
    action: 'delete' | 'update';
    doc?: SaleLineItem;
    legacyDocToDelete?: string;
  }> = [];

  for (const ordItem of orderItems) {
    const matchIdx = nextItems.findIndex(
      (item) => (item.shift || 'morning') === shift && item.productId === ordItem.productId,
    );
    if (matchIdx < 0) continue;
    const prev = nextItems[matchIdx];
    const legacyToDelete = !prev.shift && shift === 'morning' ? ordItem.productId : undefined;
    const nextQty = prev.quantity - ordItem.quantity;
    if (nextQty <= 0) {
      nextItems.splice(matchIdx, 1);
      ops.push({ productId: ordItem.productId, action: 'delete', legacyDocToDelete: legacyToDelete });
    } else {
      const nextSubtotal = Math.max(0, Math.round((prev.subtotal - ordItem.subtotal) * 100) / 100);
      const effectivePrice = Math.round((nextSubtotal / nextQty) * 100) / 100;
      const updatedItemDoc: SaleLineItem = {
        ...prev,
        shift,
        unitPrice: effectivePrice,
        quantity: nextQty,
        subtotal: Math.round(effectivePrice * nextQty * 100) / 100,
        updatedBy: uid,
        updatedAt: null,
      };
      nextItems[matchIdx] = updatedItemDoc;
      ops.push({ productId: ordItem.productId, action: 'update', doc: updatedItemDoc, legacyDocToDelete: legacyToDelete });
    }
  }

  if (!cloudUid) {
    let nextSummary: DailySale | null = null;
    if (existingSummary) {
      if (nextItems.length === 0) {
        nextSummary = null;
      } else {
        const metrics = computeSummaryMetrics(nextItems);
        const nextEntriesCount = Math.min(10000, Math.max(1, existingSummary.entriesCount));
        nextSummary = {
          ...existingSummary,
          ...metrics,
          entriesCount: nextEntriesCount,
          updatedBy: uid,
        };
      }
    }
    removeCachedOrder(order.id);
    if (nextSummary) {
      upsertCachedDailySale(nextSummary, nextItems);
    } else if (existingSummary) {
      removeCachedDailySale(order.dateKey);
    }
    return { summary: nextSummary, items: nextItems, syncedNow: false };
  }

  const summaryRef = doc(db, 'dailySales', order.dateKey);

  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'orders', order.id));

    let nextSummary: DailySale | null = null;

    if (existingSummary) {
      for (const op of ops) {
        const itemDocId = makeShiftItemDocId(shift, op.productId);
        const itemRef = doc(db, 'dailySales', order.dateKey, 'items', itemDocId);
        if (op.action === 'delete') {
          batch.delete(itemRef);
        } else if (op.doc) {
          batch.set(itemRef, {
            dateKey: op.doc.dateKey,
            productId: op.doc.productId,
            productName: op.doc.productName,
            productNameBn: op.doc.productNameBn || '',
            shift,
            unitPrice: op.doc.unitPrice,
            quantity: op.doc.quantity,
            subtotal: op.doc.subtotal,
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          });
        }
        if (op.legacyDocToDelete) {
          batch.delete(doc(db, 'dailySales', order.dateKey, 'items', op.legacyDocToDelete));
        }
      }

      if (nextItems.length === 0) {
        batch.delete(summaryRef);
        nextSummary = null;
      } else {
        const metrics = computeSummaryMetrics(nextItems);
        const nextEntriesCount = Math.min(10000, Math.max(1, existingSummary.entriesCount));
        batch.update(summaryRef, {
          totalRevenue: metrics.totalRevenue,
          totalItems: metrics.totalItems,
          productCount: metrics.productCount,
          morningRevenue: metrics.morningRevenue,
          morningItems: metrics.morningItems,
          afternoonRevenue: metrics.afternoonRevenue,
          afternoonItems: metrics.afternoonItems,
          bestSellerName: clampString(metrics.bestSellerName, SCHEMA_BOUNDS.maxName),
          bestSellerQty: metrics.bestSellerQty,
          notes: clampString(existingSummary.notes || '', SCHEMA_BOUNDS.maxNotes),
          entriesCount: nextEntriesCount,
          updatedByPartnerId: existingSummary.updatedByPartnerId || '',
          updatedByName: existingSummary.updatedByName || '',
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
        nextSummary = {
          ...existingSummary,
          ...metrics,
          entriesCount: nextEntriesCount,
          updatedBy: uid,
        };
      }
    }

    const { syncedNow } = await withOfflineGrace(batch.commit());
    removeCachedOrder(order.id);
    if (nextSummary) {
      upsertCachedDailySale(nextSummary, nextItems);
    } else if (existingSummary) {
      removeCachedDailySale(order.dateKey);
    }
    return { summary: nextSummary, items: nextItems, syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `orders/${order.id}`);
  }
}

// ---------------------------------------------------------------------------
// Super Admin Approval Requests Queue (/securityRequests/{requestId})
// ---------------------------------------------------------------------------
export async function fetchApprovalRequests(maxDocs = 200): Promise<ApprovalRequest[]> {
  if (!getCurrentCloudUid()) return loadOfflineSnapshot().approvalRequests;
  try {
    const q = query(
      collection(db, 'securityRequests'),
      orderBy('createdAtMs', 'desc'),
      limit(maxDocs),
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => d.data() as ApprovalRequest);
    saveOfflineSnapshot({ approvalRequests: list });
    return list;
  } catch {
    return loadOfflineSnapshot().approvalRequests;
  }
}

export async function createApprovalRequest(params: {
  type: ApprovalRequestType;
  targetPartnerId: string;
  targetPartnerName: string;
  targetProductId?: string;
  requestedBy: ActivePartnerSession;
  summaryEn: string;
  summaryBn: string;
  newPinPlain?: string;
  newPatternNodes?: number[];
  payload?: Record<string, unknown>;
}): Promise<{ request: ApprovalRequest; syncedNow: boolean }> {
  const cloudUid = getCurrentCloudUid();
  const uid = cloudUid || `local-${params.requestedBy.partnerId}`;
  const id = makeShortId('req');
  const createdAtMs = Date.now();

  // Hash credentials immediately client-side — never store plaintext in requests
  let newPinSalt = '';
  let newPinHash = '';
  if (params.type === 'pin_change') {
    const trimmed = (params.newPinPlain || '').trim();
    if (trimmed.length < 4 || trimmed.length > 32) {
      throw new Error('Password/PIN must be between 4 and 32 characters.');
    }
    newPinSalt = createRandomSaltHex(16);
    newPinHash = await hashSecretWithSalt(trimmed, newPinSalt);
  }

  let newPatternSalt = '';
  let newPatternHash = '';
  if (params.type === 'pattern_set') {
    const nodes = params.newPatternNodes || [];
    if (nodes.length < 4) {
      throw new Error('Pattern must connect at least 4 dots.');
    }
    newPatternSalt = createRandomSaltHex(16);
    newPatternHash = await hashSecretWithSalt(formatPatternSecret(nodes), newPatternSalt);
  }

  const payloadJson = params.payload ? JSON.stringify(params.payload).slice(0, 1500) : '';

  const payload = {
    id,
    type: params.type,
    targetPartnerId: clampString(params.targetPartnerId || '', SCHEMA_BOUNDS.maxProductId),
    targetPartnerName: clampString(params.targetPartnerName || '', SCHEMA_BOUNDS.maxName),
    targetProductId: clampString(params.targetProductId || '', SCHEMA_BOUNDS.maxProductId),
    requestedByPartnerId: clampString(params.requestedBy.partnerId, SCHEMA_BOUNDS.maxProductId),
    requestedByName: clampString(params.requestedBy.displayName, SCHEMA_BOUNDS.maxName),
    summaryEn: clampString(params.summaryEn, 200),
    summaryBn: clampString(params.summaryBn, 240),
    newPinSalt,
    newPinHash,
    newPatternSalt,
    newPatternHash,
    payloadJson,
    status: 'pending' as const,
    decisionNote: '',
    decidedByName: '',
    createdAtMs,
    decidedAtMs: 0,
    createdBy: uid,
    updatedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const request: ApprovalRequest = { ...payload, createdAt: null, updatedAt: null };
  const saveLocal = () => {
    const cached = [request, ...loadOfflineSnapshot().approvalRequests.filter((r) => r.id !== id)].sort(
      (a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0),
    );
    saveOfflineSnapshot({ approvalRequests: cached });
  };

  if (!cloudUid) {
    saveLocal();
    return { request, syncedNow: false };
  }

  try {
    const { syncedNow } = await withOfflineGrace(setDoc(doc(db, 'securityRequests', id), payload));
    saveLocal();
    return { request, syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `securityRequests/${id}`);
  }
}

export async function approveSecurityRequest(
  req: ApprovalRequest,
  superAdmin: ActivePartnerSession,
  decisionNote = '',
): Promise<{ syncedNow: boolean }> {
  const uid = requireVerifiedUid();
  if (req.status !== 'pending') {
    throw new Error('This request has already been processed.');
  }

  const batch = writeBatch(db);
  const reqRef = doc(db, 'securityRequests', req.id);
  const decidedAtMs = Date.now();
  const cleanNote = clampString(decisionNote, 240);

  let updatedCachedPartners: PartnerProfile[] | null = null;
  let updatedCachedProducts: Product[] | null = null;

  if (req.type === 'pin_change') {
    if (!req.targetPartnerId || !req.newPinSalt || !req.newPinHash) {
      throw new Error('Invalid PIN change payload.');
    }
    batch.update(doc(db, 'partners', req.targetPartnerId), {
      pinSalt: req.newPinSalt,
      pinHash: req.newPinHash,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
    updatedCachedPartners = loadOfflineSnapshot().partners.map((p) =>
      p.partnerId === req.targetPartnerId
        ? { ...p, pinSalt: req.newPinSalt!, pinHash: req.newPinHash!, updatedBy: uid }
        : p,
    );
  } else if (req.type === 'pattern_set') {
    if (!req.targetPartnerId || !req.newPatternSalt || !req.newPatternHash) {
      throw new Error('Invalid pattern payload.');
    }
    batch.update(doc(db, 'partners', req.targetPartnerId), {
      patternSalt: req.newPatternSalt,
      patternHash: req.newPatternHash,
      hasPattern: true,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
    updatedCachedPartners = loadOfflineSnapshot().partners.map((p) =>
      p.partnerId === req.targetPartnerId
        ? {
            ...p,
            patternSalt: req.newPatternSalt!,
            patternHash: req.newPatternHash!,
            hasPattern: true,
            updatedBy: uid,
          }
        : p,
    );
  } else if (req.type === 'pattern_clear') {
    if (!req.targetPartnerId) {
      throw new Error('Invalid target partner.');
    }
    batch.update(doc(db, 'partners', req.targetPartnerId), {
      patternSalt: '',
      patternHash: '',
      hasPattern: false,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
    updatedCachedPartners = loadOfflineSnapshot().partners.map((p) =>
      p.partnerId === req.targetPartnerId
        ? { ...p, patternSalt: '', patternHash: '', hasPattern: false, updatedBy: uid }
        : p,
    );
  } else if (req.type === 'product_create') {
    const parsed = JSON.parse(req.payloadJson || '{}') as ProductInput;
    const id = slugifyProductId(parsed.name || '');
    if (!VALID_ID_REGEX.test(id) || id.length > SCHEMA_BOUNDS.maxProductId) {
      throw new Error('Invalid product name in request.');
    }
    const productPayload = {
      id,
      name: clampString(parsed.name || '', SCHEMA_BOUNDS.maxName),
      nameBn: clampString(parsed.nameBn || '', SCHEMA_BOUNDS.maxName),
      category: clampString(parsed.category || 'Other', SCHEMA_BOUNDS.maxCategory),
      price: sanitizeNumber(Number(parsed.price) || 0, 0, SCHEMA_BOUNDS.maxPrice),
      isActive: Boolean(parsed.isActive),
      sortOrder: sanitizeInt(Number(parsed.sortOrder) || 10, 0, SCHEMA_BOUNDS.maxSortOrder),
      createdBy: uid,
      updatedBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.set(doc(db, 'products', id), productPayload);
    const created: Product = { ...productPayload, createdAt: null, updatedAt: null };
    updatedCachedProducts = [
      ...loadOfflineSnapshot().products.filter((p) => p.id !== id),
      created,
    ].sort((a, b) => a.sortOrder - b.sortOrder);
  } else if (req.type === 'product_update') {
    if (!req.targetProductId) throw new Error('Missing product ID.');
    const parsed = JSON.parse(req.payloadJson || '{}') as ProductInput;
    const patch = {
      name: clampString(parsed.name || '', SCHEMA_BOUNDS.maxName),
      nameBn: clampString(parsed.nameBn || '', SCHEMA_BOUNDS.maxName),
      category: clampString(parsed.category || 'Other', SCHEMA_BOUNDS.maxCategory),
      price: sanitizeNumber(Number(parsed.price) || 0, 0, SCHEMA_BOUNDS.maxPrice),
      isActive: Boolean(parsed.isActive),
      sortOrder: sanitizeInt(Number(parsed.sortOrder) || 10, 0, SCHEMA_BOUNDS.maxSortOrder),
      updatedBy: uid,
    };
    batch.update(doc(db, 'products', req.targetProductId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
    updatedCachedProducts = loadOfflineSnapshot()
      .products.map((p) => (p.id === req.targetProductId ? { ...p, ...patch } : p))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  } else if (req.type === 'product_toggle') {
    if (!req.targetProductId) throw new Error('Missing product ID.');
    const parsed = JSON.parse(req.payloadJson || '{}') as { isActive?: boolean };
    const nextActive = Boolean(parsed.isActive);
    batch.update(doc(db, 'products', req.targetProductId), {
      isActive: nextActive,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
    updatedCachedProducts = loadOfflineSnapshot().products.map((p) =>
      p.id === req.targetProductId ? { ...p, isActive: nextActive, updatedBy: uid } : p,
    );
  } else if (req.type === 'product_delete') {
    if (!req.targetProductId) throw new Error('Missing product ID.');
    batch.delete(doc(db, 'products', req.targetProductId));
    updatedCachedProducts = loadOfflineSnapshot().products.filter(
      (p) => p.id !== req.targetProductId,
    );
  }

  batch.update(reqRef, {
    status: 'approved',
    decisionNote: cleanNote,
    decidedByName: clampString(superAdmin.displayName, SCHEMA_BOUNDS.maxName),
    decidedAtMs,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  });

  try {
    const { syncedNow } = await withOfflineGrace(batch.commit());
    const cachedRequests = loadOfflineSnapshot().approvalRequests.map((item) =>
      item.id === req.id
        ? {
            ...item,
            status: 'approved' as const,
            decisionNote: cleanNote,
            decidedByName: superAdmin.displayName,
            decidedAtMs,
            updatedBy: uid,
          }
        : item,
    );
    saveOfflineSnapshot({
      approvalRequests: cachedRequests,
      ...(updatedCachedPartners ? { partners: updatedCachedPartners } : {}),
      ...(updatedCachedProducts ? { products: updatedCachedProducts } : {}),
    });
    return { syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `securityRequests/${req.id}`);
  }
}

export async function rejectSecurityRequest(
  req: ApprovalRequest,
  superAdmin: ActivePartnerSession,
  decisionNote = '',
): Promise<{ syncedNow: boolean }> {
  const uid = requireVerifiedUid();
  if (req.status !== 'pending') {
    throw new Error('This request has already been processed.');
  }
  const decidedAtMs = Date.now();
  const cleanNote = clampString(decisionNote, 240);
  try {
    const { syncedNow } = await withOfflineGrace(
      updateDoc(doc(db, 'securityRequests', req.id), {
        status: 'rejected',
        decisionNote: cleanNote,
        decidedByName: clampString(superAdmin.displayName, SCHEMA_BOUNDS.maxName),
        decidedAtMs,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      }),
    );
    const cachedRequests = loadOfflineSnapshot().approvalRequests.map((item) =>
      item.id === req.id
        ? {
            ...item,
            status: 'rejected' as const,
            decisionNote: cleanNote,
            decidedByName: superAdmin.displayName,
            decidedAtMs,
            updatedBy: uid,
          }
        : item,
    );
    saveOfflineSnapshot({ approvalRequests: cachedRequests });
    return { syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `securityRequests/${req.id}`);
  }
}
