"""Pydantic schemas for P&L reports, device utilization, and audit trail."""

from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel


class ReportsSummaryOut(BaseModel):
    gaming_revenue: Decimal
    cafeteria_revenue: Decimal
    discounts_total: Decimal
    net_revenue: Decimal
    cafeteria_cogs: Decimal
    expenses_total: Decimal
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
