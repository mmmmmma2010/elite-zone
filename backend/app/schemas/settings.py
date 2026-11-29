"""Schemas for tenant settings and sensitive data management."""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field


class TenantSettingsOut(BaseModel):
    id: str
    tenantId: str
    cafeName: str
    currency: str
    currencySymbol: str
    timezone: str
    roundingMinutes: int
    roundToNearest5: bool
    discountEnabled: bool
    serviceEnabled: bool
    serviceType: Literal["PERCENTAGE", "FIXED"]
    serviceValue: Decimal
    printEnabled: bool
    paperSize: Literal["58MM", "80MM", "A4"]
    printerName: str | None = None
    copies: int
    autoPrint: bool
    receiptHeader: str | None = None
    receiptFooter: str | None = None
    updatedAt: datetime


class TenantSettingsUpdate(BaseModel):
    cafeName: str | None = Field(default=None, min_length=2, max_length=120)
    currency: str | None = Field(default=None, min_length=1, max_length=10)
    currencySymbol: str | None = Field(default=None, min_length=1, max_length=16)
    timezone: str | None = Field(default=None, min_length=2, max_length=64)
    roundingMinutes: int | None = Field(default=None, ge=1, le=60)
    roundToNearest5: bool | None = None
    discountEnabled: bool | None = None
    serviceEnabled: bool | None = None
    serviceType: Literal["PERCENTAGE", "FIXED"] | None = None
    serviceValue: Decimal | None = Field(default=None, ge=0)
    printEnabled: bool | None = None
    paperSize: Literal["58MM", "80MM", "A4"] | None = None
    printerName: str | None = Field(default=None, max_length=120)
    copies: int | None = Field(default=None, ge=1, le=5)
    autoPrint: bool | None = None
    receiptHeader: str | None = None
    receiptFooter: str | None = None


class BackupImportPreviewOut(BaseModel):
    devices_count: int
    categories_count: int
    menu_items_count: int
    inventory_items_count: int
    customers_count: int


class DestructiveConfirmRequest(BaseModel):
    confirmation: str = Field(min_length=2, max_length=80)
