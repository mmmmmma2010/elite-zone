"""Reports, Invoices explorer/cancellation, audit log, CSV & styled Excel (.xlsx) exports."""

import csv
import io
from datetime import date, datetime, time, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from openpyxl.styles import Font
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.core import AuditLog, User
from app.models.finance import Expense, FinanceTransaction, Invoice, Shift
from app.models.gaming import Device
from app.models.gaming import Session as GamingSession
from app.models.pos import InventoryItem, Order
from app.schemas.reports import (
    AuditLogOut,
    CancelInvoiceRequest,
    DeviceUtilizationOut,
    InvoiceOut,
    InvoicePaymentDetailOut,
    ReportsSummaryOut,
)
from app.security import effective_tenant_id, require_permission
from app.services.audit import api_error, write_audit_log
from app.services.billing import ensure_utc, quantize_money

router = APIRouter(prefix="/api/v1", tags=["reports"])


def _date_bounds(from_date: date | None, to_date: date | None) -> tuple[datetime | None, datetime | None]:
    start_dt = datetime.combine(from_date, time.min, tzinfo=timezone.utc) if from_date else None
    end_dt = datetime.combine(to_date, time.max, tzinfo=timezone.utc) if to_date else None
    return start_dt, end_dt


def _serialize_invoice(inv: Invoice) -> InvoiceOut:
    return InvoiceOut(
        id=inv.id,
        invoice_number=inv.invoice_number,
        shift_id=inv.shift_id,
        cashier_id=inv.cashier_id,
        cashier_name=inv.cashier.name if inv.cashier else "",
        invoice_type=inv.invoice_type,
        session_id=inv.session_id,
        order_id=inv.order_id,
        device_id=inv.device_id,
        customer_id=inv.customer_id,
        subtotal_before_discount=inv.subtotal_before_discount,
        discount_type=inv.discount_type,
        discount_value=inv.discount_value,
        discount_amount=inv.discount_amount,
        total_after_discount=inv.total_after_discount,
        service_charge=inv.service_charge,
        rounding_adjustment=inv.rounding_adjustment,
        total=inv.total,
        status=inv.status,
        cancel_reason=inv.cancel_reason,
        created_at=inv.created_at,
        payments=[InvoicePaymentDetailOut(method=p.method, amount=p.amount) for p in inv.payments],
    )


@router.get("/invoices", response_model=list[InvoiceOut])
def list_invoices(
    invoice_type: str | None = Query(default=None),
    status: str | None = Query(default=None),
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    search: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    user: User = Depends(require_permission("reports")),
    db: Session = Depends(get_db),
) -> list[InvoiceOut]:
    tid = effective_tenant_id(user)
    start_dt, end_dt = _date_bounds(from_date, to_date)
    stmt = (
        select(Invoice)
        .options(selectinload(Invoice.payments), selectinload(Invoice.cashier))
        .where(Invoice.tenant_id == tid)
        .order_by(Invoice.created_at.desc())
        .limit(limit)
    )
    if invoice_type:
        stmt = stmt.where(Invoice.invoice_type == invoice_type)
    if status:
        stmt = stmt.where(Invoice.status == status)
    if start_dt:
        stmt = stmt.where(Invoice.created_at >= start_dt)
    if end_dt:
        stmt = stmt.where(Invoice.created_at <= end_dt)
    if search:
        stmt = stmt.where(Invoice.invoice_number.ilike(f"%{search.strip()}%"))

    rows = db.scalars(stmt).all()
    return [_serialize_invoice(r) for r in rows]


@router.get("/invoices/{invoice_id}", response_model=InvoiceOut)
def get_invoice(
    invoice_id: str,
    user: User = Depends(require_permission("reports")),
    db: Session = Depends(get_db),
) -> InvoiceOut:
    tid = effective_tenant_id(user)
    inv = db.scalar(
        select(Invoice)
        .options(selectinload(Invoice.payments), selectinload(Invoice.cashier))
        .where(Invoice.id == invoice_id, Invoice.tenant_id == tid)
    )
    if not inv:
        raise api_error(404, "INVOICE_NOT_FOUND", "الفاتورة غير موجودة", "Invoice not found")
    return _serialize_invoice(inv)


@router.post("/invoices/{invoice_id}/cancel", response_model=InvoiceOut)
def cancel_invoice(
    invoice_id: str,
    payload: CancelInvoiceRequest,
    user: User = Depends(require_permission("reports")),
    db: Session = Depends(get_db),
) -> InvoiceOut:
    tid = effective_tenant_id(user)
    inv = db.scalar(
        select(Invoice)
        .options(selectinload(Invoice.payments), selectinload(Invoice.cashier))
        .where(Invoice.id == invoice_id, Invoice.tenant_id == tid)
        .with_for_update()
    )
    if not inv:
        raise api_error(404, "INVOICE_NOT_FOUND", "الفاتورة غير موجودة", "Invoice not found")
    if inv.status == "CANCELLED":
        raise api_error(409, "ALREADY_CANCELLED", "الفاتورة ملغاة بالفعل", "Invoice is already cancelled")

    inv.status = "CANCELLED"
    inv.cancel_reason = payload.reason.strip()
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="invoice_cancelled",
        entity_type="invoice",
        entity_id=inv.id,
        reason=inv.cancel_reason,
        payload={"invoice_number": inv.invoice_number, "total": str(inv.total)},
    )
    db.commit()
    db.refresh(inv)
    return _serialize_invoice(inv)


@router.get("/reports/summary", response_model=ReportsSummaryOut)
def reports_summary(
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    shift_id: str | None = Query(default=None),
    user: User = Depends(require_permission("reports")),
    db: Session = Depends(get_db),
) -> ReportsSummaryOut:
    tid = effective_tenant_id(user)
    start_dt, end_dt = _date_bounds(from_date, to_date)

    sess_stmt = select(GamingSession).where(GamingSession.tenant_id == tid, GamingSession.status == "closed")
    if start_dt:
        sess_stmt = sess_stmt.where(GamingSession.ended_at >= start_dt)
    if end_dt:
        sess_stmt = sess_stmt.where(GamingSession.ended_at <= end_dt)
    if shift_id:
        sess_stmt = sess_stmt.where(GamingSession.shift_id == shift_id)
    closed_sessions = db.scalars(sess_stmt).all()

    ord_stmt = select(Order).where(Order.tenant_id == tid, Order.status == "confirmed")
    if start_dt:
        ord_stmt = ord_stmt.where(Order.created_at >= start_dt)
    if end_dt:
        ord_stmt = ord_stmt.where(Order.created_at <= end_dt)
    if shift_id:
        ord_stmt = ord_stmt.where(Order.shift_id == shift_id)
    confirmed_orders = db.scalars(ord_stmt).all()

    exp_stmt = select(Expense).where(Expense.tenant_id == tid)
    ft_stmt = select(FinanceTransaction).where(FinanceTransaction.tenant_id == tid)
    if start_dt:
        exp_stmt = exp_stmt.where(Expense.created_at >= start_dt)
        ft_stmt = ft_stmt.where(FinanceTransaction.created_at >= start_dt)
    if end_dt:
        exp_stmt = exp_stmt.where(Expense.created_at <= end_dt)
        ft_stmt = ft_stmt.where(FinanceTransaction.created_at <= end_dt)
    if shift_id:
        exp_stmt = exp_stmt.where(Expense.shift_id == shift_id)
        ft_stmt = ft_stmt.where(FinanceTransaction.shift_id == shift_id)
    expenses = db.scalars(exp_stmt).all()
    ft_rows = db.scalars(ft_stmt).all()

    inv_stmt = (
        select(Invoice)
        .options(selectinload(Invoice.payments))
        .where(Invoice.tenant_id == tid, Invoice.status == "COMPLETED")
    )
    if start_dt:
        inv_stmt = inv_stmt.where(Invoice.created_at >= start_dt)
    if end_dt:
        inv_stmt = inv_stmt.where(Invoice.created_at <= end_dt)
    if shift_id:
        inv_stmt = inv_stmt.where(Invoice.shift_id == shift_id)
    invoices = db.scalars(inv_stmt).all()

    gaming_revenue = sum((Decimal(s.gaming_total) for s in closed_sessions), Decimal("0.00"))
    discounts_total = sum((Decimal(s.discount_amount) for s in closed_sessions), Decimal("0.00"))
    cafeteria_revenue = sum((Decimal(o.total_amount) for o in confirmed_orders), Decimal("0.00"))
    cafeteria_cogs = sum((Decimal(o.total_cogs) for o in confirmed_orders), Decimal("0.00"))
    other_income = sum((Decimal(f.amount) for f in ft_rows if f.tx_type == "INCOME"), Decimal("0.00"))
    ft_expenses = sum((Decimal(f.amount) for f in ft_rows if f.tx_type == "EXPENSE"), Decimal("0.00"))
    expenses_total = sum((Decimal(e.amount) for e in expenses), Decimal("0.00")) + ft_expenses

    net_revenue = gaming_revenue + cafeteria_revenue - discounts_total + other_income
    net_profit = net_revenue - cafeteria_cogs - expenses_total

    payment_split: dict[str, Decimal] = {
        "cash": Decimal("0.00"),
        "wallet": Decimal("0.00"),
        "card": Decimal("0.00"),
        "instapay": Decimal("0.00"),
        "credit": Decimal("0.00"),
    }
    for inv in invoices:
        for pay in inv.payments:
            payment_split[pay.method] = payment_split.get(pay.method, Decimal("0.00")) + Decimal(pay.amount)

    low_stock_count = sum(
        1
        for inv_item in db.scalars(select(InventoryItem).where(InventoryItem.tenant_id == tid, InventoryItem.is_active.is_(True))).all()
        if Decimal(inv_item.current_qty) <= Decimal(inv_item.min_threshold)
    )

    return ReportsSummaryOut(
        gaming_revenue=quantize_money(gaming_revenue),
        cafeteria_revenue=quantize_money(cafeteria_revenue),
        discounts_total=quantize_money(discounts_total),
        net_revenue=quantize_money(net_revenue),
        cafeteria_cogs=quantize_money(cafeteria_cogs),
        expenses_total=quantize_money(expenses_total),
        other_income=quantize_money(other_income),
        net_profit=quantize_money(net_profit),
        sessions_count=len(closed_sessions),
        orders_count=len(confirmed_orders),
        low_stock_count=low_stock_count,
        payment_split={k: quantize_money(v) for k, v in payment_split.items()},
    )


@router.get("/reports/devices", response_model=list[DeviceUtilizationOut])
def device_utilization(
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    user: User = Depends(require_permission("reports")),
    db: Session = Depends(get_db),
) -> list[DeviceUtilizationOut]:
    tid = effective_tenant_id(user)
    start_dt, end_dt = _date_bounds(from_date, to_date)
    devices = db.scalars(
        select(Device).where(Device.tenant_id == tid).order_by(Device.sort_order)
    ).all()

    sess_stmt = (
        select(GamingSession)
        .options(selectinload(GamingSession.segments))
        .where(GamingSession.tenant_id == tid, GamingSession.status == "closed")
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


@router.get("/reports/audit", response_model=list[AuditLogOut])
def list_audit_logs(
    action: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    user: User = Depends(require_permission("reports")),
    db: Session = Depends(get_db),
) -> list[AuditLogOut]:
    tid = effective_tenant_id(user)
    stmt = (
        select(AuditLog)
        .options(selectinload(AuditLog.actor))
        .where(AuditLog.tenant_id == tid)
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


@router.get("/reports/export.csv")
def export_csv(
    user: User = Depends(require_permission("reports")),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    tid = effective_tenant_id(user)
    buf = io.StringIO()
    buf.write("\ufeff")
    writer = csv.writer(buf)

    writer.writerow(["SECTION", "ID_OR_NUMBER", "TIMESTAMP", "STATUS_OR_TYPE", "BEFORE_OR_EXPECTED", "DISCOUNT_OR_ACTUAL", "SERVICE_OR_VARIANCE", "NET_TOTAL", "NOTES"])

    invoices = db.scalars(
        select(Invoice).where(Invoice.tenant_id == tid).order_by(Invoice.created_at.desc())
    ).all()
    for inv in invoices:
        writer.writerow([
            "INVOICE",
            inv.invoice_number,
            inv.created_at.isoformat(),
            f"{inv.invoice_type}:{inv.status}",
            str(inv.subtotal_before_discount),
            str(inv.discount_amount),
            str(inv.service_charge),
            str(inv.total),
            inv.cancel_reason or "",
        ])

    shifts = db.scalars(
        select(Shift).where(Shift.tenant_id == tid, Shift.status == "closed").order_by(Shift.closed_at.desc())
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


@router.get("/reports/export.xlsx")
def export_excel(
    user: User = Depends(require_permission("reports")),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    tid = effective_tenant_id(user)
    wb = Workbook()

    # Sheet 1: Invoices
    ws_inv = wb.active
    ws_inv.title = "Invoices"
    inv_headers = ["Invoice #", "Type", "Status", "Before Discount", "Discount", "Service", "Rounding", "Total", "Cashier", "Created At"]
    ws_inv.append(inv_headers)
    for cell in ws_inv[1]:
        cell.font = Font(bold=True)

    invoices = db.scalars(
        select(Invoice).options(selectinload(Invoice.cashier)).where(Invoice.tenant_id == tid).order_by(Invoice.created_at.desc())
    ).all()
    for inv in invoices:
        ws_inv.append([
            inv.invoice_number,
            inv.invoice_type,
            inv.status,
            float(inv.subtotal_before_discount),
            float(inv.discount_amount),
            float(inv.service_charge),
            float(inv.rounding_adjustment),
            float(inv.total),
            inv.cashier.name if inv.cashier else "",
            inv.created_at.strftime("%d/%m/%Y %H:%M"),
        ])

    # Sheet 2: Shifts
    ws_sh = wb.create_sheet("Shifts")
    ws_sh.append(["Shift ID", "Cashier", "Opening Float", "Expected Cash", "Actual Cash", "Variance", "Status", "Closed At"])
    for cell in ws_sh[1]:
        cell.font = Font(bold=True)
    shifts = db.scalars(
        select(Shift).options(selectinload(Shift.cashier)).where(Shift.tenant_id == tid).order_by(Shift.opened_at.desc())
    ).all()
    for sh in shifts:
        ws_sh.append([
            sh.id,
            sh.cashier.name if sh.cashier else "",
            float(sh.opening_float),
            float(sh.expected_cash or 0),
            float(sh.actual_cash or 0),
            float(sh.variance or 0),
            sh.status,
            sh.closed_at.strftime("%d/%m/%Y %H:%M") if sh.closed_at else "",
        ])

    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return StreamingResponse(
        out,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=ps-cafe-pro-report.xlsx"},
    )
