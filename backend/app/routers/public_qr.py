"""Public guest QR self-ordering endpoints linked directly to each device's active session."""

from decimal import Decimal

from fastapi import APIRouter, Depends, Header, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.core import Tenant
from app.models.gaming import Device
from app.models.gaming import Session as GamingSession
from app.models.pos import MenuCategory, MenuItem, Order, OrderItem, RecipeIngredient
from app.realtime import floor_ws_manager
from app.routers.pos import _serialize_order
from app.schemas.pos import (
    MenuCategoryOut,
    OrderOut,
    PublicMenuItemOut,
    PublicOrderItemOut,
    PublicQrContextOut,
    PublicQrOrderRequest,
    PublicSessionOrderOut,
)
from app.services.audit import api_error, write_audit_log
from app.services.billing import calculate_session_totals, quantize_money
from app.services.inventory import compute_menu_item_cogs, deduct_inventory_for_order

router = APIRouter(prefix="/api/v1/public/qr", tags=["public-qr"])


def _get_device_by_token(db: Session, qr_token: str) -> Device:
    device = db.scalar(select(Device).where(Device.qr_token == qr_token))
    if not device:
        raise api_error(
            404,
            "INVALID_QR_CODE",
            "رمز الاستجابة (QR) غير صالح أو تم تغييره",
            "Invalid or expired device QR code",
        )
    return device


@router.get("/{qr_token}", response_model=PublicQrContextOut)
def get_public_qr_context(qr_token: str, db: Session = Depends(get_db)) -> PublicQrContextOut:
    device = _get_device_by_token(db, qr_token)
    tenant = db.get(Tenant, device.tenant_id)
    rounding = tenant.rounding_minutes if tenant else 1

    categories = db.scalars(
        select(MenuCategory)
        .where(MenuCategory.tenant_id == device.tenant_id)
        .order_by(MenuCategory.sort_order)
    ).all()
    menu_items = db.scalars(
        select(MenuItem)
        .where(MenuItem.tenant_id == device.tenant_id, MenuItem.is_active.is_(True))
        .order_by(MenuItem.name_ar)
    ).all()

    active_session = db.scalar(
        select(GamingSession)
        .options(
            selectinload(GamingSession.segments),
            selectinload(GamingSession.orders).selectinload(Order.items),
        )
        .where(
            GamingSession.device_id == device.id,
            GamingSession.status.in_(["active", "paused"]),
        )
        .execution_options(populate_existing=True)
    )

    if not active_session:
        return PublicQrContextOut(
            cafe_name=tenant.name if tenant else "PS-Cafe-Pro",
            currency=tenant.currency if tenant else "EGP",
            device_id=device.id,
            device_name=device.name,
            device_type=device.device_type,
            has_active_session=False,
            categories=[MenuCategoryOut.model_validate(c) for c in categories],
            items=[
                PublicMenuItemOut(
                    id=m.id,
                    category_id=m.category_id,
                    name_ar=m.name_ar,
                    name_en=m.name_en,
                    price=m.price,
                )
                for m in menu_items
            ],
            session_orders=[],
        )

    totals = calculate_session_totals(active_session, rounding_minutes=rounding)
    session_orders = [
        PublicSessionOrderOut(
            id=o.id,
            status=o.status,
            source=o.source,
            customer_note=o.customer_note,
            total_amount=o.total_amount,
            created_at=o.created_at,
            items=[
                PublicOrderItemOut(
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
        for o in active_session.orders
    ]

    return PublicQrContextOut(
        cafe_name=tenant.name if tenant else "PS-Cafe-Pro",
        currency=tenant.currency if tenant else "EGP",
        device_id=device.id,
        device_name=device.name,
        device_type=device.device_type,
        has_active_session=True,
        session_status=active_session.status,
        started_at=active_session.started_at,
        gaming_total=totals["gaming_total"],
        orders_total=totals["orders_total"],
        grand_total=totals["grand_total"],
        categories=[MenuCategoryOut.model_validate(c) for c in categories],
        items=[
            PublicMenuItemOut(
                id=m.id,
                category_id=m.category_id,
                name_ar=m.name_ar,
                name_en=m.name_en,
                price=m.price,
            )
            for m in menu_items
        ],
        session_orders=session_orders,
    )


@router.post("/{qr_token}/orders", response_model=OrderOut, status_code=201)
async def create_public_qr_order(
    qr_token: str,
    payload: PublicQrOrderRequest,
    response: Response,
    idempotency_key_header: str | None = Header(default=None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
) -> OrderOut:
    idem_key = (idempotency_key_header or payload.idempotency_key or "").strip()
    if not idem_key:
        raise api_error(
            422,
            "IDEMPOTENCY_KEY_REQUIRED",
            "مفتاح منع التكرار مطلوب لإرسال الطلب",
            "Idempotency-Key header or idempotency_key field is required",
        )

    device = _get_device_by_token(db, qr_token)

    existing_order = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.tenant_id == device.tenant_id, Order.idempotency_key == idem_key)
    )
    if existing_order:
        response.status_code = 200
        return _serialize_order(existing_order)

    session = db.scalar(
        select(GamingSession)
        .where(
            GamingSession.device_id == device.id,
            GamingSession.tenant_id == device.tenant_id,
            GamingSession.status == "active",
        )
        .with_for_update()
    )
    if not session:
        raise api_error(
            409,
            "NO_ACTIVE_SESSION",
            "لا توجد جلسة نشطة على هذا الجهاز حالياً. يرجى طلب بدء الجلسة من الكاشير.",
            "No active gaming session on this device. Please ask the cashier to start your session.",
        )

    menu_ids = [i.menu_item_id for i in payload.items]
    menu_rows = db.scalars(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients).selectinload(RecipeIngredient.inventory_item))
        .where(MenuItem.tenant_id == device.tenant_id, MenuItem.id.in_(menu_ids))
    ).all()
    menu_by_id = {m.id: m for m in menu_rows}

    if len(menu_by_id) != len(set(menu_ids)):
        raise api_error(404, "MENU_ITEM_NOT_FOUND", "أحد الأصناف المطلوبة غير موجود", "One or more menu items not found")

    note = payload.customer_note.strip() if payload.customer_note and payload.customer_note.strip() else None

    order = Order(
        tenant_id=device.tenant_id,
        shift_id=session.shift_id,
        session_id=session.id,
        created_by=None,
        idempotency_key=idem_key,
        order_type="session",
        source="qr",
        customer_note=note,
        payment_method=None,
        status="confirmed",
    )
    db.add(order)
    db.flush()

    total_amount = Decimal("0.00")
    total_cogs = Decimal("0.00")
    created_items: list[OrderItem] = []

    for req_item in payload.items:
        m = menu_by_id[req_item.menu_item_id]
        if not m.is_active:
            raise api_error(409, "MENU_ITEM_INACTIVE", f"الصنف {m.name_ar} غير متاح حالياً", f"Menu item {m.name_en} is inactive")
        unit_cogs = compute_menu_item_cogs(m)
        line_total = quantize_money(Decimal(m.price) * Decimal(req_item.qty))
        line_cogs = quantize_money(unit_cogs * Decimal(req_item.qty))
        oi = OrderItem(
            order_id=order.id,
            menu_item_id=m.id,
            item_name_snapshot=m.name_ar,
            qty=req_item.qty,
            unit_price=m.price,
            unit_cogs=unit_cogs,
            line_total=line_total,
        )
        db.add(oi)
        created_items.append(oi)
        total_amount += line_total
        total_cogs += line_cogs

    order.total_amount = quantize_money(total_amount)
    order.total_cogs = quantize_money(total_cogs)
    db.flush()

    low_stock_alerts = deduct_inventory_for_order(
        db,
        tenant_id=device.tenant_id,
        actor_id=session.opened_by,
        order_id=order.id,
        menu_items_by_id=menu_by_id,
        order_items=created_items,
    )

    write_audit_log(
        db,
        tenant_id=device.tenant_id,
        actor_id=session.opened_by,
        action="qr_order_placed",
        entity_type="order",
        entity_id=order.id,
        reason=note,
        payload={
            "device_id": device.id,
            "device_name": device.name,
            "session_id": session.id,
            "total_amount": str(order.total_amount),
        },
    )
    db.commit()

    loaded = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order.id)
        .execution_options(populate_existing=True)
    )
    await floor_ws_manager.broadcast(
        "qr_order_created",
        device_id=device.id,
        session_id=session.id,
        payload={
            "device_name": device.name,
            "total_amount": str(order.total_amount),
            "customer_note": note,
            "items": [{"name": oi.item_name_snapshot, "qty": oi.qty} for oi in created_items],
        },
    )
    if low_stock_alerts:
        await floor_ws_manager.broadcast("low_stock", payload={"items": low_stock_alerts})
    return _serialize_order(loaded, low_stock_alerts)
