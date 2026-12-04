"""Shift enforcement and full payment reconciliation math (cash, card, wallet, instapay, credit)."""

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.core import User
from app.models.finance import (
    CustomerTransaction,
    Expense,
    FinanceTransaction,
    Invoice,
    Shift,
)
from app.models.gaming import Session as GamingSession
from app.security import effective_tenant_id
from app.services.audit import api_error
from app.services.billing import quantize_money


def require_open_shift(db: Session, user: User) -> Shift:
    """Ensure the authenticated user currently has an open shift."""
    tid = effective_tenant_id(user)
    shift = db.scalar(
        select(Shift).where(
            Shift.tenant_id == tid,
            Shift.cashier_id == user.id,
            Shift.status == "open",
        )
    )
    if not shift:
        raise api_error(
            409,
            "SHIFT_REQUIRED",
            "يجب فتح وردية أولاً قبل تنفيذ هذه العملية",
            "An open shift is required before performing this action",
        )
    return shift


def compute_shift_cash_summary(db: Session, shift: Shift) -> dict:
    """Aggregate shift gaming/cafeteria totals, treasury entries, and payment method reconciliation."""
    invoices = db.scalars(
        select(Invoice)
        .options(selectinload(Invoice.payments))
        .where(Invoice.shift_id == shift.id, Invoice.status == "COMPLETED")
    ).all()

    closed_sessions = db.scalars(
        select(GamingSession).where(
            GamingSession.shift_id == shift.id,
            GamingSession.status == "closed",
        )
    ).all()
    cancelled_session_ids = set(
        db.scalars(
            select(Invoice.session_id).where(
                Invoice.shift_id == shift.id,
                Invoice.status == "CANCELLED",
                Invoice.session_id.is_not(None),
            )
        ).all()
    )
    closed_sessions = [s for s in closed_sessions if s.id not in cancelled_session_ids]

    expenses = db.scalars(select(Expense).where(Expense.shift_id == shift.id)).all()
    finance_txs = db.scalars(
        select(FinanceTransaction).where(FinanceTransaction.shift_id == shift.id)
    ).all()

    all_cust_txs = db.scalars(
        select(CustomerTransaction).where(
            CustomerTransaction.shift_id == shift.id,
        )
    ).all()
    repayments = [tx for tx in all_cust_txs if tx.tx_type in ("repayment", "topup")]
    credit_topups = sum(
        (Decimal(tx.amount) for tx in all_cust_txs if tx.tx_type == "topup"),
        Decimal("0.00"),
    )
    debt_created = sum(
        (Decimal(tx.amount) for tx in all_cust_txs if tx.tx_type == "charge"),
        Decimal("0.00"),
    )
    debt_settled = sum(
        (Decimal(tx.amount) for tx in all_cust_txs if tx.tx_type == "repayment"),
        Decimal("0.00"),
    )

    cash_sales = Decimal("0.00")
    wallet_sales = Decimal("0.00")
    card_sales = Decimal("0.00")
    instapay_sales = Decimal("0.00")
    credit_sales = Decimal("0.00")
    gaming_total = Decimal("0.00")
    cafeteria_total = Decimal("0.00")

    for inv in invoices:
        if inv.invoice_type == "GAMING_SESSION":
            gaming_total += Decimal(inv.total)
        else:
            cafeteria_total += Decimal(inv.total)
        for pay in inv.payments:
            amt = Decimal(pay.amount)
            if pay.method == "cash":
                cash_sales += amt
            elif pay.method == "wallet":
                wallet_sales += amt
            elif pay.method == "card":
                card_sales += amt
            elif pay.method == "instapay":
                instapay_sales += amt
            elif pay.method == "credit":
                credit_sales += amt

    debt_repayments_cash = Decimal("0.00")
    debt_repayments_non_cash = Decimal("0.00")
    for tx in repayments:
        amt = Decimal(tx.amount)
        if tx.payment_method == "cash":
            debt_repayments_cash += amt
        else:
            debt_repayments_non_cash += amt

    other_income = sum(
        (Decimal(ft.amount) for ft in finance_txs if ft.tx_type == "INCOME"),
        Decimal("0.00"),
    )
    ft_expenses = sum(
        (Decimal(ft.amount) for ft in finance_txs if ft.tx_type == "EXPENSE"),
        Decimal("0.00"),
    )
    expenses_total = sum((Decimal(e.amount) for e in expenses), Decimal("0.00")) + ft_expenses

    opening_float = Decimal(shift.opening_float)
    expected_cash = opening_float + cash_sales + debt_repayments_cash + other_income - expenses_total
    non_cash_total = wallet_sales + card_sales + instapay_sales

    return {
        "opening_float": quantize_money(opening_float),
        "cash_sales": quantize_money(cash_sales),
        "wallet_sales": quantize_money(wallet_sales),
        "card_sales": quantize_money(card_sales),
        "instapay_sales": quantize_money(instapay_sales),
        "non_cash_total": quantize_money(non_cash_total),
        "credit_sales": quantize_money(credit_sales),
        "credit_consumed": quantize_money(credit_sales),
        "credit_topups": quantize_money(credit_topups),
        "debt_created": quantize_money(debt_created),
        "debt_settled": quantize_money(debt_settled),
        "gaming_total": quantize_money(gaming_total),
        "cafeteria_total": quantize_money(cafeteria_total),
        "other_income": quantize_money(other_income),
        "debt_repayments_cash": quantize_money(debt_repayments_cash),
        "debt_repayments_non_cash": quantize_money(debt_repayments_non_cash),
        "expenses_total": quantize_money(expenses_total),
        "expected_cash": quantize_money(expected_cash),
        "session_count": len(closed_sessions),
    }
