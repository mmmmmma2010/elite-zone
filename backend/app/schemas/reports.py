"""Pydantic schemas for P&L reports, invoices explorer, device utilization, and audit trail."""

from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, Field


class ReportsSummaryOut(BaseModel):
    gaming_revenue: Decimal
    cafeteria_revenue: Decimal
    discounts_total: Decimal
    net_revenue: Decimal
    cafeteria_cogs: Decimal
    expenses_total: Decimal
    other_income: Decimal = Decimal("0.00")
    net_profit: Decimal
    sessions_count: int
    orders_count: int
    low_stock_count: int
    payment_split: dict[str, Decimal]


class DeviceUtilizationOut(BaseModel):
    device_id: str
    device_name: str
    device_type: str
    sessions_count: int
    total_minutes: int
    gaming_revenue: Decimal


class AuditLogOut(BaseModel):
    id: str
    actor_id: str
    actor_name: str
    action: str
    entity_type: str
    entity_id: str
    reason: str | None
    payload_json: str
    created_at: datetime


class InvoicePaymentDetailOut(BaseModel):
    method: str
    amount: Decimal


class InvoiceLineItemOut(BaseModel):
    label: str
    qty: str
    unit_price: Decimal
    total: Decimal


class InvoiceOut(BaseModel):
    id: str
    invoice_number: str
    shift_id: str
    cashier_id: str
    cashier_name: str
    invoice_type: str
    session_id: str | None
    order_id: str | None
    device_id: str | None
    customer_id: str | None
    subtotal_before_discount: Decimal
    discount_type: str
    discount_value: Decimal
    discount_amount: Decimal
    total_after_discount: Decimal
    service_charge: Decimal
    rounding_adjustment: Decimal
    total: Decimal
    status: str
    cancel_reason: str | None
    created_at: datetime
    payments: list[InvoicePaymentDetailOut]


class InvoiceDetailOut(InvoiceOut):
    device_name: str | None = None
    device_type: str | None = None
    customer_name: str | None = None
    session_minutes: int | None = None
    started_at: datetime | None = None
    ended_at: datetime | None = None
    line_items: list[InvoiceLineItemOut] = []


class ProductProfitabilityOut(BaseModel):
    menu_item_id: str
    name_ar: str
    name_en: str
    qty_sold: int
    revenue: Decimal
    cogs: Decimal
    net_profit: Decimal
    margin_pct: Decimal


class PurchaseNeedOut(BaseModel):
    inventory_item_id: str
    name_ar: str
    name_en: str
    unit: str
    consumed_qty: Decimal
    current_qty: Decimal
    min_threshold: Decimal
    suggested_reorder_qty: Decimal
    unit_cost: Decimal
    estimated_cost: Decimal


class CancelInvoiceRequest(BaseModel):
    reason: str = Field(min_length=2, max_length=500)
