"""Tests for authentication, RBAC permissions, and blind shift reconciliation."""

from fastapi.testclient import TestClient

from tests.conftest import login_as


def test_health_and_login_roles(client: TestClient) -> None:
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"

    bad = client.post("/api/v1/auth/login", json={"username": "cashier", "password": "wrong"})
    assert bad.status_code == 401

    data = login_as(client, "cashier", "cashier123")
    assert data["user"]["role"] == "cashier"

    # Cashier cannot access reports or create users
    assert client.get("/api/v1/reports/summary").status_code == 403
    assert client.get("/api/v1/users").status_code == 403


def test_blind_shift_open_and_close_reconciliation(client: TestClient) -> None:
    login_as(client, "cashier", "cashier123")

    # Cannot start a session without an open shift
    devices = client.get("/api/v1/devices").json()
    res = client.post("/api/v1/sessions/start", json={"device_id": devices[0]["id"], "billing_mode": "open"})
    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "SHIFT_REQUIRED"

    # Open shift with 200.00 float
    opened = client.post("/api/v1/shifts/open", json={"opening_float": "200.00"})
    assert opened.status_code == 201
    # Blind check: cashier does NOT see expected_cash on open shift
    assert opened.json()["expected_cash"] is None
    assert opened.json()["cash_breakdown"] is None

    current = client.get("/api/v1/shifts/current")
    assert current.status_code == 200
    assert current.json()["expected_cash"] is None

    # Takeaway cash order of 25.00
    menu = client.get("/api/v1/menu").json()
    coffee = next(i for i in menu["items"] if i["name_en"] == "Turkish Coffee")
    order_res = client.post(
        "/api/v1/orders",
        headers={"Idempotency-Key": "shift-order-1"},
        json={"order_type": "takeaway", "payment_method": "cash", "items": [{"menu_item_id": coffee["id"], "qty": 1}]},
    )
    assert order_res.status_code == 201

    # Expense of 30.00
    exp_res = client.post(
        "/api/v1/expenses",
        json={"category": "supplies", "amount": "30.00", "description": "Ice bags"},
    )
    assert exp_res.status_code == 201

    # Expected cash = 200 + 25 - 30 = 195.00. Close with 185.00 -> variance = -10.00 (shortage)
    closed = client.post("/api/v1/shifts/close", json={"actual_cash": "185.00", "notes": "Short 10"})
    assert closed.status_code == 200
    body = closed.json()
    assert body["status"] == "closed"
    assert body["expected_cash"] == "195.00"
    assert body["actual_cash"] == "185.00"
    assert body["variance"] == "-10.00"
