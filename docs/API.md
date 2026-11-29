# API Reference — PS-Cafe-Pro v2.0

All endpoints are served under `/api/v1` (with compatibility aliases where noted). Authenticated routes require an HttpOnly `access_token` cookie or `Authorization: Bearer <token>`.

## 1. Auth & Users
- `POST /api/v1/auth/login` — Login by `username` or `email` + password (rate-limited).
- `POST /api/v1/auth/refresh` — Re-issue token & return current `AuthResponse`.
- `POST /api/v1/auth/logout` — Clear auth cookie.
- `GET /api/v1/auth/me` — Current user, 10 permissions, tenant settings, active shift, and impersonation flag.
- `POST /api/v1/auth/change-password` — Update password and increment `token_version`.
- `GET / POST / PATCH /api/v1/users` — Manage staff accounts and assign 10 granular permissions (`staff` permission).

## 2. Settings & Sensitive Data Management
- `GET / PATCH /api/v1/settings/tenant` — Configure cafe name, currency/symbol, timezone, `roundingMinutes`, `roundToNearest5`, `discountEnabled`, `serviceEnabled`/`serviceType`/`serviceValue`, printing (`paperSize` `58MM|80MM|A4`, `copies`, `autoPrint`, `receiptHeader`, `receiptFooter`).
- `GET /api/v1/data/backup` — Export full tenant snapshot JSON.
- `POST /api/v1/data/import/preview` & `POST /api/v1/data/import` — Preview or restore tenant JSON without overwriting owner credentials.
- `POST /api/v1/data/cleanup-90d` — Prune old closed logs/records beyond 90 days.
- `POST /api/v1/data/wipe-billing` — Clear invoices, sessions, orders, shifts (`confirmation: "WIPE BILLING"`).
- `POST /api/v1/data/factory-reset` — Reset tenant data cleanly (`confirmation: "FACTORY RESET"`).

## 3. Devices, Types, Promotions & Rewards
- `GET / POST /api/v1/device-types` & `DELETE /api/v1/device-types/{id}` — List 17 seeded + custom device types.
- `GET / POST / PATCH / api/v1/devices` & `DELETE /api/v1/devices/{id}` — Manage stations (delete or archive safely if historical sessions exist; rate updates append `DevicePriceHistory`).
- `GET /api/v1/devices/{id}/price-history` — Rate change audit trail.
- `POST /api/v1/devices/{id}/qr/regenerate` — Rotate `qr_token`.
- `GET / POST / PATCH / DELETE /api/v1/promotions` — Time-window hourly discounts (`PERCENTAGE` / `FIXED_HOURLY_PRICE`).
- `GET / POST / PATCH / DELETE /api/v1/rewards` — Loyalty rules (`FREE_TIME` / `FREE_DRINK`).

## 4. Sessions
- `POST /api/v1/sessions/start` — Open Time, Timed, or Match session.
- `POST /api/v1/sessions/{id}/extend` — Add `extra_minutes` to timed session.
- `POST /api/v1/sessions/{id}/attach-customer` — Link customer mid-session.
- `POST /api/v1/sessions/{id}/redeem-reward` — Apply earned `RewardRule`.
- `POST /api/v1/sessions/{id}/switch-mode` (`single` / `multi`), `/add-match`, `/pause`, `/resume`, `/transfer`.
- `POST /api/v1/sessions/{id}/checkout` — Discount + service charge + round-to-5 + split `payments` (`cash`, `card`, `wallet`, `instapay`, `credit`) generating `SES-` `Invoice`.

## 5. POS, Pending QR Orders & Inventory
- `GET /api/v1/public/qr/{qr_token}` & `POST /api/v1/public/qr/{qr_token}/orders` — Guest menu, live session bill, and `pending` QR order creation.
- `GET /api/v1/orders` (supports `status_filter=pending`), `POST /api/v1/orders` (takeaway creates `CAF-` invoice; session adds to bill), `POST /api/v1/orders/{id}/confirm`, `POST /api/v1/orders/{id}/reject`, `POST /api/v1/orders/{id}/void`.
- `GET / POST / DELETE /api/v1/categories`, `GET / POST / PATCH /api/v1/menu` (`made_to_order`, `stock_qty`, recipes).
- `GET / POST / PATCH /api/v1/inventory`, `POST /api/v1/inventory/{id}/adjust`, `GET /api/v1/stock/shortages`, `GET /api/v1/stock/movements`.

## 6. Shifts, Treasury, Customers & Reports
- `GET /api/v1/shifts/current`, `/shifts/history`, `POST /api/v1/shifts/open`, `POST /api/v1/shifts/close`, `GET /api/v1/shifts/{id}/x-report` (`cash_breakdown` includes `credit_topups`, `debt_created`, `debt_settled`).
- `GET / POST /api/v1/expenses`.
- `GET / POST /api/v1/finance/transactions` (`INCOME` / `EXPENSE`, `from_date` / `to_date` / `employee_id`), `GET /api/v1/finance/balance`.
- `GET / POST /api/v1/customers` (`?include_archived=true`), `/pay`, `/ledger`, `/archive`, `/restore`.
- `GET /api/v1/invoices` (`shift_id`, `payment_method`, `from_date`, `to_date`, `search`), `GET /api/v1/invoices/{id}` (full session segments & cafeteria line items), `POST /api/v1/invoices/{id}/cancel`.
- `GET /api/v1/reports/summary`, `/devices`, `/product-profitability`, `/product-profitability.csv`, `/purchase-needs`, `/purchase-needs.csv`, `/audit` (`search`, `action`, `from_date`, `to_date`, `offset`), `/export.csv`, `/export.xlsx`.

## 7. Offline & SaaS Platform
- `GET /api/v1/health`, `GET /api/v1/health/offline-probe`, `GET / POST /api/v1/offline/terminals`, `POST /api/v1/offline/sync`.
- Tenant subscriptions: `GET /api/v1/subscriptions/plans`, `/current`, `/payment-methods`, `GET / POST /api/v1/subscriptions/requests`, `POST /api/v1/subscriptions/requests/{id}/proof`.
- Platform Super-Admin (`super_admin` role): `GET /api/v1/platform/dashboard`, `GET / POST /api/v1/platform/tenants`, `POST /api/v1/platform/impersonate/{id}`, `POST /api/v1/platform/exit-impersonation`, `GET / POST /api/v1/platform/plans`, `/subscription-requests/{id}/approve|reject`, `/payment-methods`, `/announcements`, `/alerts`, `/offline-terminals`.
