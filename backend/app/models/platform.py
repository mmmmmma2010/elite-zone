"""Platform SaaS plans, subscriptions, InstaPay proof requests, announcements, alerts, and offline terminals."""

from datetime import datetime
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.core import new_uuid, utcnow


class Plan(Base):
    __tablename__ = "plans"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    code: Mapped[str] = mapped_column(String(40), nullable=False, unique=True)
    name_en: Mapped[str] = mapped_column(String(80), nullable=False)
    name_ar: Mapped[str] = mapped_column(String(80), nullable=False)
    price: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    list_price: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    interval: Mapped[str] = mapped_column(String(20), nullable=False)  # MONTHLY | YEARLY | LIFETIME
    interval_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    features_en_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    features_ar_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    badge_en: Mapped[str | None] = mapped_column(String(60), nullable=True)
    badge_ar: Mapped[str | None] = mapped_column(String(60), nullable=True)
    is_featured: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_public: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Subscription(Base):
    __tablename__ = "subscriptions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id"), nullable=False, index=True)
    plan_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("plans.id"), nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="TRIAL")  # TRIAL | ACTIVE | EXPIRED | CANCELLED | LEGACY_PAID
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    price_at_activation: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    plan: Mapped["Plan | None"] = relationship()


class SubscriptionRequest(Base):
    __tablename__ = "subscription_requests"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id"), nullable=False, index=True)
    plan_id: Mapped[str] = mapped_column(String(36), ForeignKey("plans.id"), nullable=False)
    price_at_request: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="PENDING")  # PENDING | UNDER_REVIEW | APPROVED | REJECTED | CANCELLED
    proof_reference: Mapped[str | None] = mapped_column(String(120), nullable=True)
    payment_proof_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("users.id"), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    plan: Mapped["Plan"] = relationship()


class PlatformPaymentMethod(Base):
    __tablename__ = "platform_payment_methods"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    account_name_en: Mapped[str] = mapped_column(String(100), nullable=False)
    account_name_ar: Mapped[str] = mapped_column(String(100), nullable=False)
    account_number: Mapped[str] = mapped_column(String(120), nullable=False)
    instructions_en: Mapped[str] = mapped_column(Text, nullable=False, default="")
    instructions_ar: Mapped[str] = mapped_column(Text, nullable=False, default="")
    badge_en: Mapped[str | None] = mapped_column(String(40), nullable=True)
    badge_ar: Mapped[str | None] = mapped_column(String(40), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class PlatformAnnouncement(Base):
    __tablename__ = "platform_announcements"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    audience: Mapped[str] = mapped_column(String(24), nullable=False, default="ALL")  # ALL | TRIAL | ACTIVE | EXPIRED
    title_en: Mapped[str] = mapped_column(String(140), nullable=False)
    title_ar: Mapped[str] = mapped_column(String(140), nullable=False)
    body_en: Mapped[str] = mapped_column(Text, nullable=False)
    body_ar: Mapped[str] = mapped_column(Text, nullable=False)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class PlatformAlert(Base):
    __tablename__ = "platform_alerts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("tenants.id"), nullable=True, index=True)
    severity: Mapped[str] = mapped_column(String(20), nullable=False, default="attention")  # critical | attention | info
    message: Mapped[str] = mapped_column(Text, nullable=False)
    is_resolved: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class OfflineTerminal(Base):
    __tablename__ = "offline_terminals"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    terminal_id: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False, default="Primary Counter Terminal")
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
