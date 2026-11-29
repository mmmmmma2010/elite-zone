"""Shift expenses, treasury cashflow ledger, and customer accounts (archive/restore + credit/debt)."""

from datetime import date, datetime, time, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.core import User
from app.models.finance import (
    Customer,
    CustomerTransaction,
    Expense,
    FinanceTransaction,
    Invoice,
    Shift,
)
from app.schemas.finance import (
    CustomerCreate,
    CustomerOut,
    CustomerPaymentRequest,
    CustomerTransactionOut,
    ExpenseCreate,
    ExpenseOut,
    FinanceBalanceOut,
    FinanceTransactionCreate,
    FinanceTransactionOut,
)
from app.security import effective_tenant_id, get_current_user, require_permission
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
    tid = effective_tenant_id(user)
    stmt = (
        select(Expense)
        .where(Expense.tenant_id == tid)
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
    tid = effective_tenant_id(user)
    shift = require_open_shift(db, user)
    expense = Expense(
        tenant_id=tid,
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
        tenant_id=tid,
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


@router.get("/finance/transactions", response_model=list[FinanceTransactionOut])
def list_finance_transactions(
    employee_id: str | None = Query(default=None),
    tx_type: str | None = Query(default=None),
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    user: User = Depends(require_permission("finance")),
    db: Session = Depends(get_db),
) -> list[FinanceTransactionOut]:
    tid = effective_tenant_id(user)
    stmt = (
        select(FinanceTransaction)
        .options(selectinload(FinanceTransaction.employee))
        .where(FinanceTransaction.tenant_id == tid)
        .order_by(FinanceTransaction.created_at.desc())
        .limit(200)
    )
    if employee_id:
        stmt = stmt.where(FinanceTransaction.employee_id == employee_id)
    if tx_type:
        stmt = stmt.where(FinanceTransaction.tx_type == tx_type)
    if from_date:
        stmt = stmt.where(FinanceTransaction.created_at >= datetime.combine(from_date, time.min, tzinfo=timezone.utc))
    if to_date:
        stmt = stmt.where(FinanceTransaction.created_at <= datetime.combine(to_date, time.max, tzinfo=timezone.utc))

    rows = db.scalars(stmt).all()
    return [
        FinanceTransactionOut(
            id=r.id,
            shift_id=r.shift_id,
            employee_id=r.employee_id,
            employee_name=r.employee.name if r.employee else "",
            tx_type=r.tx_type,  # type: ignore[arg-type]
            category=r.category,
            amount=r.amount,
            description=r.description,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/finance/transactions", response_model=FinanceTransactionOut, status_code=201)
def create_finance_transaction(
    payload: FinanceTransactionCreate,
    user: User = Depends(require_permission("finance")),
    db: Session = Depends(get_db),
) -> FinanceTransactionOut:
    tid = effective_tenant_id(user)
    open_shift = db.scalar(
        select(Shift).where(Shift.tenant_id == tid, Shift.cashier_id == user.id, Shift.status == "open")
    )
    tx = FinanceTransaction(
        tenant_id=tid,
        shift_id=open_shift.id if open_shift else None,
        employee_id=user.id,
        tx_type=payload.tx_type,
        category=payload.category.strip(),
        amount=quantize_money(payload.amount),
        description=payload.description.strip(),
    )
    db.add(tx)
    db.flush()
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action=f"finance_{payload.tx_type.lower()}",
        entity_type="finance_transaction",
        entity_id=tx.id,
        reason=tx.description,
        payload={"amount": str(tx.amount), "category": tx.category},
    )
    db.commit()
    db.refresh(tx)
    return FinanceTransactionOut(
        id=tx.id,
        shift_id=tx.shift_id,
        employee_id=tx.employee_id,
        employee_name=user.name,
        tx_type=tx.tx_type,  # type: ignore[arg-type]
        category=tx.category,
        amount=tx.amount,
        description=tx.description,
        created_at=tx.created_at,
    )


@router.get("/finance/balance", response_model=FinanceBalanceOut)
def get_finance_balance(
    user: User = Depends(require_permission("finance")),
    db: Session = Depends(get_db),
) -> FinanceBalanceOut:
    tid = effective_tenant_id(user)
    invoices_total = sum(
        (Decimal(i.total) for i in db.scalars(select(Invoice).where(Invoice.tenant_id == tid, Invoice.status == "COMPLETED")).all()),
        Decimal("0.00"),
    )
    txs = db.scalars(select(FinanceTransaction).where(FinanceTransaction.tenant_id == tid)).all()
    manual_income = sum((Decimal(t.amount) for t in txs if t.tx_type == "INCOME"), Decimal("0.00"))
    manual_expenses = sum((Decimal(t.amount) for t in txs if t.tx_type == "EXPENSE"), Decimal("0.00"))
    shift_expenses = sum(
        (Decimal(e.amount) for e in db.scalars(select(Expense).where(Expense.tenant_id == tid)).all()),
        Decimal("0.00"),
    )
    total_income = quantize_money(invoices_total + manual_income)
    total_expenses = quantize_money(manual_expenses + shift_expenses)
    return FinanceBalanceOut(
        total_income=total_income,
        total_expenses=total_expenses,
        treasury_balance=quantize_money(total_income - total_expenses),
    )


@router.get("/customers", response_model=list[CustomerOut])
def list_customers(
    include_archived: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CustomerOut]:
    tid = effective_tenant_id(user)
    stmt = select(Customer).where(Customer.tenant_id == tid).order_by(Customer.name)
    if not include_archived:
        stmt = stmt.where(Customer.archived_at.is_(None))
    rows = db.scalars(stmt).all()
    return [CustomerOut.model_validate(c) for c in rows]


@router.post("/customers", response_model=CustomerOut, status_code=201)
def create_customer(
    payload: CustomerCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CustomerOut:
    tid = effective_tenant_id(user)
    customer = Customer(
        tenant_id=tid,
        name=payload.name.strip(),
        phone=payload.phone.strip() if payload.phone else None,
        notes=payload.notes.strip() if payload.notes else None,
    )
    db.add(customer)
    db.commit()
    db.refresh(customer)
    return CustomerOut.model_validate(customer)


@router.post("/customers/{customer_id}/archive", response_model=CustomerOut)
def archive_customer(
    customer_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CustomerOut:
    tid = effective_tenant_id(user)
    cust = db.scalar(select(Customer).where(Customer.id == customer_id, Customer.tenant_id == tid))
    if not cust:
        raise api_error(404, "CUSTOMER_NOT_FOUND", "العميل غير موجود", "Customer not found")
    cust.archived_at = datetime.now(timezone.utc)
    write_audit_log(db, tenant_id=tid, actor_id=user.id, action="customer_archived", entity_type="customer", entity_id=cust.id)
    db.commit()
    db.refresh(cust)
    return CustomerOut.model_validate(cust)


@router.post("/customers/{customer_id}/restore", response_model=CustomerOut)
def restore_customer(
    customer_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CustomerOut:
    tid = effective_tenant_id(user)
    cust = db.scalar(select(Customer).where(Customer.id == customer_id, Customer.tenant_id == tid))
    if not cust:
        raise api_error(404, "CUSTOMER_NOT_FOUND", "العميل غير موجود", "Customer not found")
    cust.archived_at = None
    write_audit_log(db, tenant_id=tid, actor_id=user.id, action="customer_restored", entity_type="customer", entity_id=cust.id)
    db.commit()
    db.refresh(cust)
    return CustomerOut.model_validate(cust)


@router.post("/customers/{customer_id}/pay", response_model=CustomerOut)
def pay_customer_balance(
    customer_id: str,
    payload: CustomerPaymentRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CustomerOut:
    tid = effective_tenant_id(user)
    shift = require_open_shift(db, user)
    customer = db.scalar(
        select(Customer)
        .where(Customer.id == customer_id, Customer.tenant_id == tid)
        .with_for_update()
    )
    if not customer:
        raise api_error(404, "CUSTOMER_NOT_FOUND", "العميل غير موجود", "Customer not found")

    amt = quantize_money(payload.amount)
    customer.balance = quantize_money(Decimal(customer.balance) + amt)
    db.add(
        CustomerTransaction(
            tenant_id=tid,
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
        tenant_id=tid,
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
    tid = effective_tenant_id(user)
    customer = db.scalar(select(Customer).where(Customer.id == customer_id, Customer.tenant_id == tid))
    if not customer:
        raise api_error(404, "CUSTOMER_NOT_FOUND", "العميل غير موجود", "Customer not found")

    rows = db.scalars(
        select(CustomerTransaction)
        .where(CustomerTransaction.customer_id == customer.id, CustomerTransaction.tenant_id == tid)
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
