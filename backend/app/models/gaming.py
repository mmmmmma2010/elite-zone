"""Gaming device types, stations, price history, sessions, promotions, and rewards."""

import secrets
from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.core import new_uuid, utcnow

if TYPE_CHECKING:
    from app.models.pos import Order


def new_qr_token() -> str:
    return secrets.token_urlsafe(16)


class DeviceType(Base):
    __tablename__ = "device_types"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("tenants.id"), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    icon: Mapped[str] = mapped_column(String(40), nullable=False, default="Gamepad2")
    color: Mapped[str] = mapped_column(String(24), nullable=False, default="cyan")
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class Device(Base):
    __tablename__ = "devices"
    __table_args__ = (UniqueConstraint("tenant_id", "name", name="uq_devices_tenant_name"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id"), nullable=False, index=True)
    device_type_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("device_types.id"), nullable=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    device_type: Mapped[str] = mapped_column(String(40), nullable=False)
    rate_single: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    rate_multi: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    rate_match: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    supports_matches: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="available")  # available|occupied|maintenance|offline
    qr_token: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True, default=new_qr_token)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class DevicePriceHistory(Base):
    __tablename__ = "device_price_history"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    device_id: Mapped[str] = mapped_column(String(36), ForeignKey("devices.id"), nullable=False, index=True)
    single_rate: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    multi_rate: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    changed_by_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class Session(Base):
    __tablename__ = "sessions"
    __table_args__ = (
        Index("ix_sessions_tenant_status", "tenant_id", "status"),
        Index("ix_sessions_shift_id", "shift_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id"), nullable=False)
    device_id: Mapped[str] = mapped_column(String(36), ForeignKey("devices.id"), nullable=False)
    transferred_from_device_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("devices.id"), nullable=True)
    shift_id: Mapped[str] = mapped_column(String(36), ForeignKey("shifts.id"), nullable=False)
    opened_by: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    closed_by: Mapped[str | None] = mapped_column(String(36), ForeignKey("users.id"), nullable=True)
    customer_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("customers.id"), nullable=True)

    billing_mode: Mapped[str] = mapped_column(String(20), nullable=False)  # open | timed | match
    planned_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    paused_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")  # active | paused | closed

    gaming_total: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    orders_total: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    discount_amount: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    grand_total: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    discount_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    payment_method: Mapped[str | None] = mapped_column(String(20), nullable=True)
    reward_redeemed_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")

    device: Mapped["Device"] = relationship(foreign_keys=[device_id])
    segments: Mapped[list["SessionSegment"]] = relationship(
        back_populates="session",
        order_by="SessionSegment.started_at",
        cascade="all, delete-orphan",
    )
    orders: Mapped[list["Order"]] = relationship(  # type: ignore[name-defined]
        back_populates="session",
        order_by="Order.created_at",
    )


class SessionSegment(Base):
    __tablename__ = "session_segments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    session_id: Mapped[str] = mapped_column(String(36), ForeignKey("sessions.id"), nullable=False, index=True)
    device_id: Mapped[str] = mapped_column(String(36), ForeignKey("devices.id"), nullable=False)
    mode: Mapped[str] = mapped_column(String(20), nullable=False)  # single | multi | match
    rate_applied: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    match_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    subtotal: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))

    session: Mapped["Session"] = relationship(back_populates="segments")
    device: Mapped["Device"] = relationship()


class Promotion(Base):
    __tablename__ = "promotions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    promo_type: Mapped[str] = mapped_column(String(24), nullable=False)  # PERCENTAGE | FIXED_HOURLY_PRICE
    value: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    target_scope: Mapped[str] = mapped_column(String(24), nullable=False, default="ALL_HOURLY")  # ALL_HOURLY | DEVICE_TYPE | DEVICE
    target_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class RewardRule(Base):
    __tablename__ = "reward_rules"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    reward_type: Mapped[str] = mapped_column(String(24), nullable=False)  # FREE_TIME | FREE_DRINK
    threshold_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=120)
    free_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    product_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("menu_items.id"), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
