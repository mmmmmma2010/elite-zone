# Entity Relationship Diagram (ERD) — PS-Cafe-Pro v2.0

The database contains **29 entities across 6 functional domains**, stored in PostgreSQL 16 via SQLAlchemy 2.0 ORM models and Alembic migrations (`0001` → `0002` → `0003`).

```mermaid
erDiagram
    Tenant ||--|| TenantSettings : configures
    Tenant ||--o{ User : employs
    Tenant ||--o{ DeviceType : defines
    Tenant ||--o{ Device : owns
    Tenant ||--o{ Promotion : schedules
    Tenant ||--o{ RewardRule : offers
    Tenant ||--o{ Session : hosts
    Tenant ||--o{ Shift : runs
    Tenant ||--o{ MenuCategory : organizes
    Tenant ||--o{ MenuItem : sells
    Tenant ||--o{ InventoryItem : stocks
    Tenant ||--o{ Customer : registers
    Tenant ||--o{ Invoice : issues
    Tenant ||--o{ FinanceTransaction : tracks
    Tenant ||--o{ AuditLog : audits
    Tenant ||--o{ OfflineTerminal : registers
    Tenant ||--o{ Subscription : holds
    Tenant ||--o{ SubscriptionRequest : submits
    Tenant ||--o{ PlatformAlert : raises

    DeviceType ||--o{ Device : classifies
    Device ||--o{ DevicePriceHistory : tracks
    Device ||--o{ Session : occupies
    Session ||--o{ SessionSegment : contains
    Session ||--o{ Order : accumulates

    MenuCategory ||--o{ MenuItem : groups
    MenuItem ||--o{ RecipeIngredient : uses
    InventoryItem ||--o{ RecipeIngredient : consumed_by
    InventoryItem ||--o{ StockMovement : logs
    MenuItem ||--o{ StockMovement : logs
    Order ||--o{ OrderItem : includes
    MenuItem ||--o{ OrderItem : ordered_as

    Shift ||--o{ Session : settles
    Shift ||--o{ Order : settles
    Shift ||--o{ Expense : records
    Shift ||--o{ FinanceTransaction : includes
    Shift ||--o{ Invoice : groups
    Invoice ||--o{ InvoicePayment : split_across
    Customer ||--o{ CustomerTransaction : maintains

    Plan ||--o{ Subscription : activates
    Plan ||--o{ SubscriptionRequest : requested_for
```

## Domain Breakdown (29 Tables)

1. **Core & Security (4):** `tenants`, `tenant_settings`, `users` (`permissions_json`, `token_version`), `audit_logs`.
2. **Gaming & Pricing (7):** `device_types`, `devices` (`qr_token`, `supports_matches`), `device_price_history`, `promotions`, `reward_rules`, `sessions` (`transferred_from_device_id`, `reward_redeemed_json`), `session_segments`.
3. **Cafeteria & Inventory (7):** `menu_categories`, `menu_items` (`made_to_order`, `stock_qty`, `min_stock_threshold`), `inventory_items`, `recipe_ingredients`, `stock_movements` (raw materials & packaged items), `orders` (`pending`/`confirmed`/`rejected`/`voided`), `order_items`.
4. **Billing, Shifts, Treasury & Customers (7):** `shifts`, `expenses`, `finance_transactions` (`INCOME`/`EXPENSE`), `invoices` (`SES-`/`CAF-`, service charge, round-to-5), `invoice_payments` (`cash`/`card`/`wallet`/`instapay`/`credit`), `customers` (`archived_at`), `customer_transactions`.
5. **Offline Sync (1):** `offline_terminals` (`terminal_id`, `is_primary`, `last_sync_at`).
6. **SaaS Platform (6):** `plans`, `subscriptions`, `subscription_requests`, `platform_payment_methods`, `platform_announcements`, `platform_alerts`.
