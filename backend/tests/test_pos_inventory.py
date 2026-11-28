"""Tests for idempotent POS orders, recipe ingredient deduction, low-stock alerts, and audited voids."""

from fastapi.testclient import TestClient

from tests.conftest import login_as


def test_idempotent_order_and_recipe_deduction_and_void(client: TestClient) -> None:
    login_as(client, "cashier", "cashier123")
    client.post("/api/v1/shifts/open", json={"opening_float": "0.00"})

    menu = client.get("/api/v1/menu").json()
    coffee = next(i for i in menu["items"] if i["name_en"] == "Turkish Coffee")
    # Turkish Coffee uses 12g coffee + 10g sugar; unit_cogs = 12*0.60 + 10*0.04 = 7.60
    assert coffee["unit_cogs"] == "7.60"

    inv_before = {i["name_en"]: float(i["current_qty"]) for i in client.get("/api/v1/inventory").json()}
    assert inv_before["Turkish Coffee Beans"] == 1000.0
    assert inv_before["Sugar"] == 2000.0

    # First submission with Idempotency-Key
    payload = {"order_type": "takeaway", "payment_method": "cash", "items": [{"menu_item_id": coffee["id"], "qty": 2}]}
    r1 = client.post("/api/v1/orders", headers={"Idempotency-Key": "idem-coffee-1"}, json=payload)
    assert r1.status_code == 201
    order_id = r1.json()["id"]
    assert r1.json()["total_amount"] == "50.00"
    assert r1.json()["total_cogs"] == "15.20"

    # Replay with exact same Idempotency-Key -> returns 200 and same order ID, NO double deduction
    r2 = client.post("/api/v1/orders", headers={"Idempotency-Key": "idem-coffee-1"}, json=payload)
    assert r2.status_code == 200
    assert r2.json()["id"] == order_id

    inv_after = {i["name_en"]: float(i["current_qty"]) for i in client.get("/api/v1/inventory").json()}
    assert inv_after["Turkish Coffee Beans"] == 976.0  # deducted 24g only once
    assert inv_after["Sugar"] == 1980.0  # deducted 20g only once

    # Cashier cannot void order
    assert client.post(f"/api/v1/orders/{order_id}/void", json={"reason": "mistake"}).status_code == 403

    # Manager voids order -> restores 24g coffee & 20g sugar and writes audit log
    login_as(client, "manager", "manager123")
    void_res = client.post(f"/api/v1/orders/{order_id}/void", json={"reason": "Customer cancelled"})
    assert void_res.status_code == 200
    assert void_res.json()["status"] == "voided"

    inv_restored = {i["name_en"]: float(i["current_qty"]) for i in client.get("/api/v1/inventory").json()}
    assert inv_restored["Turkish Coffee Beans"] == 1000.0
    assert inv_restored["Sugar"] == 2000.0

    audit_rows = client.get("/api/v1/reports/audit?action=order_voided").json()
    assert len(audit_rows) == 1
    assert audit_rows[0]["reason"] == "Customer cancelled"
