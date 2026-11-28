"""Schemas for cashier shifts, expenses, and customer credit/debt accounts."""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field


class OpenShiftRequest(BaseModel):
    opening_float: Decimal = Field(default=Decimal("0.00"), ge=0)


class CloseShiftRequest(BaseModel):
    actual_cash: Decimal = Field(ge=0)
    notes: str | None = None


class ShiftCashBreakdown(BaseModel):
    opening_float: Decimal
    cash_sales: Decimal
    wallet_sales: Decimal
    card_sales: Decimal
    credit_sales: Decimal
    debt_repayments_cash: Decimal
    debt_repayments_non_cash: Decimal
    expenses_total: Decimal
    expected_cash: Decimal


class ShiftOut(BaseModel):
    id: str
    cashier_id: str
    cashier_name: str
    opened_at: datetime
    closed_at: datetime | None
    opening_float: Decimal
    expected_cash: Decimal | None
    actual_cash: Decimal | None
    variance: Decimal | None
    status: str
    notes: str | None
    cash_breakdown: ShiftCashBreakdown | None = None


class ExpenseCreate(BaseModel):
    category: str = Field(min_length=1, max_length=60)
    amount: Decimal = Field(gt=0)
    description: str = Field(min_length=2, max_length=500)


class ExpenseOut(BaseModel):
    id: str
    shift_id: str
    category: str
    amount: Decimal
    description: str
    created_by: str
    created_at: datetime


class CustomerCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=32)
    notes: str | None = None


class CustomerOut(BaseModel):
    id: str
    name: str
    phone: str | None
    balance: Decimal
    notes: str | None
    created_at: datetime

    model_config = {"from_attributes": True}


class CustomerPaymentRequest(BaseModel):
    tx_type: Literal["repayment", "topup"] = "repayment"
    payment_method: Literal["cash", "wallet", "card"] = "cash"
    amount: Decimal = Field(gt=0)
    notes: str | None = None


class CustomerTransactionOut(BaseModel):
    id: str
    customer_id: str
    shift_id: str
    session_id: str | None
    tx_type: str
    payment_method: str
    amount: Decimal
    notes: str | None
    created_at: datetime
