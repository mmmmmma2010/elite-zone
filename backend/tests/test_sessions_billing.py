"""Tests for segmented session billing, Single<->Multi switch, device transfer, discounts, and credit."""

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.gaming import SessionSegment
from tests.conftest import login_as


def test_segmented_switch_transfer_and_checkout(client: TestClient, db_session: Session) -> None:
    login_as(client, "cashier", "cashier123")
    client.post("/api/v1/shifts/open", json={"opening_float": "100.00"})

    devices = client.get("/api/v1/devices").json()
    ps5_1 = next(d for d in devices if d["name"] == "PS5 - 01")  # 60 single / 80 multi
    vip_1 = next(d for d in devices if d["name"] == "VIP Room 01")  # 100 single / 130 multi

    # Start Single session on PS5-01
    start = client.post(
        "/api/v1/sessions/start",
        json={"device_id": ps5_1["id"], "billing_mode": "open", "player_mode": "single"},
    )
    assert start.status_code == 201
    sess_id = start.json()["id"]

    # Backdate first segment by 30 minutes so billing math is deterministic
    seg1 = db_session.query(SessionSegment).filter(SessionSegment.session_id == sess_id).first()
    seg1.started_at = datetime.now(timezone.utc) - timedelta(minutes=30)
    db_session.commit()

    # Switch to Multi -> closes seg1 (~30 min * 60/hr = 30.00 or 31 min = 31.00 depending on subsecond)
    switched = client.post(f"/api/v1/sessions/{sess_id}/switch-mode", json={"mode": "multi"})
    assert switched.status_code == 200
    assert switched.json()["current_mode"] == "multi"
    assert len(switched.json()["segments"]) == 2
    seg1_sub = float(switched.json()["segments"][0]["subtotal"])
    assert 30.00 <= seg1_sub <= 32.00

    # Transfer to VIP Room 01
    transferred = client.post(f"/api/v1/sessions/{sess_id}/transfer", json={"target_device_id": vip_1["id"]})
    assert transferred.status_code == 200
    assert transferred.json()["device_id"] == vip_1["id"]
    assert len(transferred.json()["segments"]) == 3

    # Verify PS5-01 is available again and VIP-01 is occupied
    refreshed_devices = {d["id"]: d for d in client.get("/api/v1/devices").json()}
    assert refreshed_devices[ps5_1["id"]]["status"] == "available"
    assert refreshed_devices[vip_1["id"]]["status"] == "occupied"

    # Attach a café order to the session
    menu = client.get("/api/v1/menu").json()
    pepsi = next(i for i in menu["items"] if i["name_en"] == "Pepsi Can")
    order = client.post(
        "/api/v1/orders",
        headers={"Idempotency-Key": "sess-order-1"},
        json={"order_type": "session", "session_id": sess_id, "items": [{"menu_item_id": pepsi["id"], "qty": 2}]},
    )
    assert order.status_code == 201

    # Cashier tries to apply a discount -> forbidden 403
    bad_checkout = client.post(
        f"/api/v1/sessions/{sess_id}/checkout",
        json={"payment_method": "cash", "discount_amount": "10.00", "discount_reason": "Friend"},
    )
    assert bad_checkout.status_code == 403

    # Manager applies discount & checks out to customer credit
    login_as(client, "manager", "manager123")
    client.post("/api/v1/shifts/open", json={"opening_float": "0.00"})
    customers = client.get("/api/v1/customers").json()
    cust = customers[0]
    ok_checkout = client.post(
        f"/api/v1/sessions/{sess_id}/checkout",
        json={
            "payment_method": "credit",
            "discount_amount": "5.00",
            "discount_reason": "VIP promo",
            "customer_id": cust["id"],
        },
    )
    assert ok_checkout.status_code == 200
    bill = ok_checkout.json()
    assert bill["status"] == "closed"
    assert bill["orders_total"] == "40.00"
    assert bill["discount_amount"] == "5.00"

    # Verify customer balance decreased by grand_total
    updated_cust = next(c for c in client.get("/api/v1/customers").json() if c["id"] == cust["id"])
    assert float(updated_cust["balance"]) == -float(bill["grand_total"])
