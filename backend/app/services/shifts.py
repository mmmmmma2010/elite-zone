"""Shift enforcement and cash drawer reconciliation math."""

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.core import User
from app.models.finance import CustomerTransaction, Expense, Shift
from app.models.gaming import Session as GamingSession
from app.models.pos import Order
from app.services.audit import api_error
from app.services.billing import quantize_money


def require_open_shift(db: Session, user: User) -> Shift:
    """Ensure the authenticated user currently has an open shift."""
    shift = db.scalar(
        select(Shift).where(
            Shift.tenant_id == user.tenant_id,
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


def compute_shift_cash_summary(db: Session, shift: Shift) -> dict[str, Decimal]:
    """Aggregate all revenue, repayments, and expenses tied to a shift."""
    closed_sessions = db.scalars(
        select(GamingSession).where(
            GamingSession.shift_id == shift.id,
            GamingSession.status == "closed",
        )
    ).all()

    takeaway_orders = db.scalars(
        select(Order).where(
            Order.shift_id == shift.id,
            Order.order_type == "takeaway",
            Order.status == "confirmed",
        )
    ).all()

    expenses = db.scalars(
        select(Expense).where(Expense.shift_id == shift.id)
    ).all()

    repayments = db.scalars(
        select(CustomerTransaction).where(
            CustomerTransaction.shift_id == shift.id,
            CustomerTransaction.tx_type.in_(["repayment", "topup"]),
        )
    ).all()

    cash_sales = Decimal("0.00")
    wallet_sales = Decimal("0.00")
    card_sales = Decimal("0.00")
    credit_sales = Decimal("0.00")

    for s in closed_sessions:
        amt = Decimal(s.grand_total)
        if s.payment_method == "cash":
            cash_sales += amt
        elif s.payment_method == "wallet":
            wallet_sales += amt
        elif s.payment_method == "card":
            card_sales += amt
        elif s.payment_method == "credit":
            credit_sales += amt

    for o in takeaway_orders:
        amt = Decimal(o.total_amount)
        if o.payment_method == "cash":
            cash_sales += amt
        elif o.payment_method == "wallet":
            wallet_sales += amt
        elif o.payment_method == "card":
            card_sales += amt

    debt_repayments_cash = Decimal("0.00")
    debt_repayments_non_cash = Decimal("0.00")
    for tx in repayments:
        amt = Decimal(tx.amount)
        if tx.payment_method == "cash":
            debt_repayments_cash += amt
        else:
            debt_repayments_non_cash += amt

    expenses_total = sum((Decimal(e.amount) for e in expenses), Decimal("0.00"))
    opening_float = Decimal(shift.opening_float)
    expected_cash = opening_float + cash_sales + debt_repayments_cash - expenses_total

    return {
        "opening_float": quantize_money(opening_float),
        "cash_sales": quantize_money(cash_sales),
        "wallet_sales": quantize_money(wallet_sales),
        "card_sales": quantize_money(card_sales),
        "credit_sales": quantize_money(credit_sales),
        "debt_repayments_cash": quantize_money(debt_repayments_cash),
        "debt_repayments_non_cash": quantize_money(debt_repayments_non_cash),
        "expenses_total": quantize_money(expenses_total),
        "expected_cash": quantize_money(expected_cash),
    }
