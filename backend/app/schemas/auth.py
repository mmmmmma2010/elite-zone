"""Authentication and staff management schemas."""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class UserOut(BaseModel):
    id: str
    tenant_id: str
    name: str
    username: str
    role: Literal["owner", "manager", "cashier"]
    is_active: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class TenantInfoOut(BaseModel):
    id: str
    name: str
    currency: str
    rounding_minutes: int

    model_config = {"from_attributes": True}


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


class UserCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    username: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=4, max_length=128)
    role: Literal["owner", "manager", "cashier"]


class UserUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    role: Literal["owner", "manager", "cashier"] | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=4, max_length=128)
