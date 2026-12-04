"""Recipe COGS computation and atomic inventory deduction / void restoration for products & raw materials."""

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.pos import (
    InventoryItem,
    MenuItem,
    Order,
    OrderItem,
    RecipeIngredient,
    StockMovement,
)
from app.services.billing import quantize_money


def compute_menu_item_cogs(menu_item: MenuItem) -> Decimal:
    total = Decimal("0.00")
    for ing in menu_item.recipe_ingredients:
        if ing.inventory_item:
            total += Decimal(ing.qty_required) * Decimal(ing.inventory_item.unit_cost)
    return quantize_money(total)


def deduct_inventory_for_order(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    order_id: str,
    menu_items_by_id: dict[str, MenuItem],
    order_items: list[OrderItem],
) -> list[dict]:
    """Deduct product stock (if not made_to_order) and recipe raw materials atomically."""
    required_by_inv: dict[str, Decimal] = {}
    for oi in order_items:
        menu_item = menu_items_by_id[oi.menu_item_id]
        if not menu_item.made_to_order:
            menu_item.stock_qty = int(menu_item.stock_qty) - int(oi.qty)
            db.add(
                StockMovement(
                    tenant_id=tenant_id,
                    inventory_item_id=None,
                    menu_item_id=menu_item.id,
                    actor_id=actor_id,
                    movement_type="sale",
                    qty_delta=-Decimal(oi.qty),
                    unit_cost=compute_menu_item_cogs(menu_item),
                    reference_id=order_id,
                    reason="POS product sale",
                )
            )
        for ing in menu_item.recipe_ingredients:
            delta = Decimal(ing.qty_required) * Decimal(oi.qty)
            required_by_inv[ing.inventory_item_id] = required_by_inv.get(ing.inventory_item_id, Decimal("0.00")) + delta

    low_stock_alerts: list[dict] = []
    if not required_by_inv:
        return low_stock_alerts

    inv_rows = db.scalars(
        select(InventoryItem)
        .where(
            InventoryItem.tenant_id == tenant_id,
            InventoryItem.id.in_(list(required_by_inv.keys())),
        )
        .with_for_update()
    ).all()

    for inv in inv_rows:
        qty_used = quantize_money(required_by_inv[inv.id])
        inv.current_qty = quantize_money(Decimal(inv.current_qty) - qty_used)
        db.add(
            StockMovement(
                tenant_id=tenant_id,
                inventory_item_id=inv.id,
                menu_item_id=None,
                actor_id=actor_id,
                movement_type="sale",
                qty_delta=-qty_used,
                unit_cost=inv.unit_cost,
                reference_id=order_id,
                reason="POS recipe deduction",
            )
        )
        if Decimal(inv.current_qty) <= Decimal(inv.min_threshold):
            low_stock_alerts.append(
                {
                    "inventory_item_id": inv.id,
                    "name_ar": inv.name_ar,
                    "name_en": inv.name_en,
                    "current_qty": str(inv.current_qty),
                    "min_threshold": str(inv.min_threshold),
                    "unit": inv.unit,
                }
            )
    return low_stock_alerts


def restore_inventory_for_void(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    order: Order,
) -> None:
    """Restore product stock and recipe raw materials when a confirmed order is voided.

    Reverses the exact ``sale`` stock movements recorded for the order (so later recipe edits
    cannot skew the restoration). Falls back to the current recipe for legacy orders without
    recorded movements. Idempotent: an order is never restored twice.
    """
    already_restored = db.scalar(
        select(StockMovement.id).where(
            StockMovement.tenant_id == tenant_id,
            StockMovement.reference_id == order.id,
            StockMovement.movement_type == "void_restore",
        ).limit(1)
    )
    if already_restored:
        return

    sale_movements = db.scalars(
        select(StockMovement).where(
            StockMovement.tenant_id == tenant_id,
            StockMovement.reference_id == order.id,
            StockMovement.movement_type.in_(["sale", "sale_deduction"]),
        )
    ).all()

    restore_by_menu: dict[str, Decimal] = {}
    restore_by_inv: dict[str, Decimal] = {}
    if sale_movements:
        for mv in sale_movements:
            qty_back = abs(Decimal(mv.qty_delta))
            if mv.inventory_item_id:
                restore_by_inv[mv.inventory_item_id] = restore_by_inv.get(mv.inventory_item_id, Decimal("0.00")) + qty_back
            elif mv.menu_item_id:
                restore_by_menu[mv.menu_item_id] = restore_by_menu.get(mv.menu_item_id, Decimal("0.00")) + qty_back
    else:
        for oi in order.items:
            menu_item = db.get(MenuItem, oi.menu_item_id)
            if menu_item and not menu_item.made_to_order:
                restore_by_menu[menu_item.id] = restore_by_menu.get(menu_item.id, Decimal("0.00")) + Decimal(oi.qty)
            recipes = db.scalars(
                select(RecipeIngredient).where(RecipeIngredient.menu_item_id == oi.menu_item_id)
            ).all()
            for ing in recipes:
                delta = Decimal(ing.qty_required) * Decimal(oi.qty)
                restore_by_inv[ing.inventory_item_id] = restore_by_inv.get(ing.inventory_item_id, Decimal("0.00")) + delta

    unit_cogs_by_menu = {oi.menu_item_id: oi.unit_cogs for oi in order.items}
    for menu_id, qty_back in restore_by_menu.items():
        menu_item = db.get(MenuItem, menu_id)
        if not menu_item:
            continue
        menu_item.stock_qty = int(menu_item.stock_qty) + int(qty_back)
        db.add(
            StockMovement(
                tenant_id=tenant_id,
                inventory_item_id=None,
                menu_item_id=menu_item.id,
                actor_id=actor_id,
                movement_type="void_restore",
                qty_delta=qty_back,
                unit_cost=unit_cogs_by_menu.get(menu_id, Decimal("0.00")),
                reference_id=order.id,
                reason=order.void_reason,
            )
        )

    if not restore_by_inv:
        return

    inv_rows = db.scalars(
        select(InventoryItem)
        .where(
            InventoryItem.tenant_id == tenant_id,
            InventoryItem.id.in_(list(restore_by_inv.keys())),
        )
        .with_for_update()
    ).all()

    for inv in inv_rows:
        qty_back = quantize_money(restore_by_inv[inv.id])
        inv.current_qty = quantize_money(Decimal(inv.current_qty) + qty_back)
        db.add(
            StockMovement(
                tenant_id=tenant_id,
                inventory_item_id=inv.id,
                menu_item_id=None,
                actor_id=actor_id,
                movement_type="void_restore",
                qty_delta=qty_back,
                unit_cost=inv.unit_cost,
                reference_id=order.id,
                reason=order.void_reason,
            )
        )


def sync_packaged_menu_from_inventory(
    db: Session,
    *,
    tenant_id: str,
    inv: InventoryItem,
) -> None:
    """Keep 1-to-1 packaged MenuItem.stock_qty synchronized with its InventoryItem."""
    menu_items = db.scalars(
        select(MenuItem)
        .options(selectinload(MenuItem.recipe_ingredients))
        .where(MenuItem.tenant_id == tenant_id, MenuItem.made_to_order.is_(False))
    ).all()
    for item in menu_items:
        if len(item.recipe_ingredients) != 1:
            continue
        ing = item.recipe_ingredients[0]
        if ing.inventory_item_id == inv.id and Decimal(ing.qty_required) > Decimal("0.00"):
            item.stock_qty = max(0, int(Decimal(inv.current_qty) // Decimal(ing.qty_required)))


def sync_inventory_from_packaged_menu(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    item: MenuItem,
    reason: str = "Menu stock update",
) -> bool:
    """Keep single-ingredient raw InventoryItem synchronized when packaged MenuItem.stock_qty changes."""
    if item.made_to_order or len(item.recipe_ingredients) != 1:
        return False
    ing = item.recipe_ingredients[0]
    if Decimal(ing.qty_required) <= Decimal("0.00"):
        return False
    inv = db.scalar(
        select(InventoryItem)
        .where(InventoryItem.id == ing.inventory_item_id, InventoryItem.tenant_id == tenant_id)
        .with_for_update()
    )
    if not inv:
        return False
    target_inv_qty = quantize_money(Decimal(item.stock_qty) * Decimal(ing.qty_required))
    delta = quantize_money(target_inv_qty - Decimal(inv.current_qty))
    if delta == Decimal("0.00"):
        return False
    inv.current_qty = target_inv_qty
    db.add(
        StockMovement(
            tenant_id=tenant_id,
            inventory_item_id=inv.id,
            menu_item_id=None,
            actor_id=actor_id,
            movement_type="adjustment",
            qty_delta=delta,
            unit_cost=inv.unit_cost,
            reason=reason,
        )
    )
    return True
