"""ORM model registry."""

from app.models.core import AuditLog, Tenant, User
from app.models.finance import Customer, CustomerTransaction, Expense, Shift
from app.models.gaming import Device, Session, SessionSegment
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
    "Expense",
    "InventoryItem",
    "MenuCategory",
    "MenuItem",
    "Order",
    "OrderItem",
    "RecipeIngredient",
    "Session",
    "SessionSegment",
    "Shift",
    "StockMovement",
    "Tenant",
    "User",
]
