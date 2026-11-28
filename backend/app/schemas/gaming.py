"""Pydantic schemas for gaming devices, live floor view, and sessions."""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

DeviceType = Literal["PS5", "PS4", "VIP", "PC", "BILLIARDS"]
DeviceStatus = Literal["available", "occupied", "maintenance"]
BillingMode = Literal["open", "timed", "match"]
PlayerMode = Literal["single", "multi"]
PaymentMethod = Literal["cash", "wallet", "card", "credit"]


class DeviceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    device_type: DeviceType
    rate_single: Decimal = Field(ge=0)
    rate_multi: Decimal = Field(ge=0)
    rate_match: Decimal = Field(ge=0)
    sort_order: int = 0


class DeviceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    device_type: DeviceType | None = None
    rate_single: Decimal | None = Field(default=None, ge=0)
    rate_multi: Decimal | None = Field(default=None, ge=0)
    rate_match: Decimal | None = Field(default=None, ge=0)
    status: Literal["available", "maintenance"] | None = None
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


class SessionDetailOut(BaseModel):
    id: str
    device_id: str
    device_name: str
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
    grand_total: Decimal
    discount_reason: str | None = None
    payment_method: str | None = None
    segments: list[SessionSegmentOut]
    orders: list[SessionOrderOut]


class DeviceFloorOut(BaseModel):
    id: str
    name: str
    device_type: str
    rate_single: Decimal
    rate_multi: Decimal
    rate_match: Decimal
    status: str
    qr_token: str
    sort_order: int
    active_session: SessionDetailOut | None = None


class StartSessionRequest(BaseModel):
    device_id: str
    billing_mode: BillingMode = "open"
    player_mode: PlayerMode = "single"
    planned_minutes: int | None = Field(default=None, ge=1, le=1440)
    customer_id: str | None = None


class SwitchModeRequest(BaseModel):
    mode: PlayerMode


class AddMatchRequest(BaseModel):
    count: int = Field(default=1, ge=1, le=50)


class PauseSessionRequest(BaseModel):
    reason: str | None = None


class TransferSessionRequest(BaseModel):
    target_device_id: str


class CheckoutSessionRequest(BaseModel):
    payment_method: PaymentMethod
    discount_amount: Decimal = Field(default=Decimal("0.00"), ge=0)
    discount_reason: str | None = None
    customer_id: str | None = None
