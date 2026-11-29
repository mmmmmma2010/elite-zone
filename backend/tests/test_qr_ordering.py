"""Tests for per-device QR SVG generation, pending QR guest orders, staff confirmation/rejection, and token rotation."""

from fastapi.testclient import TestClient

from tests.conftest import login_as


def test_device_qr_svg_pending_confirm_and_linked_receipt(client: TestClient) -> None:
    login_as(client, "cashier", "cashier123")
    client.post("/api/v1/shifts/open", json={"opening_float": "100.00"})
    devices = client.get("/api/v1/devices").json()
    ps5_1 = next(d for d in devices if d["name"] == "PS5 - 01")
    qr_token = ps5_1["qr_token"]
    assert qr_token

    svg_res = client.get(f"/api/v1/devices/{ps5_1['id']}/qr.svg?origin=https://cafe.local")
    assert svg_res.status_code == 200
    assert svg_res.headers["content-type"].startswith("image/svg+xml")
    assert "<svg" in svg_res.text

    # Unauthenticated guest endpoints
    client.post("/api/v1/auth/logout")

    ctx_idle = client.get(f"/api/v1/public/qr/{qr_token}")
    assert ctx_idle.status_code == 200
    assert ctx_idle.json()["has_active_session"] is False

    coffee = next(i for i in ctx_idle.json()["items"] if i["name_en"] == "Turkish Coffee")
    assert "unit_cogs" not in coffee

    blocked = client.post(
        f"/api/v1/public/qr/{qr_token}/orders",
        headers={"Idempotency-Key": "qr-no-sess-1"},
        json={"items": [{"menu_item_id": coffee["id"], "qty": 1}]},
    )
    assert blocked.status_code == 409

    # Cashier starts a session on PS5 - 01, then logs out
    login_as(client, "cashier", "cashier123")
    started = client.post(
        "/api/v1/sessions/start",
        json={"device_id": ps5_1["id"], "billing_mode": "open", "player_mode": "single"},
    )
    assert started.status_code == 201
    session_id = started.json()["id"]
    inv_before = {i["name_en"]: float(i["current_qty"]) for i in client.get("/api/v1/inventory").json()}
    client.post("/api/v1/auth/logout")

    # Guest submits QR order -> lands as 'pending' (not billed or deducted yet!)
    order_payload = {
        "items": [{"menu_item_id": coffee["id"], "qty": 2}],
        "customer_note": "قهوة مظبوط وسكر زيادة",
    }
    o1 = client.post(
        f"/api/v1/public/qr/{qr_token}/orders",
        headers={"Idempotency-Key": "qr-order-1"},
        json=order_payload,
    )
    assert o1.status_code == 201
    order_data = o1.json()
    assert order_data["source"] == "qr"
    assert order_data["status"] == "pending"
    assert order_data["session_id"] == session_id

    # Replay same Idempotency-Key -> 200 without duplicate order
    o2 = client.post(
        f"/api/v1/public/qr/{qr_token}/orders",
        headers={"Idempotency-Key": "qr-order-1"},
        json=order_payload,
    )
    assert o2.status_code == 200
    assert o2.json()["id"] == order_data["id"]

    # Before confirmation, orders_total is still 0.00
    ctx_pending = client.get(f"/api/v1/public/qr/{qr_token}").json()
    assert ctx_pending["orders_total"] == "0.00"
    assert ctx_pending["session_orders"][0]["status"] == "pending"

    # Cashier confirms pending QR order -> deducts recipe stock & links to session bill
    login_as(client, "cashier", "cashier123")
    confirmed = client.post(f"/api/v1/orders/{order_data['id']}/confirm")
    assert confirmed.status_code == 200
    assert confirmed.json()["status"] == "confirmed"

    inv_after = {i["name_en"]: float(i["current_qty"]) for i in client.get("/api/v1/inventory").json()}
    assert inv_after["Turkish Coffee Beans"] == inv_before["Turkish Coffee Beans"] - 24.0
    assert inv_after["Sugar"] == inv_before["Sugar"] - 20.0

    preview = client.get(f"/api/v1/sessions/{session_id}/preview-bill").json()
    assert preview["orders_total"] == "50.00"

    checkout = client.post(
        f"/api/v1/sessions/{session_id}/checkout",
        json={"payment_method": "cash"},
    )
    assert checkout.status_code == 200
    assert checkout.json()["orders_total"] == "50.00"
    assert checkout.json()["invoice_number"].startswith("SES-")


def test_qr_reject_void_and_token_regeneration(client: TestClient) -> None:
    login_as(client, "manager", "manager123")
    client.post("/api/v1/shifts/open", json={"opening_float": "0.00"})
    devices = client.get("/api/v1/devices").json()
    ps5_2 = next(d for d in devices if d["name"] == "PS5 - 02")
    old_token = ps5_2["qr_token"]

    sess = client.post(
        "/api/v1/sessions/start",
        json={"device_id": ps5_2["id"], "billing_mode": "open", "player_mode": "single"},
    ).json()

    ctx = client.get(f"/api/v1/public/qr/{old_token}").json()
    pepsi = next(i for i in ctx["items"] if i["name_en"] == "Pepsi Can")
    qr_order = client.post(
        f"/api/v1/public/qr/{old_token}/orders",
        headers={"Idempotency-Key": "qr-reject-test"},
        json={"items": [{"menu_item_id": pepsi["id"], "qty": 1}]},
    ).json()

    # Reject pending QR order -> rejected, not billed
    rej = client.post(f"/api/v1/orders/{qr_order['id']}/reject", json={"reason": "Out of stock"})
    assert rej.status_code == 200
    assert rej.json()["status"] == "rejected"
    assert client.get(f"/api/v1/sessions/{sess['id']}/preview-bill").json()["orders_total"] == "0.00"

    # Regenerate QR token -> old token fails 404, new token succeeds 200
    regen = client.post(f"/api/v1/devices/{ps5_2['id']}/regenerate-qr")
    assert regen.status_code == 200
    new_token = regen.json()["qr_token"]
    assert new_token != old_token
    assert client.get(f"/api/v1/public/qr/{old_token}").status_code == 404
    assert client.get(f"/api/v1/public/qr/{new_token}").status_code == 200
