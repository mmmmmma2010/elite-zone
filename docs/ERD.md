# Entity-Relationship Documentation (ERD) — PS-Cafe-Pro

**Database Engine:** PostgreSQL 16 (production / Docker) & SQLite 3 (isolated unit testing)  
**Precision Standard:** `NUMERIC(10, 2)` for all monetary amounts, hourly rates, and inventory quantities  
**Multi-Tenancy Readiness:** Every domain table carries `tenant_id` (UUID string) indexed for future Row-Level Security (RLS) isolation.

---

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
  TENANTS ||--o{ USERS : employs
  TENANTS ||--o{ DEVICES : owns
  TENANTS ||--o{ SHIFTS : tracks
  TENANTS ||--o{ MENU_CATEGORIES : organizes
  TENANTS ||--o{ MENU_ITEMS : sells
  TENANTS ||--o{ INVENTORY_ITEMS : stocks
  TENANTS ||--o{ CUSTOMERS : serves
  TENANTS ||--o{ AUDIT_LOGS : records

  USERS ||--o{ SHIFTS : opens
  USERS ||--o{ AUDIT_LOGS : acts_in
  USERS ||--o{ STOCK_MOVEMENTS : records
  USERS ||--o{ EXPENSES : logs

  DEVICES ||--o{ SESSIONS : hosts
  DEVICES ||--o{ SESSION_SEGMENTS : used_in

  SHIFTS ||--o{ SESSIONS : settles
  SHIFTS ||--o{ ORDERS : records
  SHIFTS ||--o{ EXPENSES : pays
  SHIFTS ||--o{ CUSTOMER_TRANSACTIONS : collects

  CUSTOMERS ||--o{ SESSIONS : linked_to
  CUSTOMERS ||--o{ CUSTOMER_TRANSACTIONS : ledger

  SESSIONS ||--o{ SESSION_SEGMENTS : billed_by
  SESSIONS ||--o{ ORDERS : includes
  SESSIONS ||--o{ CUSTOMER_TRANSACTIONS : settles_credit

  MENU_CATEGORIES ||--o{ MENU_ITEMS : groups
  MENU_ITEMS ||--o{ ORDER_ITEMS : ordered_as
  MENU_ITEMS ||--o{ RECIPE_INGREDIENTS : composed_of

  INVENTORY_ITEMS ||--o{ RECIPE_INGREDIENTS : ingredient_in
  INVENTORY_ITEMS ||--o{ STOCK_MOVEMENTS : tracks

  ORDERS ||--o{ ORDER_ITEMS : contains
```

---

## 2. Data Dictionary

### 2.1 Core & Identity

| Table | Key Columns & Types | Constraints & Notes |
|---|---|---|
| `tenants` | `id` (`VARCHAR(36)` PK), `name` (`VARCHAR(120)`), `currency` (`VARCHAR(10)` default `'EGP'`), `rounding_minutes` (`INT` default `1`), `created_at` (`TIMESTAMPTZ`) | Root workspace entity; enables multi-branch/SaaS isolation. |
| `users` | `id` (PK), `tenant_id` (FK → `tenants`), `name` (`VARCHAR(120)`), `username` (`VARCHAR(64)`), `password_hash` (`VARCHAR(255)`), `role` (`owner \| manager \| cashier`), `is_active` (`BOOLEAN`), `created_at` | `UNIQUE(tenant_id, username)`. Passwords hashed with Argon2. |
| `audit_logs` | `id` (PK), `tenant_id` (FK), `actor_id` (FK → `users`), `action` (`VARCHAR(80)`), `entity_type` (`VARCHAR(60)`), `entity_id` (`VARCHAR(36)`), `reason` (`TEXT` nullable), `payload_json` (`TEXT`), `created_at` | **Append-only** table; no `UPDATE` or `DELETE` endpoints exist. Indexed on `(tenant_id, created_at)`. |

### 2.2 Gaming Floor & Segmented Sessions

| Table | Key Columns & Types | Constraints & Notes |
|---|---|---|
| `devices` | `id` (PK), `tenant_id` (FK), `name` (`VARCHAR(80)`), `device_type` (`PS5 \| PS4 \| VIP \| PC \| BILLIARDS`), `rate_single` (`NUMERIC(10,2)`), `rate_multi` (`NUMERIC(10,2)`), `rate_match` (`NUMERIC(10,2)`), `status` (`available \| occupied \| maintenance`), `qr_token` (`VARCHAR(64)` unique), `sort_order` (`INT`) | `UNIQUE(tenant_id, name)`, `UNIQUE(qr_token)`. Token powers `/order/{qr_token}` guest ordering and can be rotated. |
| `sessions` | `id` (PK), `tenant_id` (FK), `device_id` (FK → `devices`), `shift_id` (FK → `shifts`), `opened_by` (FK → `users`), `closed_by` (FK → `users` nullable), `customer_id` (FK → `customers` nullable), `billing_mode` (`open \| timed \| match`), `planned_minutes` (`INT` nullable), `started_at`, `paused_at` (nullable), `ended_at` (nullable), `status` (`active \| paused \| closed`), `gaming_total`, `orders_total`, `discount_amount`, `grand_total` (`NUMERIC(10,2)`), `discount_reason` (`TEXT`), `payment_method` (`cash \| wallet \| card \| credit` nullable) | Indexed on `(tenant_id, status)` and `(shift_id)`. |
| `session_segments` | `id` (PK), `session_id` (FK → `sessions`), `device_id` (FK → `devices`), `mode` (`single \| multi \| match`), `rate_applied` (`NUMERIC(10,2)`), `match_count` (`INT` default `1`), `started_at`, `ended_at` (nullable), `subtotal` (`NUMERIC(10,2)`) | Each mode switch, pause/resume, or device transfer closes the open segment (`ended_at = now`) and inserts a new segment. |

### 2.3 Cafeteria POS & Recipe Inventory

| Table | Key Columns & Types | Constraints & Notes |
|---|---|---|
| `menu_categories` | `id` (PK), `tenant_id` (FK), `name_ar` (`VARCHAR(80)`), `name_en` (`VARCHAR(80)`), `sort_order` (`INT`) | Organizes POS buttons (Hot Drinks, Cold Drinks, Snacks, Food). |
| `menu_items` | `id` (PK), `tenant_id` (FK), `category_id` (FK → `menu_categories`), `name_ar` (`VARCHAR(100)`), `name_en` (`VARCHAR(100)`), `price` (`NUMERIC(10,2)`), `is_active` (`BOOLEAN`), `created_at` | Unit COGS is computed dynamically from `recipe_ingredients` and snapshotted onto `order_items` at sale time. |
| `inventory_items` | `id` (PK), `tenant_id` (FK), `name_ar` (`VARCHAR(100)`), `name_en` (`VARCHAR(100)`), `unit` (`pcs \| g \| ml`), `current_qty` (`NUMERIC(10,2)`), `min_threshold` (`NUMERIC(10,2)`), `unit_cost` (`NUMERIC(10,2)`), `updated_at` | `current_qty <= min_threshold` triggers low-stock warning. |
| `recipe_ingredients` | `id` (PK), `menu_item_id` (FK → `menu_items`), `inventory_item_id` (FK → `inventory_items`), `qty_required` (`NUMERIC(10,2)`) | `UNIQUE(menu_item_id, inventory_item_id)`. `qty_required > 0`. |
| `stock_movements` | `id` (PK), `tenant_id` (FK), `inventory_item_id` (FK), `actor_id` (FK → `users`), `movement_type` (`sale \| void_restore \| purchase \| adjustment`), `qty_delta` (`NUMERIC(10,2)`), `unit_cost` (`NUMERIC(10,2)`), `reference_id` (`VARCHAR(36)` nullable), `reason` (`TEXT` nullable), `created_at` | Full stock ledger explaining every gram/can change. |
| `orders` | `id` (PK), `tenant_id` (FK), `shift_id` (FK → `shifts`), `session_id` (FK → `sessions` nullable), `created_by` (FK → `users` nullable), `idempotency_key` (`VARCHAR(128)`), `order_type` (`session \| takeaway`), `source` (`staff \| qr`), `customer_note` (`TEXT` nullable), `payment_method` (`cash \| wallet \| card` nullable for takeaway), `status` (`confirmed \| voided`), `total_amount` (`NUMERIC(10,2)`), `total_cogs` (`NUMERIC(10,2)`), `void_reason` (`TEXT`), `voided_by` (FK nullable), `voided_at` (nullable), `created_at` | `UNIQUE(tenant_id, idempotency_key)` guarantees at-most-once execution for POS & QR requests; `created_by` is `NULL` for guest QR orders. |
| `order_items` | `id` (PK), `order_id` (FK → `orders`), `menu_item_id` (FK → `menu_items`), `item_name_snapshot` (`VARCHAR(100)`), `qty` (`INT`), `unit_price` (`NUMERIC(10,2)`), `unit_cogs` (`NUMERIC(10,2)`), `line_total` (`NUMERIC(10,2)`) | Snapshots price and COGS so historical profit reports never change if menu prices are later updated. |

### 2.4 Shifts, Expenses & Customer Accounts

| Table | Key Columns & Types | Constraints & Notes |
|---|---|---|
| `shifts` | `id` (PK), `tenant_id` (FK), `cashier_id` (FK → `users`), `opened_at`, `closed_at` (nullable), `opening_float` (`NUMERIC(10,2)`), `expected_cash` (`NUMERIC(10,2)` nullable), `actual_cash` (`NUMERIC(10,2)` nullable), `variance` (`NUMERIC(10,2)` nullable), `status` (`open \| closed`), `notes` (`TEXT` nullable) | Application + DB guard ensures at most one `open` shift per cashier at a time. |
| `expenses` | `id` (PK), `tenant_id` (FK), `shift_id` (FK → `shifts`), `created_by` (FK → `users`), `category` (`VARCHAR(60)`), `amount` (`NUMERIC(10,2)`), `description` (`TEXT`), `created_at` | Deducted directly from the active shift's `expected_cash`. |
| `customers` | `id` (PK), `tenant_id` (FK), `name` (`VARCHAR(120)`), `phone` (`VARCHAR(32)` nullable), `balance` (`NUMERIC(10,2)` default `0.00`), `notes` (`TEXT` nullable), `created_at` | Negative `balance` = customer owes money (`آجل`); positive `balance` = prepaid credit. |
| `customer_transactions` | `id` (PK), `tenant_id` (FK), `customer_id` (FK → `customers`), `shift_id` (FK → `shifts`), `session_id` (FK → `sessions` nullable), `actor_id` (FK → `users`), `tx_type` (`session_credit \| repayment \| topup`), `payment_method` (`cash \| wallet \| card \| credit`), `amount` (`NUMERIC(10,2)`), `notes` (`TEXT`), `created_at` | Immutable customer account ledger; `cash` repayments count toward shift `expected_cash`. |

---

## 3. Critical Database Invariants

1. **No Overlapping Device Sessions:** Starting a session acquires a row lock (`FOR UPDATE`) on `devices` and verifies `device.status == 'available'` and no `active`/`paused` session exists on that device.
2. **At-Most-Once Order Charging:** `UNIQUE(tenant_id, idempotency_key)` on `orders` prevents duplicate charges or double inventory deductions on retries.
3. **Immutable Financial Snapshots:** Closed sessions, confirmed orders, and closed shifts store computed totals (`gaming_total`, `unit_price`, `unit_cogs`, `expected_cash`, `variance`) rather than recomputing from mutable configuration tables.
4. **Append-Only Audit Trail:** Every sensitive operation (discount, void, transfer, pause, stocktake adjustment, shift close, staff/rate update) inserts a row into `audit_logs` within the same transaction.
