# Product Requirements Document (PRD) — PS-Cafe-Pro v2.0

## 1. Product Vision
**PS-Cafe-Pro** is a full-stack, bilingual (**Arabic RTL first + English LTR**), multi-tenant SaaS & PWA POS system purpose-built for PlayStation lounges, gaming arenas, VIP rooms, PC stations, and billiards cafés in Egypt and MENA.

It replaces scattered spreadsheets and manual timers with accurate segmented time billing, self-service device QR ordering with staff confirmation, split-tender invoicing, treasury cashflow control, inventory shortages tracking, and SaaS subscription management.

---

## 2. Target Personas & 10 Granular Permissions

### 2.1 Roles & Role Presets
- **`super_admin`**: Platform SaaS operator (provisions tenants, manages plans, reviews InstaPay proofs, broadcasts announcements, impersonates tenants cleanly).
- **`owner` / `admin`**: Full access to all 10 permissions inside a tenant workspace.
- **`manager`**: Elevated operational preset across floor, café, finance, inventory, reports, and device pricing.
- **`staff` / `cashier` / `custom`**: Customizable via checkboxes across the **10 granular permissions**:
  1. `dashboard_sessions` — Floor control, sessions, QR confirmation, customer tabs
  2. `cafeteria` — Walk-in / Takeaway POS, kitchen/barista orders
  3. `shift_management` — Open/close shifts, blind count, X-Report
  4. `apply_discounts` — Apply discounts at session checkout
  5. `finance` — Treasury ledger (`INCOME` / `EXPENSE`) & cashflow balance
  6. `inventory` — Raw materials, COGS recipes, packaged stock, shortages, movements
  7. `reports` — Summary KPIs, Invoices explorer, Audit log, CSV/Excel exports
  8. `devices_rates` — Devices, custom DeviceTypes, rate updates + price history, Promotions, Rewards
  9. `staff` — Create/edit staff accounts and toggle permissions
  10. `system_settings` — Tenant billing/print preferences, offline primary terminal, backup/restore/reset

---

## 3. Core Functional Modules

### 3.1 Live Floor, Custom Device Types & Gaming Sessions
- **17 Seeded System `DeviceType`s + Custom Types**: Covers `PS5`, `VIP`, `PS4`, `PC`, `BILLIARDS`, and 12 additional gaming/lounge room presets, plus custom café types.
- **Session Timing Modes**: Open Time, Timed (countdown with expiry alert + `Extend Time` button), and Per-Match (`+1 Match`, guarded by `supports_matches`).
- **Mid-Session Timeline (`SessionSegment`)**: Switch `Single ↔ Multi` cleanly without losing prior minutes; pause/resume excluding paused time; transfer active session + linked orders to another available station; attach customer mid-session.
- **Time-Window Promotions (`Promotion`)**: Percentage or fixed hourly price discounts scoped to `ALL_HOURLY`, `DEVICE_TYPE`, or `DEVICE` (never applied on Per-Match billing).
- **Loyalty Reward Rules (`RewardRule`)**: Earn `FREE_TIME` or `FREE_DRINK` after meeting `threshold_minutes` on the live session, redeemed in-session with audit logging.
- **Price History (`DevicePriceHistory`)**: Every rate change logs old/new rates and actor.

### 3.2 Device QR Self-Service Ordering (Pending Approval Workflow)
- Each device has a unique rotatable `qr_token` mapped to `/order/<token>` and `/menu/<token>`.
- Printable QR sticker modal (`58mm` / `80mm` / `A4` support) and one-click token regeneration.
- Guests view menu prices, see their live running session bill, and place a drink/snack order with notes.
- QR orders enter status **`pending`** and trigger real-time WebSocket (`qr_order_created`) + chime alerts on the floor dashboard.
- Staff click **Confirm** (`POST /orders/{id}/confirm`, deducts inventory/stock and posts to session bill) or **Reject** (`POST /orders/{id}/reject`).

### 3.3 Cafeteria POS & Dual-Model Inventory
- **Made-to-Order Products**: Linked via `RecipeIngredient` BOM (e.g., Turkish Coffee deducts coffee beans + sugar in grams, calculates live unit COGS and profit margin).
- **Packaged Products**: Fixed unit inventory (`stock_qty`, `min_stock_threshold`) with stock status pills (`IN_STOCK`, `LOW`, `OUT_OF_STOCK`).
- **Shortages & Movements**: Dedicated tabs showing low/out-of-stock products + raw materials and immutable `StockMovement` logs.

### 3.4 Invoices (`SES-` / `CAF-`), Service Charge, Round-to-5 & Split Tender
- Billing formula:
  1. `subtotal = gaming_total + orders_total`
  2. `total_after_discount = max(0, subtotal - discount_amount)`
  3. Optional **Service Charge** (`PERCENTAGE` or `FIXED`) on `total_after_discount`
  4. Optional **Round up to nearest 5 EGP** (`CEIL(x / 5) * 5`)
- **Split-Tender Checkout**: Distribute total across `cash`, `card`, `wallet`, `instapay`, and `credit` (linked customer tab).
- Generates formal **`SES-YYYYMMDD-NNNN`** (session) or **`CAF-YYYYMMDD-NNNN`** (takeaway) invoices with `InvoicePayment` lines.
- Authorized staff can search and cancel invoices with a mandatory reason.

### 3.5 Shifts, X-Report, Treasury & Customer Tabs
- **Shift Reconciliation**: Tracks `opening_float`, `cash_sales`, `card_sales`, `wallet_sales`, `instapay_sales`, `non_cash_total`, `credit_sales`, `credit_consumed`, `credit_topups`, `debt_created`, `debt_settled`, `gaming_total`, `cafeteria_total`, `other_income`, debt repayments, expenses, and `expected_cash` (auto-refreshes every 30s). Cashiers perform blind closing counts.
- **X-Report**: Live mid-shift printable snapshot without closing the shift.
- **Treasury Ledger (`FinanceTransaction`)**: Non-shift/treasury `INCOME` & `EXPENSE` entries filterable by type, employee, and date (`All time` / `Today` / `Custom period`) with running treasury balance KPIs.
- **Customers**: Track customer balance (tab debt vs prepaid credit), live customer search, accept repayments across payment methods, view ledger, and **Archive / Restore** customers cleanly.
- **Floor Quick-Start Controls & Dual Theme**: Direct **`START OPEN`**, **`SET TIME`** (quick-pick minutes modal), and **`Start with customer`** buttons on available stations; Light & Dark theme switcher persisted locally; grouped sidebar (`Operations`, `Management`, `Account`) with WhatsApp Contact Support card.
- **Reports, Profitability & Purchase Needs**: Date/shift/payment-method filters, `Collection by payment method`, **View Invoice** modal with itemized line items, **Device Reports** modal, **Product Profitability**, and **Purchase Needs** restock calculations with CSV/Excel export.

### 3.6 Settings Hub, Data Management & PWA Offline Mode
- **10-Tab Settings Hub**: General & Security (change password with confirm input revoking open JWT sessions via `token_version`), Discount & Service, Receipt Printing (`58MM` / `80MM` / `A4`, live thermal **Receipt Preview**, reset defaults, copies stepper, auto-print), Devices & Types (edit/archive/delete stations + Price History), Promotions, Rewards, Staff & 10 Permissions (KPI counts + edit account modal), **Operations Log (Audit)** with search/action/date filters & JSON payload details, Offline Primary Terminal registration + sync, and Sensitive Data Management (JSON backup, import preview/apply preserving owner credentials, >90d cleanup, wipe billing, factory reset).
- **PWA + Connectivity Probe**: `manifest.webmanifest`, live `/api/v1/health/offline-probe` indicator (`Online` / `Checking...` / `Offline`), and `/api/v1/offline/sync`.

### 3.7 Platform Super-Admin & Subscriptions
- **SaaS Plans**: Monthly (`350 EGP`), Yearly (`3000 EGP`), Lifetime (`4800 EGP`) + 7-day default free trial banner with countdown.
- **InstaPay Upgrade Workflow**: Tenants submit upgrade requests + transfer proof references; `super_admin` approves (activating subscription dates) or rejects with reason.
- **Super-Admin Console**: Platform vitals, Provision Tenant, Impersonation (`Login As` / `Exit Impersonation` banner), Announcements broadcast, Alerts, and Offline Terminals view.
