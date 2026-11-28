"""Pure Decimal billing math for segmented PlayStation/gaming sessions."""

import math
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from app.models.gaming import Session as GamingSession
from app.models.gaming import SessionSegment

TWO_PLACES = Decimal("0.01")


def ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def quantize_money(amount: Decimal) -> Decimal:
    return amount.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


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
    gaming_total = quantize_money(gaming_total)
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
