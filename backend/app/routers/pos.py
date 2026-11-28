"""Cafeteria menu, recipes, inventory stocktakes, idempotent POS orders, and audited voids."""

from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, Header, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.core import User
from app.models.gaming import Session as GamingSession
from app.models.pos import (
    InventoryItem,
    MenuCategory,
    MenuItem,
    Order,
    OrderItem,
    RecipeIngredient,
    StockMovement,
)
from app.realtime import floor_ws_manager
from app.schemas.pos import (
    CreateOrderRequest,
    InventoryAdjustRequest,
    InventoryItemCreate,
    InventoryItemOut,
    MenuCatalogOut,
    MenuCategoryOut,
    MenuItemCreate,
    MenuItemOut,
    MenuItemUpdate,
    OrderItemOut,
    OrderOut,
    RecipeIngredientOut,
    VoidOrderRequest,
)
from app.security import get_current_user, require_roles
from app.services.audit import api_error, write_audit_log
from app.services.billing import quantize_money
from app.services.inventory import (
    compute_menu_item_cogs,
    deduct_inventory_for_order,
    restore_inventory_for_void,
)
from app.services.shifts import require_open_shift

router = APIRouter(prefix="/api/v1", tags=["pos"])


def _serialize_menu_item(item: MenuItem) -> MenuItemOut:
    unit_cogs = compute_menu_item_cogs(item)
    margin = quantize_money(Decimal(item.price) - unit_cogs)
    ingredients = [
        RecipeIngredientOut(
            inventory_item_id=ing.inventory_item_id,
            name_ar=ing.inventory_item.name_ar if ing.inventory_item else "",
            name_en=ing.inventory_item.name_en if ing.inventory_item else "",
            unit=ing.inventory_item.unit if ing.inventory_item else "pcs",
            qty_required=ing.qty_required,
            unit_cost=ing.inventory_item.unit_cost if ing.inventory_item else Decimal("0.00"),
        )
        for ing in item.recipe_ingredients
    ]
    return MenuItemOut(
        id=item.id,
        category_id=item.category_id,
        name_ar=item.name_ar,
        name_en=item.name_en,
        price=item.price,
        unit_cogs=unit_cogs,
        profit_margin=margin,
        is_active=item.is_active,
        recipe_ingredients=ingredients,
    )


def _serialize_inventory_item(inv: InventoryItem) -> InventoryItemOut:
    return InventoryItemOut(
        id=inv.id,
        name_ar=inv.name_ar,
        name_en=inv.name_en,
        unit=inv.unit,
        current_qty=inv.current_qty,
        min_threshold=inv.min_threshold,
        unit_cost=inv.unit_cost,
        is_low_stock=Decimal(inv.current_qty) <= Decimal(inv.min_threshold),
        updated_at=inv.updated_at,
    )


def _serialize_order(order: Order, low_stock_alerts: list[dict] | None = None) -> OrderOut:
    return OrderOut(
        id=order.id,
        shift_id=order.shift_id,
        session_id=order.session_id,
        idempotency_key=order.idempotency_key,
        order_type=order.order_type,
        source=order.source,
        customer_note=order.customer_note,
        payment_method=order.payment_method,
        status=order.status,
        total_amount=order.total_amount,
        total_cogs=order.total_cogs,
        void_reason=order.void_reason,
        created_at=order.created_at,
        items=[
            OrderItemOut(
                id=oi.id,
                menu_item_id=oi.menu_item_id,
                item_name_snapshot=oi.item_name_snapshot,
                qty=oi.qty,
                unit_price=oi.unit_price,
                unit_cogs=oi.unit_cogs,
                line_total=oi.line_total,
            )
            for oi in order.items
        ],
        low_stock_alerts=low_stock_alerts or [],
    )


@router.get("/menu", response_model=MenuCatalogOut)
def get_menu(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MenuCatalogOut:
    categories = db.scalars(
        select(MenuCategory).where(MenuCategory.tenant_id == user.tenant_id).order_by(MenuCategory.sort_order)
    ).all()
    items = db.scalars(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients).selectinload(RecipeIngredient.inventory_item))
        .where(MenuItem.tenant_id == user.tenant_id)
        .order_by(MenuItem.name_ar)
    ).all()
    return MenuCatalogOut(
        categories=[MenuCategoryOut.model_validate(c) for c in categories],
        items=[_serialize_menu_item(i) for i in items],
    )


@router.post("/menu", response_model=MenuItemOut, status_code=201)
def create_menu_item(
    payload: MenuItemCreate,
    user: User = Depends(require_roles("owner", "manager")),
    db: Session = Depends(get_db),
) -> MenuItemOut:
    cat = db.scalar(select(MenuCategory).where(MenuCategory.id == payload.category_id, MenuCategory.tenant_id == user.tenant_id))
    if not cat:
        raise api_error(404, "CATEGORY_NOT_FOUND", "التصنيف غير موجود", "Menu category not found")

    item = MenuItem(
        tenant_id=user.tenant_id,
        category_id=cat.id,
        name_ar=payload.name_ar.strip(),
        name_en=payload.name_en.strip(),
        price=quantize_money(payload.price),
        is_active=payload.is_active,
    )
    db.add(item)
    db.flush()

    for ing in payload.recipe_ingredients:
        inv = db.scalar(select(InventoryItem).where(InventoryItem.id == ing.inventory_item_id, InventoryItem.tenant_id == user.tenant_id))
        if not inv:
            raise api_error(404, "INVENTORY_ITEM_NOT_FOUND", "خامة المخزون غير موجودة", "Inventory item not found")
        db.add(
            RecipeIngredient(
                menu_item_id=item.id,
                inventory_item_id=inv.id,
                qty_required=quantize_money(ing.qty_required),
            )
        )

    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="menu_item_created",
        entity_type="menu_item",
        entity_id=item.id,
        payload={"name_ar": item.name_ar, "price": str(item.price)},
    )
    db.commit()

    loaded = db.scalar(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients).selectinload(RecipeIngredient.inventory_item))
        .where(MenuItem.id == item.id)
    )
    return _serialize_menu_item(loaded)


@router.patch("/menu/{item_id}", response_model=MenuItemOut)
def update_menu_item(
    item_id: str,
    payload: MenuItemUpdate,
    user: User = Depends(require_roles("owner", "manager")),
    db: Session = Depends(get_db),
) -> MenuItemOut:
    item = db.scalar(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients))
        .where(MenuItem.id == item_id, MenuItem.tenant_id == user.tenant_id)
    )
    if not item:
        raise api_error(404, "MENU_ITEM_NOT_FOUND", "الصنف غير موجود", "Menu item not found")

    if payload.category_id is not None:
        item.category_id = payload.category_id
    if payload.name_ar is not None:
        item.name_ar = payload.name_ar.strip()
    if payload.name_en is not None:
        item.name_en = payload.name_en.strip()
    if payload.price is not None:
        item.price = quantize_money(payload.price)
    if payload.is_active is not None:
        item.is_active = payload.is_active

    if payload.recipe_ingredients is not None:
        item.recipe_ingredients.clear()
        db.flush()
        for ing in payload.recipe_ingredients:
            inv = db.scalar(select(InventoryItem).where(InventoryItem.id == ing.inventory_item_id, InventoryItem.tenant_id == user.tenant_id))
            if not inv:
                raise api_error(404, "INVENTORY_ITEM_NOT_FOUND", "خامة المخزون غير موجودة", "Inventory item not found")
            db.add(
                RecipeIngredient(
                    menu_item_id=item.id,
                    inventory_item_id=inv.id,
                    qty_required=quantize_money(ing.qty_required),
                )
            )

    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="menu_item_updated",
        entity_type="menu_item",
        entity_id=item.id,
        payload={"price": str(item.price), "is_active": item.is_active},
    )
    db.commit()

    loaded = db.scalar(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients).selectinload(RecipeIngredient.inventory_item))
        .where(MenuItem.id == item.id)
    )
    return _serialize_menu_item(loaded)


@router.get("/inventory", response_model=list[InventoryItemOut])
def list_inventory(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[InventoryItemOut]:
    rows = db.scalars(
        select(InventoryItem).where(InventoryItem.tenant_id == user.tenant_id).order_by(InventoryItem.name_ar)
    ).all()
    return [_serialize_inventory_item(r) for r in rows]


@router.post("/inventory", response_model=InventoryItemOut, status_code=201)
def create_inventory_item(
    payload: InventoryItemCreate,
    user: User = Depends(require_roles("owner", "manager")),
    db: Session = Depends(get_db),
) -> InventoryItemOut:
    inv = InventoryItem(
        tenant_id=user.tenant_id,
        name_ar=payload.name_ar.strip(),
        name_en=payload.name_en.strip(),
        unit=payload.unit,
        current_qty=quantize_money(payload.current_qty),
        min_threshold=quantize_money(payload.min_threshold),
        unit_cost=quantize_money(payload.unit_cost),
    )
    db.add(inv)
    db.flush()
    if inv.current_qty > Decimal("0.00"):
        db.add(
            StockMovement(
                tenant_id=user.tenant_id,
                inventory_item_id=inv.id,
                actor_id=user.id,
                movement_type="purchase",
                qty_delta=inv.current_qty,
                unit_cost=inv.unit_cost,
                reason="Initial stock",
            )
        )
    db.commit()
    db.refresh(inv)
    return _serialize_inventory_item(inv)


@router.post("/inventory/{item_id}/adjust", response_model=InventoryItemOut)
async def adjust_inventory(
    item_id: str,
    payload: InventoryAdjustRequest,
    user: User = Depends(require_roles("owner", "manager")),
    db: Session = Depends(get_db),
) -> InventoryItemOut:
    inv = db.scalar(
        select(InventoryItem)
        .where(InventoryItem.id == item_id, InventoryItem.tenant_id == user.tenant_id)
        .with_for_update()
    )
    if not inv:
        raise api_error(404, "INVENTORY_ITEM_NOT_FOUND", "خامة المخزون غير موجودة", "Inventory item not found")

    if payload.movement_type == "purchase" and payload.qty_delta <= Decimal("0.00"):
        raise api_error(422, "POSITIVE_QTY_REQUIRED", "كمية الشراء يجب أن تكون موجبة", "Purchase quantity must be positive")

    delta = quantize_money(payload.qty_delta)
    inv.current_qty = quantize_money(Decimal(inv.current_qty) + delta)
    if payload.new_unit_cost is not None:
        inv.unit_cost = quantize_money(payload.new_unit_cost)

    db.add(
        StockMovement(
            tenant_id=user.tenant_id,
            inventory_item_id=inv.id,
            actor_id=user.id,
            movement_type=payload.movement_type,
            qty_delta=delta,
            unit_cost=inv.unit_cost,
            reason=payload.reason.strip(),
        )
    )
    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action=f"inventory_{payload.movement_type}",
        entity_type="inventory_item",
        entity_id=inv.id,
        reason=payload.reason.strip(),
        payload={"qty_delta": str(delta), "new_qty": str(inv.current_qty)},
    )
    db.commit()
    db.refresh(inv)
    await floor_ws_manager.broadcast("device_updated", payload={"inventory_adjusted": inv.id})
    return _serialize_inventory_item(inv)


@router.get("/orders", response_model=list[OrderOut])
def list_orders(
    shift_id: str | None = Query(default=None),
    session_id: str | None = Query(default=None),
    order_type: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[OrderOut]:
    stmt = (
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.tenant_id == user.tenant_id)
        .order_by(Order.created_at.desc())
        .limit(limit)
    )
    if shift_id:
        stmt = stmt.where(Order.shift_id == shift_id)
    if session_id:
        stmt = stmt.where(Order.session_id == session_id)
    if order_type:
        stmt = stmt.where(Order.order_type == order_type)
    rows = db.scalars(stmt).all()
    return [_serialize_order(o) for o in rows]


@router.post("/orders", response_model=OrderOut, status_code=201)
async def create_order(
    payload: CreateOrderRequest,
    response: Response,
    idempotency_key_header: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(get_current_user),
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

    existing_order = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.tenant_id == user.tenant_id, Order.idempotency_key == idem_key)
    )
    if existing_order:
        response.status_code = 200
        return _serialize_order(existing_order)

    shift = require_open_shift(db, user)

    if payload.order_type == "session":
        if not payload.session_id:
            raise api_error(422, "SESSION_ID_REQUIRED", "يجب تحديد الجلسة لربط الطلب", "session_id is required for session orders")
        gaming_session = db.scalar(
            select(GamingSession).where(
                GamingSession.id == payload.session_id,
                GamingSession.tenant_id == user.tenant_id,
            )
        )
        if not gaming_session or gaming_session.status == "closed":
            raise api_error(409, "SESSION_NOT_OPEN", "لا يمكن إضافة طلبات لجلسة مغلقة", "Cannot add orders to a closed session")
    else:
        if not payload.payment_method:
            raise api_error(422, "PAYMENT_METHOD_REQUIRED", "يجب اختيار طريقة الدفع لطلب التيك أواي", "payment_method is required for takeaway orders")

    menu_ids = [i.menu_item_id for i in payload.items]
    menu_rows = db.scalars(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients).selectinload(RecipeIngredient.inventory_item))
        .where(MenuItem.tenant_id == user.tenant_id, MenuItem.id.in_(menu_ids))
    ).all()
    menu_by_id = {m.id: m for m in menu_rows}

    if len(menu_by_id) != len(set(menu_ids)):
        raise api_error(404, "MENU_ITEM_NOT_FOUND", "أحد الأصناف المطلوبة غير موجود", "One or more menu items not found")

    order = Order(
        tenant_id=user.tenant_id,
        shift_id=shift.id,
        session_id=payload.session_id if payload.order_type == "session" else None,
        created_by=user.id,
        idempotency_key=idem_key,
        order_type=payload.order_type,
        payment_method=payload.payment_method if payload.order_type == "takeaway" else None,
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
        tenant_id=user.tenant_id,
        actor_id=user.id,
        order_id=order.id,
        menu_items_by_id=menu_by_id,
        order_items=created_items,
    )
    db.commit()

    loaded = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order.id)
        .execution_options(populate_existing=True)
    )
    await floor_ws_manager.broadcast("order_created", session_id=order.session_id)
    if low_stock_alerts:
        await floor_ws_manager.broadcast("low_stock", payload={"items": low_stock_alerts})
    return _serialize_order(loaded, low_stock_alerts)


@router.post("/orders/{order_id}/void", response_model=OrderOut)
async def void_order(
    order_id: str,
    payload: VoidOrderRequest,
    user: User = Depends(require_roles("owner", "manager")),
    db: Session = Depends(get_db),
) -> OrderOut:
    order = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order_id, Order.tenant_id == user.tenant_id)
        .with_for_update()
    )
    if not order:
        raise api_error(404, "ORDER_NOT_FOUND", "الطلب غير موجود", "Order not found")
    if order.status == "voided":
        raise api_error(409, "ORDER_ALREADY_VOIDED", "هذا الطلب ملغى بالفعل", "Order is already voided")

    if order.session_id:
        sess = db.get(GamingSession, order.session_id)
        if sess and sess.status == "closed":
            raise api_error(409, "SESSION_CLOSED", "لا يمكن إلغاء طلب بعد إغلاق الفاتورة", "Cannot void an order of a closed session")

    order.status = "voided"
    order.void_reason = payload.reason.strip()
    order.voided_by = user.id
    order.voided_at = datetime.now(timezone.utc)

    restore_inventory_for_void(db, tenant_id=user.tenant_id, actor_id=user.id, order=order)
    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="order_voided",
        entity_type="order",
        entity_id=order.id,
        reason=order.void_reason,
        payload={"total_amount": str(order.total_amount)},
    )
    db.commit()

    loaded = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order.id)
        .execution_options(populate_existing=True)
    )
    await floor_ws_manager.broadcast("order_voided", session_id=order.session_id)
    return _serialize_order(loaded)
