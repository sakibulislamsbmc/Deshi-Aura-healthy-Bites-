# Deshi Aura – Healthy Bites Security Specification

## 1. Data Invariants
1. **Zero Public Access**: No unauthenticated or non-admin user may read, list, create, update, or delete any document in `admins`, `settings`, `products`, `dailySales`, or `items`.
2. **Verified Admin Identity**: Every admin check requires `request.auth != null`, `request.auth.token.email_verified == true`, and either the bootstrapped owner email (`sakibulislamsbmc@gmail.com`) or existence of `/admins/$(request.auth.uid)`.
3. **Immutable Historical Pricing**: Product price updates only alter `/products/{productId}`. Historical `/dailySales/{dateKey}/items/{productId}` snapshots store `unitPrice`, `productName`, `quantity`, and `subtotal` explicitly.
4. **Strict Subtotal Arithmetic**: Every `SaleLineItem` must satisfy `subtotal == unitPrice * quantity`, with `unitPrice >= 0`, `quantity >= 1`, and finite bounds.
5. **Date Key Integrity**: `/dailySales/{dateKey}` document IDs must strictly match `^[0-9]{4}-[0-9]{2}-[0-9]{2}$` and equal `data.dateKey`, preventing duplicate daily documents.
6. **Immutable Audit Fields**: `createdBy` and `createdAt` cannot be modified after creation on `products` or `dailySales`. All timestamps must equal `request.time`.
7. **Strict Key Allowlists & Size Bounds**: Every write validates `keys().hasAll(...)` and `keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, and enforces `.size()` limits on every string field and `isValidId()` on every path ID.
8. **Master Gate**: Writes to `/dailySales/{dateKey}/items/{productId}` verify that the parent `/dailySales/{dateKey}` exists (via `existsAfter` / `exists` for atomic batches).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Product List**: Anonymous request to `LIST /products` → `PERMISSION_DENIED`.
2. **Email Spoofing Attack**: Auth token with `email: "sakibulislamsbmc@gmail.com"` and `email_verified: false` reading `/dailySales` → `PERMISSION_DENIED`.
3. **Shadow Admin Self-Registration**: Authenticated non-admin writing `/admins/attacker_uid` with `role: "owner"` → `PERMISSION_DENIED`.
4. **Shadow Field Injection on Product**: Admin creating `/products/tea` with extra field `discountOverride: true` → `PERMISSION_DENIED`.
5. **Poisoned Document ID**: Admin creating `/products/` with a 200-char ID or invalid characters `../etc` → `PERMISSION_DENIED`.
6. **Negative Price Injection**: Admin creating `/products/bad` with `price: -50` → `PERMISSION_DENIED`.
7. **Mismatched Daily Sale DateKey**: Admin writing `/dailySales/2026-12-23` with `dateKey: "2025-01-01"` → `PERMISSION_DENIED`.
8. **Tampered Subtotal**: Admin writing `/dailySales/2026-12-23/items/tea` with `unitPrice: 10, quantity: 5, subtotal: 999` → `PERMISSION_DENIED`.
9. **Spoofed Audit UID**: Admin creating `/dailySales/2026-12-23` with `createdBy: "someone_else"` → `PERMISSION_DENIED`.
10. **Forged Timestamp**: Admin creating `/products/new` with client `createdAt` instead of `request.time` → `PERMISSION_DENIED`.
11. **Immutable Field Overwrite**: Admin updating `/dailySales/2026-12-23` to change `createdAt` or `createdBy` → `PERMISSION_DENIED`.
12. **Orphaned Line Item**: Writing `/dailySales/2099-01-01/items/tea` when parent `/dailySales/2099-01-01` does not exist after the batch → `PERMISSION_DENIED`.

## 3. Collection Relationship Map
- `/admins/{uid}`: Master RBAC membership table (managed by owner / bootstrapped owner).
- `/settings/shop`: Singleton store config & `menuSeeded` sentinel.
- `/products/{productId}`: Independent catalog of Healthy Bites menu items.
- `/dailySales/{dateKey}`: Parent daily summary document (1 per Asia/Dhaka date).
- `/dailySales/{dateKey}/items/{productId}`: Child subcollection storing exact historical sale snapshots for that date.
- `/{path=**}/items/{itemId}`: Read-only collection-group rule restricted strictly to `isAdmin()` for range-based monthly/weekly reporting queries.
