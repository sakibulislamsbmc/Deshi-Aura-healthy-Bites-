import type { Timestamp } from 'firebase/firestore';

export type Language = 'en' | 'bn';

export type AppView = 'dashboard' | 'entry' | 'products' | 'reports' | 'history';

export type ReportTab = 'daily' | 'weekly' | 'monthly';

export type ProductCategory = 'Beverages' | 'Sandwiches' | 'Bowls' | 'Boxes' | 'Salads' | 'Snacks' | 'Other';

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'Beverages',
  'Sandwiches',
  'Bowls',
  'Boxes',
  'Salads',
  'Snacks',
  'Other',
];

export const BOOTSTRAPPED_OWNER_EMAIL = 'sakibulislamsbmc@gmail.com';

export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const VALID_DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface SchemaBounds {
  maxProductId: number;
  maxName: number;
  maxCategory: number;
  maxNotes: number;
  maxPrice: number;
  maxQty: number;
  maxSortOrder: number;
}

export const SCHEMA_BOUNDS: SchemaBounds = {
  maxProductId: 64,
  maxName: 100,
  maxCategory: 50,
  maxNotes: 500,
  maxPrice: 100000,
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

export interface ShopSettings {
  brandName: string;
  currency: 'BDT';
  timezone: 'Asia/Dhaka';
  menuSeeded: boolean;
  updatedBy: string;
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
  updatedBy: string;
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
  bestSellerName: string;
  bestSellerQty: number;
  notes: string;
  entriesCount: number;
  createdBy: string;
  updatedBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SaleLineItem {
  dateKey: string;
  productId: string;
  productName: string;
  productNameBn?: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
  updatedBy: string;
  updatedAt?: Timestamp | null;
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
