import type { Timestamp } from 'firebase/firestore';

export type Language = 'en' | 'bn';

export type AppView =
  | 'dashboard'
  | 'entry'
  | 'expenses'
  | 'products'
  | 'reports'
  | 'history'
  | 'partners';

export type ReportTab = 'daily' | 'weekly' | 'monthly';

export type SaleShift = 'morning' | 'afternoon';

export type ProductCategory =
  | 'Beverages'
  | 'Sandwiches'
  | 'Bowls'
  | 'Boxes'
  | 'Salads'
  | 'Snacks'
  | 'Other';

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'Beverages',
  'Sandwiches',
  'Bowls',
  'Boxes',
  'Salads',
  'Snacks',
  'Other',
];

export type ExpenseCategory =
  | 'groceries'
  | 'packaging'
  | 'utilities'
  | 'transport'
  | 'staff'
  | 'rent'
  | 'maintenance'
  | 'marketing'
  | 'other';

export const EXPENSE_CATEGORIES: Array<{
  id: ExpenseCategory;
  en: string;
  bn: string;
}> = [
  { id: 'groceries', en: 'Groceries & Raw Items', bn: 'বাজার ও কাঁচামাল' },
  { id: 'packaging', en: 'Packaging & Boxes', bn: 'প্যাকেজিং ও বক্স' },
  { id: 'utilities', en: 'Gas, Electricity & Water', bn: 'গ্যাস, বিদ্যুৎ ও পানি' },
  { id: 'transport', en: 'Transport & Delivery', bn: 'যাতায়াত ও ডেলিভারি' },
  { id: 'staff', en: 'Staff & Wages', bn: 'স্টাফ ও মজুরি' },
  { id: 'rent', en: 'Shop Rent', bn: 'দোকান ভাড়া' },
  { id: 'maintenance', en: 'Equipment & Repair', bn: 'মেরামত ও সরঞ্জাম' },
  { id: 'marketing', en: 'Marketing & Ads', bn: 'প্রচার ও মার্কেটিং' },
  { id: 'other', en: 'Other Expenses', bn: 'অন্যান্য খরচ' },
];

export type PartnerRole = 'owner' | 'partner';

export type PartnerAuthMethod = 'google' | 'password_pin' | 'pattern_lock';

export const BOOTSTRAPPED_OWNER_EMAIL = 'sakibulislamsbmc@gmail.com';

export function getPartnerAuthMethods(partner: Pick<PartnerProfile, 'partnerId' | 'role'>): PartnerAuthMethod[] {
  if (partner.role === 'owner' || partner.partnerId === 'sakibul') {
    return ['google'];
  }
  return ['password_pin', 'pattern_lock'];
}

export type EntryCreatorRole = 'super_admin' | 'partner';

export function isSuperAdminPartner(partner: Pick<PartnerProfile, 'partnerId' | 'role'> | null | undefined): boolean {
  if (!partner) return false;
  return partner.role === 'owner' || partner.partnerId === 'sakibul';
}

export function getEntryCreatorRole(
  partner: Pick<PartnerProfile, 'partnerId' | 'role'> | null | undefined,
): EntryCreatorRole {
  return isSuperAdminPartner(partner) ? 'super_admin' : 'partner';
}

export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const VALID_DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface SchemaBounds {
  maxProductId: number;
  maxName: number;
  maxTitle: number;
  maxCategory: number;
  maxNotes: number;
  maxReason: number;
  maxPrice: number;
  maxAmount: number;
  maxQty: number;
  maxSortOrder: number;
}

export const SCHEMA_BOUNDS: SchemaBounds = {
  maxProductId: 64,
  maxName: 100,
  maxTitle: 120,
  maxCategory: 50,
  maxNotes: 500,
  maxReason: 300,
  maxPrice: 100000,
  maxAmount: 10000000,
  maxQty: 100000,
  maxSortOrder: 10000,
};

export interface AdminUser {
  uid: string;
  email: string;
  displayName: string;
  role: 'owner' | 'admin';
  createdAt?: Timestamp | null;
}

export interface AuthorizedEmail {
  email: string;
  partnerName: string;
  role: PartnerRole;
  addedBy: string;
  createdAt?: Timestamp | null;
}

export interface PartnerProfile {
  partnerId: string;
  displayName: string;
  role: PartnerRole;
  titleBn?: string;
  pinSalt: string;
  pinHash: string;
  patternSalt?: string;
  patternHash?: string;
  hasPattern: boolean;
  isActive: boolean;
  sortOrder: number;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface ActivePartnerSession {
  partnerId: string;
  displayName: string;
  role: PartnerRole;
  titleBn: string;
}

export interface ShopSettings {
  brandName: string;
  currency: 'BDT';
  timezone: 'Asia/Dhaka';
  menuSeeded: boolean;
  partnersSeeded?: boolean;
  partnerDefaultPinsV2?: boolean;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export type ApprovalRequestType =
  | 'pin_change'
  | 'pattern_set'
  | 'pattern_clear'
  | 'product_create'
  | 'product_update'
  | 'product_toggle'
  | 'product_delete';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface ApprovalRequest {
  id: string;
  type: ApprovalRequestType;
  targetPartnerId: string;
  targetPartnerName: string;
  targetProductId?: string;
  requestedByPartnerId: string;
  requestedByName: string;
  summaryEn: string;
  summaryBn: string;
  /** Only salted PBKDF2 hashes — never plaintext PINs or patterns */
  newPinSalt?: string;
  newPinHash?: string;
  newPatternSalt?: string;
  newPatternHash?: string;
  payloadJson?: string;
  status: ApprovalStatus;
  decisionNote?: string;
  decidedByName?: string;
  createdAtMs: number;
  decidedAtMs?: number;
  createdBy: string;
  updatedBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Product {
  id: string;
  name: string;
  nameBn?: string;
  category: string;
  price: number;
  isActive: boolean;
  sortOrder: number;
  createdBy: string;
  createdByName?: string;
  createdByRole?: EntryCreatorRole;
  updatedBy: string;
  updatedByName?: string;
  updatedByRole?: EntryCreatorRole;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ProductInput {
  name: string;
  nameBn: string;
  category: string;
  price: number;
  isActive: boolean;
  sortOrder: number;
}

export interface DailySale {
  dateKey: string;
  totalRevenue: number;
  totalItems: number;
  productCount: number;
  morningRevenue?: number;
  morningItems?: number;
  afternoonRevenue?: number;
  afternoonItems?: number;
  bestSellerName: string;
  bestSellerQty: number;
  notes: string;
  entriesCount: number;
  updatedByPartnerId?: string;
  updatedByName?: string;
  updatedByRole?: EntryCreatorRole;
  createdBy: string;
  createdByName?: string;
  createdByRole?: EntryCreatorRole;
  updatedBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SaleLineItem {
  dateKey: string;
  productId: string;
  productName: string;
  productNameBn?: string;
  shift?: SaleShift;
  unitPrice: number;
  quantity: number;
  subtotal: number;
  updatedBy: string;
  updatedByName?: string;
  updatedByRole?: EntryCreatorRole;
  updatedAt?: Timestamp | null;
}

export type OrderChannel = 'online' | 'offline';

export type PaymentMethod = 'cash' | 'bkash' | 'nagad' | 'card';

export const PAYMENT_METHODS: Array<{
  id: PaymentMethod;
  en: string;
  bn: string;
}> = [
  { id: 'cash', en: 'Cash', bn: 'ক্যাশ' },
  { id: 'bkash', en: 'bKash', bn: 'বিকাশ' },
  { id: 'nagad', en: 'Nagad', bn: 'নগদ' },
  { id: 'card', en: 'Card / Bank', bn: 'কার্ড / ব্যাংক' },
];

export interface PosOrderItem {
  productId: string;
  productName: string;
  productNameBn: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
}

export interface PosOrder {
  id: string;
  orderNumber: string;
  dateKey: string;
  shift: SaleShift;
  /** Primary / first product fields kept for backward compatibility */
  productId: string;
  productName: string;
  productNameBn: string;
  unitPrice: number;
  quantity: number;
  /** Multi-item customer order lines (1 or more items) */
  items?: PosOrderItem[];
  totalQty?: number;
  /** Grand total of the entire order */
  subtotal: number;
  channel: OrderChannel;
  paymentMethod: PaymentMethod;
  customerName: string;
  customerDetails: string;
  notes: string;
  partnerId: string;
  partnerName: string;
  createdAtMs: number;
  createdBy: string;
  createdByName?: string;
  createdByRole?: EntryCreatorRole;
  updatedBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export function getOrderItems(order: PosOrder): PosOrderItem[] {
  if (Array.isArray(order.items) && order.items.length > 0) {
    return order.items;
  }
  return [
    {
      productId: order.productId,
      productName: order.productName,
      productNameBn: order.productNameBn || '',
      unitPrice: order.unitPrice,
      quantity: order.quantity,
      subtotal: order.subtotal,
    },
  ];
}

export interface PosOrderInput {
  dateKey: string;
  shift: SaleShift;
  items: PosOrderItem[];
  channel: OrderChannel;
  paymentMethod: PaymentMethod;
  customerName: string;
  customerDetails: string;
  notes: string;
}

export interface ExpenseRecord {
  id: string;
  dateKey: string;
  shift?: SaleShift;
  category: ExpenseCategory;
  title: string;
  vendor: string;
  amount: number;
  notes: string;
  partnerId: string;
  partnerName: string;
  createdBy: string;
  createdByName?: string;
  createdByRole?: EntryCreatorRole;
  updatedBy: string;
  updatedByName?: string;
  updatedByRole?: EntryCreatorRole;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ExpenseInput {
  dateKey: string;
  shift: SaleShift;
  category: ExpenseCategory;
  title: string;
  vendor: string;
  amount: number;
  notes: string;
}

export interface PartnerDrawing {
  id: string;
  dateKey: string;
  partnerId: string;
  partnerName: string;
  amount: number;
  reason: string;
  recordedByPartnerId: string;
  recordedByName: string;
  createdBy: string;
  createdByName?: string;
  createdByRole?: EntryCreatorRole;
  updatedBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface DrawingInput {
  dateKey: string;
  partnerId: string;
  partnerName: string;
  amount: number;
  reason: string;
}

export interface SaleEntryDraftRow {
  productId: string;
  productName: string;
  productNameBn: string;
  unitPrice: number;
  catalogPrice: number;
  quantity: number;
  isPreservedPrice: boolean;
  isInactive?: boolean;
}

export type SaveSaleMode = 'replace' | 'add';

export interface ProductBreakdownRow {
  productId: string;
  productName: string;
  productNameBn: string;
  avgUnitPrice: number;
  unitPriceDisplay: string;
  quantity: number;
  revenue: number;
  sharePercent: number;
}

export interface ExpenseCategoryBreakdownRow {
  category: ExpenseCategory;
  labelEn: string;
  labelBn: string;
  amount: number;
  count: number;
  sharePercent: number;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export const INITIAL_HEALTHY_BITES_MENU: Array<{
  id: string;
  name: string;
  nameBn: string;
  category: ProductCategory;
  price: number;
  sortOrder: number;
}> = [
  { id: 'masala-tea', name: 'Masala Tea', nameBn: 'মসলা চা', category: 'Beverages', price: 10, sortOrder: 1 },
  { id: 'brown-sandwich', name: 'Brown Sandwich', nameBn: 'ব্রাউন স্যান্ডউইচ', category: 'Sandwiches', price: 70, sortOrder: 2 },
  { id: 'chia-bowl', name: 'Chia Bowl', nameBn: 'চিয়া বোল', category: 'Bowls', price: 100, sortOrder: 3 },
  { id: 'oats-bowl', name: 'Oats Bowl', nameBn: 'ওটস বোল', category: 'Bowls', price: 120, sortOrder: 4 },
  { id: 'power-protein-box', name: 'Power Protein Box', nameBn: 'পাওয়ার প্রোটিন বক্স', category: 'Boxes', price: 150, sortOrder: 5 },
  { id: 'mix-protein-salad', name: 'Mix Protein Salad', nameBn: 'মিক্স প্রোটিন সালাদ', category: 'Salads', price: 100, sortOrder: 6 },
];

/** Initial partner profiles containing ONLY salted PBKDF2-SHA256 hashes (no plaintext credentials) */
export const INITIAL_PARTNERS_SEED: Array<{
  partnerId: string;
  displayName: string;
  role: PartnerRole;
  titleBn: string;
  pinSalt: string;
  pinHash: string;
  sortOrder: number;
}> = [
  {
    partnerId: 'sakibul',
    displayName: 'Sakibul Islam Sabbir',
    role: 'owner',
    titleBn: 'প্রধান অ্যাডমিন',
    pinSalt: 'a7f31c9e42d805b19364e2f0a8c57d13',
    pinHash: '8d7c42353e6579e016e7b53cf378083b3792ddca226bccce26faadd4de736127',
    sortOrder: 1,
  },
  {
    partnerId: 'rumman',
    displayName: 'Rumman Chaudhary',
    role: 'partner',
    titleBn: 'দ্বিতীয় অ্যাডমিন',
    pinSalt: '69352a24e60950c70b9d00a2b30f348d',
    pinHash: 'f4e54737b0926738af8e8bd47c45f41950d4ef0aca05feb01eabd121c9813896',
    sortOrder: 2,
  },
  {
    partnerId: 'liza',
    displayName: 'Jannatul Fardous Liza',
    role: 'partner',
    titleBn: 'তৃতীয় অ্যাডমিন',
    pinSalt: '7f3dabca32a81a71902076629f6f5a94',
    pinHash: '2eb471631384bf85270386d42348b67d543fae684c1c3aa6c7e82bebbbf56853',
    sortOrder: 3,
  },
];
