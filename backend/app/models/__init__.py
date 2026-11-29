"""ORM model registry (29 entities across 6 domains)."""

from app.models.core import AuditLog, Tenant, TenantSettings, User
from app.models.finance import (
    Customer,
    CustomerTransaction,
    Expense,
    FinanceTransaction,
    Invoice,
    InvoicePayment,
    Shift,
)
from app.models.gaming import (
    Device,
    DevicePriceHistory,
    DeviceType,
    Promotion,
    RewardRule,
    Session,
    SessionSegment,
)
from app.models.platform import (
    OfflineTerminal,
    Plan,
    PlatformAlert,
    PlatformAnnouncement,
    PlatformPaymentMethod,
    Subscription,
    SubscriptionRequest,
)
from app.models.pos import (
    InventoryItem,
    MenuCategory,
    MenuItem,
    Order,
    OrderItem,
    RecipeIngredient,
    StockMovement,
)

__all__ = [
    "AuditLog",
    "Customer",
    "CustomerTransaction",
    "Device",
    "DevicePriceHistory",
    "DeviceType",
    "Expense",
    "FinanceTransaction",
    "InventoryItem",
    "Invoice",
    "InvoicePayment",
    "MenuCategory",
    "MenuItem",
    "OfflineTerminal",
    "Order",
    "OrderItem",
    "Plan",
    "PlatformAlert",
    "PlatformAnnouncement",
    "PlatformPaymentMethod",
    "Promotion",
    "RecipeIngredient",
    "RewardRule",
    "Session",
    "SessionSegment",
    "Shift",
    "StockMovement",
    "Subscription",
    "SubscriptionRequest",
    "Tenant",
    "TenantSettings",
    "User",
]
