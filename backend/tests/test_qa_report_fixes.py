"""Regression tests covering every bug and gap reported in the QA report."""

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models.core import User
from app.models.finance import Invoice
from app.models.pos import InventoryItem, MenuItem, StockMovement
from app.seed import harden_default_credentials
from tests.conftest import login_as


def test_production_hardening_and_weak_password_rejection(
    client: TestClient,
    db_session: Session,
    monkeypatch,
) -> None:
    """Issue #1: production mode rotates/disables demo accounts and blocks demo passwords."""
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("DEFAULT_OWNER_PASSWORD", "StrongOwner!2026")
    monkeypatch.setenv("SUPERADMIN_PASSWORD", "StrongAdmin!2026")
    # Leave DEMO_MANAGER_PASSWORD and DEMO_CASHIER_PASSWORD at weak defaults -> disabled
    get_settings.cache_clear()
    try:
        actions = harden_default_credentials(db_session)
        assert "owner:rotated" in actions
        assert "superadmin:rotated" in actions
        assert "manager:disabled" in actions
        assert "cashier:disabled" in actions

        # Old demo passwords are rejected at login
        assert client.post("/api/v1/auth/login", json={"username": "superadmin", "password": "superadmin123"}).status_code == 401
        assert client.post("/api/v1/auth/login", json={"username": "owner", "password": "owner123"}).status_code == 401
        assert client.post("/api/v1/auth/login", json={"username": "cashier", "password": "cashier123"}).status_code == 401

        # Strong rotated passwords work
        login_as(client, "superadmin", "StrongAdmin!2026")
        login_as(client, "owner", "StrongOwner!2026")

        # Cannot change password back to a well-known demo password
        bad_pw = client.post(
            "/api/v1/auth/change-password",
            json={"current_password": "StrongOwner!2026", "new_password": "owner123"},
        )
        assert bad_pw.status_code == 400
        assert bad_pw.json()["detail"]["code"] == "WEAK_PASSWORD"

        # Cannot create a user with a well-known demo password
        bad_user = client.post(
            "/api/v1/users",
            json={
                "name": "Test Cashier",
                "username": "new_cashier",
                "password": "cashier123",
                "role": "cashier",
            },
        )
        assert bad_user.status_code == 400
        assert bad_user.json()["detail"]["code"] == "WEAK_PASSWORD"

        # Confirm manager row is inactive in DB
        mgr = db_session.scalar(select(User).where(User.username == "manager"))
        assert mgr is not None and mgr.is_active is False
    finally:
        get_settings.cache_clear()


def test_pending_orders_filter_returns_only_pending_and_reject_clears(client: TestClient) -> None:
    """Issue #2: /orders?status=pending and status_filter=pending only list pending QR orders."""
    login_as(client, "manager", "manager123")
    client.post("/api/v1/shifts/open", json={"opening_float": "0.00"})

    devices = client.get("/api/v1/devices").json()
    ps5_1 = next(d for d in devices if d["name"] == "PS5 - 01")
    menu = client.get("/api/v1/menu").json()
    pepsi = next(i for i in menu["items"] if i["name_en"] == "Pepsi Can")

    # 1. Confirmed takeaway order
    t_ord = client.post(
        "/api/v1/orders",
        headers={"Idempotency-Key": "qa-takeaway-1"},
        json={"order_type": "takeaway", "payment_method": "cash", "items": [{"menu_item_id": pepsi["id"], "qty": 1}]},
    ).json()
    # 2. Voided takeaway order
    v_ord = client.post(
        "/api/v1/orders",
        headers={"Idempotency-Key": "qa-takeaway-void-1"},
        json={"order_type": "takeaway", "payment_method": "cash", "items": [{"menu_item_id": pepsi["id"], "qty": 1}]},
    ).json()
    assert client.post(f"/api/v1/orders/{v_ord['id']}/void", json={"reason": "test void"}).status_code == 200

    # 3. Session + confirmed session order + 1 pending QR order
    sess = client.post(
        "/api/v1/sessions/start",
        json={"device_id": ps5_1["id"], "billing_mode": "open", "player_mode": "single"},
    ).json()
    s_ord = client.post(
        "/api/v1/orders",
        headers={"Idempotency-Key": "qa-sess-ord-1"},
        json={"order_type": "session", "session_id": sess["id"], "items": [{"menu_item_id": pepsi["id"], "qty": 1}]},
    ).json()
    assert t_ord["status"] == "confirmed"
    assert s_ord["status"] == "confirmed"

    qr_ord = client.post(
        f"/api/v1/public/qr/{ps5_1['qr_token']}/orders",
        headers={"Idempotency-Key": "qa-qr-pend-1"},
        json={"items": [{"menu_item_id": pepsi["id"], "qty": 1}]},
    ).json()
    assert qr_ord["status"] == "pending"

    # Both status and status_filter must return ONLY the 1 pending QR order
    by_status = client.get("/api/v1/orders?status=pending").json()
    by_alias = client.get("/api/v1/orders?status_filter=pending").json()
    assert [o["id"] for o in by_status] == [qr_ord["id"]]
    assert [o["id"] for o in by_alias] == [qr_ord["id"]]

    # Rejecting it clears the pending queue
    rej = client.post(f"/api/v1/orders/{qr_ord['id']}/reject", json={"reason": "Rejected by cashier"})
    assert rej.status_code == 200
    assert rej.json()["status"] == "rejected"
    assert client.get("/api/v1/orders?status=pending").json() == []


def test_order_void_and_invoice_cancel_reverse_revenue_stock_and_session(
    client: TestClient,
    db_session: Session,
) -> None:
    """Issue #3: voiding an order or cancelling an invoice reverses revenue, COGS, stock, and cash everywhere."""
    login_as(client, "manager", "manager123")
    client.post("/api/v1/shifts/open", json={"opening_float": "0.00"})

    menu = client.get("/api/v1/menu").json()
    indomie_menu = next(i for i in menu["items"] if i["name_en"] == "Indomie")
    # Indomie starts at 30 in menu and 30 in raw materials
    assert indomie_menu["stock_qty"] == 30

    # --- Part A: Void takeaway order -> cancels CAF invoice & restores both stocks ---
    ord1 = client.post(
        "/api/v1/orders",
        headers={"Idempotency-Key": "qa-void-indomie-1"},
        json={"order_type": "takeaway", "payment_method": "cash", "items": [{"menu_item_id": indomie_menu["id"], "qty": 1}]},
    ).json()
    assert client.post(f"/api/v1/orders/{ord1['id']}/void", json={"reason": "Mistake"}).status_code == 200

    inv1 = db_session.scalar(select(Invoice).where(Invoice.order_id == ord1["id"]))
    assert inv1 is not None and inv1.status == "CANCELLED"

    summary1 = client.get("/api/v1/reports/summary").json()
    assert summary1["cafeteria_revenue"] == "0.00"
    assert summary1["cafeteria_cogs"] == "0.00"
    assert summary1["net_profit"] == "0.00"
    assert summary1["payment_split"]["cash"] == "0.00"
    assert client.get("/api/v1/reports/product-profitability").json() == []
    assert client.get("/api/v1/reports/purchase-needs").json() == []

    indomie_raw = next(i for i in client.get("/api/v1/inventory").json() if i["name_en"] == "Indomie Noodles")
    indomie_menu_after = next(i for i in client.get("/api/v1/menu").json()["items"] if i["id"] == indomie_menu["id"])
    assert indomie_raw["current_qty"] == "30.00"
    assert indomie_menu_after["stock_qty"] == 30

    # --- Part B: Cancel CAF invoice from Reports -> voids order & restores stock ---
    ord2 = client.post(
        "/api/v1/orders",
        headers={"Idempotency-Key": "qa-cancel-inv-2"},
        json={"order_type": "takeaway", "payment_method": "cash", "items": [{"menu_item_id": indomie_menu["id"], "qty": 2}]},
    ).json()
    inv2 = next(i for i in client.get("/api/v1/invoices").json() if i["order_id"] == ord2["id"])
    cancel_res = client.post(f"/api/v1/invoices/{inv2['id']}/cancel", json={"reason": "Cancel from reports"})
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "CANCELLED"

    summary2 = client.get("/api/v1/reports/summary").json()
    assert summary2["cafeteria_revenue"] == "0.00"
    assert summary2["cafeteria_cogs"] == "0.00"
    assert summary2["net_profit"] == "0.00"
    assert summary2["payment_split"]["cash"] == "0.00"
    assert client.get("/api/v1/reports/purchase-needs").json() == []
    indomie_raw2 = next(i for i in client.get("/api/v1/inventory").json() if i["name_en"] == "Indomie Noodles")
    indomie_menu2 = next(i for i in client.get("/api/v1/menu").json()["items"] if i["id"] == indomie_menu["id"])
    assert indomie_raw2["current_qty"] == "30.00"
    assert indomie_menu2["stock_qty"] == 30

    # --- Part C: Cancel closed session invoice with cafe order + customer credit ---
    devices = client.get("/api/v1/devices").json()
    ps5_1 = next(d for d in devices if d["name"] == "PS5 - 01")
    customers = client.get("/api/v1/customers").json()
    cust = customers[0]
    start_bal = float(cust["balance"])

    sess = client.post(
        "/api/v1/sessions/start",
        json={"device_id": ps5_1["id"], "billing_mode": "match", "player_mode": "single", "customer_id": cust["id"]},
    ).json()
    client.post(
        "/api/v1/orders",
        headers={"Idempotency-Key": "qa-sess-indomie-3"},
        json={"order_type": "session", "session_id": sess["id"], "items": [{"menu_item_id": indomie_menu["id"], "qty": 1}]},
    )
    checked_out = client.post(f"/api/v1/sessions/{sess['id']}/checkout", json={"payment_method": "credit"}).json()
    ses_inv = next(i for i in client.get("/api/v1/invoices").json() if i["invoice_number"] == checked_out["invoice_number"])

    assert client.post(f"/api/v1/invoices/{ses_inv['id']}/cancel", json={"reason": "Session void"}).status_code == 200

    summary3 = client.get("/api/v1/reports/summary").json()
    assert summary3["gaming_revenue"] == "0.00"
    assert summary3["cafeteria_revenue"] == "0.00"
    assert summary3["sessions_count"] == 0
    dev_util = next(d for d in client.get("/api/v1/reports/devices").json() if d["device_id"] == ps5_1["id"])
    assert dev_util["sessions_count"] == 0
    assert client.get("/api/v1/shifts/current").json()["cash_breakdown"]["session_count"] == 0

    cust_after = next(c for c in client.get("/api/v1/customers").json() if c["id"] == cust["id"])
    assert float(cust_after["balance"]) == start_bal
    indomie_raw3 = next(i for i in client.get("/api/v1/inventory").json() if i["name_en"] == "Indomie Noodles")
    assert indomie_raw3["current_qty"] == "30.00"


def test_customer_phone_validation_and_edit(client: TestClient) -> None:
    """Issue #4 & #22: reject invalid phone numbers and support editing customer details."""
    login_as(client, "manager", "manager123")

    bad = client.post("/api/v1/customers", json={"name": "Bad Phone", "phone": "abc"})
    assert bad.status_code == 422
    assert bad.json()["detail"]["code"] == "INVALID_PHONE"

    blank_name = client.post("/api/v1/customers", json={"name": " ", "phone": "01001122334"})
    assert blank_name.status_code == 422

    ok = client.post("/api/v1/customers", json={"name": "Valid Cust", "phone": "+20 100-112-2334"})
    assert ok.status_code == 201
    cid = ok.json()["id"]

    empty_phone = client.post("/api/v1/customers", json={"name": "No Phone", "phone": ""})
    assert empty_phone.status_code == 201
    assert empty_phone.json()["phone"] is None

    bad_patch = client.patch(f"/api/v1/customers/{cid}", json={"phone": "xyz"})
    assert bad_patch.status_code == 422

    good_patch = client.patch(f"/api/v1/customers/{cid}", json={"name": "Updated Cust", "phone": "01234567890"})
    assert good_patch.status_code == 200
    assert good_patch.json()["name"] == "Updated Cust"
    assert good_patch.json()["phone"] == "01234567890"


def test_treasury_ledger_lists_invoices_and_shift_expenses(client: TestClient) -> None:
    """Issue #5: /finance/transactions shows sales invoices and shift expenses matching /finance/balance."""
    login_as(client, "owner", "owner123")
    client.post("/api/v1/shifts/open", json={"opening_float": "0.00"})

    menu = client.get("/api/v1/menu").json()
    coffee = next(i for i in menu["items"] if i["name_en"] == "Turkish Coffee")  # 25.00
    client.post(
        "/api/v1/orders",
        headers={"Idempotency-Key": "qa-fin-coffee-1"},
        json={"order_type": "takeaway", "payment_method": "cash", "items": [{"menu_item_id": coffee["id"], "qty": 1}]},
    )
    client.post("/api/v1/expenses", json={"category": "cleaning", "amount": "5.00", "description": "Soap"})

    bal = client.get("/api/v1/finance/balance").json()
    assert bal["total_income"] == "25.00"
    assert bal["total_expenses"] == "5.00"
    assert bal["treasury_balance"] == "20.00"

    all_txs = client.get("/api/v1/finance/transactions").json()
    assert len(all_txs) == 2
    incomes = client.get("/api/v1/finance/transactions?tx_type=INCOME").json()
    expenses = client.get("/api/v1/finance/transactions?tx_type=EXPENSE").json()
    assert len(incomes) == 1 and incomes[0]["amount"] == "25.00"
    assert len(expenses) == 1 and expenses[0]["amount"] == "5.00"


def test_stocktake_actual_qty_and_menu_inventory_sync(client: TestClient, db_session: Session) -> None:
    """Issue #6 & #33: stocktake sets exact actual count and keeps packaged menu stock synchronized."""
    login_as(client, "owner", "owner123")

    indomie_raw = next(i for i in client.get("/api/v1/inventory").json() if i["name_en"] == "Indomie Noodles")
    indomie_menu = next(i for i in client.get("/api/v1/menu").json()["items"] if i["name_en"] == "Indomie")
    assert indomie_raw["current_qty"] == "30.00"
    assert indomie_menu["stock_qty"] == 30

    # Stocktake actual_qty = 29 -> current_qty becomes 29.00, delta = -1.00, menu syncs to 29
    adj = client.post(
        f"/api/v1/inventory/{indomie_raw['id']}/adjust",
        json={"movement_type": "adjustment", "actual_qty": "29.00", "reason": "Physical count"},
    )
    assert adj.status_code == 200
    assert adj.json()["current_qty"] == "29.00"

    mv = db_session.scalar(
        select(StockMovement)
        .where(StockMovement.inventory_item_id == indomie_raw["id"], StockMovement.movement_type == "adjustment")
        .order_by(StockMovement.created_at.desc())
    )
    assert mv is not None and str(mv.qty_delta) == "-1.00"

    menu_after = next(i for i in client.get("/api/v1/menu").json()["items"] if i["id"] == indomie_menu["id"])
    assert menu_after["stock_qty"] == 29

    # Negative qty_delta below 0 is rejected
    neg = client.post(
        f"/api/v1/inventory/{indomie_raw['id']}/adjust",
        json={"movement_type": "adjustment", "qty_delta": "-50.00", "reason": "Too low"},
    )
    assert neg.status_code == 422
    assert neg.json()["detail"]["code"] == "NEGATIVE_STOCK"

    # Restocking packaged menu (+10 -> 39) syncs raw Indomie back to 39.00
    patch_menu = client.patch(f"/api/v1/menu/{indomie_menu['id']}", json={"stock_qty": 39})
    assert patch_menu.status_code == 200
    assert patch_menu.json()["stock_qty"] == 39

    raw_after_menu = next(i for i in client.get("/api/v1/inventory").json() if i["id"] == indomie_raw["id"])
    assert raw_after_menu["current_qty"] == "39.00"

    # Also verify SQLAlchemy MenuItem row reflects updated stock
    db_item = db_session.get(MenuItem, indomie_menu["id"])
    db_raw = db_session.get(InventoryItem, indomie_raw["id"])
    assert db_item is not None and db_item.stock_qty == 39
    assert db_raw is not None and str(db_raw.current_qty) == "39.00"


def test_session_discount_cannot_exceed_subtotal_or_100_percent(client: TestClient) -> None:
    """Checklist #9: fixed discounts cannot exceed bill subtotal, percentage cannot exceed 100%."""
    login_as(client, "owner", "owner123")
    client.post("/api/v1/shifts/open", json={"opening_float": "0.00"})

    devices = client.get("/api/v1/devices").json()
    ps5_1 = next(d for d in devices if d["name"] == "PS5 - 01")
    sess = client.post(
        "/api/v1/sessions/start",
        json={"device_id": ps5_1["id"], "billing_mode": "match", "player_mode": "single"},
    ).json()  # 1 match = 25.00

    over_fixed = client.post(
        f"/api/v1/sessions/{sess['id']}/checkout",
        json={
            "payment_method": "cash",
            "discount_type": "FIXED",
            "discount_value": "500.00",
            "discount_reason": "Too big",
        },
    )
    assert over_fixed.status_code == 422
    assert over_fixed.json()["detail"]["code"] == "DISCOUNT_EXCEEDS_SUBTOTAL"

    over_pct = client.post(
        f"/api/v1/sessions/{sess['id']}/checkout",
        json={
            "payment_method": "cash",
            "discount_type": "PERCENTAGE",
            "discount_value": "150.00",
            "discount_reason": "Too big pct",
        },
    )
    assert over_pct.status_code == 422
    assert over_pct.json()["detail"]["code"] == "DISCOUNT_EXCEEDS_MAX"
