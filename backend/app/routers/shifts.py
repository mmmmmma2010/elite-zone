"""Shift open, blind shift status, X-report snapshot, and cash drawer reconciliation closing endpoints."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.core import User
from app.models.finance import Shift
from app.schemas.finance import (
    CloseShiftRequest,
    OpenShiftRequest,
    ShiftCashBreakdown,
    ShiftOut,
)
from app.security import effective_tenant_id, get_current_user, user_has_permission
from app.services.audit import api_error, write_audit_log
from app.services.billing import quantize_money
from app.services.shifts import compute_shift_cash_summary

router = APIRouter(prefix="/api/v1/shifts", tags=["shifts"])


def _can_see_expected_live(user: User) -> bool:
    return user.role in ("owner", "admin", "manager", "super_admin") or user_has_permission(user, "reports")


def _serialize_shift(
    db: Session,
    shift: Shift,
    *,
    include_expected: bool,
) -> ShiftOut:
    breakdown = None
    expected_cash = shift.expected_cash
    if include_expected:
        summary = compute_shift_cash_summary(db, shift)
        breakdown = ShiftCashBreakdown(**summary)
        if shift.status == "open":
            expected_cash = summary["expected_cash"]
    else:
        expected_cash = None

    return ShiftOut(
        id=shift.id,
        cashier_id=shift.cashier_id,
        cashier_name=shift.cashier.name if shift.cashier else "",
        opened_at=shift.opened_at,
        closed_at=shift.closed_at,
        opening_float=shift.opening_float,
        expected_cash=expected_cash,
        actual_cash=shift.actual_cash,
        variance=shift.variance,
        status=shift.status,
        notes=shift.notes,
        cash_breakdown=breakdown,
    )


@router.post("/open", response_model=ShiftOut, status_code=201)
def open_shift(
    payload: OpenShiftRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShiftOut:
    tid = effective_tenant_id(user)
    existing = db.scalar(
        select(Shift).where(
            Shift.tenant_id == tid,
            Shift.cashier_id == user.id,
            Shift.status == "open",
        )
    )
    if existing:
        raise api_error(409, "SHIFT_ALREADY_OPEN", "لديك وردية مفتوحة بالفعل", "You already have an open shift")

    shift = Shift(
        tenant_id=tid,
        cashier_id=user.id,
        opening_float=quantize_money(payload.opening_float),
        status="open",
    )
    db.add(shift)
    db.flush()
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="shift_opened",
        entity_type="shift",
        entity_id=shift.id,
        payload={"opening_float": str(shift.opening_float)},
    )
    db.commit()

    loaded = db.scalar(select(Shift).options(selectinload(Shift.cashier)).where(Shift.id == shift.id))
    return _serialize_shift(db, loaded, include_expected=_can_see_expected_live(user))


@router.get("/current", response_model=ShiftOut | None)
def get_current_shift(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShiftOut | None:
    tid = effective_tenant_id(user)
    shift = db.scalar(
        select(Shift)
        .options(selectinload(Shift.cashier))
        .where(
            Shift.tenant_id == tid,
            Shift.cashier_id == user.id,
            Shift.status == "open",
        )
    )
    if not shift:
        return None
    # Blind Shift Enforcement: cashiers without reports permission do NOT see expected_cash while shift is open.
    return _serialize_shift(db, shift, include_expected=_can_see_expected_live(user))


@router.get("/{shift_id}/x-report", response_model=ShiftOut)
def get_shift_x_report(
    shift_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShiftOut:
    """Mid-shift X-Report snapshot for reconciliation and printing."""
    tid = effective_tenant_id(user)
    shift = db.scalar(
        select(Shift)
        .options(selectinload(Shift.cashier))
        .where(Shift.id == shift_id, Shift.tenant_id == tid)
    )
    if not shift:
        raise api_error(404, "SHIFT_NOT_FOUND", "الوردية غير موجودة", "Shift not found")
    return _serialize_shift(db, shift, include_expected=True)


@router.post("/close", response_model=ShiftOut)
def close_shift(
    payload: CloseShiftRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShiftOut:
    tid = effective_tenant_id(user)
    shift = db.scalar(
        select(Shift)
        .options(selectinload(Shift.cashier))
        .where(
            Shift.tenant_id == tid,
            Shift.cashier_id == user.id,
            Shift.status == "open",
        )
        .with_for_update()
    )
    if not shift:
        raise api_error(404, "NO_OPEN_SHIFT", "لا توجد وردية مفتوحة لإغلاقها", "No open shift found to close")

    summary = compute_shift_cash_summary(db, shift)
    expected = summary["expected_cash"]
    actual = quantize_money(payload.actual_cash)
    variance = quantize_money(actual - expected)

    shift.expected_cash = expected
    shift.actual_cash = actual
    shift.variance = variance
    shift.closed_at = datetime.now(timezone.utc)
    shift.status = "closed"
    shift.notes = payload.notes.strip() if payload.notes else None

    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="shift_closed",
        entity_type="shift",
        entity_id=shift.id,
        reason=shift.notes,
        payload={
            "expected_cash": str(expected),
            "actual_cash": str(actual),
            "variance": str(variance),
        },
    )
    db.commit()
    db.refresh(shift)
    return _serialize_shift(db, shift, include_expected=True)


@router.get("/history", response_model=list[ShiftOut])
def shift_history(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ShiftOut]:
    tid = effective_tenant_id(user)
    stmt = (
        select(Shift)
        .options(selectinload(Shift.cashier))
        .where(Shift.tenant_id == tid)
        .order_by(Shift.opened_at.desc())
        .limit(100)
    )
    if not _can_see_expected_live(user):
        stmt = stmt.where(Shift.cashier_id == user.id, Shift.status == "closed")

    rows = db.scalars(stmt).all()
    return [
        _serialize_shift(db, s, include_expected=(s.status == "closed" or _can_see_expected_live(user)))
        for s in rows
    ]
