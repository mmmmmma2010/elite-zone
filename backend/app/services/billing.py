"""Pure Decimal billing math: segmented sessions, promotions, service charge, round-to-5, and invoice IDs."""

import math
import secrets
import string
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.core import TenantSettings
from app.models.gaming import Device, Promotion, SessionSegment
from app.models.gaming import Session as GamingSession

TWO_PLACES = Decimal("0.01")


def ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def quantize_money(amount: Decimal) -> Decimal:
    return amount.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def generate_invoice_number(prefix: str = "SES") -> str:
    alphabet = string.ascii_uppercase + string.digits
    suffix = "".join(secrets.choice(alphabet) for _ in range(8))
    return f"{prefix}-{suffix}"


def round_up_to_nearest_5(amount: Decimal) -> tuple[Decimal, Decimal]:
    """Round an invoice total up to the next multiple of 5 EGP; returns (rounded_total, adjustment)."""
    amt = quantize_money(amount)
    if amt <= Decimal("0.00"):
        return Decimal("0.00"), Decimal("0.00")
    rounded = Decimal(math.ceil(amt / Decimal("5"))) * Decimal("5")
    rounded = quantize_money(rounded)
    return rounded, quantize_money(rounded - amt)


def resolve_promotional_rate(
    db: Session,
    *,
    tenant_id: str,
    device: Device,
    base_rate: Decimal,
    mode: str,
    at_time: datetime | None = None,
) -> tuple[Decimal, str | None]:
    """Apply best matching active promotion for hourly modes (single/multi). Never applies to matches."""
    if mode == "match":
        return quantize_money(base_rate), None

    now = ensure_utc(at_time) or datetime.now(timezone.utc)
    promos = db.scalars(
        select(Promotion).where(
            Promotion.tenant_id == tenant_id,
            Promotion.is_active.is_(True),
        )
    ).all()

    best_rate = quantize_money(base_rate)
    best_name: str | None = None

    for p in promos:
        start = ensure_utc(p.starts_at)
        end = ensure_utc(p.ends_at)
        if not start or not end or not (start <= now <= end):
            continue

        matches = False
        if p.target_scope == "ALL_HOURLY":
            matches = True
        elif p.target_scope == "DEVICE_TYPE" and p.target_id in (device.device_type_id, device.device_type):
            matches = True
        elif p.target_scope == "DEVICE" and p.target_id == device.id:
            matches = True
        if not matches:
            continue

        if p.promo_type == "PERCENTAGE":
            pct = min(Decimal("100.00"), max(Decimal("0.00"), Decimal(p.value)))
            candidate = quantize_money(Decimal(base_rate) * (Decimal("100.00") - pct) / Decimal("100.00"))
        else:
            candidate = quantize_money(max(Decimal("0.00"), Decimal(p.value)))

        if candidate < best_rate:
            best_rate = candidate
            best_name = p.name

    return best_rate, best_name


def compute_settlement_totals(
    *,
    subtotal_before_discount: Decimal,
    settings: TenantSettings | None,
    discount_type: str = "FIXED",
    discount_value: Decimal = Decimal("0.00"),
    apply_service: bool = False,
) -> dict[str, Decimal]:
    """Compute discount -> service charge (after discount, before rounding) -> optional round up to 5."""
    subtotal = quantize_money(max(Decimal("0.00"), subtotal_before_discount))

    if discount_type == "PERCENTAGE":
        pct = min(Decimal("100.00"), max(Decimal("0.00"), Decimal(discount_value)))
        discount_amount = quantize_money(subtotal * pct / Decimal("100.00"))
    else:
        discount_amount = quantize_money(min(subtotal, max(Decimal("0.00"), Decimal(discount_value))))

    after_discount = quantize_money(max(Decimal("0.00"), subtotal - discount_amount))

    service_charge = Decimal("0.00")
    if apply_service and settings and settings.service_enabled:
        if settings.service_type == "PERCENTAGE":
            service_charge = quantize_money(after_discount * Decimal(settings.service_value) / Decimal("100.00"))
        else:
            service_charge = quantize_money(Decimal(settings.service_value))

    pre_round = quantize_money(after_discount + service_charge)
    rounding_adj = Decimal("0.00")
    total = pre_round
    if settings and settings.round_to_nearest_5:
        total, rounding_adj = round_up_to_nearest_5(pre_round)

    return {
        "subtotal_before_discount": subtotal,
        "discount_amount": discount_amount,
        "total_after_discount": after_discount,
        "service_charge": service_charge,
        "rounding_adjustment": rounding_adj,
        "total": total,
    }


def calculate_segment_subtotal(
    segment: SessionSegment,
    *,
    as_of: datetime | None = None,
    rounding_minutes: int = 1,
) -> Decimal:
    """Calculate exact subtotal for one segment using server-authoritative UTC timestamps."""
    if segment.mode == "match":
        return quantize_money(Decimal(segment.match_count) * Decimal(segment.rate_applied))

    start = ensure_utc(segment.started_at)
    end = ensure_utc(segment.ended_at) or ensure_utc(as_of) or datetime.now(timezone.utc)
    elapsed_seconds = max(0.0, (end - start).total_seconds())
    if elapsed_seconds == 0:
        return Decimal("0.00")

    raw_minutes = math.ceil(elapsed_seconds / 60.0)
    step = max(1, rounding_minutes)
    billed_minutes = math.ceil(raw_minutes / step) * step
    hourly_rate = Decimal(segment.rate_applied)
    subtotal = (Decimal(billed_minutes) / Decimal(60)) * hourly_rate
    return quantize_money(subtotal)


def calculate_session_elapsed_minutes(session: GamingSession, *, as_of: datetime | None = None) -> int:
    now = ensure_utc(as_of) or datetime.now(timezone.utc)
    total_sec = 0.0
    for seg in session.segments:
        if seg.mode == "match":
            continue
        start = ensure_utc(seg.started_at)
        end = ensure_utc(seg.ended_at) or now
        total_sec += max(0.0, (end - start).total_seconds())
    return math.floor(total_sec / 60.0)


def calculate_session_totals(
    session: GamingSession,
    *,
    as_of: datetime | None = None,
    rounding_minutes: int = 1,
) -> dict:
    """Compute live or final gaming_total, orders_total, and grand_total for a session."""
    now = ensure_utc(as_of) or datetime.now(timezone.utc)
    gaming_total = Decimal("0.00")
    segment_details = []

    for seg in session.segments:
        sub = seg.subtotal if seg.ended_at is not None else calculate_segment_subtotal(seg, as_of=now, rounding_minutes=rounding_minutes)
        gaming_total += Decimal(sub)
        segment_details.append((seg, quantize_money(Decimal(sub))))

    orders_total = sum(
        (Decimal(o.total_amount) for o in session.orders if o.status == "confirmed"),
        Decimal("0.00"),
    )
    gaming_total = max(Decimal("0.00"), quantize_money(gaming_total))
    orders_total = quantize_money(orders_total)
    discount = quantize_money(Decimal(session.discount_amount or Decimal("0.00")))
    grand_total = max(Decimal("0.00"), quantize_money(gaming_total + orders_total - discount))

    return {
        "gaming_total": gaming_total,
        "orders_total": orders_total,
        "discount_amount": discount,
        "grand_total": grand_total,
        "segment_details": segment_details,
    }
