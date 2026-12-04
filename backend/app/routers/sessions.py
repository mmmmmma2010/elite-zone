"""Gaming session lifecycle: start, extend, attach customer, rewards, switch mode, transfer, split-tender checkout."""

import json
from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.core import Tenant, User
from app.models.finance import Customer, CustomerTransaction, Invoice, InvoicePayment
from app.models.gaming import Device, RewardRule, SessionSegment
from app.models.gaming import Session as GamingSession
from app.models.pos import MenuItem, Order, OrderItem, RecipeIngredient
from app.realtime import floor_ws_manager
from app.routers.devices import serialize_session_detail
from app.routers.settings import get_or_create_settings
from app.schemas.gaming import (
    AddMatchRequest,
    AttachCustomerRequest,
    CheckoutSessionRequest,
    ExtendSessionRequest,
    PauseSessionRequest,
    RedeemRewardRequest,
    SessionDetailOut,
    StartSessionRequest,
    SwitchModeRequest,
    TransferSessionRequest,
)
from app.security import effective_tenant_id, get_current_user, require_roles, user_has_permission
from app.services.audit import api_error, write_audit_log
from app.services.billing import (
    calculate_segment_subtotal,
    calculate_session_elapsed_minutes,
    calculate_session_totals,
    compute_settlement_totals,
    generate_invoice_number,
    quantize_money,
    resolve_promotional_rate,
)
from app.services.inventory import compute_menu_item_cogs, deduct_inventory_for_order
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


def _base_rate_for_mode(device: Device, mode: str) -> Decimal:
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
    tid = effective_tenant_id(user)
    shift = require_open_shift(db, user)

    if payload.billing_mode == "timed" and not payload.planned_minutes:
        raise api_error(422, "PLANNED_MINUTES_REQUIRED", "يجب تحديد عدد الدقائق للجلسة المحددة", "planned_minutes is required for timed mode")

    device = db.scalar(
        select(Device)
        .where(Device.id == payload.device_id, Device.tenant_id == tid)
        .with_for_update()
    )
    if not device:
        raise api_error(404, "DEVICE_NOT_FOUND", "الجهاز غير موجود", "Device not found")
    if device.status != "available":
        raise api_error(409, "DEVICE_UNAVAILABLE", "الجهاز غير متاح حالياً", "Device is not available")
    if payload.billing_mode == "match" and not device.supports_matches:
        raise api_error(400, "MATCH_NOT_SUPPORTED", "هذا الجهاز لا يدعم نظام المباريات", "Device does not support match billing")

    existing_active = db.scalar(
        select(GamingSession).where(
            GamingSession.device_id == device.id,
            GamingSession.status.in_(["active", "paused"]),
        )
    )
    if existing_active:
        raise api_error(409, "DEVICE_OCCUPIED", "توجد جلسة مفتوحة بالفعل على هذا الجهاز", "Device already has an active session")

    if payload.customer_id:
        customer = db.scalar(select(Customer).where(Customer.id == payload.customer_id, Customer.tenant_id == tid))
        if not customer:
            raise api_error(404, "CUSTOMER_NOT_FOUND", "العميل غير موجود", "Customer not found")

    now = datetime.now(timezone.utc)
    seg_mode = "match" if payload.billing_mode == "match" else payload.player_mode
    base_rate = _base_rate_for_mode(device, seg_mode)
    effective_rate, _ = resolve_promotional_rate(
        db, tenant_id=tid, device=device, base_rate=base_rate, mode=seg_mode, at_time=now
    )

    session = GamingSession(
        tenant_id=tid,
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
        rate_applied=effective_rate,
        match_count=1,
        started_at=now,
        subtotal=quantize_money(effective_rate) if seg_mode == "match" else Decimal("0.00"),
    )
    db.add(segment)
    device.status = "occupied"
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="session_started",
        entity_type="session",
        entity_id=session.id,
        payload={"device_name": device.name, "mode": seg_mode, "rate": str(effective_rate)},
    )
    db.commit()

    tenant = db.get(Tenant, tid)
    loaded = _load_session(db, tid, session.id)
    await floor_ws_manager.broadcast("session_started", device_id=device.id, session_id=session.id)
    return serialize_session_detail(db, loaded, tenant.rounding_minutes if tenant else 1)


@router.post("/{session_id}/extend", response_model=SessionDetailOut)
async def extend_session(
    session_id: str,
    payload: ExtendSessionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    tid = effective_tenant_id(user)
    session = _load_session(db, tid, session_id, lock=True)
    if session.status == "closed":
        raise api_error(409, "SESSION_CLOSED", "الجلسة مغلقة بالفعل", "Session is already closed")

    if session.billing_mode != "timed":
        session.billing_mode = "timed"
        elapsed = calculate_session_elapsed_minutes(session)
        session.planned_minutes = elapsed + payload.extra_minutes
    else:
        session.planned_minutes = (session.planned_minutes or 0) + payload.extra_minutes

    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="session_extended",
        entity_type="session",
        entity_id=session.id,
        payload={"extra_minutes": payload.extra_minutes, "planned_minutes": session.planned_minutes},
    )
    db.commit()

    tenant = db.get(Tenant, tid)
    loaded = _load_session(db, tid, session.id)
    await floor_ws_manager.broadcast("session_updated", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, tenant.rounding_minutes if tenant else 1)


@router.patch("/{session_id}/customer", response_model=SessionDetailOut)
async def attach_session_customer(
    session_id: str,
    payload: AttachCustomerRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    tid = effective_tenant_id(user)
    session = _load_session(db, tid, session_id, lock=True)
    if session.status == "closed":
        raise api_error(409, "SESSION_CLOSED", "لا يمكن تعديل عميل جلسة مغلقة", "Cannot update customer on closed session")

    if payload.customer_id:
        customer = db.scalar(select(Customer).where(Customer.id == payload.customer_id, Customer.tenant_id == tid))
        if not customer:
            raise api_error(404, "CUSTOMER_NOT_FOUND", "العميل غير موجود", "Customer not found")

    session.customer_id = payload.customer_id
    db.commit()
    tenant = db.get(Tenant, tid)
    loaded = _load_session(db, tid, session.id)
    await floor_ws_manager.broadcast("session_updated", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, tenant.rounding_minutes if tenant else 1)


@router.post("/{session_id}/redeem-reward", response_model=SessionDetailOut)
async def redeem_session_reward(
    session_id: str,
    payload: RedeemRewardRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    """Redeem an active reward rule earned from paid time in the same session."""
    tid = effective_tenant_id(user)
    session = _load_session(db, tid, session_id, lock=True)
    if session.status == "closed":
        raise api_error(409, "SESSION_CLOSED", "الجلسة مغلقة", "Session is closed")

    rule = db.scalar(
        select(RewardRule).where(
            RewardRule.id == payload.reward_rule_id,
            RewardRule.tenant_id == tid,
            RewardRule.is_active.is_(True),
        )
    )
    if not rule:
        raise api_error(404, "REWARD_NOT_FOUND", "قاعدة المكافأة غير موجودة", "Reward rule not found")

    redeemed = json.loads(session.reward_redeemed_json or "[]")
    if any(r.get("reward_rule_id") == rule.id for r in redeemed):
        raise api_error(409, "REWARD_ALREADY_REDEEMED", "تم استخدام هذه المكافأة بالفعل في هذه الجلسة", "Reward already redeemed in this session")

    paid_minutes = calculate_session_elapsed_minutes(session)
    if paid_minutes < rule.threshold_minutes:
        raise api_error(
            422,
            "REWARD_THRESHOLD_NOT_MET",
            f"تحتاج إلى {rule.threshold_minutes} دقيقة لعب على الأقل لاستبدال المكافأة",
            f"Requires at least {rule.threshold_minutes} paid minutes (current: {paid_minutes})",
        )

    now = datetime.now(timezone.utc)
    if rule.reward_type == "FREE_TIME":
        free_mins = rule.free_minutes or 0
        hourly_segs = [s for s in session.segments if s.mode != "match"]
        ref_rate = hourly_segs[-1].rate_applied if hourly_segs else Decimal("0.00")
        credit_amt = quantize_money((Decimal(free_mins) / Decimal(60)) * Decimal(ref_rate))
        db.add(
            SessionSegment(
                session_id=session.id,
                device_id=session.device_id,
                mode="match",
                rate_applied=-credit_amt,
                match_count=1,
                started_at=now,
                ended_at=now,
                subtotal=-credit_amt,
            )
        )
    elif rule.reward_type == "FREE_DRINK" and rule.product_id:
        menu_item = db.scalar(
            select(MenuItem)
            .options(selectinload(MenuItem.recipe_ingredients).selectinload(RecipeIngredient.inventory_item))
            .where(MenuItem.id == rule.product_id, MenuItem.tenant_id == tid)
        )
        if not menu_item:
            raise api_error(404, "MENU_ITEM_NOT_FOUND", "المشروب غير موجود", "Reward drink item not found")
        unit_cogs = compute_menu_item_cogs(menu_item)
        order = Order(
            tenant_id=tid,
            shift_id=session.shift_id,
            session_id=session.id,
            created_by=user.id,
            idempotency_key=f"reward-{session.id}-{rule.id}",
            order_type="session",
            source="staff",
            customer_note=f"Reward: {rule.name}",
            status="confirmed",
            total_amount=Decimal("0.00"),
            total_cogs=unit_cogs,
        )
        db.add(order)
        db.flush()
        oi = OrderItem(
            order_id=order.id,
            menu_item_id=menu_item.id,
            item_name_snapshot=f"{menu_item.name_ar} (مكافأة)",
            qty=1,
            unit_price=Decimal("0.00"),
            unit_cogs=unit_cogs,
            line_total=Decimal("0.00"),
        )
        db.add(oi)
        db.flush()
        deduct_inventory_for_order(
            db,
            tenant_id=tid,
            actor_id=user.id,
            order_id=order.id,
            menu_items_by_id={menu_item.id: menu_item},
            order_items=[oi],
        )

    redeemed.append({"reward_rule_id": rule.id, "name": rule.name, "reward_type": rule.reward_type})
    session.reward_redeemed_json = json.dumps(redeemed, ensure_ascii=False)
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="reward_redeemed",
        entity_type="session",
        entity_id=session.id,
        payload={"reward_rule_id": rule.id, "name": rule.name},
    )
    db.commit()

    tenant = db.get(Tenant, tid)
    loaded = _load_session(db, tid, session.id)
    await floor_ws_manager.broadcast("session_updated", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, tenant.rounding_minutes if tenant else 1)


@router.post("/{session_id}/switch-mode", response_model=SessionDetailOut)
async def switch_mode(
    session_id: str,
    payload: SwitchModeRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    tid = effective_tenant_id(user)
    session = _load_session(db, tid, session_id, lock=True)
    if session.status != "active":
        raise api_error(409, "SESSION_NOT_ACTIVE", "الجلسة ليست نشطة حالياً", "Session is not active")
    if session.billing_mode == "match":
        raise api_error(400, "MATCH_MODE_FIXED", "لا يمكن تحويل نظام الساعات في جلسة المباريات", "Cannot switch Single/Multi in match mode")

    tenant = db.get(Tenant, tid)
    rounding = tenant.rounding_minutes if tenant else 1
    now = datetime.now(timezone.utc)

    open_seg = next((s for s in reversed(session.segments) if s.ended_at is None), None)
    if open_seg:
        if open_seg.mode == payload.mode:
            return serialize_session_detail(db, session, rounding)
        open_seg.ended_at = now
        open_seg.subtotal = calculate_segment_subtotal(open_seg, as_of=now, rounding_minutes=rounding)

    device = db.get(Device, session.device_id)
    base_rate = _base_rate_for_mode(device, payload.mode)
    new_rate, _ = resolve_promotional_rate(
        db, tenant_id=tid, device=device, base_rate=base_rate, mode=payload.mode, at_time=now
    )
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
        tenant_id=tid,
        actor_id=user.id,
        action="session_mode_switched",
        entity_type="session",
        entity_id=session.id,
        payload={"new_mode": payload.mode, "rate_applied": str(new_rate)},
    )
    db.commit()

    loaded = _load_session(db, tid, session.id)
    await floor_ws_manager.broadcast("session_updated", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, rounding)


@router.post("/{session_id}/add-match", response_model=SessionDetailOut)
async def add_match(
    session_id: str,
    payload: AddMatchRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    tid = effective_tenant_id(user)
    session = _load_session(db, tid, session_id, lock=True)
    if session.status != "active":
        raise api_error(409, "SESSION_NOT_ACTIVE", "الجلسة ليست نشطة حالياً", "Session is not active")

    device = db.get(Device, session.device_id)
    if not device.supports_matches:
        raise api_error(400, "MATCH_NOT_SUPPORTED", "هذا الجهاز لا يدعم نظام المباريات", "Device does not support match billing")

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
    tenant = db.get(Tenant, tid)
    loaded = _load_session(db, tid, session.id)
    await floor_ws_manager.broadcast("session_updated", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, tenant.rounding_minutes if tenant else 1)


@router.post("/{session_id}/pause", response_model=SessionDetailOut)
async def pause_session(
    session_id: str,
    payload: PauseSessionRequest,
    user: User = Depends(require_roles("owner", "admin", "manager")),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    tid = effective_tenant_id(user)
    session = _load_session(db, tid, session_id, lock=True)
    if session.status != "active":
        raise api_error(409, "SESSION_NOT_ACTIVE", "الجلسة ليست نشطة لإيقافها مؤقتاً", "Only active sessions can be paused")

    tenant = db.get(Tenant, tid)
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
        tenant_id=tid,
        actor_id=user.id,
        action="session_paused",
        entity_type="session",
        entity_id=session.id,
        reason=payload.reason,
    )
    db.commit()

    loaded = _load_session(db, tid, session.id)
    await floor_ws_manager.broadcast("session_updated", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, rounding)


@router.post("/{session_id}/resume", response_model=SessionDetailOut)
async def resume_session(
    session_id: str,
    user: User = Depends(require_roles("owner", "admin", "manager")),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    tid = effective_tenant_id(user)
    session = _load_session(db, tid, session_id, lock=True)
    if session.status != "paused":
        raise api_error(409, "SESSION_NOT_PAUSED", "الجلسة ليست متوقفة مؤقتاً", "Session is not paused")

    now = datetime.now(timezone.utc)
    last_mode = session.segments[-1].mode if session.segments else "single"
    device = db.get(Device, session.device_id)

    if last_mode != "match":
        base_rate = _base_rate_for_mode(device, last_mode)
        eff_rate, _ = resolve_promotional_rate(
            db, tenant_id=tid, device=device, base_rate=base_rate, mode=last_mode, at_time=now
        )
        new_seg = SessionSegment(
            session_id=session.id,
            device_id=device.id,
            mode=last_mode,
            rate_applied=eff_rate,
            match_count=1,
            started_at=now,
            subtotal=Decimal("0.00"),
        )
        db.add(new_seg)

    session.status = "active"
    session.paused_at = None
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="session_resumed",
        entity_type="session",
        entity_id=session.id,
    )
    db.commit()

    tenant = db.get(Tenant, tid)
    loaded = _load_session(db, tid, session.id)
    await floor_ws_manager.broadcast("session_updated", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, tenant.rounding_minutes if tenant else 1)


@router.post("/{session_id}/transfer", response_model=SessionDetailOut)
async def transfer_session(
    session_id: str,
    payload: TransferSessionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    tid = effective_tenant_id(user)
    session = _load_session(db, tid, session_id, lock=True)
    if session.status == "closed":
        raise api_error(409, "SESSION_CLOSED", "لا يمكن نقل جلسة مغلقة", "Cannot transfer a closed session")
    if session.device_id == payload.target_device_id:
        raise api_error(400, "SAME_DEVICE", "اختر جهازاً مختلفاً للنقل", "Target device must be different")

    old_device = db.scalar(select(Device).where(Device.id == session.device_id).with_for_update())
    target_device = db.scalar(
        select(Device)
        .where(Device.id == payload.target_device_id, Device.tenant_id == tid)
        .with_for_update()
    )
    if not target_device:
        raise api_error(404, "TARGET_DEVICE_NOT_FOUND", "الجهاز الهدف غير موجود", "Target device not found")
    if target_device.status != "available":
        raise api_error(409, "TARGET_DEVICE_UNAVAILABLE", "الجهاز الهدف غير متاح", "Target device is not available")

    tenant = db.get(Tenant, tid)
    rounding = tenant.rounding_minutes if tenant else 1
    now = datetime.now(timezone.utc)

    open_seg = next((s for s in reversed(session.segments) if s.ended_at is None), None)
    current_mode = open_seg.mode if open_seg else (session.segments[-1].mode if session.segments else "single")

    if open_seg:
        open_seg.ended_at = now
        open_seg.subtotal = calculate_segment_subtotal(open_seg, as_of=now, rounding_minutes=rounding)

    if session.status == "active" and current_mode != "match":
        base_rate = _base_rate_for_mode(target_device, current_mode)
        eff_rate, _ = resolve_promotional_rate(
            db, tenant_id=tid, device=target_device, base_rate=base_rate, mode=current_mode, at_time=now
        )
        new_seg = SessionSegment(
            session_id=session.id,
            device_id=target_device.id,
            mode=current_mode,
            rate_applied=eff_rate,
            match_count=1,
            started_at=now,
            subtotal=Decimal("0.00"),
        )
        db.add(new_seg)

    old_device.status = "available"
    target_device.status = "occupied"
    session.transferred_from_device_id = old_device.id
    session.device_id = target_device.id

    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="session_transferred",
        entity_type="session",
        entity_id=session.id,
        payload={"from_device_id": old_device.id, "to_device_id": target_device.id},
    )
    db.commit()

    loaded = _load_session(db, tid, session.id)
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
    tid = effective_tenant_id(user)
    session = _load_session(db, tid, session_id)
    tenant = db.get(Tenant, tid)
    return serialize_session_detail(db, session, tenant.rounding_minutes if tenant else 1)


@router.post("/{session_id}/checkout", response_model=SessionDetailOut)
async def checkout_session(
    session_id: str,
    payload: CheckoutSessionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionDetailOut:
    tid = effective_tenant_id(user)
    shift = require_open_shift(db, user)
    session = _load_session(db, tid, session_id, lock=True)
    if session.status == "closed":
        raise api_error(409, "ALREADY_CLOSED", "تم إغلاق هذه الجلسة بالفعل", "Session is already closed")

    tenant = db.get(Tenant, tid)
    settings = get_or_create_settings(db, tenant)
    rounding = tenant.rounding_minutes if tenant else 1

    # Discount gating (both discount_enabled setting & apply_discounts permission)
    raw_discount_val = payload.discount_amount if payload.discount_amount is not None else payload.discount_value
    discount_val = quantize_money(raw_discount_val)
    discount_type = "FIXED" if payload.discount_amount is not None else payload.discount_type
    if discount_val > Decimal("0.00"):
        if not settings.discount_enabled:
            raise api_error(403, "DISCOUNT_DISABLED", "نظام الخصومات معطل من الإعدادات", "Discounts are disabled in tenant settings")
        if not user_has_permission(user, "apply_discounts"):
            raise api_error(403, "DISCOUNT_FORBIDDEN", "ليس لديك صلاحية تطبيق الخصم", "Missing apply_discounts permission")
        if not payload.discount_reason or not payload.discount_reason.strip():
            raise api_error(422, "DISCOUNT_REASON_REQUIRED", "يجب كتابة سبب الخصم", "Discount reason is required")

    now = datetime.now(timezone.utc)
    for seg in session.segments:
        if seg.ended_at is None:
            seg.ended_at = now
            seg.subtotal = calculate_segment_subtotal(seg, as_of=now, rounding_minutes=rounding)

    base_totals = calculate_session_totals(session, as_of=now, rounding_minutes=rounding)
    subtotal_before = base_totals["gaming_total"] + base_totals["orders_total"]
    if discount_val < Decimal("0.00"):
        raise api_error(422, "INVALID_DISCOUNT", "قيمة الخصم لا يمكن أن تكون سالبة", "Discount cannot be negative")
    if discount_type == "PERCENTAGE" and discount_val > Decimal("100.00"):
        raise api_error(422, "DISCOUNT_EXCEEDS_MAX", "نسبة الخصم لا يمكن أن تتجاوز 100%", "Percentage discount cannot exceed 100%")
    if discount_type == "FIXED" and discount_val > subtotal_before:
        raise api_error(
            422,
            "DISCOUNT_EXCEEDS_SUBTOTAL",
            f"الخصم ({discount_val}) لا يمكن أن يتجاوز إجمالي الفاتورة ({subtotal_before})",
            f"Discount ({discount_val}) cannot exceed bill subtotal ({subtotal_before})",
        )
    settlement = compute_settlement_totals(
        subtotal_before_discount=subtotal_before,
        settings=settings,
        discount_type=discount_type,
        discount_value=discount_val,
        apply_service=payload.apply_service,
    )

    final_total = settlement["total"]

    # Normalize split payments or single payment_method
    if payload.payments and len(payload.payments) > 0:
        payment_lines = [(p.method, quantize_money(p.amount)) for p in payload.payments]
        paid_sum = quantize_money(sum((amt for _, amt in payment_lines), Decimal("0.00")))
        if paid_sum != final_total:
            raise api_error(
                422,
                "PAYMENT_SUM_MISMATCH",
                f"مجموع المدفوعات ({paid_sum}) لا يطابق الإجمالي النهائي ({final_total})",
                f"Split payment total ({paid_sum}) must equal invoice total ({final_total})",
            )
    else:
        pm = payload.payment_method or "cash"
        payment_lines = [(pm, final_total)] if final_total > Decimal("0.00") else [(pm, Decimal("0.00"))]

    credit_total = quantize_money(sum((amt for m, amt in payment_lines if m == "credit"), Decimal("0.00")))
    customer_id = payload.customer_id or session.customer_id
    customer: Customer | None = None
    if credit_total > Decimal("0.00"):
        if not customer_id:
            raise api_error(422, "CUSTOMER_REQUIRED_FOR_CREDIT", "يجب اختيار عميل لتسجيل الفاتورة آجل", "Customer is required for credit settlement")
        customer = db.scalar(
            select(Customer).where(Customer.id == customer_id, Customer.tenant_id == tid).with_for_update()
        )
        if not customer:
            raise api_error(404, "CUSTOMER_NOT_FOUND", "العميل غير موجود", "Customer not found")

    primary_method = payment_lines[0][0] if len(payment_lines) == 1 else "split"
    session.discount_amount = settlement["discount_amount"]
    session.discount_reason = payload.discount_reason.strip() if payload.discount_reason else None
    session.gaming_total = base_totals["gaming_total"]
    session.orders_total = base_totals["orders_total"]
    session.grand_total = final_total
    session.payment_method = primary_method
    session.customer_id = customer_id
    session.ended_at = now
    session.closed_by = user.id
    session.shift_id = shift.id
    session.status = "closed"

    device = db.scalar(select(Device).where(Device.id == session.device_id).with_for_update())
    if device:
        device.status = "available"

    invoice = Invoice(
        invoice_number=generate_invoice_number("SES"),
        tenant_id=tid,
        shift_id=shift.id,
        cashier_id=user.id,
        invoice_type="GAMING_SESSION",
        session_id=session.id,
        device_id=session.device_id,
        customer_id=customer_id,
        subtotal_before_discount=settlement["subtotal_before_discount"],
        discount_type=discount_type,
        discount_value=discount_val,
        discount_amount=settlement["discount_amount"],
        total_after_discount=settlement["total_after_discount"],
        service_charge=settlement["service_charge"],
        rounding_adjustment=settlement["rounding_adjustment"],
        total=final_total,
        status="COMPLETED",
    )
    db.add(invoice)
    db.flush()

    for method, amt in payment_lines:
        db.add(InvoicePayment(invoice_id=invoice.id, method=method, amount=amt))

    if customer is not None and credit_total > Decimal("0.00"):
        customer.balance = quantize_money(Decimal(customer.balance) - credit_total)
        db.add(
            CustomerTransaction(
                tenant_id=tid,
                customer_id=customer.id,
                shift_id=shift.id,
                session_id=session.id,
                actor_id=user.id,
                tx_type="session_credit",
                payment_method="credit",
                amount=credit_total,
                notes=f"Session checkout ({invoice.invoice_number})",
            )
        )

    if settlement["discount_amount"] > Decimal("0.00"):
        write_audit_log(
            db,
            tenant_id=tid,
            actor_id=user.id,
            action="session_discount_applied",
            entity_type="session",
            entity_id=session.id,
            reason=session.discount_reason,
            payload={"discount_amount": str(settlement["discount_amount"]), "grand_total": str(final_total)},
        )

    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="session_closed",
        entity_type="session",
        entity_id=session.id,
        payload={"invoice_number": invoice.invoice_number, "grand_total": str(final_total), "payment_method": primary_method},
    )
    db.commit()

    loaded = _load_session(db, tid, session.id)
    await floor_ws_manager.broadcast("session_closed", device_id=session.device_id, session_id=session.id)
    return serialize_session_detail(db, loaded, rounding)
