"""Offline-capable terminal registration, connectivity probe, and queue synchronization."""

import uuid
from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.core import Tenant, User
from app.models.finance import Invoice, InvoicePayment
from app.models.gaming import Device
from app.models.platform import OfflineTerminal
from app.models.pos import MenuCategory, MenuItem, Order, OrderItem
from app.security import effective_tenant_id, get_current_user, require_permission
from app.services.audit import write_audit_log
from app.services.billing import generate_invoice_number, quantize_money
from app.services.shifts import require_open_shift

router = APIRouter(tags=["offline"])


class RegisterTerminalRequest(BaseModel):
    terminal_id: str | None = Field(default=None, max_length=64)
    name: str = Field(default="Primary Counter Terminal", min_length=2, max_length=80)


class OfflineTerminalOut(BaseModel):
    id: str
    terminal_id: str
    tenant_id: str
    name: str
    is_primary: bool
    last_sync_at: datetime | None
    created_at: datetime

    model_config = {"from_attributes": True}


class OfflineOperationIn(BaseModel):
    idempotency_key: str = Field(min_length=4, max_length=128)
    op_type: str  # quick_sale
    payment_method: str = "cash"
    items: list[dict] = Field(default_factory=list)


class OfflineSyncRequest(BaseModel):
    terminal_id: str = Field(min_length=4, max_length=64)
    operations: list[OfflineOperationIn] = Field(default_factory=list)


@router.get("/api/v1/health/offline-probe")
@router.get("/api/health/offline-probe", include_in_schema=False)
def offline_probe(response: Response) -> dict[str, str]:
    response.headers["Cache-Control"] = "no-store"
    return {"status": "online", "timestamp": datetime.now(timezone.utc).isoformat()}


@router.get("/api/v1/offline/terminals", response_model=list[OfflineTerminalOut])
def list_offline_terminals(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[OfflineTerminalOut]:
    tid = effective_tenant_id(user)
    rows = db.scalars(
        select(OfflineTerminal).where(OfflineTerminal.tenant_id == tid).order_by(OfflineTerminal.created_at.desc())
    ).all()
    return [OfflineTerminalOut.model_validate(r) for r in rows]


@router.post("/api/v1/offline/terminals", response_model=OfflineTerminalOut, status_code=201)
def register_primary_terminal(
    payload: RegisterTerminalRequest,
    user: User = Depends(require_permission("system_settings")),
    db: Session = Depends(get_db),
) -> OfflineTerminalOut:
    """Register one primary offline browser terminal per cafe."""
    tid = effective_tenant_id(user)
    for existing in db.scalars(select(OfflineTerminal).where(OfflineTerminal.tenant_id == tid)).all():
        existing.is_primary = False

    term_uuid = payload.terminal_id or str(uuid.uuid4())
    term = db.scalar(select(OfflineTerminal).where(OfflineTerminal.terminal_id == term_uuid))
    if term:
        term.is_primary = True
        term.name = payload.name.strip()
    else:
        term = OfflineTerminal(
            terminal_id=term_uuid,
            tenant_id=tid,
            name=payload.name.strip(),
            is_primary=True,
        )
        db.add(term)

    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="offline_terminal_registered",
        entity_type="offline_terminal",
        entity_id=term_uuid,
        payload={"name": term.name},
    )
    db.commit()
    db.refresh(term)
    return OfflineTerminalOut.model_validate(term)


@router.post("/api/v1/offline/sync")
@router.post("/api/offline/sync", include_in_schema=False)
def sync_offline_terminal(
    payload: OfflineSyncRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Push queued idempotent offline operations and return a fresh operational snapshot."""
    tid = effective_tenant_id(user)
    now = datetime.now(timezone.utc)
    term = db.scalar(
        select(OfflineTerminal).where(
            OfflineTerminal.terminal_id == payload.terminal_id,
            OfflineTerminal.tenant_id == tid,
        )
    )
    if not term:
        term = OfflineTerminal(
            terminal_id=payload.terminal_id,
            tenant_id=tid,
            name="Synced Terminal",
            is_primary=False,
        )
        db.add(term)

    synced_count = 0
    if payload.operations:
        shift = require_open_shift(db, user)
        menu_by_id = {
            m.id: m for m in db.scalars(select(MenuItem).where(MenuItem.tenant_id == tid)).all()
        }
        for op_in in payload.operations:
            exists = db.scalar(
                select(Order).where(Order.tenant_id == tid, Order.idempotency_key == op_in.idempotency_key)
            )
            if exists:
                continue
            if op_in.op_type == "quick_sale" and op_in.items:
                order = Order(
                    tenant_id=tid,
                    shift_id=shift.id,
                    created_by=user.id,
                    idempotency_key=op_in.idempotency_key,
                    order_type="takeaway",
                    source="staff",
                    payment_method=op_in.payment_method,
                    status="confirmed",
                )
                db.add(order)
                db.flush()
                total = Decimal("0.00")
                for line in op_in.items:
                    m = menu_by_id.get(str(line.get("menu_item_id", "")))
                    qty = int(line.get("qty", 1))
                    if not m or qty < 1:
                        continue
                    lt = quantize_money(Decimal(m.price) * Decimal(qty))
                    db.add(
                        OrderItem(
                            order_id=order.id,
                            menu_item_id=m.id,
                            item_name_snapshot=m.name_ar,
                            qty=qty,
                            unit_price=m.price,
                            unit_cogs=Decimal("0.00"),
                            line_total=lt,
                        )
                    )
                    total += lt
                order.total_amount = quantize_money(total)
                inv = Invoice(
                    invoice_number=generate_invoice_number("CAF"),
                    tenant_id=tid,
                    shift_id=shift.id,
                    cashier_id=user.id,
                    invoice_type="CAFETERIA",
                    order_id=order.id,
                    subtotal_before_discount=order.total_amount,
                    total_after_discount=order.total_amount,
                    total=order.total_amount,
                    status="COMPLETED",
                )
                db.add(inv)
                db.flush()
                db.add(InvoicePayment(invoice_id=inv.id, method=op_in.payment_method, amount=order.total_amount))
                synced_count += 1

    term.last_sync_at = now
    db.commit()

    tenant = db.get(Tenant, tid)
    devices = db.scalars(select(Device).where(Device.tenant_id == tid).order_by(Device.sort_order)).all()
    categories = db.scalars(select(MenuCategory).where(MenuCategory.tenant_id == tid)).all()
    items = db.scalars(select(MenuItem).where(MenuItem.tenant_id == tid, MenuItem.is_active.is_(True))).all()

    return {
        "status": "synced",
        "synced_count": synced_count,
        "last_sync_at": now.isoformat(),
        "snapshot": {
            "cafe_name": tenant.name if tenant else "PS-Cafe-Pro",
            "devices": [{"id": d.id, "name": d.name, "device_type": d.device_type, "rate_single": str(d.rate_single), "rate_multi": str(d.rate_multi)} for d in devices],
            "categories": [{"id": c.id, "name_ar": c.name_ar, "name_en": c.name_en} for c in categories],
            "items": [{"id": m.id, "category_id": m.category_id, "name_ar": m.name_ar, "name_en": m.name_en, "price": str(m.price)} for m in items],
        },
    }
