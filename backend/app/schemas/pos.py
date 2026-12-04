"""Pydantic schemas for cafeteria categories, products, recipes, raw materials, stock movements, and POS/QR orders."""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.gaming import PaymentLineIn


class RecipeIngredientIn(BaseModel):
    inventory_item_id: str
    qty_required: Decimal = Field(gt=0)


class RecipeIngredientOut(BaseModel):
    inventory_item_id: str
    name_ar: str
    name_en: str
    unit: str
    qty_required: Decimal
    unit_cost: Decimal


class MenuCategoryOut(BaseModel):
    id: str
    name_ar: str
    name_en: str
    sort_order: int

    model_config = {"from_attributes": True}


class MenuCategoryCreate(BaseModel):
    name_ar: str = Field(min_length=1, max_length=80)
    name_en: str = Field(min_length=1, max_length=80)
    sort_order: int = 0


class MenuItemOut(BaseModel):
    id: str
    category_id: str
    name_ar: str
    name_en: str
    price: Decimal
    unit_cogs: Decimal
    profit_margin: Decimal
    made_to_order: bool = False
    stock_qty: int = 50
    min_stock_threshold: int = 5
    stock_status: str = "IN_STOCK"
    image_url: str | None = None
    is_active: bool
    recipe_ingredients: list[RecipeIngredientOut]


class MenuCatalogOut(BaseModel):
    categories: list[MenuCategoryOut]
    items: list[MenuItemOut]


class MenuItemCreate(BaseModel):
    category_id: str
    name_ar: str = Field(min_length=1, max_length=100)
    name_en: str = Field(min_length=1, max_length=100)
    price: Decimal = Field(ge=0)
    made_to_order: bool = False
    stock_qty: int = Field(default=50, ge=0)
    min_stock_threshold: int = Field(default=5, ge=0)
    image_url: str | None = None
    is_active: bool = True
    recipe_ingredients: list[RecipeIngredientIn] = Field(default_factory=list)


class MenuItemUpdate(BaseModel):
    category_id: str | None = None
    name_ar: str | None = Field(default=None, min_length=1, max_length=100)
    name_en: str | None = Field(default=None, min_length=1, max_length=100)
    price: Decimal | None = Field(default=None, ge=0)
    made_to_order: bool | None = None
    stock_qty: int | None = Field(default=None, ge=0)
    min_stock_threshold: int | None = Field(default=None, ge=0)
    image_url: str | None = None
    is_active: bool | None = None
    recipe_ingredients: list[RecipeIngredientIn] | None = None


class InventoryItemOut(BaseModel):
    id: str
    name_ar: str
    name_en: str
    unit: Literal["pcs", "g", "ml", "kg", "l"]
    current_qty: Decimal
    min_threshold: Decimal
    unit_cost: Decimal
    is_active: bool = True
    is_low_stock: bool
    updated_at: datetime


class InventoryItemCreate(BaseModel):
    name_ar: str = Field(min_length=1, max_length=100)
    name_en: str = Field(min_length=1, max_length=100)
    unit: Literal["pcs", "g", "ml", "kg", "l"]
    current_qty: Decimal = Field(default=Decimal("0.00"), ge=0)
    min_threshold: Decimal = Field(default=Decimal("0.00"), ge=0)
    unit_cost: Decimal = Field(default=Decimal("0.00"), ge=0)


class InventoryItemUpdate(BaseModel):
    name_ar: str | None = None
    name_en: str | None = None
    min_threshold: Decimal | None = Field(default=None, ge=0)
    unit_cost: Decimal | None = Field(default=None, ge=0)
    is_active: bool | None = None


class InventoryAdjustRequest(BaseModel):
    movement_type: Literal["purchase", "adjustment"]
    qty_delta: Decimal | None = None
    actual_qty: Decimal | None = Field(default=None, ge=0)
    new_unit_cost: Decimal | None = Field(default=None, ge=0)
    reason: str = Field(min_length=2, max_length=500)


class StockMovementOut(BaseModel):
    id: str
    inventory_item_id: str | None
    menu_item_id: str | None
    item_name: str
    movement_type: str
    qty_delta: Decimal
    unit_cost: Decimal
    reference_id: str | None
    reason: str | None
    created_at: datetime


class StockShortagesOut(BaseModel):
    products: list[MenuItemOut]
    raw_materials: list[InventoryItemOut]


class OrderItemIn(BaseModel):
    menu_item_id: str
    qty: int = Field(ge=1, le=100)


class CreateOrderRequest(BaseModel):
    order_type: Literal["session", "takeaway"]
    session_id: str | None = None
    customer_id: str | None = None
    payment_method: Literal["cash", "wallet", "card", "instapay", "credit"] | None = None
    payments: list[PaymentLineIn] | None = None
    discount_type: Literal["FIXED", "PERCENTAGE"] = "FIXED"
    discount_value: Decimal = Field(default=Decimal("0.00"), ge=0)
    discount_reason: str | None = None
    apply_service: bool = False
    idempotency_key: str | None = Field(default=None, min_length=4, max_length=128)
    items: list[OrderItemIn] = Field(min_length=1)


class OrderItemOut(BaseModel):
    id: str
    menu_item_id: str
    item_name_snapshot: str
    qty: int
    unit_price: Decimal
    unit_cogs: Decimal
    line_total: Decimal


class OrderOut(BaseModel):
    id: str
    shift_id: str
    session_id: str | None
    device_name: str | None = None
    idempotency_key: str
    order_type: str
    source: str = "staff"
    customer_note: str | None = None
    payment_method: str | None
    invoice_number: str | None = None
    status: str
    total_amount: Decimal
    total_cogs: Decimal
    void_reason: str | None
    created_at: datetime
    items: list[OrderItemOut]
    low_stock_alerts: list[dict] = Field(default_factory=list)


class VoidOrderRequest(BaseModel):
    reason: str = Field(min_length=2, max_length=500)


class PublicMenuItemOut(BaseModel):
    id: str
    category_id: str
    name_ar: str
    name_en: str
    price: Decimal
    made_to_order: bool = False
    stock_status: str = "IN_STOCK"


class PublicOrderItemOut(BaseModel):
    id: str
    menu_item_id: str
    item_name_snapshot: str
    qty: int
    unit_price: Decimal
    line_total: Decimal


class PublicSessionOrderOut(BaseModel):
    id: str
    status: str
    source: str
    customer_note: str | None
    total_amount: Decimal
    created_at: datetime
    items: list[PublicOrderItemOut]


class PublicQrContextOut(BaseModel):
    cafe_name: str
    currency: str
    device_id: str
    device_name: str
    device_type: str
    has_active_session: bool
    session_status: str | None = None
    started_at: datetime | None = None
    gaming_total: Decimal = Decimal("0.00")
    orders_total: Decimal = Decimal("0.00")
    grand_total: Decimal = Decimal("0.00")
    categories: list[MenuCategoryOut]
    items: list[PublicMenuItemOut]
    session_orders: list[PublicSessionOrderOut]


class PublicOrderItemIn(BaseModel):
    menu_item_id: str
    qty: int = Field(ge=1, le=20)


class PublicQrOrderRequest(BaseModel):
    items: list[PublicOrderItemIn] = Field(min_length=1)
    customer_note: str | None = Field(default=None, max_length=250)
    idempotency_key: str | None = Field(default=None, min_length=4, max_length=128)
