"""Comprehensive v2 feature tests: permissions, password reset, promotions, rewards, split invoices, offline sync, and SaaS platform."""

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.gaming import SessionSegment
from tests.conftest import login_as


def test_granular_permissions_and_change_password_revokes_tokens(client: TestClient) -> None:
    owner_auth = login_as(client, "owner", "owner123")
    owner_token = owner_auth["access_token"]

    # Create a custom operator with only apply_discounts + dashboard_sessions
    created = client.post(
        "/api/v1/users",
        json={
            "name": "Custom Op",
            "username": "custom_op1",
            "password": "pass1234",
            "role": "custom",
            "permissions": ["dashboard_sessions", "apply_discounts"],
        },
    )
    assert created.status_code == 201
    assert set(created.json()["permissions"]) == {"dashboard_sessions", "apply_discounts"}

    # Custom op can start sessions? Yes, once shift opened; cannot view reports (403)
    op_auth = login_as(client, "custom_op1", "pass1234")
    op_headers = {"Authorization": f"Bearer {op_auth['access_token']}"}
    assert client.get("/api/v1/reports/summary", headers=op_headers).status_code == 403

    # Owner changes password -> previous bearer token is immediately revoked (401)
    ch = client.post(
        "/api/v1/auth/change-password",
        headers={"Authorization": f"Bearer {owner_token}"},
        json={"current_password": "owner123", "new_password": "owner456"},
    )
    assert ch.status_code == 200
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {owner_token}"}).status_code == 401

    # Can log back in with new password
    login_as(client, "owner", "owner456")


def test_promotions_rewards_split_tender_and_rounding_invoice(client: TestClient, db_session: Session) -> None:
    login_as(client, "owner", "owner123")
    client.post("/api/v1/shifts/open", json={"opening_float": "0.00"})

    # Enable service charge (10%) and round-to-nearest-5
    upd = client.patch(
        "/api/v1/settings/tenant",
        json={
            "roundToNearest5": True,
            "discountEnabled": True,
            "serviceEnabled": True,
            "serviceType": "PERCENTAGE",
            "serviceValue": "10.00",
        },
    )
    assert upd.status_code == 200
    assert upd.json()["roundToNearest5"] is True

    # Verify 17 system device types exist
    dts = client.get("/api/v1/device-types").json()
    assert len(dts) >= 17

    devices = client.get("/api/v1/devices").json()
    ps5_1 = next(d for d in devices if d["name"] == "PS5 - 01")

    # Update device rate -> records DevicePriceHistory
    client.patch(f"/api/v1/devices/{ps5_1['id']}", json={"rate_single": "70.00"})
    history = client.get(f"/api/v1/devices/{ps5_1['id']}/price-history").json()
    assert len(history) >= 2

    # Create 50% hourly promotion on PS5-01 -> hourly rate becomes 35.00
    now = datetime.now(timezone.utc)
    promo = client.post(
        "/api/v1/promotions",
        json={
            "name": "50% Off PS5-01",
            "promo_type": "PERCENTAGE",
            "value": "50.00",
            "target_scope": "DEVICE",
            "target_id": ps5_1["id"],
            "starts_at": (now - timedelta(hours=1)).isoformat(),
            "ends_at": (now + timedelta(hours=2)).isoformat(),
            "is_active": True,
        },
    )
    assert promo.status_code == 201

    # Start timed session for 60 min -> promotional hourly rate 35.00 applied; extend by 30 min -> 90 min
    sess = client.post(
        "/api/v1/sessions/start",
        json={"device_id": ps5_1["id"], "billing_mode": "timed", "planned_minutes": 60, "player_mode": "single"},
    ).json()
    assert sess["segments"][0]["rate_applied"] == "35.00"

    ext = client.post(f"/api/v1/sessions/{sess['id']}/extend", json={"extra_minutes": 30}).json()
    assert ext["planned_minutes"] == 90

    # Backdate segment by 125 min so 120-min reward rule qualifies
    seg = db_session.query(SessionSegment).filter(SessionSegment.session_id == sess["id"]).first()
    seg.started_at = datetime.now(timezone.utc) - timedelta(minutes=125)
    db_session.commit()

    rewards = client.get("/api/v1/rewards").json()
    free_drink = next(r for r in rewards if r["reward_type"] == "FREE_DRINK")
    redeemed = client.post(f"/api/v1/sessions/{sess['id']}/redeem-reward", json={"reward_rule_id": free_drink["id"]})
    assert redeemed.status_code == 200
    assert len(redeemed.json()["reward_redeemed"]) == 1

    # Preview bill, then checkout with 10% percentage discount + service charge + round-to-5 + split tender (Cash + InstaPay)
    preview = client.get(f"/api/v1/sessions/{sess['id']}/preview-bill").json()
    sub = float(preview["gaming_total"]) + float(preview["orders_total"])
    after_disc = round(sub * 0.90, 2)
    with_svc = round(after_disc * 1.10, 2)
    import math
    expected_total = float(math.ceil(with_svc / 5.0) * 5)
    cash_part = 20.00
    instapay_part = round(expected_total - cash_part, 2)

    checkout = client.post(
        f"/api/v1/sessions/{sess['id']}/checkout",
        json={
            "discount_type": "PERCENTAGE",
            "discount_value": "10.00",
            "discount_reason": "Promo",
            "apply_service": True,
            "payments": [
                {"method": "cash", "amount": f"{cash_part:.2f}"},
                {"method": "instapay", "amount": f"{instapay_part:.2f}"},
            ],
        },
    )
    assert checkout.status_code == 200
    bill = checkout.json()
    assert bill["invoice_number"].startswith("SES-")
    assert float(bill["grand_total"]) == expected_total
    assert len(bill["payments"]) == 2

    # Verify Invoices explorer, X-report, and Excel export
    invoices = client.get("/api/v1/invoices").json()
    assert any(i["invoice_number"] == bill["invoice_number"] for i in invoices)

    shift = client.get("/api/v1/shifts/current").json()
    xrep = client.get(f"/api/v1/shifts/{shift['id']}/x-report").json()
    assert float(xrep["cash_breakdown"]["instapay_sales"]) == instapay_part

    xlsx = client.get("/api/v1/reports/export.xlsx")
    assert xlsx.status_code == 200
    assert "spreadsheetml.sheet" in xlsx.headers["content-type"]


def test_finance_treasury_shortages_offline_and_platform_saas(client: TestClient) -> None:
    login_as(client, "owner", "owner123")
    client.post("/api/v1/shifts/open", json={"opening_float": "100.00"})

    # Finance transaction + balance
    client.post("/api/v1/finance/transactions", json={"tx_type": "INCOME", "category": "deposit", "amount": "200.00", "description": "Cash topup"})
    bal = client.get("/api/v1/finance/balance").json()
    assert float(bal["treasury_balance"]) >= 200.00

    # Customer archive/restore
    cust = client.post("/api/v1/customers", json={"name": "Archive Me", "phone": "01099998888"}).json()
    client.post(f"/api/v1/customers/{cust['id']}/archive")
    assert all(c["id"] != cust["id"] for c in client.get("/api/v1/customers").json())
    client.post(f"/api/v1/customers/{cust['id']}/restore")
    assert any(c["id"] == cust["id"] for c in client.get("/api/v1/customers").json())

    # Offline terminal registration + sync quick sale
    term = client.post("/api/v1/offline/terminals", json={"name": "Main Counter"}).json()
    assert term["is_primary"] is True
    menu = client.get("/api/v1/menu").json()
    pepsi = next(i for i in menu["items"] if i["name_en"] == "Pepsi Can")
    sync_res = client.post(
        "/api/v1/offline/sync",
        json={
            "terminal_id": term["terminal_id"],
            "operations": [
                {
                    "idempotency_key": "offline-sale-1",
                    "op_type": "quick_sale",
                    "payment_method": "cash",
                    "items": [{"menu_item_id": pepsi["id"], "qty": 1}],
                }
            ],
        },
    )
    assert sync_res.status_code == 200
    assert sync_res.json()["synced_count"] == 1

    # Tenant submits subscription request + InstaPay proof
    plans = client.get("/api/v1/subscriptions/plans").json()
    yearly = next(p for p in plans if p["code"] == "YEARLY")
    sub_req = client.post("/api/v1/subscriptions/requests", json={"plan_id": yearly["id"]}).json()
    assert sub_req["status"] == "PENDING"
    proof_res = client.post(f"/api/v1/subscriptions/requests/{sub_req['id']}/proof", json={"proof_reference": "INSTA-998877"}).json()
    assert proof_res["status"] == "UNDER_REVIEW"

    # Backup export & import preview
    backup = client.get("/api/v1/data/backup").json()
    preview = client.post("/api/v1/data/import/preview", json=backup).json()
    assert preview["devices_count"] >= 8

    # Super Admin approves request, provisions a second tenant, and impersonates it
    login_as(client, "superadmin", "superadmin123")
    dash = client.get("/api/v1/platform/dashboard").json()
    assert dash["pending_requests_count"] >= 1

    approved = client.post(f"/api/v1/platform/subscription-requests/{sub_req['id']}/approve").json()
    assert approved["status"] == "APPROVED"

    new_tenant = client.post(
        "/api/v1/platform/tenants",
        json={
            "cafe_name": "Cyber Arena Alex",
            "phone": "01234567890",
            "admin_name": "Alex Admin",
            "admin_username": "alexadmin",
            "admin_password": "password123",
            "trial_days": 7,
        },
    )
    assert new_tenant.status_code == 201
    new_tid = new_tenant.json()["id"]

    imp = client.post(f"/api/v1/platform/impersonate/{new_tid}")
    assert imp.status_code == 200
    assert imp.json()["impersonating"] is True
    assert imp.json()["tenant"]["name"] == "Cyber Arena Alex"

    exit_imp = client.post("/api/v1/platform/exit-impersonation")
    assert exit_imp.status_code == 200
    assert exit_imp.json()["impersonating"] is False

    # Analytics & invoice line-item detail endpoints (as owner on default tenant)
    login_as(client, "owner", "owner123")
    coffee = next(i for i in client.get("/api/v1/menu").json()["items"] if i["name_en"] == "Turkish Coffee")
    coffee_ord = client.post(
        "/api/v1/orders",
        headers={"Idempotency-Key": "v2-coffee-analytics-1"},
        json={"order_type": "takeaway", "payment_method": "cash", "items": [{"menu_item_id": coffee["id"], "qty": 1}]},
    )
    assert coffee_ord.status_code == 201

    prof = client.get("/api/v1/reports/product-profitability")
    assert prof.status_code == 200
    assert len(prof.json()) >= 1
    assert prof.json()[0]["qty_sold"] >= 1

    needs = client.get("/api/v1/reports/purchase-needs")
    assert needs.status_code == 200
    assert len(needs.json()) >= 1

    invs = client.get("/api/v1/invoices").json()
    assert len(invs) >= 1
    inv_det = client.get(f"/api/v1/invoices/{invs[0]['id']}")
    assert inv_det.status_code == 200
    assert "line_items" in inv_det.json()

    audit_q = client.get("/api/v1/reports/audit", params={"search": "treasury"})
    assert audit_q.status_code == 200

    shift_cur = client.get("/api/v1/shifts/current")
    assert shift_cur.status_code == 200
    if shift_cur.json():
        bd = shift_cur.json()["cash_breakdown"]
        assert "credit_topups" in bd and "debt_created" in bd and "debt_settled" in bd
