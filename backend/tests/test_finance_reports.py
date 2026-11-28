"""Tests for customer debt repayment, P&L report accuracy, and UTF-8 CSV export."""

from fastapi.testclient import TestClient

from tests.conftest import login_as


def test_customer_repayment_and_pnl_reports(client: TestClient) -> None:
    login_as(client, "manager", "manager123")
    client.post("/api/v1/shifts/open", json={"opening_float": "100.00"})

    # Repay customer debt (كريم طارق starts at -45.00)
    customers = client.get("/api/v1/customers").json()
    karim = next(c for c in customers if c["balance"] == "-45.00")

    repay = client.post(
        f"/api/v1/customers/{karim['id']}/pay",
        json={"tx_type": "repayment", "payment_method": "cash", "amount": "45.00", "notes": "Settled old tab"},
    )
    assert repay.status_code == 200
    assert repay.json()["balance"] == "0.00"

    # Sell 1 Pepsi (price 20.00, cost 10.00) + log 5.00 expense
    menu = client.get("/api/v1/menu").json()
    pepsi = next(i for i in menu["items"] if i["name_en"] == "Pepsi Can")
    client.post(
        "/api/v1/orders",
        headers={"Idempotency-Key": "pnl-pepsi-1"},
        json={"order_type": "takeaway", "payment_method": "cash", "items": [{"menu_item_id": pepsi["id"], "qty": 1}]},
    )
    client.post("/api/v1/expenses", json={"category": "cleaning", "amount": "5.00", "description": "Tissues"})

    # Check live expected cash = 100 (float) + 45 (repay) + 20 (pepsi) - 5 (expense) = 160.00
    shift = client.get("/api/v1/shifts/current").json()
    assert shift["expected_cash"] == "160.00"

    # P&L summary: revenue 20.00 - cogs 10.00 - expense 5.00 = net_profit 5.00
    summary = client.get("/api/v1/reports/summary").json()
    assert summary["cafeteria_revenue"] == "20.00"
    assert summary["cafeteria_cogs"] == "10.00"
    assert summary["expenses_total"] == "5.00"
    assert summary["net_profit"] == "5.00"

    # CSV export returns UTF-8 BOM
    csv_res = client.get("/api/v1/reports/export.csv")
    assert csv_res.status_code == 200
    assert csv_res.content.startswith(b"\xef\xbb\xbf")
