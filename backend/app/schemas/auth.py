"""Authentication and staff management schemas."""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

StaffRole = Literal["super_admin", "owner", "admin", "manager", "cashier", "staff", "custom"]


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=160)
    password: str = Field(min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=4, max_length=128)


class UserOut(BaseModel):
    id: str
    tenant_id: str
    name: str
    username: str
    email: str | None = None
    role: str
    permissions: list[str]
    is_active: bool
    created_at: datetime


class TenantInfoOut(BaseModel):
    id: str
    name: str
    currency: str
    currency_symbol: str = "ج.م"
    timezone: str = "Africa/Cairo"
    rounding_minutes: int
    round_to_nearest_5: bool = False
    discount_enabled: bool = True
    service_enabled: bool = False
    service_type: str = "PERCENTAGE"
    service_value: Decimal = Decimal("0.00")
    print_enabled: bool = True
    paper_size: str = "80MM"
    auto_print: bool = False
    receipt_header: str | None = None
    receipt_footer: str | None = None


class ShiftSummaryBrief(BaseModel):
    id: str
    opened_at: datetime
    opening_float: Decimal
    status: str


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut
    tenant: TenantInfoOut
    active_shift: ShiftSummaryBrief | None = None
    impersonating: bool = False


class UserCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    username: str = Field(min_length=2, max_length=64, pattern=r"^[A-Za-z][A-Za-z0-9_.-]*$")
    email: str | None = Field(default=None, max_length=160)
    password: str = Field(min_length=4, max_length=128)
    role: StaffRole
    permissions: list[str] | None = None


class UserUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    email: str | None = Field(default=None, max_length=160)
    role: StaffRole | None = None
    permissions: list[str] | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=4, max_length=128)
