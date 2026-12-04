"""Cafeteria categories, products, raw materials, shortages, stock movements, POS orders, and QR order confirmation."""

from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, Header, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.core import Tenant, User
from app.models.finance import Customer, CustomerTransaction, Invoice, InvoicePayment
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
from app.routers.settings import get_or_create_settings
from app.schemas.pos import (
    CreateOrderRequest,
    InventoryAdjustRequest,
    InventoryItemCreate,
    InventoryItemOut,
    InventoryItemUpdate,
    MenuCatalogOut,
    MenuCategoryCreate,
    MenuCategoryOut,
    MenuItemCreate,
    MenuItemOut,
    MenuItemUpdate,
    OrderItemOut,
    OrderOut,
    RecipeIngredientOut,
    StockMovementOut,
    StockShortagesOut,
    VoidOrderRequest,
)
from app.security import (
    effective_tenant_id,
    get_current_user,
    require_permission,
    user_has_permission,
)
from app.services.audit import api_error, write_audit_log
from app.services.billing import compute_settlement_totals, generate_invoice_number, quantize_money
from app.services.inventory import (
    compute_menu_item_cogs,
    deduct_inventory_for_order,
    sync_inventory_from_packaged_menu,
    sync_packaged_menu_from_inventory,
)
from app.services.shifts import require_open_shift
from app.services.voids import cancel_invoice_effects, void_order_and_restore_stock

router = APIRouter(prefix="/api/v1", tags=["pos"])


def _product_stock_status(item: MenuItem) -> str:
    if item.made_to_order:
        return "IN_STOCK"
    if item.stock_qty <= 0:
        return "OUT_OF_STOCK"
    if item.stock_qty <= item.min_stock_threshold:
        return "LOW"
    return "IN_STOCK"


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
        made_to_order=item.made_to_order,
        stock_qty=item.stock_qty,
        min_stock_threshold=item.min_stock_threshold,
        stock_status=_product_stock_status(item),
        image_url=item.image_url,
        is_active=item.is_active,
        recipe_ingredients=ingredients,
    )


def _serialize_inventory_item(inv: InventoryItem) -> InventoryItemOut:
    return InventoryItemOut(
        id=inv.id,
        name_ar=inv.name_ar,
        name_en=inv.name_en,
        unit=inv.unit,  # type: ignore[arg-type]
        current_qty=inv.current_qty,
        min_threshold=inv.min_threshold,
        unit_cost=inv.unit_cost,
        is_active=inv.is_active,
        is_low_stock=Decimal(inv.current_qty) <= Decimal(inv.min_threshold),
        updated_at=inv.updated_at,
    )


def _serialize_order(
    order: Order,
    low_stock_alerts: list[dict] | None = None,
    *,
    device_name: str | None = None,
    invoice_number: str | None = None,
) -> OrderOut:
    return OrderOut(
        id=order.id,
        shift_id=order.shift_id,
        session_id=order.session_id,
        device_name=device_name,
        idempotency_key=order.idempotency_key,
        order_type=order.order_type,
        source=order.source,
        customer_note=order.customer_note,
        payment_method=order.payment_method,
        invoice_number=invoice_number,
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


@router.get("/categories", response_model=list[MenuCategoryOut])
def list_categories(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[MenuCategoryOut]:
    tid = effective_tenant_id(user)
    rows = db.scalars(select(MenuCategory).where(MenuCategory.tenant_id == tid).order_by(MenuCategory.sort_order)).all()
    return [MenuCategoryOut.model_validate(c) for c in rows]


@router.post("/categories", response_model=MenuCategoryOut, status_code=201)
def create_category(
    payload: MenuCategoryCreate,
    user: User = Depends(require_permission("inventory")),
    db: Session = Depends(get_db),
) -> MenuCategoryOut:
    tid = effective_tenant_id(user)
    cat = MenuCategory(
        tenant_id=tid,
        name_ar=payload.name_ar.strip(),
        name_en=payload.name_en.strip(),
        sort_order=payload.sort_order,
    )
    db.add(cat)
    db.commit()
    db.refresh(cat)
    return MenuCategoryOut.model_validate(cat)


@router.delete("/categories/{cat_id}", status_code=204)
def delete_category(
    cat_id: str,
    user: User = Depends(require_permission("inventory")),
    db: Session = Depends(get_db),
) -> None:
    tid = effective_tenant_id(user)
    cat = db.scalar(select(MenuCategory).where(MenuCategory.id == cat_id, MenuCategory.tenant_id == tid))
    if not cat:
        raise api_error(404, "CATEGORY_NOT_FOUND", "التصنيف غير موجود", "Category not found")
    in_use = db.scalar(select(MenuItem).where(MenuItem.category_id == cat.id).limit(1))
    if in_use:
        raise api_error(409, "CATEGORY_IN_USE", "لا يمكن حذف تصنيف يحتوي على أصناف", "Category has menu items")
    db.delete(cat)
    db.commit()


@router.get("/menu", response_model=MenuCatalogOut)
def get_menu(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MenuCatalogOut:
    tid = effective_tenant_id(user)
    categories = db.scalars(
        select(MenuCategory).where(MenuCategory.tenant_id == tid).order_by(MenuCategory.sort_order)
    ).all()
    items = db.scalars(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients).selectinload(RecipeIngredient.inventory_item))
        .where(MenuItem.tenant_id == tid)
        .order_by(MenuItem.name_ar)
    ).all()
    return MenuCatalogOut(
        categories=[MenuCategoryOut.model_validate(c) for c in categories],
        items=[_serialize_menu_item(i) for i in items],
    )


@router.post("/menu", response_model=MenuItemOut, status_code=201)
def create_menu_item(
    payload: MenuItemCreate,
    user: User = Depends(require_permission("inventory")),
    db: Session = Depends(get_db),
) -> MenuItemOut:
    tid = effective_tenant_id(user)
    cat = db.scalar(select(MenuCategory).where(MenuCategory.id == payload.category_id, MenuCategory.tenant_id == tid))
    if not cat:
        raise api_error(404, "CATEGORY_NOT_FOUND", "التصنيف غير موجود", "Menu category not found")

    item = MenuItem(
        tenant_id=tid,
        category_id=cat.id,
        name_ar=payload.name_ar.strip(),
        name_en=payload.name_en.strip(),
        price=quantize_money(payload.price),
        made_to_order=payload.made_to_order,
        stock_qty=0 if payload.made_to_order else payload.stock_qty,
        min_stock_threshold=payload.min_stock_threshold,
        image_url=payload.image_url,
        is_active=payload.is_active,
    )
    db.add(item)
    db.flush()

    for ing in payload.recipe_ingredients:
        inv = db.scalar(select(InventoryItem).where(InventoryItem.id == ing.inventory_item_id, InventoryItem.tenant_id == tid))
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
        tenant_id=tid,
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
async def update_menu_item(
    item_id: str,
    payload: MenuItemUpdate,
    user: User = Depends(require_permission("inventory")),
    db: Session = Depends(get_db),
) -> MenuItemOut:
    tid = effective_tenant_id(user)
    item = db.scalar(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients))
        .where(MenuItem.id == item_id, MenuItem.tenant_id == tid)
    )
    if not item:
        raise api_error(404, "MENU_ITEM_NOT_FOUND", "الصنف غير موجود", "Menu item not found")

    for field in ("category_id", "name_ar", "name_en", "made_to_order", "stock_qty", "min_stock_threshold", "image_url", "is_active"):
        val = getattr(payload, field)
        if val is not None:
            setattr(item, field, val.strip() if isinstance(val, str) else val)
    if payload.price is not None:
        item.price = quantize_money(payload.price)

    if payload.recipe_ingredients is not None:
        item.recipe_ingredients.clear()
        db.flush()
        for ing in payload.recipe_ingredients:
            inv = db.scalar(select(InventoryItem).where(InventoryItem.id == ing.inventory_item_id, InventoryItem.tenant_id == tid))
            if not inv:
                raise api_error(404, "INVENTORY_ITEM_NOT_FOUND", "خامة المخزون غير موجودة", "Inventory item not found")
            db.add(
                RecipeIngredient(
                    menu_item_id=item.id,
                    inventory_item_id=inv.id,
                    qty_required=quantize_money(ing.qty_required),
                )
            )

    synced_inv = False
    if payload.stock_qty is not None and not item.made_to_order:
        synced_inv = sync_inventory_from_packaged_menu(
            db,
            tenant_id=tid,
            actor_id=user.id,
            item=item,
            reason="Product stock adjustment",
        )

    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="menu_item_updated",
        entity_type="menu_item",
        entity_id=item.id,
        payload={"price": str(item.price), "is_active": item.is_active},
    )
    db.commit()
    if synced_inv:
        await floor_ws_manager.broadcast("device_updated", payload={"menu_stock_updated": item.id})

    loaded = db.scalar(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients).selectinload(RecipeIngredient.inventory_item))
        .where(MenuItem.id == item.id)
    )
    return _serialize_menu_item(loaded)


@router.get("/inventory", response_model=list[InventoryItemOut])
def list_inventory(
    include_inactive: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[InventoryItemOut]:
    tid = effective_tenant_id(user)
    stmt = select(InventoryItem).where(InventoryItem.tenant_id == tid).order_by(InventoryItem.name_ar)
    if not include_inactive:
        stmt = stmt.where(InventoryItem.is_active.is_(True))
    rows = db.scalars(stmt).all()
    return [_serialize_inventory_item(r) for r in rows]


@router.post("/inventory", response_model=InventoryItemOut, status_code=201)
def create_inventory_item(
    payload: InventoryItemCreate,
    user: User = Depends(require_permission("inventory")),
    db: Session = Depends(get_db),
) -> InventoryItemOut:
    tid = effective_tenant_id(user)
    inv = InventoryItem(
        tenant_id=tid,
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
                tenant_id=tid,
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


@router.patch("/inventory/{item_id}", response_model=InventoryItemOut)
def update_inventory_item(
    item_id: str,
    payload: InventoryItemUpdate,
    user: User = Depends(require_permission("inventory")),
    db: Session = Depends(get_db),
) -> InventoryItemOut:
    tid = effective_tenant_id(user)
    inv = db.scalar(select(InventoryItem).where(InventoryItem.id == item_id, InventoryItem.tenant_id == tid))
    if not inv:
        raise api_error(404, "INVENTORY_ITEM_NOT_FOUND", "خامة المخزون غير موجودة", "Inventory item not found")
    for field in ("name_ar", "name_en", "min_threshold", "unit_cost", "is_active"):
        val = getattr(payload, field)
        if val is not None:
            setattr(inv, field, val.strip() if isinstance(val, str) else val)
    db.commit()
    db.refresh(inv)
    return _serialize_inventory_item(inv)


@router.post("/inventory/{item_id}/adjust", response_model=InventoryItemOut)
async def adjust_inventory(
    item_id: str,
    payload: InventoryAdjustRequest,
    user: User = Depends(require_permission("inventory")),
    db: Session = Depends(get_db),
) -> InventoryItemOut:
    tid = effective_tenant_id(user)
    inv = db.scalar(
        select(InventoryItem)
        .where(InventoryItem.id == item_id, InventoryItem.tenant_id == tid)
        .with_for_update()
    )
    if not inv:
        raise api_error(404, "INVENTORY_ITEM_NOT_FOUND", "خامة المخزون غير موجودة", "Inventory item not found")

    if payload.movement_type == "adjustment" and payload.actual_qty is not None:
        target_qty = quantize_money(payload.actual_qty)
        delta = quantize_money(target_qty - Decimal(inv.current_qty))
        inv.current_qty = target_qty
    else:
        if payload.qty_delta is None:
            raise api_error(422, "QTY_REQUIRED", "يجب إدخال الكمية", "Quantity is required")
        if payload.movement_type == "purchase" and payload.qty_delta <= Decimal("0.00"):
            raise api_error(422, "POSITIVE_QTY_REQUIRED", "كمية الشراء يجب أن تكون موجبة", "Purchase quantity must be positive")
        delta = quantize_money(payload.qty_delta)
        new_qty = quantize_money(Decimal(inv.current_qty) + delta)
        if new_qty < Decimal("0.00"):
            raise api_error(422, "NEGATIVE_STOCK", "لا يمكن أن يكون رصيد المخزون أقل من صفر", "Inventory quantity cannot be negative")
        inv.current_qty = new_qty

    sync_packaged_menu_from_inventory(db, tenant_id=tid, inv=inv)

    if payload.new_unit_cost is not None:
        inv.unit_cost = quantize_money(payload.new_unit_cost)

    db.add(
        StockMovement(
            tenant_id=tid,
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
        tenant_id=tid,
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


@router.get("/stock/movements", response_model=list[StockMovementOut])
def list_stock_movements(
    limit: int = Query(default=100, ge=1, le=300),
    user: User = Depends(require_permission("inventory")),
    db: Session = Depends(get_db),
) -> list[StockMovementOut]:
    tid = effective_tenant_id(user)
    rows = db.scalars(
        select(StockMovement)
        .options(selectinload(StockMovement.inventory_item), selectinload(StockMovement.menu_item))
        .where(StockMovement.tenant_id == tid)
        .order_by(StockMovement.created_at.desc())
        .limit(limit)
    ).all()
    return [
        StockMovementOut(
            id=r.id,
            inventory_item_id=r.inventory_item_id,
            menu_item_id=r.menu_item_id,
            item_name=(r.inventory_item.name_ar if r.inventory_item else (r.menu_item.name_ar if r.menu_item else "")),
            movement_type=r.movement_type,
            qty_delta=r.qty_delta,
            unit_cost=r.unit_cost,
            reference_id=r.reference_id,
            reason=r.reason,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.get("/stock/shortages", response_model=StockShortagesOut)
def get_stock_shortages(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StockShortagesOut:
    tid = effective_tenant_id(user)
    products = db.scalars(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients).selectinload(RecipeIngredient.inventory_item))
        .where(
            MenuItem.tenant_id == tid,
            MenuItem.is_active.is_(True),
            MenuItem.made_to_order.is_(False),
            MenuItem.stock_qty <= MenuItem.min_stock_threshold,
        )
    ).all()
    raw = db.scalars(
        select(InventoryItem).where(
            InventoryItem.tenant_id == tid,
            InventoryItem.is_active.is_(True),
            InventoryItem.current_qty <= InventoryItem.min_threshold,
        )
    ).all()
    return StockShortagesOut(
        products=[_serialize_menu_item(p) for p in products],
        raw_materials=[_serialize_inventory_item(r) for r in raw],
    )


@router.get("/orders", response_model=list[OrderOut])
def list_orders(
    shift_id: str | None = Query(default=None),
    session_id: str | None = Query(default=None),
    order_type: str | None = Query(default=None),
    status: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, description="Alias of `status` (kept for older clients)"),
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[OrderOut]:
    tid = effective_tenant_id(user)
    stmt = (
        select(Order)
        .options(selectinload(Order.items), selectinload(Order.session).selectinload(GamingSession.device))
        .where(Order.tenant_id == tid)
        .order_by(Order.created_at.desc())
        .limit(limit)
    )
    if shift_id:
        stmt = stmt.where(Order.shift_id == shift_id)
    if session_id:
        stmt = stmt.where(Order.session_id == session_id)
    if order_type:
        stmt = stmt.where(Order.order_type == order_type)
    wanted_status = (status or status_filter or "").strip()
    if wanted_status:
        stmt = stmt.where(Order.status == wanted_status)
    rows = db.scalars(stmt).all()

    inv_by_order = {
        i.order_id: i.invoice_number
        for i in db.scalars(select(Invoice).where(Invoice.tenant_id == tid, Invoice.order_id.is_not(None))).all()
    }
    return [
        _serialize_order(
            o,
            device_name=o.session.device.name if o.session and o.session.device else None,
            invoice_number=inv_by_order.get(o.id),
        )
        for o in rows
    ]


@router.post("/orders", response_model=OrderOut, status_code=201)
async def create_order(
    payload: CreateOrderRequest,
    response: Response,
    idempotency_key_header: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderOut:
    tid = effective_tenant_id(user)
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
        .where(Order.tenant_id == tid, Order.idempotency_key == idem_key)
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
                GamingSession.tenant_id == tid,
            )
        )
        if not gaming_session or gaming_session.status == "closed":
            raise api_error(409, "SESSION_NOT_OPEN", "لا يمكن إضافة طلبات لجلسة مغلقة", "Cannot add orders to a closed session")
    else:
        if not payload.payment_method and not payload.payments:
            raise api_error(422, "PAYMENT_METHOD_REQUIRED", "يجب اختيار طريقة الدفع لطلب التيك أواي", "payment_method is required for takeaway orders")

    menu_ids = [i.menu_item_id for i in payload.items]
    menu_rows = db.scalars(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients).selectinload(RecipeIngredient.inventory_item))
        .where(MenuItem.tenant_id == tid, MenuItem.id.in_(menu_ids))
    ).all()
    menu_by_id = {m.id: m for m in menu_rows}

    if len(menu_by_id) != len(set(menu_ids)):
        raise api_error(404, "MENU_ITEM_NOT_FOUND", "أحد الأصناف المطلوبة غير موجود", "One or more menu items not found")

    primary_pm = payload.payments[0].method if payload.payments and len(payload.payments) == 1 else ("split" if payload.payments and len(payload.payments) > 1 else payload.payment_method)
    order = Order(
        tenant_id=tid,
        shift_id=shift.id,
        session_id=payload.session_id if payload.order_type == "session" else None,
        created_by=user.id,
        idempotency_key=idem_key,
        order_type=payload.order_type,
        source="staff",
        payment_method=primary_pm if payload.order_type == "takeaway" else None,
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
        tenant_id=tid,
        actor_id=user.id,
        order_id=order.id,
        menu_items_by_id=menu_by_id,
        order_items=created_items,
    )

    invoice_number: str | None = None
    if payload.order_type == "takeaway":
        tenant = db.get(Tenant, tid)
        settings = get_or_create_settings(db, tenant)
        if payload.discount_value > Decimal("0.00") and (not settings.discount_enabled or not user_has_permission(user, "apply_discounts")):
            raise api_error(403, "DISCOUNT_FORBIDDEN", "الخصم غير متاح", "Discounts are not permitted")
        if payload.discount_type == "PERCENTAGE" and payload.discount_value > Decimal("100.00"):
            raise api_error(422, "DISCOUNT_EXCEEDS_MAX", "نسبة الخصم لا يمكن أن تتجاوز 100%", "Percentage discount cannot exceed 100%")
        if payload.discount_type == "FIXED" and payload.discount_value > order.total_amount:
            raise api_error(
                422,
                "DISCOUNT_EXCEEDS_SUBTOTAL",
                f"الخصم ({payload.discount_value}) لا يمكن أن يتجاوز إجمالي الطلب ({order.total_amount})",
                f"Discount ({payload.discount_value}) cannot exceed order subtotal ({order.total_amount})",
            )

        settlement = compute_settlement_totals(
            subtotal_before_discount=order.total_amount,
            settings=settings,
            discount_type=payload.discount_type,
            discount_value=payload.discount_value,
            apply_service=payload.apply_service,
        )
        final_total = settlement["total"]
        if payload.payments and len(payload.payments) > 0:
            payment_lines = [(p.method, quantize_money(p.amount)) for p in payload.payments]
            if quantize_money(sum((a for _, a in payment_lines), Decimal("0.00"))) != final_total:
                raise api_error(422, "PAYMENT_SUM_MISMATCH", "مجموع المدفوعات لا يطابق الإجمالي", "Split payment total mismatch")
        else:
            payment_lines = [(payload.payment_method or "cash", final_total)]

        inv = Invoice(
            invoice_number=generate_invoice_number("CAF"),
            tenant_id=tid,
            shift_id=shift.id,
            cashier_id=user.id,
            invoice_type="CAFETERIA",
            order_id=order.id,
            customer_id=payload.customer_id,
            subtotal_before_discount=settlement["subtotal_before_discount"],
            discount_type=payload.discount_type,
            discount_value=payload.discount_value,
            discount_amount=settlement["discount_amount"],
            total_after_discount=settlement["total_after_discount"],
            service_charge=settlement["service_charge"],
            rounding_adjustment=settlement["rounding_adjustment"],
            total=final_total,
            status="COMPLETED",
        )
        db.add(inv)
        db.flush()
        invoice_number = inv.invoice_number
        credit_total = Decimal("0.00")
        for method, amt in payment_lines:
            db.add(InvoicePayment(invoice_id=inv.id, method=method, amount=amt))
            if method == "credit":
                credit_total += amt
        if credit_total > Decimal("0.00") and payload.customer_id:
            cust = db.scalar(select(Customer).where(Customer.id == payload.customer_id, Customer.tenant_id == tid).with_for_update())
            if cust:
                cust.balance = quantize_money(Decimal(cust.balance) - credit_total)
                db.add(
                    CustomerTransaction(
                        tenant_id=tid,
                        customer_id=cust.id,
                        shift_id=shift.id,
                        actor_id=user.id,
                        tx_type="session_credit",
                        payment_method="credit",
                        amount=credit_total,
                        notes=f"Cafeteria ({inv.invoice_number})",
                    )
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
    return _serialize_order(loaded, low_stock_alerts, invoice_number=invoice_number)


@router.post("/orders/{order_id}/confirm", response_model=OrderOut)
async def confirm_pending_order(
    order_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderOut:
    """Staff confirms a pending QR order onto the active session bill and deducts stock."""
    tid = effective_tenant_id(user)
    order = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order_id, Order.tenant_id == tid)
        .with_for_update()
    )
    if not order:
        raise api_error(404, "ORDER_NOT_FOUND", "الطلب غير موجود", "Order not found")
    if order.status != "pending":
        raise api_error(409, "ORDER_NOT_PENDING", "تمت معالجة هذا الطلب بالفعل", "Order is not pending")

    if order.session_id:
        sess = db.get(GamingSession, order.session_id)
        if not sess or sess.status == "closed":
            raise api_error(409, "SESSION_CLOSED", "الجلسة مغلقة بالفعل", "Session is already closed")

    menu_ids = [i.menu_item_id for i in order.items]
    menu_rows = db.scalars(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients).selectinload(RecipeIngredient.inventory_item))
        .where(MenuItem.tenant_id == tid, MenuItem.id.in_(menu_ids))
    ).all()
    menu_by_id = {m.id: m for m in menu_rows}

    order.status = "confirmed"
    order.created_by = user.id
    low_stock_alerts = deduct_inventory_for_order(
        db,
        tenant_id=tid,
        actor_id=user.id,
        order_id=order.id,
        menu_items_by_id=menu_by_id,
        order_items=list(order.items),
    )
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="qr_order_confirmed",
        entity_type="order",
        entity_id=order.id,
        payload={"session_id": order.session_id, "total_amount": str(order.total_amount)},
    )
    db.commit()

    loaded = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order.id)
        .execution_options(populate_existing=True)
    )
    await floor_ws_manager.broadcast("order_confirmed", session_id=order.session_id)
    if low_stock_alerts:
        await floor_ws_manager.broadcast("low_stock", payload={"items": low_stock_alerts})
    return _serialize_order(loaded, low_stock_alerts)


@router.post("/orders/{order_id}/reject", response_model=OrderOut)
async def reject_pending_order(
    order_id: str,
    payload: VoidOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderOut:
    tid = effective_tenant_id(user)
    order = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order_id, Order.tenant_id == tid)
        .with_for_update()
    )
    if not order:
        raise api_error(404, "ORDER_NOT_FOUND", "الطلب غير موجود", "Order not found")
    if order.status != "pending":
        raise api_error(409, "ORDER_NOT_PENDING", "تمت معالجة هذا الطلب بالفعل", "Order is not pending")

    order.status = "rejected"
    order.void_reason = payload.reason.strip()
    order.voided_by = user.id
    order.voided_at = datetime.now(timezone.utc)
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="qr_order_rejected",
        entity_type="order",
        entity_id=order.id,
        reason=order.void_reason,
    )
    db.commit()

    loaded = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order.id)
        .execution_options(populate_existing=True)
    )
    await floor_ws_manager.broadcast("order_rejected", session_id=order.session_id)
    return _serialize_order(loaded)


@router.post("/orders/{order_id}/void", response_model=OrderOut)
async def void_order(
    order_id: str,
    payload: VoidOrderRequest,
    user: User = Depends(require_permission("inventory")),
    db: Session = Depends(get_db),
) -> OrderOut:
    tid = effective_tenant_id(user)
    order = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order_id, Order.tenant_id == tid)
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

    reason = payload.reason.strip()
    void_order_and_restore_stock(db, tenant_id=tid, actor_id=user.id, order=order, reason=reason)

    # A takeaway order has its own CAFETERIA invoice: cancel it too so revenue, payments,
    # shift cash and treasury all drop the voided sale (and refund any customer credit).
    cancelled_invoice: str | None = None
    linked_invoice = db.scalar(
        select(Invoice)
        .options(selectinload(Invoice.payments))
        .where(Invoice.tenant_id == tid, Invoice.order_id == order.id, Invoice.status == "COMPLETED")
        .with_for_update()
    )
    if linked_invoice:
        cancel_invoice_effects(db, tenant_id=tid, actor_id=user.id, invoice=linked_invoice, reason=reason)
        cancelled_invoice = linked_invoice.invoice_number
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="order_voided",
        entity_type="order",
        entity_id=order.id,
        reason=order.void_reason,
        payload={"total_amount": str(order.total_amount), "cancelled_invoice": cancelled_invoice},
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
