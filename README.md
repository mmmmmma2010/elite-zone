# PS-Cafe-Pro v2.0

A complete **Arabic-first (RTL) + English (LTR)** PlayStation Lounge, Gaming Arena & Café POS platform powered by **FastAPI + SQLAlchemy 2.0 + PostgreSQL 16 + React 19 + TypeScript + Tailwind CSS + Docker**.

---

## Core Modules (v2.0)

- **Multi-Tenant Floor, Quick-Start & Light/Dark Theme**: Live segmented timer (`Open`, `Timed + Extend`, `Per-Match`), 1-click **`START OPEN`** / **`SET TIME`** / **`Start with customer`** station actions, `Single ↔ Multi` billing timeline, session pause/transfer, device rate history, time-window `Promotions`, `RewardRule` redemptions, and persisted Light/Dark theme switcher.
- **Self-Service Device QR Ordering (Pending Approval)**: Each station exposes `/order/<token>` and `/menu/<token>`. Guests view their live running receipt and send orders that land as `pending` for staff **Confirm / Reject** with real-time WebSocket + sound alerts.
- **Cafeteria POS & Dual Inventory**: Walk-in takeaway POS with quick item search, stock filters (`In stock` / `Low stock` / `Out of stock`), and `InstaPay`, supporting both **Made-to-Order** recipe BOM (auto-COGS) and **Packaged** stock, plus dedicated **Shortages** & **Stock Movements** logs.
- **Invoices (`SES-` / `CAF-`), Service Charge & Split Tender**: Optional service charge (`%` or fixed), optional round-to-5 EGP, split payments across `cash`, `card`, `wallet`, `instapay`, and `credit`, plus an Invoices Explorer with itemized **View Invoice** & cancellation auditing.
- **Shifts, X-Report, Treasury & Customer Tabs**: Blind shift closing variance (`credit_topups`, `debt_created`, `debt_settled`, 30s auto-refresh), printable mid-shift **X-Report**, standalone Treasury ledger (`INCOME`/`EXPENSE` + date filters), and searchable customer credit/debt tabs with archive/restore.
- **Reports, Profitability, Purchase Needs & Exports**: Filterable revenue/profit KPIs, `Collection by payment method`, **Device Reports**, **Product Profitability**, **Purchase Needs** BOM restock calculator, Operations Audit Log, CSV export, and formatted **Excel (`.xlsx`)** export.
- **10 Granular Staff Permissions & 10-Tab Settings Hub**: Role presets (`owner`, `manager`, `staff`, `cashier`, `custom`) across 10 permission keys + edit account modal, live thermal **Receipt Preview**, station edit/delete/archive, Operations Log viewer, JSON backup/import, cleanup/wipe/reset.
- **PWA Offline Sync & Super-Admin SaaS Console**: Live `/api/v1/health/offline-probe` indicator, primary offline terminal sync, 7-day Trial + Monthly/Yearly/Lifetime plans with InstaPay proof approval, and `super_admin` tenant provisioning & impersonation (`Login As`).

---

## Quick Start (Docker Compose)

```bash
docker compose up --build -d
```

Open **http://localhost:8000** in your browser. Alembic migrations (`0001` → `0003`) and initial seeding run automatically on startup.

### Seeded Demo Accounts

| Role | Username | Password |
| :--- | :--- | :--- |
| Platform Super-Admin | `superadmin` | `superadmin123` |
| Café Owner | `owner` | `owner123` |
| Manager | `manager` | `manager123` |
| Cashier | `cashier` | `cashier123` |

---

## Documentation

- [Product Requirements (PRD)](./docs/PRD.md)
- [Entity Relationship Diagram (ERD — 29 Entities)](./docs/ERD.md)
- [System Architecture](./docs/ARCHITECTURE.md)
- [API Reference](./docs/API.md)
- [Deployment Guide](./docs/DEPLOYMENT.md)

---

## Running Tests (via Docker)

```bash
# Backend Lint & Pytest
docker compose build
docker run --rm -v "$(pwd)/backend:/app" gamingcafe-app:latest sh -c "ruff check app tests && pytest -v"

# Frontend Typecheck & Vitest
docker build --target frontend-builder -t ps-cafe-frontend-test .
docker run --rm ps-cafe-frontend-test sh -c "npx tsc --noEmit && npm test"
```
