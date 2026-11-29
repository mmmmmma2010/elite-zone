# System Architecture — PS-Cafe-Pro v2.0

## 1. High-Level Stack (Preserved)
- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS (Arabic RTL + English LTR), Lucide icons, PWA `manifest.webmanifest`, QR rendering (`qrcode.react`).
- **Backend**: FastAPI (Python 3.12), SQLAlchemy 2.0 ORM, Pydantic v2 schemas, Alembic migrations, `openpyxl` (`.xlsx` workbook export).
- **Database**: PostgreSQL 16 (production / Docker Compose) and SQLite 3 (fast local Pytest runs).
- **Real-time**: Native FastAPI WebSockets (`/ws/floor`) scoped by `effective_tenant_id`.

```mermaid
flowchart LR
    Browser["Staff PWA (RTL/LTR + Ctrl+K)"] -->|"HTTP/WS + JWT Cookie"| API["FastAPI Backend"]
    Guest["Guest Mobile (/order/:token or /menu/:token)"] -->|"Public QR API"| API
    API -->|"SQLAlchemy 2.0 + Alembic"| PG["PostgreSQL 16 (29 Tables)"]
    API -->|"Excel / CSV"| Export["openpyxl / CSV Stream"]
    API -->|"Live Events"| WS["Tenant WebSocket Hub"]
```

---

## 2. Authentication, Permissions & Security
- **JWT + HttpOnly Cookie (`access_token`)**: Embeds `sub`, `tenant_id`, `role`, `tv` (`token_version`), and optional `impersonated_by`.
- **Session Revocation (`token_version`)**: Changing password increments `User.token_version`, invalidating prior cookies/tokens.
- **10 Granular Staff Permissions**: Checked via `require_permission(...)` while `owner` / `admin` / `super_admin` bypass tenant permission gates cleanly.
- **Impersonation**: `super_admin` can switch into any tenant (`impersonated_by` claim) and restore back via `/api/v1/platform/exit-impersonation`.
- **Hardening**: Per-IP login rate limiter (`429` on brute force) and security response headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`).

---

## 3. Segmented Billing, Promotions & Split Invoices
1. **Live Gaming Calculation (`services/billing.py`)**:
   - Sums paused-excluded duration per `SessionSegment` (`single` / `multi` / `match`).
   - Rounds open-time duration according to `TenantSettings.rounding_minutes`.
   - Applies active `Promotion` windows (`PERCENTAGE` or `FIXED_HOURLY_PRICE`) strictly to hourly segments (never Per-Match).
2. **Checkout Pipeline**:
   - Computes `gaming_total + orders_total - discount_amount` (discount gated by `apply_discounts` and `discount_enabled`).
   - Applies optional `service_charge` (`PERCENTAGE` or `FIXED`).
   - Applies optional `round_to_nearest_5` upward adjustment (`CEIL(x / 5) * 5`).
   - Validates `sum(payments) == final_total` across `cash`, `card`, `wallet`, `instapay`, and `credit` (linked customer required for `credit`).
   - Generates `SES-YYYYMMDD-NNNN` `Invoice` + `InvoicePayment` rows and broadcasts `floor_updated`.

---

## 4. Pending QR Queue & Dual Inventory Deduction
- Public QR endpoints (`GET/POST /api/v1/public/qr/{token}`) allow guests on an active station to view menu & live bill and place `pending` orders without authentication.
- Staff receive WebSocket `qr_order_created` + chime and either **Confirm** (runs `deduct_inventory_for_items` atomically for both `made_to_order` recipes and packaged `MenuItem.stock_qty`) or **Reject**.

---

## 5. Offline Probe & SaaS Multi-Tenancy
- Frontend polls `GET /api/v1/health/offline-probe` every 30s and listens to `navigator.onLine` events to surface `Online` / `Checking...` / `Offline`.
- Primary terminals register via `/api/v1/offline/terminals` and push queued operations idempotently to `/api/v1/offline/sync`.
