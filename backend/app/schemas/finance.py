"""Schemas for cashier shifts, X-report, treasury ledger, expenses, and customer accounts."""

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
    instapay_sales: Decimal = Decimal("0.00")
    non_cash_total: Decimal = Decimal("0.00")
    credit_sales: Decimal
    credit_consumed: Decimal = Decimal("0.00")
    credit_topups: Decimal = Decimal("0.00")
    debt_created: Decimal = Decimal("0.00")
    debt_settled: Decimal = Decimal("0.00")
    gaming_total: Decimal = Decimal("0.00")
    cafeteria_total: Decimal = Decimal("0.00")
    other_income: Decimal = Decimal("0.00")
    debt_repayments_cash: Decimal
    debt_repayments_non_cash: Decimal
    expenses_total: Decimal
    expected_cash: Decimal
    session_count: int = 0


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


class FinanceTransactionCreate(BaseModel):
    tx_type: Literal["INCOME", "EXPENSE"]
    category: str = Field(default="general", min_length=1, max_length=60)
    amount: Decimal = Field(gt=0)
    description: str = Field(min_length=2, max_length=500)


class FinanceTransactionOut(BaseModel):
    id: str
    shift_id: str | None
    employee_id: str
    employee_name: str
    tx_type: Literal["INCOME", "EXPENSE"]
    category: str
    amount: Decimal
    description: str
    created_at: datetime


class FinanceBalanceOut(BaseModel):
    total_income: Decimal
    total_expenses: Decimal
    treasury_balance: Decimal


class CustomerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str | None = Field(default=None, max_length=32)
    notes: str | None = None


class CustomerUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    phone: str | None = Field(default=None, max_length=32)
    notes: str | None = None


class CustomerOut(BaseModel):
    id: str
    name: str
    phone: str | None
    balance: Decimal
    notes: str | None
    archived_at: datetime | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class CustomerPaymentRequest(BaseModel):
    tx_type: Literal["repayment", "topup"] = "repayment"
    payment_method: Literal["cash", "wallet", "card", "instapay"] = "cash"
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
