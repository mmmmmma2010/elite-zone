"""Devices CRUD and live floor status endpoints."""

import io

import segno
from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.core import Tenant, User
from app.models.gaming import Device, new_qr_token
from app.models.gaming import Session as GamingSession
from app.models.pos import Order
from app.realtime import floor_ws_manager
from app.schemas.gaming import (
    DeviceCreate,
    DeviceFloorOut,
    DeviceUpdate,
    SessionDetailOut,
    SessionOrderItemOut,
    SessionOrderOut,
    SessionSegmentOut,
)
from app.security import get_current_user, require_roles
from app.services.audit import api_error, write_audit_log
from app.services.billing import calculate_session_totals

router = APIRouter(prefix="/api/v1/devices", tags=["devices"])


def serialize_session_detail(db: Session, session: GamingSession, rounding_minutes: int) -> SessionDetailOut:
    totals = calculate_session_totals(session, rounding_minutes=rounding_minutes)
    device_names = {d.id: d.name for d in db.scalars(select(Device).where(Device.tenant_id == session.tenant_id)).all()}
    segments_out = []
    for seg, live_sub in totals["segment_details"]:
        segments_out.append(
            SessionSegmentOut(
                id=seg.id,
                device_id=seg.device_id,
                device_name=device_names.get(seg.device_id),
                mode=seg.mode,
                rate_applied=seg.rate_applied,
                match_count=seg.match_count,
                started_at=seg.started_at,
                ended_at=seg.ended_at,
                subtotal=live_sub,
            )
        )

    orders_out = [
        SessionOrderOut(
            id=o.id,
            status=o.status,
            source=o.source,
            customer_note=o.customer_note,
            total_amount=o.total_amount,
            created_at=o.created_at,
            items=[
                SessionOrderItemOut(
                    id=oi.id,
                    menu_item_id=oi.menu_item_id,
                    item_name_snapshot=oi.item_name_snapshot,
                    qty=oi.qty,
                    unit_price=oi.unit_price,
                    line_total=oi.line_total,
                )
                for oi in o.items
            ],
        )
        for o in session.orders
    ]

    current_mode = session.segments[-1].mode if session.segments else "single"
    return SessionDetailOut(
        id=session.id,
        device_id=session.device_id,
        device_name=device_names.get(session.device_id, ""),
        shift_id=session.shift_id,
        customer_id=session.customer_id,
        billing_mode=session.billing_mode,
        planned_minutes=session.planned_minutes,
        started_at=session.started_at,
        paused_at=session.paused_at,
        ended_at=session.ended_at,
        status=session.status,
        current_mode=current_mode,
        gaming_total=totals["gaming_total"],
        orders_total=totals["orders_total"],
        discount_amount=totals["discount_amount"],
        grand_total=totals["grand_total"],
        discount_reason=session.discount_reason,
        payment_method=session.payment_method,
        segments=segments_out,
        orders=orders_out,
    )


@router.get("", response_model=list[DeviceFloorOut])
def list_devices(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DeviceFloorOut]:
    tenant = db.get(Tenant, user.tenant_id)
    rounding = tenant.rounding_minutes if tenant else 1

    devices = db.scalars(
        select(Device).where(Device.tenant_id == user.tenant_id).order_by(Device.sort_order, Device.name)
    ).all()

    active_sessions = db.scalars(
        select(GamingSession)
        .options(
            selectinload(GamingSession.segments),
            selectinload(GamingSession.orders).selectinload(Order.items),
        )
        .where(
            GamingSession.tenant_id == user.tenant_id,
            GamingSession.status.in_(["active", "paused"]),
        )
        .execution_options(populate_existing=True)
    ).all()

    by_device = {s.device_id: s for s in active_sessions}
    result: list[DeviceFloorOut] = []
    for d in devices:
        sess = by_device.get(d.id)
        result.append(
            DeviceFloorOut(
                id=d.id,
                name=d.name,
                device_type=d.device_type,
                rate_single=d.rate_single,
                rate_multi=d.rate_multi,
                rate_match=d.rate_match,
                status=d.status,
                qr_token=d.qr_token,
                sort_order=d.sort_order,
                active_session=serialize_session_detail(db, sess, rounding) if sess else None,
            )
        )
    return result


@router.post("", response_model=DeviceFloorOut, status_code=201)
async def create_device(
    payload: DeviceCreate,
    user: User = Depends(require_roles("owner")),
    db: Session = Depends(get_db),
) -> DeviceFloorOut:
    exists = db.scalar(
        select(Device).where(Device.tenant_id == user.tenant_id, Device.name == payload.name.strip())
    )
    if exists:
        raise api_error(409, "DEVICE_EXISTS", "اسم الجهاز مسجل بالفعل", "Device name already exists")

    device = Device(
        tenant_id=user.tenant_id,
        name=payload.name.strip(),
        device_type=payload.device_type,
        rate_single=payload.rate_single,
        rate_multi=payload.rate_multi,
        rate_match=payload.rate_match,
        sort_order=payload.sort_order,
    )
    db.add(device)
    db.flush()
    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="device_created",
        entity_type="device",
        entity_id=device.id,
        payload={"name": device.name, "device_type": device.device_type},
    )
    db.commit()
    db.refresh(device)
    await floor_ws_manager.broadcast("device_updated", device_id=device.id)
    return DeviceFloorOut(
        id=device.id,
        name=device.name,
        device_type=device.device_type,
        rate_single=device.rate_single,
        rate_multi=device.rate_multi,
        rate_match=device.rate_match,
        status=device.status,
        qr_token=device.qr_token,
        sort_order=device.sort_order,
        active_session=None,
    )


@router.patch("/{device_id}", response_model=DeviceFloorOut)
async def update_device(
    device_id: str,
    payload: DeviceUpdate,
    user: User = Depends(require_roles("owner")),
    db: Session = Depends(get_db),
) -> DeviceFloorOut:
    device = db.scalar(select(Device).where(Device.id == device_id, Device.tenant_id == user.tenant_id))
    if not device:
        raise api_error(404, "DEVICE_NOT_FOUND", "الجهاز غير موجود", "Device not found")

    if payload.status is not None and device.status == "occupied":
        raise api_error(409, "DEVICE_OCCUPIED", "لا يمكن تغيير حالة جهاز أثناء جلسة نشطة", "Cannot change status while occupied")

    changes: dict = {}
    for field in ("name", "device_type", "rate_single", "rate_multi", "rate_match", "status", "sort_order"):
        val = getattr(payload, field)
        if val is not None:
            setattr(device, field, val.strip() if isinstance(val, str) else val)
            changes[field] = val

    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="device_updated",
        entity_type="device",
        entity_id=device.id,
        payload=changes,
    )
    db.commit()
    db.refresh(device)
    await floor_ws_manager.broadcast("device_updated", device_id=device.id)
    return DeviceFloorOut(
        id=device.id,
        name=device.name,
        device_type=device.device_type,
        rate_single=device.rate_single,
        rate_multi=device.rate_multi,
        rate_match=device.rate_match,
        status=device.status,
        qr_token=device.qr_token,
        sort_order=device.sort_order,
        active_session=None,
    )


@router.get("/{device_id}/qr.svg")
def get_device_qr_svg(
    device_id: str,
    request: Request,
    origin: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    device = db.scalar(select(Device).where(Device.id == device_id, Device.tenant_id == user.tenant_id))
    if not device:
        raise api_error(404, "DEVICE_NOT_FOUND", "الجهاز غير موجود", "Device not found")

    base = (origin or str(request.base_url)).rstrip("/")
    target_url = f"{base}/order/{device.qr_token}"
    qr = segno.make_qr(target_url)
    buf = io.BytesIO()
    qr.save(buf, kind="svg", scale=8, border=2, xmldecl=False)
    return Response(content=buf.getvalue(), media_type="image/svg+xml")


@router.post("/{device_id}/regenerate-qr", response_model=DeviceFloorOut)
async def regenerate_device_qr(
    device_id: str,
    user: User = Depends(require_roles("owner", "manager")),
    db: Session = Depends(get_db),
) -> DeviceFloorOut:
    device = db.scalar(select(Device).where(Device.id == device_id, Device.tenant_id == user.tenant_id))
    if not device:
        raise api_error(404, "DEVICE_NOT_FOUND", "الجهاز غير موجود", "Device not found")

    device.qr_token = new_qr_token()
    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="device_qr_regenerated",
        entity_type="device",
        entity_id=device.id,
        payload={"device_name": device.name},
    )
    db.commit()
    db.refresh(device)
    await floor_ws_manager.broadcast("device_updated", device_id=device.id)
    return DeviceFloorOut(
        id=device.id,
        name=device.name,
        device_type=device.device_type,
        rate_single=device.rate_single,
        rate_multi=device.rate_multi,
        rate_match=device.rate_match,
        status=device.status,
        qr_token=device.qr_token,
        sort_order=device.sort_order,
        active_session=None,
    )
