"""Gaming session lifecycle: start, mode switch, match add, pause/resume, transfer, checkout."""

from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.core import Tenant, User
from app.models.finance import Customer, CustomerTransaction
from app.models.gaming import Device, SessionSegment
from app.models.gaming import Session as GamingSession
from app.models.pos import Order
from app.realtime import floor_ws_manager
from app.routers.devices import serialize_session_detail
from app.schemas.gaming import (
    AddMatchRequest,
    CheckoutSessionRequest,
    PauseSessionRequest,
    SessionDetailOut,
    StartSessionRequest,
    SwitchModeRequest,
    TransferSessionRequest,
)
from app.security import get_current_user, require_roles
from app.services.audit import api_error, write_audit_log
from app.services.billing import (
    calculate_segment_subtotal,
    calculate_session_totals,
    quantize_money,
)
from app.services.shifts import require_open_shift

router = APIRouter(prefix="/api/v1/sessions", tags=["sessions"])


def _load_session(db: Session, tenant_id: str, session_id: str, lock: bool = False) -> GamingSession:
    stmt = (
        select(GamingSession)
        .options(
            selectinload(GamingSession.segments),
            selectinload(GamingSession.orders).selectinload(Order.items),
        )
        .where(GamingSession.id == session_id, GamingSession.tenant_id == tenant_id)
        .execution_options(populate_existing=True)
    )
    if lock:
        stmt = stmt.with_for_update()
    session = db.scalar(stmt)
    if not session:
        raise api_error(404, "SESSION_NOT_FOUND", "الجلسة غير موجودة", "Session not found")
    return session


def _rate_for_mode(device: Device, mode: str) -> Decimal:
    if mode == "match":
        return Decimal(device.rate_match)
    if mode == "multi":
        return Decimal(device.rate_multi)
    return Decimal(device.rate_single)


@router.post("/start", response_model=SessionDetailOut, status_code=201)
async def start_session(
    payload: StartSessionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    shift = require_open_shift(db, user)

    if payload.billing_mode == "timed" and not payload.planned_minutes:
        raise api_error(422, "PLANNED_MINUTES_REQUIRED", "يجب تحديد عدد الدقائق للجلسة المحددة", "planned_minutes is required for timed mode")

    device = db.scalar(
        select(Device)
        .where(Device.id == payload.device_id, Device.tenant_id == user.tenant_id)
        .with_for_update()
    )
    if not device:
        raise api_error(404, "DEVICE_NOT_FOUND", "الجهاز غير موجود", "Device not found")
    if device.status != "available":
        raise api_error(409, "DEVICE_UNAVAILABLE", "الجهاز غير متاح حالياً", "Device is not available")

    existing_active = db.scalar(
        select(GamingSession).where(
            GamingSession.device_id == device.id,
            GamingSession.status.in_(["active", "paused"]),
        )
    )
    if existing_active:
        raise api_error(409, "DEVICE_OCCUPIED", "توجد جلسة مفتوحة بالفعل على هذا الجهاز", "Device already has an active session")

    if payload.customer_id:
        customer = db.scalar(select(Customer).where(Customer.id == payload.customer_id, Customer.tenant_id == user.tenant_id))
        if not customer:
            raise api_error(404, "CUSTOMER_NOT_FOUND", "العميل غير موجود", "Customer not found")

    now = datetime.now(timezone.utc)
    seg_mode = "match" if payload.billing_mode == "match" else payload.player_mode
    rate = _rate_for_mode(device, seg_mode)

    session = GamingSession(
        tenant_id=user.tenant_id,
        device_id=device.id,
        shift_id=shift.id,
        opened_by=user.id,
        customer_id=payload.customer_id,
        billing_mode=payload.billing_mode,
        planned_minutes=payload.planned_minutes if payload.billing_mode == "timed" else None,
        started_at=now,
        status="active",
    )
    db.add(session)
    db.flush()

    segment = SessionSegment(
        session_id=session.id,
        device_id=device.id,
        mode=seg_mode,
        rate_applied=rate,
        match_count=1,
        started_at=now,
        subtotal=quantize_money(rate) if seg_mode == "match" else Decimal("0.00"),
    )
    db.add(segment)
    device.status = "occupied"
    db.commit()

    tenant = db.get(Tenant, user.tenant_id)
    loaded = _load_session(db, user.tenant_id, session.id)
    await floor_ws_manager.broadcast("session_started", device_id=device.id, session_id=session.id)
    return serialize_session_detail(db, loaded, tenant.rounding_minutes if tenant else 1)


@router.post("/{session_id}/switch-mode", response_model=SessionDetailOut)
async def switch_mode(
    session_id: str,
    payload: SwitchModeRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    session = _load_session(db, user.tenant_id, session_id, lock=True)
    if session.status != "active":
        raise api_error(409, "SESSION_NOT_ACTIVE", "الجلسة ليست نشطة حالياً", "Session is not active")
    if session.billing_mode == "match":
        raise api_error(400, "MATCH_MODE_FIXED", "لا يمكن تحويل نظام الساعات في جلسة المباريات", "Cannot switch Single/Multi in match mode")

    tenant = db.get(Tenant, user.tenant_id)
    rounding = tenant.rounding_minutes if tenant else 1
    now = datetime.now(timezone.utc)

    open_seg = next((s for s in reversed(session.segments) if s.ended_at is None), None)
    if open_seg:
        if open_seg.mode == payload.mode:
            return serialize_session_detail(db, session, rounding)
        open_seg.ended_at = now
        open_seg.subtotal = calculate_segment_subtotal(open_seg, as_of=now, rounding_minutes=rounding)

    device = db.get(Device, session.device_id)
    new_rate = _rate_for_mode(device, payload.mode)
    new_seg = SessionSegment(
        session_id=session.id,
        device_id=device.id,
        mode=payload.mode,
        rate_applied=new_rate,
        match_count=1,
        started_at=now,
        subtotal=Decimal("0.00"),
    )
    db.add(new_seg)
    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="session_mode_switched",
        entity_type="session",
        entity_id=session.id,
        payload={"new_mode": payload.mode, "rate_applied": str(new_rate)},
    )
    db.commit()

    loaded = _load_session(db, user.tenant_id, session.id)
    await floor_ws_manager.broadcast("session_updated", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, rounding)


@router.post("/{session_id}/add-match", response_model=SessionDetailOut)
async def add_match(
    session_id: str,
    payload: AddMatchRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    session = _load_session(db, user.tenant_id, session_id, lock=True)
    if session.status != "active":
        raise api_error(409, "SESSION_NOT_ACTIVE", "الجلسة ليست نشطة حالياً", "Session is not active")

    device = db.get(Device, session.device_id)
    open_seg = next((s for s in reversed(session.segments) if s.ended_at is None and s.mode == "match"), None)
    if open_seg:
        open_seg.match_count += payload.count
        open_seg.subtotal = quantize_money(Decimal(open_seg.match_count) * Decimal(open_seg.rate_applied))
    else:
        rate = Decimal(device.rate_match)
        seg = SessionSegment(
            session_id=session.id,
            device_id=device.id,
            mode="match",
            rate_applied=rate,
            match_count=payload.count,
            started_at=datetime.now(timezone.utc),
            ended_at=datetime.now(timezone.utc),
            subtotal=quantize_money(Decimal(payload.count) * rate),
        )
        db.add(seg)

    db.commit()
    tenant = db.get(Tenant, user.tenant_id)
    loaded = _load_session(db, user.tenant_id, session.id)
    await floor_ws_manager.broadcast("session_updated", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, tenant.rounding_minutes if tenant else 1)


@router.post("/{session_id}/pause", response_model=SessionDetailOut)
async def pause_session(
    session_id: str,
    payload: PauseSessionRequest,
    user: User = Depends(require_roles("owner", "manager")),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    session = _load_session(db, user.tenant_id, session_id, lock=True)
    if session.status != "active":
        raise api_error(409, "SESSION_NOT_ACTIVE", "الجلسة ليست نشطة لإيقافها مؤقتاً", "Only active sessions can be paused")

    tenant = db.get(Tenant, user.tenant_id)
    rounding = tenant.rounding_minutes if tenant else 1
    now = datetime.now(timezone.utc)

    open_seg = next((s for s in reversed(session.segments) if s.ended_at is None), None)
    if open_seg and open_seg.mode != "match":
        open_seg.ended_at = now
        open_seg.subtotal = calculate_segment_subtotal(open_seg, as_of=now, rounding_minutes=rounding)

    session.status = "paused"
    session.paused_at = now
    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="session_paused",
        entity_type="session",
        entity_id=session.id,
        reason=payload.reason,
    )
    db.commit()

    loaded = _load_session(db, user.tenant_id, session.id)
    await floor_ws_manager.broadcast("session_updated", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, rounding)


@router.post("/{session_id}/resume", response_model=SessionDetailOut)
async def resume_session(
    session_id: str,
    user: User = Depends(require_roles("owner", "manager")),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    session = _load_session(db, user.tenant_id, session_id, lock=True)
    if session.status != "paused":
        raise api_error(409, "SESSION_NOT_PAUSED", "الجلسة ليست متوقفة مؤقتاً", "Session is not paused")

    now = datetime.now(timezone.utc)
    last_mode = session.segments[-1].mode if session.segments else "single"
    device = db.get(Device, session.device_id)

    if last_mode != "match":
        new_seg = SessionSegment(
            session_id=session.id,
            device_id=device.id,
            mode=last_mode,
            rate_applied=_rate_for_mode(device, last_mode),
            match_count=1,
            started_at=now,
            subtotal=Decimal("0.00"),
        )
        db.add(new_seg)

    session.status = "active"
    session.paused_at = None
    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="session_resumed",
        entity_type="session",
        entity_id=session.id,
    )
    db.commit()

    tenant = db.get(Tenant, user.tenant_id)
    loaded = _load_session(db, user.tenant_id, session.id)
    await floor_ws_manager.broadcast("session_updated", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, tenant.rounding_minutes if tenant else 1)


@router.post("/{session_id}/transfer", response_model=SessionDetailOut)
async def transfer_session(
    session_id: str,
    payload: TransferSessionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    session = _load_session(db, user.tenant_id, session_id, lock=True)
    if session.status == "closed":
        raise api_error(409, "SESSION_CLOSED", "لا يمكن نقل جلسة مغلقة", "Cannot transfer a closed session")
    if session.device_id == payload.target_device_id:
        raise api_error(400, "SAME_DEVICE", "اختر جهازاً مختلفاً للنقل", "Target device must be different")

    old_device = db.scalar(select(Device).where(Device.id == session.device_id).with_for_update())
    target_device = db.scalar(
        select(Device)
        .where(Device.id == payload.target_device_id, Device.tenant_id == user.tenant_id)
        .with_for_update()
    )
    if not target_device:
        raise api_error(404, "TARGET_DEVICE_NOT_FOUND", "الجهاز الهدف غير موجود", "Target device not found")
    if target_device.status != "available":
        raise api_error(409, "TARGET_DEVICE_UNAVAILABLE", "الجهاز الهدف غير متاح", "Target device is not available")

    tenant = db.get(Tenant, user.tenant_id)
    rounding = tenant.rounding_minutes if tenant else 1
    now = datetime.now(timezone.utc)

    open_seg = next((s for s in reversed(session.segments) if s.ended_at is None), None)
    current_mode = open_seg.mode if open_seg else (session.segments[-1].mode if session.segments else "single")

    if open_seg:
        open_seg.ended_at = now
        open_seg.subtotal = calculate_segment_subtotal(open_seg, as_of=now, rounding_minutes=rounding)

    if session.status == "active" and current_mode != "match":
        new_seg = SessionSegment(
            session_id=session.id,
            device_id=target_device.id,
            mode=current_mode,
            rate_applied=_rate_for_mode(target_device, current_mode),
            match_count=1,
            started_at=now,
            subtotal=Decimal("0.00"),
        )
        db.add(new_seg)

    old_device.status = "available"
    target_device.status = "occupied"
    session.device_id = target_device.id

    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="session_transferred",
        entity_type="session",
        entity_id=session.id,
        payload={"from_device_id": old_device.id, "to_device_id": target_device.id},
    )
    db.commit()

    loaded = _load_session(db, user.tenant_id, session.id)
    await floor_ws_manager.broadcast(
        "session_transferred",
        device_id=target_device.id,
        session_id=session.id,
        payload={"from_device_id": old_device.id},
    )
    return serialize_session_detail(db, loaded, rounding)


@router.get("/{session_id}/preview-bill", response_model=SessionDetailOut)
def preview_bill(
    session_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    session = _load_session(db, user.tenant_id, session_id)
    tenant = db.get(Tenant, user.tenant_id)
    return serialize_session_detail(db, session, tenant.rounding_minutes if tenant else 1)


@router.post("/{session_id}/checkout", response_model=SessionDetailOut)
async def checkout_session(
    session_id: str,
    payload: CheckoutSessionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    shift = require_open_shift(db, user)
    session = _load_session(db, user.tenant_id, session_id, lock=True)
    if session.status == "closed":
        raise api_error(409, "ALREADY_CLOSED", "تم إغلاق هذه الجلسة بالفعل", "Session is already closed")

    discount = quantize_money(payload.discount_amount)
    if discount > Decimal("0.00"):
        if user.role not in ("owner", "manager"):
            raise api_error(403, "DISCOUNT_FORBIDDEN", "الخصم متاح للمدير أو المالك فقط", "Only owner or manager can apply discounts")
        if not payload.discount_reason or not payload.discount_reason.strip():
            raise api_error(422, "DISCOUNT_REASON_REQUIRED", "يجب كتابة سبب الخصم", "Discount reason is required")

    customer_id = payload.customer_id or session.customer_id
    customer: Customer | None = None
    if payload.payment_method == "credit":
        if not customer_id:
            raise api_error(422, "CUSTOMER_REQUIRED_FOR_CREDIT", "يجب اختيار عميل لتسجيل الفاتورة آجل", "Customer is required for credit settlement")
        customer = db.scalar(
            select(Customer).where(Customer.id == customer_id, Customer.tenant_id == user.tenant_id).with_for_update()
        )
        if not customer:
            raise api_error(404, "CUSTOMER_NOT_FOUND", "العميل غير موجود", "Customer not found")

    tenant = db.get(Tenant, user.tenant_id)
    rounding = tenant.rounding_minutes if tenant else 1
    now = datetime.now(timezone.utc)

    for seg in session.segments:
        if seg.ended_at is None:
            seg.ended_at = now
            seg.subtotal = calculate_segment_subtotal(seg, as_of=now, rounding_minutes=rounding)

    session.discount_amount = discount
    session.discount_reason = payload.discount_reason.strip() if payload.discount_reason else None
    totals = calculate_session_totals(session, as_of=now, rounding_minutes=rounding)

    session.gaming_total = totals["gaming_total"]
    session.orders_total = totals["orders_total"]
    session.grand_total = totals["grand_total"]
    session.payment_method = payload.payment_method
    session.customer_id = customer_id
    session.ended_at = now
    session.closed_by = user.id
    session.shift_id = shift.id
    session.status = "closed"

    device = db.scalar(select(Device).where(Device.id == session.device_id).with_for_update())
    if device:
        device.status = "available"

    if customer is not None:
        customer.balance = quantize_money(Decimal(customer.balance) - totals["grand_total"])
        db.add(
            CustomerTransaction(
                tenant_id=user.tenant_id,
                customer_id=customer.id,
                shift_id=shift.id,
                session_id=session.id,
                actor_id=user.id,
                tx_type="session_credit",
                payment_method="credit",
                amount=totals["grand_total"],
                notes=f"Session checkout ({device.name if device else ''})",
            )
        )

    if discount > Decimal("0.00"):
        write_audit_log(
            db,
            tenant_id=user.tenant_id,
            actor_id=user.id,
            action="session_discount_applied",
            entity_type="session",
            entity_id=session.id,
            reason=session.discount_reason,
            payload={"discount_amount": str(discount), "grand_total": str(totals["grand_total"])},
        )

    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="session_closed",
        entity_type="session",
        entity_id=session.id,
        payload={"grand_total": str(totals["grand_total"]), "payment_method": payload.payment_method},
    )
    db.commit()

    loaded = _load_session(db, user.tenant_id, session.id)
    await floor_ws_manager.broadcast("session_closed", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, rounding)
