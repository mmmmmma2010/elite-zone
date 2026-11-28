"""Manager & Owner financial reports, device utilization, audit trail, and UTF-8 CSV export."""

import csv
import io
from datetime import date, datetime, time, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.core import AuditLog, User
from app.models.finance import Expense, Shift
from app.models.gaming import Device
from app.models.gaming import Session as GamingSession
from app.models.pos import InventoryItem, Order
from app.schemas.reports import AuditLogOut, DeviceUtilizationOut, ReportsSummaryOut
from app.security import require_roles
from app.services.billing import ensure_utc, quantize_money

router = APIRouter(prefix="/api/v1/reports", tags=["reports"])


def _date_bounds(from_date: date | None, to_date: date | None) -> tuple[datetime | None, datetime | None]:
    start_dt = datetime.combine(from_date, time.min, tzinfo=timezone.utc) if from_date else None
    end_dt = datetime.combine(to_date, time.max, tzinfo=timezone.utc) if to_date else None
    return start_dt, end_dt


@router.get("/summary", response_model=ReportsSummaryOut)
def reports_summary(
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    user: User = Depends(require_roles("owner", "manager")),
    db: Session = Depends(get_db),
) -> ReportsSummaryOut:
    start_dt, end_dt = _date_bounds(from_date, to_date)

    sess_stmt = select(GamingSession).where(
        GamingSession.tenant_id == user.tenant_id,
        GamingSession.status == "closed",
    )
    if start_dt:
        sess_stmt = sess_stmt.where(GamingSession.ended_at >= start_dt)
    if end_dt:
        sess_stmt = sess_stmt.where(GamingSession.ended_at <= end_dt)
    closed_sessions = db.scalars(sess_stmt).all()

    ord_stmt = select(Order).where(
        Order.tenant_id == user.tenant_id,
        Order.status == "confirmed",
    )
    if start_dt:
        ord_stmt = ord_stmt.where(Order.created_at >= start_dt)
    if end_dt:
        ord_stmt = ord_stmt.where(Order.created_at <= end_dt)
    confirmed_orders = db.scalars(ord_stmt).all()

    exp_stmt = select(Expense).where(Expense.tenant_id == user.tenant_id)
    if start_dt:
        exp_stmt = exp_stmt.where(Expense.created_at >= start_dt)
    if end_dt:
        exp_stmt = exp_stmt.where(Expense.created_at <= end_dt)
    expenses = db.scalars(exp_stmt).all()

    gaming_revenue = sum((Decimal(s.gaming_total) for s in closed_sessions), Decimal("0.00"))
    discounts_total = sum((Decimal(s.discount_amount) for s in closed_sessions), Decimal("0.00"))
    cafeteria_revenue = sum((Decimal(o.total_amount) for o in confirmed_orders), Decimal("0.00"))
    cafeteria_cogs = sum((Decimal(o.total_cogs) for o in confirmed_orders), Decimal("0.00"))
    expenses_total = sum((Decimal(e.amount) for e in expenses), Decimal("0.00"))

    # Note: closed session orders are included in confirmed_orders, so net_revenue combines
    # gaming_revenue + confirmed_orders revenue - discounts_total.
    net_revenue = gaming_revenue + cafeteria_revenue - discounts_total
    net_profit = net_revenue - cafeteria_cogs - expenses_total

    payment_split: dict[str, Decimal] = {
        "cash": Decimal("0.00"),
        "wallet": Decimal("0.00"),
        "card": Decimal("0.00"),
        "credit": Decimal("0.00"),
    }
    for s in closed_sessions:
        pm = s.payment_method or "cash"
        payment_split[pm] = payment_split.get(pm, Decimal("0.00")) + Decimal(s.grand_total)
    for o in confirmed_orders:
        if o.order_type == "takeaway":
            pm = o.payment_method or "cash"
            payment_split[pm] = payment_split.get(pm, Decimal("0.00")) + Decimal(o.total_amount)

    low_stock_count = sum(
        1
        for inv in db.scalars(select(InventoryItem).where(InventoryItem.tenant_id == user.tenant_id)).all()
        if Decimal(inv.current_qty) <= Decimal(inv.min_threshold)
    )

    return ReportsSummaryOut(
        gaming_revenue=quantize_money(gaming_revenue),
        cafeteria_revenue=quantize_money(cafeteria_revenue),
        discounts_total=quantize_money(discounts_total),
        net_revenue=quantize_money(net_revenue),
        cafeteria_cogs=quantize_money(cafeteria_cogs),
        expenses_total=quantize_money(expenses_total),
        net_profit=quantize_money(net_profit),
        sessions_count=len(closed_sessions),
        orders_count=len(confirmed_orders),
        low_stock_count=low_stock_count,
        payment_split={k: quantize_money(v) for k, v in payment_split.items()},
    )


@router.get("/devices", response_model=list[DeviceUtilizationOut])
def device_utilization(
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    user: User = Depends(require_roles("owner", "manager")),
    db: Session = Depends(get_db),
) -> list[DeviceUtilizationOut]:
    start_dt, end_dt = _date_bounds(from_date, to_date)
    devices = db.scalars(
        select(Device).where(Device.tenant_id == user.tenant_id).order_by(Device.sort_order)
    ).all()

    sess_stmt = (
        select(GamingSession)
        .options(selectinload(GamingSession.segments))
        .where(GamingSession.tenant_id == user.tenant_id, GamingSession.status == "closed")
    )
    if start_dt:
        sess_stmt = sess_stmt.where(GamingSession.ended_at >= start_dt)
    if end_dt:
        sess_stmt = sess_stmt.where(GamingSession.ended_at <= end_dt)
    closed_sessions = db.scalars(sess_stmt).all()

    stats: dict[str, dict] = {
        d.id: {"count": 0, "minutes": 0, "revenue": Decimal("0.00")}
        for d in devices
    }
    for s in closed_sessions:
        seen_devices = set()
        for seg in s.segments:
            if seg.device_id not in stats:
                continue
            seen_devices.add(seg.device_id)
            stats[seg.device_id]["revenue"] += Decimal(seg.subtotal)
            if seg.mode != "match" and seg.ended_at:
                mins = int(max(0, (ensure_utc(seg.ended_at) - ensure_utc(seg.started_at)).total_seconds()) // 60)
                stats[seg.device_id]["minutes"] += mins
        for dev_id in seen_devices:
            stats[dev_id]["count"] += 1

    return [
        DeviceUtilizationOut(
            device_id=d.id,
            device_name=d.name,
            device_type=d.device_type,
            sessions_count=stats[d.id]["count"],
            total_minutes=stats[d.id]["minutes"],
            gaming_revenue=quantize_money(stats[d.id]["revenue"]),
        )
        for d in devices
    ]


@router.get("/audit", response_model=list[AuditLogOut])
def list_audit_logs(
    action: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    user: User = Depends(require_roles("owner", "manager")),
    db: Session = Depends(get_db),
) -> list[AuditLogOut]:
    stmt = (
        select(AuditLog)
        .options(selectinload(AuditLog.actor))
        .where(AuditLog.tenant_id == user.tenant_id)
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
    )
    if action:
        stmt = stmt.where(AuditLog.action == action)
    rows = db.scalars(stmt).all()
    return [
        AuditLogOut(
            id=r.id,
            actor_id=r.actor_id,
            actor_name=r.actor.name if r.actor else "",
            action=r.action,
            entity_type=r.entity_type,
            entity_id=r.entity_id,
            reason=r.reason,
            payload_json=r.payload_json,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.get("/export.csv")
def export_csv(
    user: User = Depends(require_roles("owner", "manager")),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    buf = io.StringIO()
    # UTF-8 BOM for clean Arabic display in Microsoft Excel
    buf.write("\ufeff")
    writer = csv.writer(buf)

    writer.writerow(["SECTION", "ID", "TIMESTAMP", "STATUS_OR_TYPE", "GAMING_OR_EXPECTED", "ORDERS_OR_ACTUAL", "DISCOUNT_OR_VARIANCE", "NET_TOTAL", "PAYMENT_OR_NOTES"])

    sessions = db.scalars(
        select(GamingSession).where(GamingSession.tenant_id == user.tenant_id, GamingSession.status == "closed").order_by(GamingSession.ended_at.desc())
    ).all()
    for s in sessions:
        writer.writerow([
            "SESSION",
            s.id,
            s.ended_at.isoformat() if s.ended_at else "",
            s.billing_mode,
            str(s.gaming_total),
            str(s.orders_total),
            str(s.discount_amount),
            str(s.grand_total),
            s.payment_method or "",
        ])

    shifts = db.scalars(
        select(Shift).where(Shift.tenant_id == user.tenant_id, Shift.status == "closed").order_by(Shift.closed_at.desc())
    ).all()
    for sh in shifts:
        writer.writerow([
            "SHIFT",
            sh.id,
            sh.closed_at.isoformat() if sh.closed_at else "",
            sh.status,
            str(sh.expected_cash or "0.00"),
            str(sh.actual_cash or "0.00"),
            str(sh.variance or "0.00"),
            str(sh.opening_float),
            sh.notes or "",
        ])

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=ps-cafe-pro-report.csv"},
    )
