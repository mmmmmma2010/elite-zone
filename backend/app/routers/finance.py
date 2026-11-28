"""Shift expenses and customer credit/debt ledger endpoints."""

from decimal import Decimal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.core import User
from app.models.finance import Customer, CustomerTransaction, Expense
from app.schemas.finance import (
    CustomerCreate,
    CustomerOut,
    CustomerPaymentRequest,
    CustomerTransactionOut,
    ExpenseCreate,
    ExpenseOut,
)
from app.security import get_current_user
from app.services.audit import api_error, write_audit_log
from app.services.billing import quantize_money
from app.services.shifts import require_open_shift

router = APIRouter(prefix="/api/v1", tags=["finance"])


@router.get("/expenses", response_model=list[ExpenseOut])
def list_expenses(
    shift_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ExpenseOut]:
    stmt = (
        select(Expense)
        .where(Expense.tenant_id == user.tenant_id)
        .order_by(Expense.created_at.desc())
        .limit(100)
    )
    if shift_id:
        stmt = stmt.where(Expense.shift_id == shift_id)
    rows = db.scalars(stmt).all()
    return [
        ExpenseOut(
            id=e.id,
            shift_id=e.shift_id,
            category=e.category,
            amount=e.amount,
            description=e.description,
            created_by=e.created_by,
            created_at=e.created_at,
        )
        for e in rows
    ]


@router.post("/expenses", response_model=ExpenseOut, status_code=201)
def create_expense(
    payload: ExpenseCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExpenseOut:
    shift = require_open_shift(db, user)
    expense = Expense(
        tenant_id=user.tenant_id,
        shift_id=shift.id,
        created_by=user.id,
        category=payload.category.strip(),
        amount=quantize_money(payload.amount),
        description=payload.description.strip(),
    )
    db.add(expense)
    db.flush()
    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="expense_recorded",
        entity_type="expense",
        entity_id=expense.id,
        reason=expense.description,
        payload={"category": expense.category, "amount": str(expense.amount)},
    )
    db.commit()
    db.refresh(expense)
    return ExpenseOut(
        id=expense.id,
        shift_id=expense.shift_id,
        category=expense.category,
        amount=expense.amount,
        description=expense.description,
        created_by=expense.created_by,
        created_at=expense.created_at,
    )


@router.get("/customers", response_model=list[CustomerOut])
def list_customers(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CustomerOut]:
    rows = db.scalars(
        select(Customer).where(Customer.tenant_id == user.tenant_id).order_by(Customer.name)
    ).all()
    return [CustomerOut.model_validate(c) for c in rows]


@router.post("/customers", response_model=CustomerOut, status_code=201)
def create_customer(
    payload: CustomerCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CustomerOut:
    customer = Customer(
        tenant_id=user.tenant_id,
        name=payload.name.strip(),
        phone=payload.phone.strip() if payload.phone else None,
        notes=payload.notes.strip() if payload.notes else None,
    )
    db.add(customer)
    db.commit()
    db.refresh(customer)
    return CustomerOut.model_validate(customer)


@router.post("/customers/{customer_id}/pay", response_model=CustomerOut)
def pay_customer_balance(
    customer_id: str,
    payload: CustomerPaymentRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CustomerOut:
    shift = require_open_shift(db, user)
    customer = db.scalar(
        select(Customer)
        .where(Customer.id == customer_id, Customer.tenant_id == user.tenant_id)
        .with_for_update()
    )
    if not customer:
        raise api_error(404, "CUSTOMER_NOT_FOUND", "العميل غير موجود", "Customer not found")

    amt = quantize_money(payload.amount)
    customer.balance = quantize_money(Decimal(customer.balance) + amt)
    db.add(
        CustomerTransaction(
            tenant_id=user.tenant_id,
            customer_id=customer.id,
            shift_id=shift.id,
            actor_id=user.id,
            tx_type=payload.tx_type,
            payment_method=payload.payment_method,
            amount=amt,
            notes=payload.notes.strip() if payload.notes else None,
        )
    )
    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action=f"customer_{payload.tx_type}",
        entity_type="customer",
        entity_id=customer.id,
        reason=payload.notes,
        payload={"amount": str(amt), "payment_method": payload.payment_method, "new_balance": str(customer.balance)},
    )
    db.commit()
    db.refresh(customer)
    return CustomerOut.model_validate(customer)


@router.get("/customers/{customer_id}/ledger", response_model=list[CustomerTransactionOut])
def customer_ledger(
    customer_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CustomerTransactionOut]:
    customer = db.scalar(select(Customer).where(Customer.id == customer_id, Customer.tenant_id == user.tenant_id))
    if not customer:
        raise api_error(404, "CUSTOMER_NOT_FOUND", "العميل غير موجود", "Customer not found")

    rows = db.scalars(
        select(CustomerTransaction)
        .where(CustomerTransaction.customer_id == customer.id, CustomerTransaction.tenant_id == user.tenant_id)
        .order_by(CustomerTransaction.created_at.desc())
    ).all()
    return [
        CustomerTransactionOut(
            id=tx.id,
            customer_id=tx.customer_id,
            shift_id=tx.shift_id,
            session_id=tx.session_id,
            tx_type=tx.tx_type,
            payment_method=tx.payment_method,
            amount=tx.amount,
            notes=tx.notes,
            created_at=tx.created_at,
        )
        for tx in rows
    ]
