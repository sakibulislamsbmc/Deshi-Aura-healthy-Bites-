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
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  INITIAL_HEALTHY_BITES_MENU,
  OperationType,
  SCHEMA_BOUNDS,
  VALID_DATE_KEY_REGEX,
  VALID_ID_REGEX,
  type DailySale,
  type Product,
  type ProductInput,
  type SaleEntryDraftRow,
  type SaleLineItem,
  type SaveSaleMode,
} from '@/src/types';
import { auth, db, handleFirestoreError } from './firebase';
import { slugifyProductId } from './dates';

function requireVerifiedUid(): string {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required.');
  }
  return user.uid;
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

/** Checks if the signed-in verified user is authorized as an admin */
export async function checkIsAuthorizedAdmin(uid: string, email: string | null, emailVerified: boolean): Promise<boolean> {
  if (!emailVerified) return false;
  if (email && email.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase()) {
    return true;
  }
  const path = `admins/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Ensures the 6 initial Healthy Bites menu products are seeded ONCE
 * using the persisted sentinel doc `/settings/shop` (`menuSeeded: true`).
 */
export async function ensureInitialMenuSeeded(): Promise<boolean> {
  const uid = requireVerifiedUid();
  const settingsRef = doc(db, 'settings', 'shop');
  try {
    const snap = await getDoc(settingsRef);
    if (snap.exists() && snap.data()?.menuSeeded === true) {
      return false;
    }

    const existingProducts = await getDocs(query(collection(db, 'products'), limit(5)));
    const batch = writeBatch(db);

    if (existingProducts.empty) {
      for (const item of INITIAL_HEALTHY_BITES_MENU) {
        const ref = doc(db, 'products', item.id);
        batch.set(ref, {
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

    batch.set(settingsRef, {
      brandName: 'Deshi Aura – Healthy Bites',
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      menuSeeded: true,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return existingProducts.empty;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/shop');
  }
}

/** Explicit user-triggered menu restore for missing initial items */
export async function seedDefaultMenuItems(): Promise<number> {
  const uid = requireVerifiedUid();
  const existingSnap = await fetchProducts();
  const existingIds = new Set(existingSnap.map((p) => p.id));
  const missing = INITIAL_HEALTHY_BITES_MENU.filter((m) => !existingIds.has(m.id));
  if (missing.length === 0) return 0;

  try {
    const batch = writeBatch(db);
    for (const item of missing) {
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
    batch.set(doc(db, 'settings', 'shop'), {
      brandName: 'Deshi Aura – Healthy Bites',
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      menuSeeded: true,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return missing.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'products');
  }
}

// ---------------------------------------------------------------------------
// Products CRUD
// ---------------------------------------------------------------------------
export async function fetchProducts(): Promise<Product[]> {
  try {
    const q = query(collection(db, 'products'), orderBy('sortOrder', 'asc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Product);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'products');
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
    await batch.commit();
    return {
      ...payload,
      createdAt: null,
      updatedAt: null,
    };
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

  const ref = doc(db, 'products', productId);
  try {
    await updateDoc(ref, {
      name: cleanName,
      nameBn: clampString(input.nameBn || '', SCHEMA_BOUNDS.maxName),
      category: clampString(input.category || 'Other', SCHEMA_BOUNDS.maxCategory),
      price: sanitizeNumber(input.price, 0, SCHEMA_BOUNDS.maxPrice),
      isActive: Boolean(input.isActive),
      sortOrder: sanitizeInt(input.sortOrder, 0, SCHEMA_BOUNDS.maxSortOrder),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function toggleProductActive(productId: string, isActive: boolean): Promise<void> {
  const uid = requireVerifiedUid();
  try {
    await updateDoc(doc(db, 'products', productId), {
      isActive: Boolean(isActive),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function deleteProduct(productId: string): Promise<void> {
  requireVerifiedUid();
  try {
    await deleteDoc(doc(db, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
  }
}

// ---------------------------------------------------------------------------
// Daily Sales CRUD & Queries
// ---------------------------------------------------------------------------
export async function fetchDailySales(maxDocs = 400): Promise<DailySale[]> {
  try {
    const q = query(collection(db, 'dailySales'), orderBy('dateKey', 'desc'), limit(maxDocs));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DailySale);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'dailySales');
  }
}

export async function fetchDailySaleByDate(
  dateKey: string,
): Promise<{ summary: DailySale | null; items: SaleLineItem[] }> {
  if (!VALID_DATE_KEY_REGEX.test(dateKey)) {
    throw new Error('Invalid date format.');
  }
  try {
    const [summarySnap, itemsSnap] = await Promise.all([
      getDoc(doc(db, 'dailySales', dateKey)),
      getDocs(query(collection(db, 'dailySales', dateKey, 'items'), limit(200))),
    ]);
    return {
      summary: summarySnap.exists() ? (summarySnap.data() as DailySale) : null,
      items: itemsSnap.docs.map((d) => d.data() as SaleLineItem),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `dailySales/${dateKey}`);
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
  try {
    const q = query(
      collectionGroup(db, 'items'),
      where('dateKey', '>=', startDateKey),
      where('dateKey', '<=', endDateKey),
      limit(maxDocs),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SaleLineItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'items');
  }
}

export async function fetchAllLineItems(maxDocs = 3000): Promise<SaleLineItem[]> {
  try {
    const q = query(collectionGroup(db, 'items'), limit(maxDocs));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SaleLineItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'items');
  }
}

export async function saveDailySale(params: {
  dateKey: string;
  draftRows: SaleEntryDraftRow[];
  notes: string;
  mode: SaveSaleMode;
  existingSummary: DailySale | null;
  existingItems: SaleLineItem[];
}): Promise<{ summary: DailySale; items: SaleLineItem[] }> {
  const uid = requireVerifiedUid();
  const { dateKey, draftRows, notes, mode, existingSummary, existingItems } = params;

  if (!VALID_DATE_KEY_REGEX.test(dateKey)) {
    throw new Error('Invalid date key. Use YYYY-MM-DD.');
  }

  const existingItemMap = new Map<string, SaleLineItem>();
  for (const item of existingItems) {
    existingItemMap.set(item.productId, item);
  }

  // Build final desired line items map
  const finalItemsMap = new Map<
    string,
    {
      productId: string;
      productName: string;
      productNameBn: string;
      unitPrice: number;
      quantity: number;
      subtotal: number;
    }
  >();

  if (mode === 'add' && existingSummary) {
    // Start with all existing saved items verbatim (preserving historical prices!)
    for (const item of existingItems) {
      finalItemsMap.set(item.productId, {
        productId: item.productId,
        productName: clampString(item.productName, SCHEMA_BOUNDS.maxName),
        productNameBn: clampString(item.productNameBn || '', SCHEMA_BOUNDS.maxName),
        unitPrice: sanitizeNumber(item.unitPrice, 0, SCHEMA_BOUNDS.maxPrice),
        quantity: sanitizeInt(item.quantity, 0, SCHEMA_BOUNDS.maxQty),
        subtotal: 0,
      });
    }
    // Add newly entered batch quantities
    for (const row of draftRows) {
      const addQty = sanitizeInt(row.quantity, 0, SCHEMA_BOUNDS.maxQty);
      if (addQty <= 0) continue;
      const prev = finalItemsMap.get(row.productId);
      const unitPrice = prev
        ? prev.unitPrice
        : sanitizeNumber(row.unitPrice, 0, SCHEMA_BOUNDS.maxPrice);
      const nextQty = sanitizeInt((prev?.quantity || 0) + addQty, 1, SCHEMA_BOUNDS.maxQty);
      finalItemsMap.set(row.productId, {
        productId: row.productId,
        productName: clampString(prev?.productName || row.productName, SCHEMA_BOUNDS.maxName),
        productNameBn: clampString(prev?.productNameBn || row.productNameBn || '', SCHEMA_BOUNDS.maxName),
        unitPrice,
        quantity: nextQty,
        subtotal: Math.round(unitPrice * nextQty * 100) / 100,
      });
    }
  } else {
    // Replace / Update exact day totals
    for (const row of draftRows) {
      const qty = sanitizeInt(row.quantity, 0, SCHEMA_BOUNDS.maxQty);
      if (qty <= 0) continue;
      const unitPrice = sanitizeNumber(row.unitPrice, 0, SCHEMA_BOUNDS.maxPrice);
      finalItemsMap.set(row.productId, {
        productId: row.productId,
        productName: clampString(row.productName, SCHEMA_BOUNDS.maxName),
        productNameBn: clampString(row.productNameBn || '', SCHEMA_BOUNDS.maxName),
        unitPrice,
        quantity: qty,
        subtotal: Math.round(unitPrice * qty * 100) / 100,
      });
    }
  }

  // Ensure every item has an exact subtotal
  const finalItemsList = Array.from(finalItemsMap.values())
    .filter((i) => i.quantity >= 1)
    .map((i) => ({
      ...i,
      subtotal: Math.round(i.unitPrice * i.quantity * 100) / 100,
    }));

  // Compute daily totals
  let totalRevenue = 0;
  let totalItems = 0;
  let bestSellerName = '';
  let bestSellerQty = 0;

  for (const item of finalItemsList) {
    totalRevenue += item.subtotal;
    totalItems += item.quantity;
    if (
      item.quantity > bestSellerQty ||
      (item.quantity === bestSellerQty && item.productName.localeCompare(bestSellerName) < 0)
    ) {
      bestSellerQty = item.quantity;
      bestSellerName = item.productName;
    }
  }
  totalRevenue = Math.round(totalRevenue * 100) / 100;

  const cleanNotes = clampString(notes || '', SCHEMA_BOUNDS.maxNotes);
  const summaryRef = doc(db, 'dailySales', dateKey);
  const nextEntriesCount = Math.min(10000, (existingSummary?.entriesCount || 0) + 1);

  try {
    const batch = writeBatch(db);

    if (existingSummary) {
      batch.update(summaryRef, {
        totalRevenue,
        totalItems,
        productCount: finalItemsList.length,
        bestSellerName: clampString(bestSellerName, SCHEMA_BOUNDS.maxName),
        bestSellerQty,
        notes: cleanNotes,
        entriesCount: nextEntriesCount,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(summaryRef, {
        dateKey,
        totalRevenue,
        totalItems,
        productCount: finalItemsList.length,
        bestSellerName: clampString(bestSellerName, SCHEMA_BOUNDS.maxName),
        bestSellerQty,
        notes: cleanNotes,
        entriesCount: 1,
        createdBy: uid,
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Write active line items
    for (const item of finalItemsList) {
      const itemRef = doc(db, 'dailySales', dateKey, 'items', item.productId);
      if (existingItemMap.has(item.productId)) {
        batch.update(itemRef, {
          productName: item.productName,
          productNameBn: item.productNameBn,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          subtotal: item.subtotal,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(itemRef, {
          dateKey,
          productId: item.productId,
          productName: item.productName,
          productNameBn: item.productNameBn,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          subtotal: item.subtotal,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Remove line items whose quantity was set to 0 in replace mode
    for (const prevItem of existingItems) {
      if (!finalItemsMap.has(prevItem.productId)) {
        batch.delete(doc(db, 'dailySales', dateKey, 'items', prevItem.productId));
      }
    }

    await batch.commit();

    const resultingSummary: DailySale = {
      dateKey,
      totalRevenue,
      totalItems,
      productCount: finalItemsList.length,
      bestSellerName,
      bestSellerQty,
      notes: cleanNotes,
      entriesCount: nextEntriesCount,
      createdBy: existingSummary?.createdBy || uid,
      updatedBy: uid,
      createdAt: existingSummary?.createdAt || null,
      updatedAt: null,
    };

    const resultingItems: SaleLineItem[] = finalItemsList.map((i) => ({
      dateKey,
      productId: i.productId,
      productName: i.productName,
      productNameBn: i.productNameBn,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
      subtotal: i.subtotal,
      updatedBy: uid,
      updatedAt: null,
    }));

    return { summary: resultingSummary, items: resultingItems };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `dailySales/${dateKey}`);
  }
}

export async function deleteDailySale(dateKey: string): Promise<void> {
  requireVerifiedUid();
  if (!VALID_DATE_KEY_REGEX.test(dateKey)) {
    throw new Error('Invalid date key.');
  }
  try {
    const itemsSnap = await getDocs(query(collection(db, 'dailySales', dateKey, 'items'), limit(200)));
    const batch = writeBatch(db);
    for (const d of itemsSnap.docs) {
      batch.delete(d.ref);
    }
    batch.delete(doc(db, 'dailySales', dateKey));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `dailySales/${dateKey}`);
  }
}
