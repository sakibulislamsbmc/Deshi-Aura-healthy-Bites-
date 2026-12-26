import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  INITIAL_HEALTHY_BITES_MENU,
  INITIAL_PARTNERS_SEED,
  OperationType,
  SCHEMA_BOUNDS,
  VALID_DATE_KEY_REGEX,
  VALID_ID_REGEX,
  getEntryCreatorRole,
  getOrderItems,
  type ActivePartnerSession,
  type ApprovalRequest,
  type ApprovalRequestType,
  type AuthorizedEmail,
  type DailySale,
  type DrawingInput,
  type EntryCreatorRole,
  type ExpenseInput,
  type ExpenseRecord,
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
import { auth, db, ensurePartnerCloudSession, handleFirestoreError } from './firebase';
import { slugifyProductId } from './dates';
import { createRandomSaltHex, formatPatternSecret, hashSecretWithSalt } from './crypto';
import { withOfflineGrace } from './offlineCache';

function requireVerifiedUid(): string {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('CLOUD_SESSION_REQUIRED');
  }
  return user.uid;
}

function readCurrentUid(): string | null {
  return auth.currentUser ? auth.currentUser.uid : null;
}

async function requireCloudUid(): Promise<string> {
  const existingUid = readCurrentUid();
  if (existingUid) {
    return existingUid;
  }
  const res = await ensurePartnerCloudSession();
  const nextUid = readCurrentUid();
  if (res.connected && nextUid) {
    return nextUid;
  }
  if (res.providerBlocked) {
    throw new Error('CLOUD_AUTH_PROVIDER_DISABLED');
  }
  throw new Error('CLOUD_SESSION_REQUIRED');
}

function resolveActor(activePartner?: ActivePartnerSession | null): {
  name: string;
  role: EntryCreatorRole;
} {
  if (activePartner) {
    return {
      name: clampString(activePartner.displayName || '', SCHEMA_BOUNDS.maxName),
      role: getEntryCreatorRole(activePartner),
    };
  }
  const email = (auth.currentUser?.email || '').trim().toLowerCase();
  if (email === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase()) {
    return { name: 'Sakibul Islam Sabbir', role: 'super_admin' };
  }
  return { name: 'Partner', role: 'partner' };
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
            createdByName: 'Sakibul Islam Sabbir',
            createdByRole: 'super_admin' as EntryCreatorRole,
            updatedBy: uid,
            updatedByName: 'Sakibul Islam Sabbir',
            updatedByRole: 'super_admin' as EntryCreatorRole,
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

export async function seedDefaultMenuItems(
  activePartner?: ActivePartnerSession | null,
): Promise<number> {
  const uid = await requireCloudUid();
  const actor = resolveActor(activePartner);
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
        createdByName: actor.name,
        createdByRole: actor.role,
        updatedBy: uid,
        updatedByName: actor.name,
        updatedByRole: actor.role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await withOfflineGrace(batch.commit());
    return missing.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'products');
  }
}

// ---------------------------------------------------------------------------
// Real-Time Shared Workspace Listeners (Single Source of Truth)
// ---------------------------------------------------------------------------
export function subscribeToPartners(
  onData: (partners: PartnerProfile[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'partners'), orderBy('sortOrder', 'asc'), limit(20));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as PartnerProfile));
    },
    (err) => {
      console.error('Firestore partners listener error:', err);
      onError?.(err);
    },
  );
}

export function subscribeToProducts(
  onData: (products: Product[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'products'), orderBy('sortOrder', 'asc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as Product));
    },
    (err) => {
      console.error('Firestore products listener error:', err);
      onError?.(err);
    },
  );
}

export function subscribeToDailySales(
  onData: (sales: DailySale[]) => void,
  onError?: (err: unknown) => void,
  maxDocs = 400,
): Unsubscribe {
  const q = query(collection(db, 'dailySales'), orderBy('dateKey', 'desc'), limit(maxDocs));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as DailySale));
    },
    (err) => {
      console.error('Firestore dailySales listener error:', err);
      onError?.(err);
    },
  );
}

export function subscribeToOrders(
  onData: (orders: PosOrder[]) => void,
  onError?: (err: unknown) => void,
  maxDocs = 1000,
): Unsubscribe {
  const q = query(collection(db, 'orders'), orderBy('createdAtMs', 'desc'), limit(maxDocs));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as PosOrder));
    },
    (err) => {
      console.error('Firestore orders listener error:', err);
      onError?.(err);
    },
  );
}

export function subscribeToExpenses(
  onData: (expenses: ExpenseRecord[]) => void,
  onError?: (err: unknown) => void,
  maxDocs = 1000,
): Unsubscribe {
  const q = query(collection(db, 'expenses'), orderBy('dateKey', 'desc'), limit(maxDocs));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as ExpenseRecord));
    },
    (err) => {
      console.error('Firestore expenses listener error:', err);
      onError?.(err);
    },
  );
}

export function subscribeToDrawings(
  onData: (drawings: PartnerDrawing[]) => void,
  onError?: (err: unknown) => void,
  maxDocs = 500,
): Unsubscribe {
  const q = query(collection(db, 'drawings'), orderBy('dateKey', 'desc'), limit(maxDocs));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as PartnerDrawing));
    },
    (err) => {
      console.error('Firestore drawings listener error:', err);
      onError?.(err);
    },
  );
}

export function subscribeToApprovalRequests(
  onData: (requests: ApprovalRequest[]) => void,
  onError?: (err: unknown) => void,
  maxDocs = 200,
): Unsubscribe {
  const q = query(
    collection(db, 'securityRequests'),
    orderBy('createdAtMs', 'desc'),
    limit(maxDocs),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as ApprovalRequest));
    },
    (err) => {
      console.error('Firestore securityRequests listener error:', err);
      onError?.(err);
    },
  );
}

export function subscribeToLineItemsInRange(
  startDateKey: string,
  endDateKey: string,
  onData: (items: SaleLineItem[]) => void,
  onError?: (err: unknown) => void,
  maxDocs = 1500,
): Unsubscribe {
  const q = query(
    collectionGroup(db, 'items'),
    where('dateKey', '>=', startDateKey),
    where('dateKey', '<=', endDateKey),
    limit(maxDocs),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as SaleLineItem));
    },
    (err) => {
      console.error('Firestore lineItems listener error:', err);
      onError?.(err);
    },
  );
}

export function subscribeToDailySaleByDate(
  dateKey: string,
  onData: (data: { summary: DailySale | null; items: SaleLineItem[] }) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  let latestSummary: DailySale | null = null;
  let latestItems: SaleLineItem[] = [];
  let hasSummary = false;
  let hasItems = false;

  const emit = () => {
    if (hasSummary && hasItems) {
      onData({ summary: latestSummary, items: latestItems });
    }
  };

  const unsubSummary = onSnapshot(
    doc(db, 'dailySales', dateKey),
    (snap) => {
      latestSummary = snap.exists() ? (snap.data() as DailySale) : null;
      hasSummary = true;
      emit();
    },
    (err) => {
      console.error(`Firestore dailySales/${dateKey} listener error:`, err);
      onError?.(err);
    },
  );

  const unsubItems = onSnapshot(
    query(collection(db, 'dailySales', dateKey, 'items'), limit(400)),
    (snap) => {
      latestItems = snap.docs.map((d) => d.data() as SaleLineItem);
      hasItems = true;
      emit();
    },
    (err) => {
      console.error(`Firestore dailySales/${dateKey}/items listener error:`, err);
      onError?.(err);
    },
  );

  return () => {
    unsubSummary();
    unsubItems();
  };
}

// ---------------------------------------------------------------------------
// Partners & Access Security
// ---------------------------------------------------------------------------
export async function fetchPartners(): Promise<PartnerProfile[]> {
  await requireCloudUid();
  try {
    const q = query(collection(db, 'partners'), orderBy('sortOrder', 'asc'), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PartnerProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'partners');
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
// Shared Products CRUD (Super Admin & Partners write directly to /products)
// ---------------------------------------------------------------------------
export async function fetchProducts(): Promise<Product[]> {
  await requireCloudUid();
  try {
    const q = query(collection(db, 'products'), orderBy('sortOrder', 'asc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Product);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'products');
  }
}

export async function createProduct(
  input: ProductInput,
  activePartner?: ActivePartnerSession | null,
): Promise<Product> {
  const uid = await requireCloudUid();
  const actor = resolveActor(activePartner);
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
    createdByName: actor.name,
    createdByRole: actor.role,
    updatedBy: uid,
    updatedByName: actor.name,
    updatedByRole: actor.role,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await withOfflineGrace(setDoc(doc(db, 'products', id), payload));
    return { ...payload, createdAt: null, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `products/${id}`);
  }
}

export async function updateProduct(
  productId: string,
  input: ProductInput,
  activePartner?: ActivePartnerSession | null,
): Promise<void> {
  const uid = await requireCloudUid();
  const actor = resolveActor(activePartner);
  if (!VALID_ID_REGEX.test(productId) || productId.length > SCHEMA_BOUNDS.maxProductId) {
    throw new Error('Invalid product ID.');
  }
  const cleanName = clampString(input.name, SCHEMA_BOUNDS.maxName);
  if (!cleanName) throw new Error('Product name is required.');

  try {
    await withOfflineGrace(
      updateDoc(doc(db, 'products', productId), {
        name: cleanName,
        nameBn: clampString(input.nameBn || '', SCHEMA_BOUNDS.maxName),
        category: clampString(input.category || 'Other', SCHEMA_BOUNDS.maxCategory),
        price: sanitizeNumber(input.price, 0, SCHEMA_BOUNDS.maxPrice),
        isActive: Boolean(input.isActive),
        sortOrder: sanitizeInt(input.sortOrder, 0, SCHEMA_BOUNDS.maxSortOrder),
        updatedBy: uid,
        updatedByName: actor.name,
        updatedByRole: actor.role,
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function toggleProductActive(
  productId: string,
  isActive: boolean,
  activePartner?: ActivePartnerSession | null,
): Promise<void> {
  const uid = await requireCloudUid();
  const actor = resolveActor(activePartner);
  try {
    await withOfflineGrace(
      updateDoc(doc(db, 'products', productId), {
        isActive: Boolean(isActive),
        updatedBy: uid,
        updatedByName: actor.name,
        updatedByRole: actor.role,
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function deleteProduct(productId: string): Promise<void> {
  await requireCloudUid();
  try {
    await withOfflineGrace(deleteDoc(doc(db, 'products', productId)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
  }
}

// ---------------------------------------------------------------------------
// Daily Sales CRUD & Shift-Aware Queries
// ---------------------------------------------------------------------------
export async function fetchDailySales(maxDocs = 400): Promise<DailySale[]> {
  await requireCloudUid();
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
  await requireCloudUid();
  try {
    const [summarySnap, itemsSnap] = await Promise.all([
      getDoc(doc(db, 'dailySales', dateKey)),
      getDocs(query(collection(db, 'dailySales', dateKey, 'items'), limit(400))),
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
  await requireCloudUid();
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
  await requireCloudUid();
  try {
    const q = query(collectionGroup(db, 'items'), limit(maxDocs));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SaleLineItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'items');
  }
}

/**
 * Shift-aware daily sale save: updates ONLY the active shift (`morning` or `afternoon`)
 * while preserving the other shift's saved items and recomputing End-of-Day totals.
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
  const uid = await requireCloudUid();
  const actor = resolveActor(params.activePartner);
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

  const currentShiftExisting = existingItems.filter((item) => (item.shift || 'morning') === shift);
  const otherShiftExisting = existingItems.filter((item) => (item.shift || 'morning') !== shift);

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
      updatedByName: actor.name,
      updatedByRole: actor.role,
      updatedAt: null,
    })),
  ];

  const metrics = computeSummaryMetrics(combinedAllItems);
  const cleanNotes = clampString(notes || '', SCHEMA_BOUNDS.maxNotes);
  const summaryRef = doc(db, 'dailySales', dateKey);
  const nextEntriesCount = Math.min(10000, (existingSummary?.entriesCount || 0) + 1);
  const updatedByPartnerId = activePartner?.partnerId || '';

  const resultingSummary: DailySale = {
    dateKey,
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
    updatedByPartnerId,
    updatedByName: actor.name,
    updatedByRole: actor.role,
    createdBy: existingSummary?.createdBy || uid,
    createdByName: existingSummary?.createdByName || actor.name,
    createdByRole: existingSummary?.createdByRole || actor.role,
    updatedBy: uid,
    createdAt: existingSummary?.createdAt || null,
    updatedAt: null,
  };

  try {
    const batch = writeBatch(db);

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
        updatedByPartnerId,
        updatedByName: actor.name,
        updatedByRole: actor.role,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(summaryRef, {
        dateKey,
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
        updatedByPartnerId,
        updatedByName: actor.name,
        updatedByRole: actor.role,
        createdBy: uid,
        createdByName: actor.name,
        createdByRole: actor.role,
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const item of activeShiftItems) {
      const docId = makeShiftItemDocId(shift, item.productId);
      batch.set(doc(db, 'dailySales', dateKey, 'items', docId), {
        dateKey,
        productId: item.productId,
        productName: item.productName,
        productNameBn: item.productNameBn,
        shift,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        subtotal: item.subtotal,
        updatedBy: uid,
        updatedByName: actor.name,
        updatedByRole: actor.role,
        updatedAt: serverTimestamp(),
      });
    }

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
    return { summary: resultingSummary, items: combinedAllItems, syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `dailySales/${dateKey}`);
  }
}

export async function deleteDailySale(dateKey: string): Promise<void> {
  if (!VALID_DATE_KEY_REGEX.test(dateKey)) {
    throw new Error('Invalid date key.');
  }
  await requireCloudUid();
  try {
    const itemsSnap = await getDocs(query(collection(db, 'dailySales', dateKey, 'items'), limit(400)));
    const batch = writeBatch(db);
    for (const d of itemsSnap.docs) {
      batch.delete(d.ref);
    }
    batch.delete(doc(db, 'dailySales', dateKey));
    await withOfflineGrace(batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `dailySales/${dateKey}`);
  }
}

// ---------------------------------------------------------------------------
// Daily Business Expenses CRUD (with Shift)
// ---------------------------------------------------------------------------
export async function fetchExpenses(maxDocs = 1000): Promise<ExpenseRecord[]> {
  await requireCloudUid();
  try {
    const q = query(collection(db, 'expenses'), orderBy('dateKey', 'desc'), limit(maxDocs));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ExpenseRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'expenses');
  }
}

export async function createExpense(
  input: ExpenseInput,
  activePartner: ActivePartnerSession,
): Promise<{ record: ExpenseRecord; syncedNow: boolean }> {
  const uid = await requireCloudUid();
  const actor = resolveActor(activePartner);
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
    partnerName: actor.name,
    createdBy: uid,
    createdByName: actor.name,
    createdByRole: actor.role,
    updatedBy: uid,
    updatedByName: actor.name,
    updatedByRole: actor.role,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const { syncedNow } = await withOfflineGrace(setDoc(doc(db, 'expenses', id), payload));
    return { record: { ...payload, createdAt: null, updatedAt: null }, syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `expenses/${id}`);
  }
}

export async function updateExpense(
  expenseId: string,
  input: ExpenseInput,
  activePartner: ActivePartnerSession,
): Promise<{ syncedNow: boolean }> {
  const uid = await requireCloudUid();
  const actor = resolveActor(activePartner);
  if (!VALID_DATE_KEY_REGEX.test(input.dateKey)) {
    throw new Error('Invalid date format.');
  }
  const cleanTitle = clampString(input.title, SCHEMA_BOUNDS.maxTitle);
  if (!cleanTitle) throw new Error('Expense description is required.');

  try {
    const { syncedNow } = await withOfflineGrace(
      updateDoc(doc(db, 'expenses', expenseId), {
        dateKey: input.dateKey,
        shift: input.shift || 'morning',
        category: input.category,
        title: cleanTitle,
        vendor: clampString(input.vendor || '', SCHEMA_BOUNDS.maxName),
        amount: sanitizeNumber(input.amount, 0.01, SCHEMA_BOUNDS.maxAmount),
        notes: clampString(input.notes || '', SCHEMA_BOUNDS.maxNotes),
        partnerId: activePartner.partnerId,
        partnerName: actor.name,
        updatedBy: uid,
        updatedByName: actor.name,
        updatedByRole: actor.role,
        updatedAt: serverTimestamp(),
      }),
    );
    return { syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `expenses/${expenseId}`);
  }
}

export async function deleteExpense(expenseId: string): Promise<void> {
  await requireCloudUid();
  try {
    await withOfflineGrace(deleteDoc(doc(db, 'expenses', expenseId)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `expenses/${expenseId}`);
  }
}

// ---------------------------------------------------------------------------
// Partner Personal Drawings CRUD
// ---------------------------------------------------------------------------
export async function fetchDrawings(maxDocs = 500): Promise<PartnerDrawing[]> {
  await requireCloudUid();
  try {
    const q = query(collection(db, 'drawings'), orderBy('dateKey', 'desc'), limit(maxDocs));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PartnerDrawing);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'drawings');
  }
}

export async function createDrawing(
  input: DrawingInput,
  activePartner: ActivePartnerSession,
): Promise<{ record: PartnerDrawing; syncedNow: boolean }> {
  const uid = await requireCloudUid();
  const actor = resolveActor(activePartner);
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
    recordedByName: actor.name,
    createdBy: uid,
    createdByName: actor.name,
    createdByRole: actor.role,
    updatedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const { syncedNow } = await withOfflineGrace(setDoc(doc(db, 'drawings', id), payload));
    return { record: { ...payload, createdAt: null, updatedAt: null }, syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `drawings/${id}`);
  }
}

export async function deleteDrawing(drawingId: string): Promise<void> {
  await requireCloudUid();
  try {
    await withOfflineGrace(deleteDoc(doc(db, 'drawings', drawingId)));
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
  await requireCloudUid();
  try {
    const q = query(collection(db, 'orders'), orderBy('createdAtMs', 'desc'), limit(maxDocs));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PosOrder);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'orders');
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
  const uid = await requireCloudUid();
  const { input, activePartner, existingSummary, existingItems, existingOrdersForDate } = params;
  const actor = resolveActor(activePartner);

  if (!VALID_DATE_KEY_REGEX.test(input.dateKey)) {
    throw new Error('Invalid date format.');
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('Please add at least one product to this order.');
  }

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
    partnerName: actor.name,
    createdAtMs,
    createdBy: uid,
    createdByName: actor.name,
    createdByRole: actor.role,
    updatedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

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
        updatedByName: actor.name,
        updatedByRole: actor.role,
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
        updatedByName: actor.name,
        updatedByRole: actor.role,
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
    updatedByName: actor.name,
    updatedByRole: actor.role,
    createdBy: existingSummary?.createdBy || uid,
    createdByName: existingSummary?.createdByName || actor.name,
    createdByRole: existingSummary?.createdByRole || actor.role,
    updatedBy: uid,
    createdAt: existingSummary?.createdAt || null,
    updatedAt: null,
  };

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
        updatedByName: actor.name,
        updatedByRole: actor.role,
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
        updatedByName: actor.name,
        updatedByRole: actor.role,
        createdBy: uid,
        createdByName: actor.name,
        createdByRole: actor.role,
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const touched of touchedDocs) {
      const itemDocId = makeShiftItemDocId(shift, touched.item.productId);
      batch.set(doc(db, 'dailySales', input.dateKey, 'items', itemDocId), {
        dateKey: touched.item.dateKey,
        productId: touched.item.productId,
        productName: touched.item.productName,
        productNameBn: touched.item.productNameBn || '',
        shift,
        unitPrice: touched.item.unitPrice,
        quantity: touched.item.quantity,
        subtotal: touched.item.subtotal,
        updatedBy: uid,
        updatedByName: actor.name,
        updatedByRole: actor.role,
        updatedAt: serverTimestamp(),
      });
      if (touched.legacyDocToDelete) {
        batch.delete(doc(db, 'dailySales', input.dateKey, 'items', touched.legacyDocToDelete));
      }
    }

    const { syncedNow } = await withOfflineGrace(batch.commit());
    return { order, summary, items: nextItems, syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orders/${orderId}`);
  }
}

export async function deletePosOrder(params: {
  order: PosOrder;
  existingSummary: DailySale | null;
  existingItems: SaleLineItem[];
  activePartner?: ActivePartnerSession | null;
}): Promise<{
  summary: DailySale | null;
  items: SaleLineItem[];
  syncedNow: boolean;
}> {
  const uid = await requireCloudUid();
  const actor = resolveActor(params.activePartner);
  const { order, existingSummary, existingItems, activePartner } = params;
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
        updatedByName: actor.name,
        updatedByRole: actor.role,
        updatedAt: null,
      };
      nextItems[matchIdx] = updatedItemDoc;
      ops.push({ productId: ordItem.productId, action: 'update', doc: updatedItemDoc, legacyDocToDelete: legacyToDelete });
    }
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
            updatedByName: actor.name,
            updatedByRole: actor.role,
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
          updatedByPartnerId: activePartner?.partnerId || existingSummary.updatedByPartnerId || '',
          updatedByName: activePartner ? actor.name : existingSummary.updatedByName || '',
          updatedByRole: activePartner ? actor.role : existingSummary.updatedByRole || 'partner',
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
        nextSummary = {
          ...existingSummary,
          ...metrics,
          entriesCount: nextEntriesCount,
          updatedBy: uid,
          updatedByName: activePartner ? actor.name : existingSummary.updatedByName,
          updatedByRole: activePartner ? actor.role : existingSummary.updatedByRole,
        };
      }
    }

    const { syncedNow } = await withOfflineGrace(batch.commit());
    return { summary: nextSummary, items: nextItems, syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `orders/${order.id}`);
  }
}

// ---------------------------------------------------------------------------
// Super Admin Approval Requests Queue (/securityRequests/{requestId})
// ---------------------------------------------------------------------------
export async function fetchApprovalRequests(maxDocs = 200): Promise<ApprovalRequest[]> {
  await requireCloudUid();
  try {
    const q = query(
      collection(db, 'securityRequests'),
      orderBy('createdAtMs', 'desc'),
      limit(maxDocs),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ApprovalRequest);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'securityRequests');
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
  const uid = await requireCloudUid();
  const id = makeShortId('req');
  const createdAtMs = Date.now();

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

  try {
    const { syncedNow } = await withOfflineGrace(setDoc(doc(db, 'securityRequests', id), payload));
    return { request: { ...payload, createdAt: null, updatedAt: null }, syncedNow };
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
  } else if (req.type === 'product_create') {
    const parsed = JSON.parse(req.payloadJson || '{}') as ProductInput;
    const id = slugifyProductId(parsed.name || '');
    if (!VALID_ID_REGEX.test(id) || id.length > SCHEMA_BOUNDS.maxProductId) {
      throw new Error('Invalid product name in request.');
    }
    batch.set(doc(db, 'products', id), {
      id,
      name: clampString(parsed.name || '', SCHEMA_BOUNDS.maxName),
      nameBn: clampString(parsed.nameBn || '', SCHEMA_BOUNDS.maxName),
      category: clampString(parsed.category || 'Other', SCHEMA_BOUNDS.maxCategory),
      price: sanitizeNumber(Number(parsed.price) || 0, 0, SCHEMA_BOUNDS.maxPrice),
      isActive: Boolean(parsed.isActive),
      sortOrder: sanitizeInt(Number(parsed.sortOrder) || 10, 0, SCHEMA_BOUNDS.maxSortOrder),
      createdBy: uid,
      createdByName: clampString(req.requestedByName || superAdmin.displayName, SCHEMA_BOUNDS.maxName),
      createdByRole: 'partner' as EntryCreatorRole,
      updatedBy: uid,
      updatedByName: clampString(superAdmin.displayName, SCHEMA_BOUNDS.maxName),
      updatedByRole: 'super_admin' as EntryCreatorRole,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (req.type === 'product_update') {
    if (!req.targetProductId) throw new Error('Missing product ID.');
    const parsed = JSON.parse(req.payloadJson || '{}') as ProductInput;
    batch.update(doc(db, 'products', req.targetProductId), {
      name: clampString(parsed.name || '', SCHEMA_BOUNDS.maxName),
      nameBn: clampString(parsed.nameBn || '', SCHEMA_BOUNDS.maxName),
      category: clampString(parsed.category || 'Other', SCHEMA_BOUNDS.maxCategory),
      price: sanitizeNumber(Number(parsed.price) || 0, 0, SCHEMA_BOUNDS.maxPrice),
      isActive: Boolean(parsed.isActive),
      sortOrder: sanitizeInt(Number(parsed.sortOrder) || 10, 0, SCHEMA_BOUNDS.maxSortOrder),
      updatedBy: uid,
      updatedByName: clampString(superAdmin.displayName, SCHEMA_BOUNDS.maxName),
      updatedByRole: 'super_admin' as EntryCreatorRole,
      updatedAt: serverTimestamp(),
    });
  } else if (req.type === 'product_toggle') {
    if (!req.targetProductId) throw new Error('Missing product ID.');
    const parsed = JSON.parse(req.payloadJson || '{}') as { isActive?: boolean };
    batch.update(doc(db, 'products', req.targetProductId), {
      isActive: Boolean(parsed.isActive),
      updatedBy: uid,
      updatedByName: clampString(superAdmin.displayName, SCHEMA_BOUNDS.maxName),
      updatedByRole: 'super_admin' as EntryCreatorRole,
      updatedAt: serverTimestamp(),
    });
  } else if (req.type === 'product_delete') {
    if (!req.targetProductId) throw new Error('Missing product ID.');
    batch.delete(doc(db, 'products', req.targetProductId));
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
    return { syncedNow };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `securityRequests/${req.id}`);
  }
}
