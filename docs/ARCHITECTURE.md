# System Architecture & Technical Design — PS-Cafe-Pro

---

## 1. High-Level Architecture

**PS-Cafe-Pro** is built as a cohesive modular monolith: a **React 19 + TypeScript + Tailwind RTL** single-page application served alongside (or proxied to) a **FastAPI** backend backed by **PostgreSQL 16**.

```mermaid
flowchart LR
  Cashier["Cashier Counter UI (React RTL SPA)"] -->|HTTPS REST + WS| API["FastAPI Modular Monolith"]
  Manager["Owner / Manager Browser"] -->|HTTPS REST + WS| API

  subgraph Backend["FastAPI Application"]
    Auth["Auth & RBAC Guard (Argon2 + JWT)"]
    Billing["Segmented Session & Billing Engine"]
    POS["Idempotent POS & Recipe Engine"]
    Shifts["Blind Shift & Ledger Engine"]
    Audit["Immutable Audit Service"]
    WS["WebSocket Floor Hub (/ws/floor)"]
  end

  API --> Auth
  API --> Billing
  API --> POS
  API --> Shifts
  Billing --> Audit
  POS --> Audit
  Shifts --> Audit

  Billing --> DB[("PostgreSQL 16")]
  POS --> DB
  Shifts --> DB
  Auth --> DB
  Audit --> DB

  Billing --> WS
  POS --> WS
  WS -->|Live Floor & Low-Stock Events| Cashier
  WS -->|Live Floor & Low-Stock Events| Manager
```

---

## 2. Core Workflows (Sequence Diagrams)

### 2.1 Segmented Session Billing, Mode Switch & Checkout

```mermaid
sequenceDiagram
  autonumber
  actor C as Cashier
  participant UI as React Floor UI
  participant API as FastAPI Sessions Router
  participant DB as PostgreSQL
  participant WS as /ws/floor Hub

  C->>UI: Click "Start Session" (PS5-1, Single, Open)
  UI->>API: POST /api/v1/sessions/start
  API->>DB: Lock device FOR UPDATE, check open shift, create Session + Segment 1
  DB-->>API: Committed
  API-->>WS: Broadcast session_started
  WS-->>UI: PS5-1 card turns occupied + live timer starts

  C->>UI: Friends join -> Click "Switch to Multi"
  UI->>API: POST /api/v1/sessions/{id}/switch-mode (mode="multi")
  API->>DB: Close Segment 1 (now UTC, calc subtotal), insert Segment 2 (rate_multi)
  DB-->>API: Committed
  API-->>WS: Broadcast session_updated

  C->>UI: Click "Checkout" (Cash)
  UI->>API: POST /api/v1/sessions/{id}/checkout
  API->>DB: Close Segment 2, sum gaming + confirmed orders - discount, mark device available
  DB-->>API: Committed + Receipt payload
  API-->>WS: Broadcast session_closed
  UI-->>C: Open 80mm Thermal Receipt Print Modal
```

### 2.2 Idempotent POS Order & Recipe Stock Deduction

```mermaid
sequenceDiagram
  autonumber
  actor C as Cashier
  participant UI as POS / Session Modal
  participant API as FastAPI POS Router
  participant DB as PostgreSQL

  UI->>UI: Generate UUID Idempotency-Key once per checkout click
  C->>UI: Click "Confirm Order" (2x Turkish Coffee)
  UI->>API: POST /api/v1/orders (Header: Idempotency-Key: abc-123)
  API->>DB: Check orders(tenant_id, idempotency_key='abc-123')
  alt Key already exists
    DB-->>API: Return existing Order
    API-->>UI: 200 OK (No duplicate charge or stock deduction)
  else New order
    API->>DB: Snapshot price & recipe COGS, insert Order + OrderItems
    API->>DB: Deduct 24g Coffee + 20g Sugar FOR UPDATE, insert StockMovements
    DB-->>API: Committed + low_stock_alerts[]
    API-->>UI: 201 Created + broadcast order_created / low_stock
  end
```

### 2.3 Blind Shift Closing Reconciliation

```mermaid
sequenceDiagram
  autonumber
  actor C as Cashier
  actor O as Owner
  participant API as FastAPI Shifts Router
  participant DB as PostgreSQL

  C->>API: GET /api/v1/shifts/current
  API-->>C: Returns shift metadata (expected_cash = null for cashier!)
  C->>C: Physically counts cash drawer (e.g. 1,450.00 EGP)
  C->>API: POST /api/v1/shifts/close (actual_cash=1450.00)
  API->>DB: Compute expected_cash = float + cash_sales + cash_repayments - expenses
  API->>DB: Save expected_cash, actual_cash, variance = actual - expected, status='closed'
  API->>DB: Insert AuditLog(action='shift_closed')
  API-->>C: Return closing reconciliation summary
  O->>API: GET /api/v1/shifts/history
  API-->>O: Shows variance (-50.00 shortage / +20.00 surplus)
```

### 2.4 Per-Device QR Guest Self-Ordering

```mermaid
sequenceDiagram
  autonumber
  actor G as Seated Player
  participant QRUI as Guest Page (/order/:qr_token)
  participant API as Public QR Router
  participant DB as PostgreSQL
  participant WS as /ws/floor Hub
  actor C as Cashier Counter

  G->>QRUI: Scans printed QR sticker on PS5-01
  QRUI->>API: GET /api/v1/public/qr/{qr_token}
  API->>DB: Verify qr_token, load active session + menu (no COGS/staff data)
  API-->>QRUI: Returns room menu + live running receipt
  G->>QRUI: Picks 2x Turkish Coffee + note, taps Confirm Order
  QRUI->>API: POST /api/v1/public/qr/{qr_token}/orders (Idempotency-Key)
  API->>DB: Lock active session, insert Order(source='qr'), deduct recipe stock
  API-->>WS: Broadcast qr_order_created (device_name, items, note)
  WS-->>C: Plays alert chime + shows banner + updates PS5-01 receipt
```

---

## 3. Financial Math & Formulas

All calculations run on the server using Python `decimal.Decimal` quantized to `0.01` with `ROUND_HALF_UP`:

1. **Time Segment Subtotal (`single` / `multi`):**
   - `elapsed_seconds = max(0, (segment_end - segment_start).total_seconds())`
   - If `elapsed_seconds == 0`: `billed_minutes = 0`
   - Else: `raw_minutes = ceil(elapsed_seconds / 60)`, rounded up to `rounding_minutes` (`ceil(raw_minutes / R) * R`)
   - `subtotal = (Decimal(billed_minutes) / Decimal(60)) * rate_applied`
2. **Match Segment Subtotal (`match`):**
   - `subtotal = Decimal(match_count) * rate_applied`
3. **Session Grand Total:**
   - `gaming_total = sum(segment.subtotal for segment in session.segments)`
   - `orders_total = sum(order.total_amount for order in session.orders if order.status == 'confirmed')`
   - `grand_total = max(Decimal('0.00'), gaming_total + orders_total - discount_amount)`
4. **Menu Item COGS:**
   - `unit_cogs = sum(ingredient.qty_required * ingredient.inventory_item.unit_cost for ingredient in item.recipe_ingredients)`
5. **P&L Net Profit (Date Range):**
   - `net_revenue = gaming_revenue + takeaway_revenue + session_orders_revenue - discounts`
   - `net_profit = net_revenue - cafeteria_cogs - expenses`

---

## 4. Role-Based Access Control (RBAC) Matrix

| Capability | Cashier | Manager | Owner |
|---|:---:|:---:|:---:|
| View live floor grid & menu | ✅ | ✅ | ✅ |
| Open shift & perform **blind** shift close | ✅ | ✅ | ✅ |
| View live `expected_cash` while shift is open | ❌ | ✅ | ✅ |
| Start session, switch Single ↔ Multi, transfer device, checkout | ✅ | ✅ | ✅ |
| Pause / resume session | ❌ | ✅ | ✅ |
| Apply session discount (with mandatory reason) | ❌ | ✅ | ✅ |
| Create POS order (session or takeaway) | ✅ | ✅ | ✅ |
| Void confirmed POS order (with mandatory reason) | ❌ | ✅ | ✅ |
| Record shift expense | ✅ | ✅ | ✅ |
| Add customer & collect debt repayment | ✅ | ✅ | ✅ |
| Manage inventory purchases / stocktakes / menu & recipes | ❌ | ✅ | ✅ |
| View P&L reports, device utilization, audit log, CSV export | ❌ | ✅ | ✅ |
| Manage devices/rates & staff user accounts | ❌ | ❌ | ✅ |

---

## 5. WebSocket `/ws/floor` Protocol

Clients connect to `ws://<host>/ws/floor` (using the same session cookie or `?token=<jwt>`). On any state mutation, the server broadcasts JSON envelopes:

```json
{
  "event": "session_started | session_updated | session_transferred | session_closed | order_created | order_voided | low_stock | device_updated",
  "device_id": "uuid-or-null",
  "session_id": "uuid-or-null",
  "payload": {}
}
```
Clients respond by refreshing the lightweight floor/inventory state so every counter screen stays synchronized within milliseconds.
