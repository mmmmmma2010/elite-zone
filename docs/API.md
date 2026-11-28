# REST & WebSocket API Reference — PS-Cafe-Pro

**Base URL:** `/api/v1`  
**Auth:** `HttpOnly` cookie `access_token` (automatically set on login) or `Authorization: Bearer <jwt>` header.  
**Error Format:**
```json
{
  "detail": {
    "code": "SHIFT_REQUIRED",
    "message_ar": "يجب فتح وردية أولاً قبل تنفيذ هذه العملية",
    "message_en": "An open shift is required before performing this action"
  }
}
```

---

## 1. Health & Authentication

| Method | Path | Role | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/health` | Public | Verifies API and database connectivity (`SELECT 1`). |
| `POST` | `/api/v1/auth/login` | Public | Authenticates username/password (Argon2), sets `access_token` cookie, returns user + active shift. |
| `POST` | `/api/v1/auth/logout` | Any Auth | Clears `access_token` cookie. |
| `GET` | `/api/v1/auth/me` | Any Auth | Returns authenticated user profile, tenant settings, and active shift. |
| `GET` | `/api/v1/users` | Owner | Lists all staff accounts. |
| `POST` | `/api/v1/users` | Owner | Creates a new staff account (`owner`, `manager`, `cashier`). |
| `PATCH` | `/api/v1/users/{id}` | Owner | Updates staff name, role, active flag, or password (audit logged). |

---

## 2. Devices & Live Floor

| Method | Path | Role | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/devices` | Any Auth | Returns all devices ordered by `sort_order`, each with `qr_token`, active/paused session, segments, orders, and live running total. |
| `POST` | `/api/v1/devices` | Owner | Creates a new gaming device/room with `rate_single`, `rate_multi`, `rate_match`. |
| `PATCH` | `/api/v1/devices/{id}` | Owner | Updates device name, type, rates, or `maintenance` status (audit logged). |
| `GET` | `/api/v1/devices/{id}/qr.svg` | Any Auth | Generates an `image/svg+xml` QR code encoding `{origin}/order/{qr_token}`. |
| `POST` | `/api/v1/devices/{id}/regenerate-qr` | Manager, Owner | Rotates `qr_token` (invalidates old printed stickers) and writes `AuditLog`. |
| `GET` | `/api/v1/public/qr/{qr_token}` | Public (Guest) | Returns device info, active menu (without COGS), active session status, and live running receipt. |
| `POST` | `/api/v1/public/qr/{qr_token}/orders` | Public (Guest) | Header `Idempotency-Key`. Places a `source='qr'` order linked to the device's `active` session, deducts recipe stock, and broadcasts `qr_order_created`. |

---

## 3. Gaming Sessions

| Method | Path | Role | Request Body (Key Fields) |
|---|---|---|---|
| `POST` | `/api/v1/sessions/start` | Any Auth (open shift) | `{ "device_id", "billing_mode": "open\|timed\|match", "player_mode": "single\|multi", "planned_minutes"?: 60, "customer_id"?: "..." }` |
| `POST` | `/api/v1/sessions/{id}/switch-mode` | Any Auth | `{ "mode": "single\|multi" }` — closes current segment & starts new rate segment. |
| `POST` | `/api/v1/sessions/{id}/add-match` | Any Auth | `{ "count": 1 }` — increments match counter or appends a match segment. |
| `POST` | `/api/v1/sessions/{id}/pause` | Manager, Owner | `{ "reason"?: "..." }` — closes active segment and marks session `paused`. |
| `POST` | `/api/v1/sessions/{id}/resume` | Manager, Owner | `{}` — starts a new segment from `now()` and marks session `active`. |
| `POST` | `/api/v1/sessions/{id}/transfer` | Any Auth | `{ "target_device_id": "..." }` — transfers session & attached orders to an available device (audit logged). |
| `GET` | `/api/v1/sessions/{id}/preview-bill` | Any Auth | Returns itemized segments, confirmed orders, and current total without closing. |
| `POST` | `/api/v1/sessions/{id}/checkout` | Any Auth | `{ "payment_method": "cash\|wallet\|card\|credit", "discount_amount"?: "0.00", "discount_reason"?: "...", "customer_id"?: "..." }`. Discounts > 0 require Manager/Owner + reason. Returns full receipt. |

---

## 4. Cafeteria Menu, Inventory & POS Orders

| Method | Path | Role | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/menu` | Any Auth | Lists menu categories and items with live calculated `unit_cogs` and `profit_margin`. |
| `POST` | `/api/v1/menu` | Manager, Owner | Creates menu item + optional `recipe_ingredients` (`[{ inventory_item_id, qty_required }]`). |
| `PATCH` | `/api/v1/menu/{id}` | Manager, Owner | Updates price, active status, or recipe ingredients. |
| `GET` | `/api/v1/inventory` | Any Auth | Lists inventory items (`current_qty`, `min_threshold`, `unit_cost`, `is_low_stock`). |
| `POST` | `/api/v1/inventory` | Manager, Owner | Creates a new raw/packaged inventory item. |
| `POST` | `/api/v1/inventory/{id}/adjust` | Manager, Owner | Records `purchase` (+qty, optional new `unit_cost`) or `adjustment` (+/- qty) with mandatory `reason` (writes `StockMovement` + `AuditLog`). |
| `GET` | `/api/v1/orders` | Any Auth | Lists orders (filterable by `shift_id`, `session_id`, `order_type`). |
| `POST` | `/api/v1/orders` | Any Auth (open shift) | Header `Idempotency-Key` (required or generated). Body: `{ "order_type": "session\|takeaway", "session_id"?: "...", "payment_method"?: "cash\|wallet\|card", "items": [{ "menu_item_id", "qty" }] }`. Atomically deducts recipe stock. |
| `POST` | `/api/v1/orders/{id}/void` | Manager, Owner | Body: `{ "reason": "..." }`. Marks order `voided`, restores recipe stock, writes `AuditLog`. |

---

## 5. Shifts, Expenses & Customers

| Method | Path | Role | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/shifts/open` | Any Auth | Body: `{ "opening_float": "200.00" }`. Opens shift if user has none open. |
| `GET` | `/api/v1/shifts/current` | Any Auth | Returns open shift. Cashiers receive `expected_cash: null` and `cash_breakdown: null` (blind shift close). |
| `POST` | `/api/v1/shifts/close` | Any Auth | Body: `{ "actual_cash": "1450.00", "notes"?: "..." }`. Computes `expected_cash` & `variance`, closes shift, returns reconciliation summary. |
| `GET` | `/api/v1/shifts/history` | Any Auth | Owner/Manager sees all shifts; Cashier sees own closed shifts. |
| `GET` | `/api/v1/expenses` | Any Auth | Lists expenses (filtered by current or specified `shift_id`). |
| `POST` | `/api/v1/expenses` | Any Auth (open shift) | Body: `{ "category": "...", "amount": "50.00", "description": "..." }`. |
| `GET` | `/api/v1/customers` | Any Auth | Lists customers with current `balance` (negative = debt / آجل). |
| `POST` | `/api/v1/customers` | Any Auth | Creates customer (`name`, `phone`, `notes`). |
| `POST` | `/api/v1/customers/{id}/pay` | Any Auth (open shift) | Body: `{ "tx_type": "repayment\|topup", "payment_method": "cash\|wallet\|card", "amount": "100.00", "notes"?: "..." }`. |
| `GET` | `/api/v1/customers/{id}/ledger` | Any Auth | Returns chronological `CustomerTransaction` history. |

---

## 6. Reports & Audit

| Method | Path | Role | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/reports/summary` | Manager, Owner | Query `from_date`, `to_date`. Returns gaming/café revenue, discounts, COGS, expenses, net profit, payment split, low-stock count. |
| `GET` | `/api/v1/reports/devices` | Manager, Owner | Query `from_date`, `to_date`. Returns session count, billed minutes, and revenue per device. |
| `GET` | `/api/v1/reports/audit` | Manager, Owner | Query `action`, `limit`. Returns immutable `AuditLog` entries with actor name. |
| `GET` | `/api/v1/reports/export.csv` | Manager, Owner | Streams UTF-8 BOM CSV export of closed sessions, orders, and shift reconciliations. |

---

## 7. WebSocket

- `WS /ws/floor`: Emits live JSON events (`session_started`, `session_updated`, `session_transferred`, `session_closed`, `order_created`, `qr_order_created`, `order_voided`, `low_stock`, `device_updated`) to connected counter/manager dashboards.
