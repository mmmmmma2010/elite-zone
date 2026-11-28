# Product Requirements Document (PRD) — PS-Cafe-Pro

**Version:** 1.0  
**Primary Language / UI Direction:** Arabic-first (RTL), with full English (LTR) toggle  
**Target Domain:** PlayStation Lounges, Gaming Cafés, Billiards & Accompanying Cafeterias

---

## 1. Problem Statement & Vision

### The Problem ("حنفية الخسارة" — Revenue Leakage in Gaming Cafés)
PlayStation cafés and gaming lounges commonly lose 15%–30% of net profit due to manual tracking, paper logs, spreadsheets, or generic retail POS tools that were not built for time-based console billing:
1. **Unrecorded or Manipulated Time:** Cashiers letting friends play without starting a timer, editing end times manually, or failing to adjust rates when two players become four (Single → Multi).
2. **Untracked Cafeteria Consumption:** Drinks and snacks served to rooms during busy rushes are forgotten at checkout or collected in cash without ringing a bill.
3. **Blind Cash Register Leakage:** Handing over shifts without matching expected drawer cash against actual cash makes shortages invisible until end-of-month losses appear.
4. **Silent Inventory Shrinkage:** Without recipe-level raw material deduction (grams of coffee, ml of milk, cans of soda), owners cannot tell whether missing stock was sold, spilled, or stolen.

### The Vision
**PS-Cafe-Pro** closes every revenue leak ("قفل حنفية الخسارة") by unifying **server-authoritative session timers**, **idempotent cafeteria POS**, **recipe-based inventory & COGS tracking**, **blind cashier shift reconciliation**, and an **immutable audit log** in one fast, Arabic-first RTL dark-mode web application.

---

## 2. User Personas & Roles

| Role | Arabic Title | Primary Responsibilities | Restrictions |
|---|---|---|---|
| **Owner** | صاحب المكان | Full system control: P&L reports, device pricing, staff accounts, shift variance audits, voids, discounts, inventory purchases & stocktakes. | None. |
| **Manager** | المشرف | Floor oversight, inventory stocktakes & purchases, manager-approved order voids, session discounts, pause/resume overrides, shift inspection. | Cannot manage Owner/Staff roles or delete audit history. |
| **Cashier** | الكاشير | Opens shift, starts/transfers/checks out gaming sessions, switches Single ↔ Multi, takes café orders, records shift expenses, performs **blind** shift close. | Cannot void confirmed orders, cannot apply discounts, cannot edit historical records, and **cannot see expected cash** before closing their shift. |

---

## 3. Functional Requirements & Acceptance Criteria

### FR-1: Live Rooms & Devices Floor Grid
- **Devices supported:** `PS5`, `PS4`, `VIP`, `PC`, `BILLIARDS`.
- Each device stores distinct hourly rates for **Single** (`فردي`), **Multi** (`زوجي/مالتي`), and **Match** (`مباراة`).
- Real-time floor grid displays color-coded status cards (`available` emerald, `occupied` amber, `paused` slate, `maintenance` gray, `expired` pulsing crimson).
- **Acceptance Criteria:**
  - Live timers render from server UTC `started_at` timestamps; refreshing the browser or opening another tab never resets or drifts a timer.
  - Timed countdown sessions emit an audible & visual alert at the counter when `planned_minutes` elapses.
  - All connected browser tabs receive instant WebSocket updates via `/ws/floor` on session start, mode switch, transfer, or checkout.

### FR-2: Segmented Session Billing Engine
- **Billing Modes:**
  - **Open Time (`مفتوح`):** Runs until stopped; billed per minute (with configurable rounding interval, default 1 min).
  - **Timed Countdown (`وقت محدد`):** Presets (30, 60, 90, 120 min) or custom duration; alerts upon expiry while continuing to track overtime if not closed.
  - **Per Match (`مباراة`):** Increments discrete match units at `rate_match`.
- **Mid-Session Mode Switching (Single ↔ Multi):**
  - Switching mode closes the current `SessionSegment`, freezes its exact `subtotal`, and opens a new `SessionSegment` at the new rate from server `now()`.
- **Device Transfer (`نقل جهاز`):**
  - Moves an active session (and all attached café orders) from an occupied device to any `available` device; closes the old device's segment and starts a new segment at the target device's rate, recording an audit log entry.
- **Checkout & Settlement:**
  - Aggregates `gaming_total + orders_total - discount_amount = grand_total`.
  - Payment methods: `cash` (نقدي), `wallet` (محفظة إلكترونية), `card` (بطاقة), `credit` (آجل على حساب عميل).
  - Discounts (`discount_amount > 0`) require `manager` or `owner` role and a mandatory `discount_reason`.

### FR-3: Cafeteria POS & Idempotent Orders
- **Order Types:**
  - **Session-Linked (`طلب غرفة`):** Attached to an active/paused session and settled together at session checkout.
  - **Takeaway / Walk-in (`تيك أواي`):** Settled immediately via `cash`, `wallet`, or `card`.
- **Idempotency Protection:**
  - Every `POST /api/v1/orders` request carries a client-generated `Idempotency-Key` (UUID). Re-submitting the same key (double-click, flaky Wi-Fi retry) returns the original order with HTTP 200 without duplicate billing or duplicate stock deduction.
- **Audited Voids:**
  - Only `manager` or `owner` can void a `confirmed` order, providing a mandatory `reason`. Voiding restores recipe ingredients to stock (`void_restore`) and writes an immutable `AuditLog`.

### FR-4: Recipe-Based Inventory & COGS
- Supports both packaged items (e.g., 1 Pepsi can = `1 pcs`) and composite recipes (e.g., Turkish Coffee = `12 g` coffee beans + `10 g` sugar).
- Each menu item dynamically computes **COGS** (`∑ qty_required × unit_cost`) and **profit margin**.
- Stock is deducted atomically inside the order database transaction; items dropping at or below `min_threshold` trigger a low-stock alert over WebSocket and in the header badge.
- Purchases and manual stocktake adjustments require `manager`/`owner` role and record a `StockMovement` + `AuditLog`.

### FR-5: Mandatory Blind Shift Open/Close & Cash Reconciliation
- A cashier or manager must have an `open` shift before starting sessions, creating orders, recording expenses, or collecting customer debt repayments.
- **Opening:** Cashier declares `opening_float` (العهدة الافتتاحية).
- **Blind Enforcement:** While the shift is `open`, `GET /api/v1/shifts/current` hides `expected_cash` and `cash_breakdown` from `cashier` users (`null`) so the cashier must count the physical drawer honestly.
- **Closing:** Cashier submits `actual_cash` and optional notes. Server computes:
  $$\text{expected\_cash} = \text{opening\_float} + \text{cash\_sales} + \text{cash\_debt\_repayments} - \text{expenses}$$
  $$\text{variance} = \text{actual\_cash} - \text{expected\_cash}$$
  Negative variance is flagged as **shortage (`عجز`)**; positive variance is flagged as **surplus (`زيادة`)**.

### FR-6: Shift Expenses & Customer Accounts (`آجل`)
- **Expenses:** Cashiers/Managers log cash paid out of the drawer (ice, cleaning, maintenance, tips) with category & description; deducted from shift `expected_cash`.
- **Customers:** Directory tracking `balance` (negative = owed debt / `آجل`; positive = prepaid credit). Checkout with `credit` debits customer balance; repayments (`cash`/`wallet`/`card`) credit balance and add cash repayments to active shift drawer if paid in cash.

### FR-7: Reports, Audit Log & 80mm Thermal Receipts
- **Owner/Manager Reports:** Date-range P&L summary (`gaming_revenue`, `cafeteria_revenue`, `discounts`, `net_revenue`, `cafeteria_cogs`, `expenses`, `net_profit`), per-device utilization & revenue, shift variance history, filterable immutable audit log, and UTF-8 BOM CSV export (Excel Arabic compatible).
- **80mm Thermal Receipt:** Dedicated `@media print` receipt view showing café name, receipt ID, device & segment breakdown, café items, discount, grand total, payment method, cashier name, and timestamp.

### FR-8: Per-Device QR Self-Ordering
- Every gaming station/room has a unique URL-safe `qr_token` and a printable `80mm` SVG QR sticker (`GET /api/v1/devices/{id}/qr.svg`).
- **Guest Mobile Flow (`/order/{qr_token}`):** Players scan the QR sticker with their phone (no login required) to view the active menu, submit drink/snack orders with optional preparation notes (`customer_note`), and inspect their live running session receipt (`gaming_total + orders_total = grand_total`).
- **Session Linking & Safeguards:** Guest QR orders only succeed when the device has an `active` session, link automatically to `session.id`, deduct recipe inventory atomically, broadcast a real-time `qr_order_created` alert + audio chime to the cashier counter, and support `Idempotency-Key` deduplication and Owner/Manager QR token rotation (`regenerate-qr`).

---

## 4. Non-Functional Requirements

| Category | Requirement |
|---|---|
| **Precision** | All currency, hourly rates, COGS, and stock quantities stored as `NUMERIC(10, 2)` and calculated with Python `Decimal` (`ROUND_HALF_UP`). |
| **Security** | Argon2id password hashing, HS256 JWT in `HttpOnly` `SameSite=Lax` cookies, strict server-side RBAC, append-only `audit_logs`. |
| **Concurrency** | PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) on device/session mutations and inventory deductions to prevent double-booking or race conditions. |
| **Usability** | Arabic-first RTL layout, instant keyboard-friendly POS flow, dark theme optimized for dimly lit gaming cafés, responsive down to tablet screens. |
| **Deployability** | Single `docker compose up --build` spins up PostgreSQL 16 + FastAPI + compiled React SPA for either local café LAN PCs or cloud hosting (Railway/Render). |
