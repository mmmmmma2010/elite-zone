"""Tenant settings endpoints (general, discount/service, printing) and sensitive data management."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.core import Tenant, TenantSettings, User
from app.models.finance import (
    Customer,
    CustomerTransaction,
    Expense,
    FinanceTransaction,
    Invoice,
    InvoicePayment,
    Shift,
)
from app.models.gaming import Device, DevicePriceHistory, Promotion, RewardRule, SessionSegment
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
from app.schemas.settings import (
    BackupImportPreviewOut,
    DestructiveConfirmRequest,
    TenantSettingsOut,
    TenantSettingsUpdate,
)
from app.security import effective_tenant_id, get_current_user, require_permission
from app.services.audit import api_error, write_audit_log

router = APIRouter(tags=["settings"])


def get_or_create_settings(db: Session, tenant: Tenant) -> TenantSettings:
    ts = db.scalar(select(TenantSettings).where(TenantSettings.tenant_id == tenant.id))
    if not ts:
        ts = TenantSettings(
            tenant_id=tenant.id,
            currency=tenant.currency,
            receipt_header=tenant.name,
        )
        db.add(ts)
        db.flush()
    return ts


def _serialize(tenant: Tenant, ts: TenantSettings) -> TenantSettingsOut:
    return TenantSettingsOut(
        id=ts.id,
        tenantId=tenant.id,
        cafeName=tenant.name,
        currency=ts.currency,
        currencySymbol=ts.currency_symbol,
        timezone=ts.timezone,
        roundingMinutes=tenant.rounding_minutes,
        roundToNearest5=ts.round_to_nearest_5,
        discountEnabled=ts.discount_enabled,
        serviceEnabled=ts.service_enabled,
        serviceType=ts.service_type,  # type: ignore[arg-type]
        serviceValue=ts.service_value,
        printEnabled=ts.print_enabled,
        paperSize=ts.paper_size,  # type: ignore[arg-type]
        printerName=ts.printer_name,
        copies=ts.copies,
        autoPrint=ts.auto_print,
        receiptHeader=ts.receipt_header,
        receiptFooter=ts.receipt_footer,
        updatedAt=ts.updated_at,
    )


@router.get("/api/v1/settings/tenant", response_model=TenantSettingsOut)
@router.get("/api/settings/tenant", response_model=TenantSettingsOut, include_in_schema=False)
def get_tenant_settings(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TenantSettingsOut:
    tid = effective_tenant_id(user)
    tenant = db.get(Tenant, tid)
    ts = get_or_create_settings(db, tenant)
    db.commit()
    db.refresh(ts)
    return _serialize(tenant, ts)


@router.patch("/api/v1/settings/tenant", response_model=TenantSettingsOut)
def update_tenant_settings(
    payload: TenantSettingsUpdate,
    user: User = Depends(require_permission("system_settings")),
    db: Session = Depends(get_db),
) -> TenantSettingsOut:
    tid = effective_tenant_id(user)
    tenant = db.get(Tenant, tid)
    ts = get_or_create_settings(db, tenant)

    if payload.cafeName is not None:
        tenant.name = payload.cafeName.strip()
    if payload.roundingMinutes is not None:
        tenant.rounding_minutes = payload.roundingMinutes
    if payload.currency is not None:
        ts.currency = payload.currency.strip()
        tenant.currency = ts.currency
    if payload.currencySymbol is not None:
        ts.currency_symbol = payload.currencySymbol.strip()
    if payload.timezone is not None:
        ts.timezone = payload.timezone.strip()
    if payload.roundToNearest5 is not None:
        ts.round_to_nearest_5 = payload.roundToNearest5
    if payload.discountEnabled is not None:
        ts.discount_enabled = payload.discountEnabled
    if payload.serviceEnabled is not None:
        ts.service_enabled = payload.serviceEnabled
    if payload.serviceType is not None:
        ts.service_type = payload.serviceType
    if payload.serviceValue is not None:
        ts.service_value = payload.serviceValue
    if payload.printEnabled is not None:
        ts.print_enabled = payload.printEnabled
    if payload.paperSize is not None:
        ts.paper_size = payload.paperSize
    if payload.printerName is not None:
        ts.printer_name = payload.printerName.strip() or None
    if payload.copies is not None:
        ts.copies = payload.copies
    if payload.autoPrint is not None:
        ts.auto_print = payload.autoPrint
    if payload.receiptHeader is not None:
        ts.receipt_header = payload.receiptHeader
    if payload.receiptFooter is not None:
        ts.receipt_footer = payload.receiptFooter

    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="tenant_settings_updated",
        entity_type="tenant_settings",
        entity_id=ts.id,
        payload=payload.model_dump(exclude_none=True, mode="json"),
    )
    db.commit()
    db.refresh(ts)
    db.refresh(tenant)
    return _serialize(tenant, ts)


@router.get("/api/v1/data/backup")
def export_json_backup(
    user: User = Depends(require_permission("system_settings")),
    db: Session = Depends(get_db),
) -> dict:
    tid = effective_tenant_id(user)
    tenant = db.get(Tenant, tid)
    ts = get_or_create_settings(db, tenant)
    devices = db.scalars(select(Device).where(Device.tenant_id == tid)).all()
    categories = db.scalars(select(MenuCategory).where(MenuCategory.tenant_id == tid)).all()
    menu_items = db.scalars(select(MenuItem).where(MenuItem.tenant_id == tid)).all()
    inventory = db.scalars(select(InventoryItem).where(InventoryItem.tenant_id == tid)).all()
    customers = db.scalars(select(Customer).where(Customer.tenant_id == tid)).all()

    return {
        "version": "2.0",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "tenant": {"name": tenant.name, "currency": ts.currency, "currency_symbol": ts.currency_symbol},
        "devices": [
            {
                "name": d.name,
                "device_type": d.device_type,
                "rate_single": str(d.rate_single),
                "rate_multi": str(d.rate_multi),
                "rate_match": str(d.rate_match),
                "supports_matches": d.supports_matches,
                "sort_order": d.sort_order,
            }
            for d in devices
        ],
        "categories": [{"id": c.id, "name_ar": c.name_ar, "name_en": c.name_en, "sort_order": c.sort_order} for c in categories],
        "menu_items": [
            {
                "category_id": m.category_id,
                "name_ar": m.name_ar,
                "name_en": m.name_en,
                "price": str(m.price),
                "made_to_order": m.made_to_order,
                "stock_qty": m.stock_qty,
            }
            for m in menu_items
        ],
        "inventory_items": [
            {
                "name_ar": i.name_ar,
                "name_en": i.name_en,
                "unit": i.unit,
                "current_qty": str(i.current_qty),
                "min_threshold": str(i.min_threshold),
                "unit_cost": str(i.unit_cost),
            }
            for i in inventory
        ],
        "customers": [
            {"name": c.name, "phone": c.phone, "balance": str(c.balance), "notes": c.notes}
            for c in customers
        ],
    }


@router.post("/api/v1/data/import/preview", response_model=BackupImportPreviewOut)
def preview_json_backup(
    backup: dict,
    _user: User = Depends(require_permission("system_settings")),
) -> BackupImportPreviewOut:
    return BackupImportPreviewOut(
        devices_count=len(backup.get("devices", [])),
        categories_count=len(backup.get("categories", [])),
        menu_items_count=len(backup.get("menu_items", [])),
        inventory_items_count=len(backup.get("inventory_items", [])),
        customers_count=len(backup.get("customers", [])),
    )


@router.post("/api/v1/data/import")
def import_json_backup(
    backup: dict,
    user: User = Depends(require_permission("system_settings")),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    """Restore catalog/devices/customers from backup without ever modifying owner account or passwords."""
    tid = effective_tenant_id(user)
    added = {"devices": 0, "categories": 0, "customers": 0}

    existing_dev_names = {d.name for d in db.scalars(select(Device).where(Device.tenant_id == tid)).all()}
    for d in backup.get("devices", []):
        if d.get("name") and d["name"] not in existing_dev_names:
            db.add(
                Device(
                    tenant_id=tid,
                    name=d["name"],
                    device_type=d.get("device_type", "PS5"),
                    rate_single=Decimal(str(d.get("rate_single", "0.00"))),
                    rate_multi=Decimal(str(d.get("rate_multi", "0.00"))),
                    rate_match=Decimal(str(d.get("rate_match", "0.00"))),
                    supports_matches=bool(d.get("supports_matches", True)),
                    sort_order=int(d.get("sort_order", 0)),
                )
            )
            added["devices"] += 1

    existing_cust_names = {c.name for c in db.scalars(select(Customer).where(Customer.tenant_id == tid)).all()}
    for c in backup.get("customers", []):
        if c.get("name") and c["name"] not in existing_cust_names:
            db.add(
                Customer(
                    tenant_id=tid,
                    name=c["name"],
                    phone=c.get("phone"),
                    balance=Decimal(str(c.get("balance", "0.00"))),
                    notes=c.get("notes"),
                )
            )
            added["customers"] += 1

    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="backup_imported",
        entity_type="tenant",
        entity_id=tid,
        payload=added,
    )
    db.commit()
    return added


@router.post("/api/v1/data/cleanup-90d")
def cleanup_old_records(
    user: User = Depends(require_permission("system_settings")),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    tid = effective_tenant_id(user)
    cutoff = datetime.now(timezone.utc) - timedelta(days=90)
    old_invoice_ids = db.scalars(
        select(Invoice.id).where(Invoice.tenant_id == tid, Invoice.created_at < cutoff)
    ).all()
    if old_invoice_ids:
        db.execute(delete(InvoicePayment).where(InvoicePayment.invoice_id.in_(old_invoice_ids)))
        db.execute(delete(Invoice).where(Invoice.id.in_(old_invoice_ids)))

    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="data_cleanup_90d",
        entity_type="tenant",
        entity_id=tid,
        payload={"deleted_invoices": len(old_invoice_ids)},
    )
    db.commit()
    return {"deleted_invoices": len(old_invoice_ids)}


@router.post("/api/v1/data/wipe-billing")
def wipe_billing_history(
    payload: DestructiveConfirmRequest,
    user: User = Depends(require_permission("system_settings")),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    if payload.confirmation.strip().upper() != "WIPE BILLING":
        raise api_error(422, "CONFIRMATION_MISMATCH", "اكتب WIPE BILLING للتأكيد", "Type WIPE BILLING to confirm")
    tid = effective_tenant_id(user)

    inv_ids = db.scalars(select(Invoice.id).where(Invoice.tenant_id == tid)).all()
    if inv_ids:
        db.execute(delete(InvoicePayment).where(InvoicePayment.invoice_id.in_(inv_ids)))
        db.execute(delete(Invoice).where(Invoice.id.in_(inv_ids)))
    ord_ids = db.scalars(select(Order.id).where(Order.tenant_id == tid)).all()
    if ord_ids:
        db.execute(delete(OrderItem).where(OrderItem.order_id.in_(ord_ids)))
        db.execute(delete(Order).where(Order.id.in_(ord_ids)))
    sess_ids = db.scalars(select(GamingSession.id).where(GamingSession.tenant_id == tid)).all()
    if sess_ids:
        db.execute(delete(SessionSegment).where(SessionSegment.session_id.in_(sess_ids)))
        db.execute(delete(CustomerTransaction).where(CustomerTransaction.tenant_id == tid))
        db.execute(delete(GamingSession).where(GamingSession.id.in_(sess_ids)))
    db.execute(delete(Expense).where(Expense.tenant_id == tid))
    db.execute(delete(FinanceTransaction).where(FinanceTransaction.tenant_id == tid))
    db.execute(delete(Shift).where(Shift.tenant_id == tid))
    for dev in db.scalars(select(Device).where(Device.tenant_id == tid)).all():
        if dev.status == "occupied":
            dev.status = "available"

    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="billing_wiped",
        entity_type="tenant",
        entity_id=tid,
    )
    db.commit()
    return {"status": "billing_wiped"}


@router.post("/api/v1/data/factory-reset")
def factory_reset(
    payload: DestructiveConfirmRequest,
    user: User = Depends(require_permission("system_settings")),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    if payload.confirmation.strip().upper() != "FACTORY RESET":
        raise api_error(422, "CONFIRMATION_MISMATCH", "اكتب FACTORY RESET للتأكيد", "Type FACTORY RESET to confirm")
    tid = effective_tenant_id(user)

    # Wipe billing first
    inv_ids = db.scalars(select(Invoice.id).where(Invoice.tenant_id == tid)).all()
    if inv_ids:
        db.execute(delete(InvoicePayment).where(InvoicePayment.invoice_id.in_(inv_ids)))
        db.execute(delete(Invoice).where(Invoice.id.in_(inv_ids)))
    ord_ids = db.scalars(select(Order.id).where(Order.tenant_id == tid)).all()
    if ord_ids:
        db.execute(delete(OrderItem).where(OrderItem.order_id.in_(ord_ids)))
        db.execute(delete(Order).where(Order.id.in_(ord_ids)))
    sess_ids = db.scalars(select(GamingSession.id).where(GamingSession.tenant_id == tid)).all()
    if sess_ids:
        db.execute(delete(SessionSegment).where(SessionSegment.session_id.in_(sess_ids)))
        db.execute(delete(CustomerTransaction).where(CustomerTransaction.tenant_id == tid))
        db.execute(delete(GamingSession).where(GamingSession.id.in_(sess_ids)))
    db.execute(delete(Expense).where(Expense.tenant_id == tid))
    db.execute(delete(FinanceTransaction).where(FinanceTransaction.tenant_id == tid))
    db.execute(delete(Shift).where(Shift.tenant_id == tid))
    db.execute(delete(StockMovement).where(StockMovement.tenant_id == tid))
    db.execute(delete(RewardRule).where(RewardRule.tenant_id == tid))
    db.execute(delete(Promotion).where(Promotion.tenant_id == tid))
    menu_ids = db.scalars(select(MenuItem.id).where(MenuItem.tenant_id == tid)).all()
    if menu_ids:
        db.execute(delete(RecipeIngredient).where(RecipeIngredient.menu_item_id.in_(menu_ids)))
        db.execute(delete(MenuItem).where(MenuItem.id.in_(menu_ids)))
    db.execute(delete(MenuCategory).where(MenuCategory.tenant_id == tid))
    db.execute(delete(InventoryItem).where(InventoryItem.tenant_id == tid))
    dev_ids = db.scalars(select(Device.id).where(Device.tenant_id == tid)).all()
    if dev_ids:
        db.execute(delete(DevicePriceHistory).where(DevicePriceHistory.device_id.in_(dev_ids)))
        db.execute(delete(Device).where(Device.id.in_(dev_ids)))
    db.execute(delete(Customer).where(Customer.tenant_id == tid))
    # Delete non-owner/non-super-admin staff
    db.execute(delete(User).where(User.tenant_id == tid, User.role.notin_(["owner", "admin", "super_admin"])))

    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="factory_reset",
        entity_type="tenant",
        entity_id=tid,
    )
    db.commit()
    return {"status": "factory_reset_complete"}
