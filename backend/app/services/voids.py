"""Consistent reversal of voided orders and cancelled invoices.

A void / cancellation must undo *everything* the original sale touched so that revenue,
COGS, net profit, consumption, customer balances, and stock stay in sync everywhere:

* the order is marked ``voided`` (reports only count ``confirmed`` orders),
* product stock and recipe raw materials are restored (``restore_inventory_for_void``),
* the linked invoice is marked ``CANCELLED`` (shift / treasury only count ``COMPLETED``),
* any amount charged to a customer's account ("credit" payment) is refunded to that account.
"""

from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.finance import Customer, CustomerTransaction, Invoice, Shift
from app.models.pos import Order
from app.services.billing import quantize_money
from app.services.inventory import restore_inventory_for_void


def void_order_and_restore_stock(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    order: Order,
    reason: str,
) -> bool:
    """Void a single order. Returns True when the order state changed."""
    if order.status in ("voided", "rejected"):
        return False
    was_confirmed = order.status == "confirmed"
    order.status = "voided"
    order.void_reason = reason
    order.voided_by = actor_id
    order.voided_at = datetime.now(timezone.utc)
    if was_confirmed:
        restore_inventory_for_void(db, tenant_id=tenant_id, actor_id=actor_id, order=order)
    return True


def refund_invoice_credit(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    invoice: Invoice,
    reason: str,
) -> Decimal:
    """Give back any amount that was charged to the customer's account for this invoice."""
    credit_total = quantize_money(
        sum((Decimal(p.amount) for p in invoice.payments if p.method == "credit"), Decimal("0.00"))
    )
    if credit_total <= Decimal("0.00") or not invoice.customer_id:
        return Decimal("0.00")
    cust = db.scalar(
        select(Customer).where(Customer.id == invoice.customer_id, Customer.tenant_id == tenant_id).with_for_update()
    )
    if not cust:
        return Decimal("0.00")
    cust.balance = quantize_money(Decimal(cust.balance) + credit_total)
    open_shift = db.scalar(
        select(Shift).where(Shift.tenant_id == tenant_id, Shift.cashier_id == actor_id, Shift.status == "open")
    )
    db.add(
        CustomerTransaction(
            tenant_id=tenant_id,
            customer_id=cust.id,
            shift_id=open_shift.id if open_shift else invoice.shift_id,
            session_id=invoice.session_id,
            actor_id=actor_id,
            tx_type="credit_reversal",
            payment_method="credit",
            amount=credit_total,
            notes=f"Cancelled {invoice.invoice_number}: {reason}"[:500],
        )
    )
    return credit_total


def cancel_invoice_effects(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    invoice: Invoice,
    reason: str,
) -> list[str]:
    """Mark invoice CANCELLED and reverse its orders' stock + customer credit.

    Returns the ids of orders that were voided as part of the cancellation.
    """
    invoice.status = "CANCELLED"
    invoice.cancel_reason = reason
    voided: list[str] = []

    order_stmt = select(Order).options(selectinload(Order.items)).where(Order.tenant_id == tenant_id)
    if invoice.order_id:
        orders = db.scalars(order_stmt.where(Order.id == invoice.order_id).with_for_update()).all()
    elif invoice.session_id:
        orders = db.scalars(order_stmt.where(Order.session_id == invoice.session_id).with_for_update()).all()
    else:
        orders = []
    for order in orders:
        if void_order_and_restore_stock(db, tenant_id=tenant_id, actor_id=actor_id, order=order, reason=reason):
            voided.append(order.id)

    refund_invoice_credit(db, tenant_id=tenant_id, actor_id=actor_id, invoice=invoice, reason=reason)
    return voided
