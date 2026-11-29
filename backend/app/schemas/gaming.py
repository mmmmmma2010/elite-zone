"""Pydantic schemas for device types, gaming stations, price history, promotions, rewards, and split checkout."""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

DeviceStatus = Literal["available", "occupied", "maintenance", "offline"]
BillingMode = Literal["open", "timed", "match"]
PlayerMode = Literal["single", "multi"]
PaymentMethod = Literal["cash", "wallet", "card", "instapay", "credit"]


class DeviceTypeOut(BaseModel):
    id: str
    tenant_id: str | None
    name: str
    icon: str
    color: str
    is_system: bool

    model_config = {"from_attributes": True}


class DeviceTypeCreate(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    icon: str = Field(default="Gamepad2", max_length=40)
    color: str = Field(default="cyan", max_length=24)


class DevicePriceHistoryOut(BaseModel):
    id: str
    device_id: str
    single_rate: Decimal
    multi_rate: Decimal
    changed_by_id: str
    created_at: datetime

    model_config = {"from_attributes": True}


class DeviceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    device_type: str = Field(min_length=1, max_length=40)
    device_type_id: str | None = None
    rate_single: Decimal = Field(ge=0)
    rate_multi: Decimal = Field(ge=0)
    rate_match: Decimal = Field(ge=0, default=Decimal("0.00"))
    supports_matches: bool = True
    sort_order: int = 0


class DeviceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    device_type: str | None = Field(default=None, min_length=1, max_length=40)
    device_type_id: str | None = None
    rate_single: Decimal | None = Field(default=None, ge=0)
    rate_multi: Decimal | None = Field(default=None, ge=0)
    rate_match: Decimal | None = Field(default=None, ge=0)
    supports_matches: bool | None = None
    status: Literal["available", "maintenance", "offline"] | None = None
    sort_order: int | None = None


class SessionSegmentOut(BaseModel):
    id: str
    device_id: str
    device_name: str | None = None
    mode: Literal["single", "multi", "match"]
    rate_applied: Decimal
    match_count: int
    started_at: datetime
    ended_at: datetime | None
    subtotal: Decimal


class SessionOrderItemOut(BaseModel):
    id: str
    menu_item_id: str
    item_name_snapshot: str
    qty: int
    unit_price: Decimal
    line_total: Decimal


class SessionOrderOut(BaseModel):
    id: str
    status: str
    source: str = "staff"
    customer_note: str | None = None
    total_amount: Decimal
    created_at: datetime
    items: list[SessionOrderItemOut]


class InvoicePaymentOut(BaseModel):
    method: str
    amount: Decimal


class SessionDetailOut(BaseModel):
    id: str
    device_id: str
    device_name: str
    transferred_from_device_id: str | None = None
    shift_id: str
    customer_id: str | None
    billing_mode: BillingMode
    planned_minutes: int | None
    started_at: datetime
    paused_at: datetime | None
    ended_at: datetime | None
    status: Literal["active", "paused", "closed"]
    current_mode: Literal["single", "multi", "match"]
    gaming_total: Decimal
    orders_total: Decimal
    discount_amount: Decimal
    service_charge: Decimal = Decimal("0.00")
    rounding_adjustment: Decimal = Decimal("0.00")
    grand_total: Decimal
    discount_reason: str | None = None
    payment_method: str | None = None
    invoice_number: str | None = None
    payments: list[InvoicePaymentOut] = Field(default_factory=list)
    reward_redeemed: list[dict] = Field(default_factory=list)
    segments: list[SessionSegmentOut]
    orders: list[SessionOrderOut]


class DeviceFloorOut(BaseModel):
    id: str
    name: str
    device_type: str
    device_type_id: str | None = None
    rate_single: Decimal
    rate_multi: Decimal
    rate_match: Decimal
    supports_matches: bool = True
    status: str
    qr_token: str
    sort_order: int
    active_promotion_name: str | None = None
    active_session: SessionDetailOut | None = None


class StartSessionRequest(BaseModel):
    device_id: str
    billing_mode: BillingMode = "open"
    player_mode: PlayerMode = "single"
    planned_minutes: int | None = Field(default=None, ge=1, le=1440)
    customer_id: str | None = None


class ExtendSessionRequest(BaseModel):
    extra_minutes: int = Field(ge=1, le=720)


class AttachCustomerRequest(BaseModel):
    customer_id: str | None = None


class RedeemRewardRequest(BaseModel):
    reward_rule_id: str


class SwitchModeRequest(BaseModel):
    mode: PlayerMode


class AddMatchRequest(BaseModel):
    count: int = Field(default=1, ge=1, le=50)


class PauseSessionRequest(BaseModel):
    reason: str | None = None


class TransferSessionRequest(BaseModel):
    target_device_id: str


class PaymentLineIn(BaseModel):
    method: PaymentMethod
    amount: Decimal = Field(gt=0)


class CheckoutSessionRequest(BaseModel):
    payment_method: PaymentMethod | None = None
    payments: list[PaymentLineIn] | None = None
    discount_type: Literal["FIXED", "PERCENTAGE"] = "FIXED"
    discount_value: Decimal = Field(default=Decimal("0.00"), ge=0)
    discount_amount: Decimal | None = Field(default=None, ge=0)
    discount_reason: str | None = None
    apply_service: bool = False
    customer_id: str | None = None


class PromotionCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    promo_type: Literal["PERCENTAGE", "FIXED_HOURLY_PRICE"]
    value: Decimal = Field(ge=0)
    target_scope: Literal["ALL_HOURLY", "DEVICE_TYPE", "DEVICE"] = "ALL_HOURLY"
    target_id: str | None = None
    starts_at: datetime
    ends_at: datetime
    is_active: bool = True


class PromotionUpdate(BaseModel):
    name: str | None = None
    promo_type: Literal["PERCENTAGE", "FIXED_HOURLY_PRICE"] | None = None
    value: Decimal | None = Field(default=None, ge=0)
    target_scope: Literal["ALL_HOURLY", "DEVICE_TYPE", "DEVICE"] | None = None
    target_id: str | None = None
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    is_active: bool | None = None


class PromotionOut(BaseModel):
    id: str
    tenant_id: str
    name: str
    promo_type: str
    value: Decimal
    target_scope: str
    target_id: str | None
    starts_at: datetime
    ends_at: datetime
    is_active: bool

    model_config = {"from_attributes": True}


class RewardRuleCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    reward_type: Literal["FREE_TIME", "FREE_DRINK"]
    threshold_minutes: int = Field(default=120, ge=1)
    free_minutes: int | None = Field(default=None, ge=1)
    product_id: str | None = None
    is_active: bool = True


class RewardRuleUpdate(BaseModel):
    name: str | None = None
    reward_type: Literal["FREE_TIME", "FREE_DRINK"] | None = None
    threshold_minutes: int | None = Field(default=None, ge=1)
    free_minutes: int | None = Field(default=None, ge=1)
    product_id: str | None = None
    is_active: bool | None = None


class RewardRuleOut(BaseModel):
    id: str
    tenant_id: str
    name: str
    reward_type: str
    threshold_minutes: int
    free_minutes: int | None
    product_id: str | None
    is_active: bool

    model_config = {"from_attributes": True}
