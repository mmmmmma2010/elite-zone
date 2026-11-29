"""Upgrade schema to PS-Cafe-Pro v2 (29 entities across 6 domains).

Revision ID: 0003_ps_cafe_pro_v2_upgrade
Revises: 0002_device_qr_ordering
Create Date: 2026-11-29
"""

import json
import uuid
from datetime import datetime, timezone
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0003_ps_cafe_pro_v2_upgrade"
down_revision: Union[str, None] = "0002_device_qr_ordering"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    now = datetime.now(timezone.utc)

    # 1. Tenants + TenantSettings
    with op.batch_alter_table("tenants") as batch_op:
        batch_op.add_column(sa.Column("slug", sa.String(80), nullable=True))
        batch_op.add_column(sa.Column("phone", sa.String(32), nullable=True))
        batch_op.add_column(sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True))
    op.create_unique_constraint("uq_tenants_slug", "tenants", ["slug"])

    op.create_table(
        "tenant_settings",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("tenants.id"), nullable=False, unique=True),
        sa.Column("currency", sa.String(10), nullable=False, server_default="EGP"),
        sa.Column("currency_symbol", sa.String(16), nullable=False, server_default="ج.م"),
        sa.Column("timezone", sa.String(64), nullable=False, server_default="Africa/Cairo"),
        sa.Column("round_to_nearest_5", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("discount_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("service_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("service_type", sa.String(20), nullable=False, server_default="PERCENTAGE"),
        sa.Column("service_value", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
        sa.Column("print_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("paper_size", sa.String(10), nullable=False, server_default="80MM"),
        sa.Column("printer_name", sa.String(120), nullable=True),
        sa.Column("copies", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("auto_print", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("receipt_header", sa.Text(), nullable=True),
        sa.Column("receipt_footer", sa.Text(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    # 2. Users upgrades
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(sa.Column("email", sa.String(160), nullable=True))
        batch_op.add_column(sa.Column("permissions_json", sa.Text(), nullable=True))
        batch_op.add_column(sa.Column("token_version", sa.Integer(), nullable=False, server_default="1"))
        batch_op.add_column(sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.alter_column("role", existing_type=sa.String(20), type_=sa.String(24), nullable=False)
    op.create_index("ix_users_email", "users", ["email"])

    # 3. DeviceTypes, Devices, DevicePriceHistory, Sessions, Promotions, RewardRules
    op.create_table(
        "device_types",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("tenants.id"), nullable=True),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("icon", sa.String(40), nullable=False, server_default="Gamepad2"),
        sa.Column("color", sa.String(24), nullable=False, server_default="cyan"),
        sa.Column("is_system", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index("ix_device_types_tenant_id", "device_types", ["tenant_id"])

    with op.batch_alter_table("devices") as batch_op:
        batch_op.add_column(sa.Column("device_type_id", sa.String(36), nullable=True))
        batch_op.add_column(sa.Column("supports_matches", sa.Boolean(), nullable=False, server_default=sa.true()))
        batch_op.alter_column("device_type", existing_type=sa.String(20), type_=sa.String(40), nullable=False)
        batch_op.create_foreign_key("fk_devices_device_type_id", "device_types", ["device_type_id"], ["id"])

    op.create_table(
        "device_price_history",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("device_id", sa.String(36), sa.ForeignKey("devices.id"), nullable=False),
        sa.Column("single_rate", sa.Numeric(10, 2), nullable=False),
        sa.Column("multi_rate", sa.Numeric(10, 2), nullable=False),
        sa.Column("changed_by_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_device_price_history_device_id", "device_price_history", ["device_id"])

    with op.batch_alter_table("sessions") as batch_op:
        batch_op.add_column(sa.Column("transferred_from_device_id", sa.String(36), nullable=True))
        batch_op.add_column(sa.Column("reward_redeemed_json", sa.Text(), nullable=False, server_default="[]"))

    op.create_table(
        "promotions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("promo_type", sa.String(24), nullable=False),
        sa.Column("value", sa.Numeric(10, 2), nullable=False),
        sa.Column("target_scope", sa.String(24), nullable=False, server_default="ALL_HOURLY"),
        sa.Column("target_id", sa.String(64), nullable=True),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.create_index("ix_promotions_tenant_id", "promotions", ["tenant_id"])

    op.create_table(
        "reward_rules",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("reward_type", sa.String(24), nullable=False),
        sa.Column("threshold_minutes", sa.Integer(), nullable=False, server_default="120"),
        sa.Column("free_minutes", sa.Integer(), nullable=True),
        sa.Column("product_id", sa.String(36), sa.ForeignKey("menu_items.id"), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.create_index("ix_reward_rules_tenant_id", "reward_rules", ["tenant_id"])

    # 4. Catalog & Stock upgrades
    with op.batch_alter_table("menu_items") as batch_op:
        batch_op.add_column(sa.Column("made_to_order", sa.Boolean(), nullable=False, server_default=sa.false()))
        batch_op.add_column(sa.Column("stock_qty", sa.Integer(), nullable=False, server_default="50"))
        batch_op.add_column(sa.Column("min_stock_threshold", sa.Integer(), nullable=False, server_default="5"))
        batch_op.add_column(sa.Column("image_url", sa.Text(), nullable=True))

    with op.batch_alter_table("inventory_items") as batch_op:
        batch_op.add_column(sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()))

    with op.batch_alter_table("stock_movements") as batch_op:
        batch_op.alter_column("inventory_item_id", existing_type=sa.String(36), nullable=True)
        batch_op.add_column(sa.Column("menu_item_id", sa.String(36), nullable=True))
        batch_op.create_foreign_key("fk_stock_movements_menu_item_id", "menu_items", ["menu_item_id"], ["id"])

    # 5. Customers, FinanceTransactions, Invoices, InvoicePayments
    with op.batch_alter_table("customers") as batch_op:
        batch_op.add_column(sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        "finance_transactions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("shift_id", sa.String(36), sa.ForeignKey("shifts.id"), nullable=True),
        sa.Column("employee_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("tx_type", sa.String(16), nullable=False),
        sa.Column("category", sa.String(60), nullable=False, server_default="general"),
        sa.Column("amount", sa.Numeric(10, 2), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_finance_tx_tenant_created", "finance_transactions", ["tenant_id", "created_at"])

    op.create_table(
        "invoices",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("invoice_number", sa.String(24), nullable=False, unique=True),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("shift_id", sa.String(36), sa.ForeignKey("shifts.id"), nullable=False),
        sa.Column("cashier_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("invoice_type", sa.String(24), nullable=False),
        sa.Column("session_id", sa.String(36), sa.ForeignKey("sessions.id"), nullable=True),
        sa.Column("order_id", sa.String(36), sa.ForeignKey("orders.id"), nullable=True),
        sa.Column("device_id", sa.String(36), sa.ForeignKey("devices.id"), nullable=True),
        sa.Column("customer_id", sa.String(36), sa.ForeignKey("customers.id"), nullable=True),
        sa.Column("subtotal_before_discount", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
        sa.Column("discount_type", sa.String(16), nullable=False, server_default="FIXED"),
        sa.Column("discount_value", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
        sa.Column("discount_amount", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
        sa.Column("total_after_discount", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
        sa.Column("service_charge", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
        sa.Column("rounding_adjustment", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
        sa.Column("total", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
        sa.Column("status", sa.String(20), nullable=False, server_default="COMPLETED"),
        sa.Column("cancel_reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_invoices_tenant_created", "invoices", ["tenant_id", "created_at"])

    op.create_table(
        "invoice_payments",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("invoice_id", sa.String(36), sa.ForeignKey("invoices.id"), nullable=False),
        sa.Column("method", sa.String(20), nullable=False),
        sa.Column("amount", sa.Numeric(10, 2), nullable=False),
    )
    op.create_index("ix_invoice_payments_invoice_id", "invoice_payments", ["invoice_id"])

    # 6. Platform & Offline tables
    op.create_table(
        "plans",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("code", sa.String(40), nullable=False, unique=True),
        sa.Column("name_en", sa.String(80), nullable=False),
        sa.Column("name_ar", sa.String(80), nullable=False),
        sa.Column("price", sa.Numeric(10, 2), nullable=False),
        sa.Column("list_price", sa.Numeric(10, 2), nullable=True),
        sa.Column("interval", sa.String(20), nullable=False),
        sa.Column("interval_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("features_en_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("features_ar_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("badge_en", sa.String(60), nullable=True),
        sa.Column("badge_ar", sa.String(60), nullable=True),
        sa.Column("is_featured", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_public", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "subscriptions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("plan_id", sa.String(36), sa.ForeignKey("plans.id"), nullable=True),
        sa.Column("status", sa.String(24), nullable=False, server_default="TRIAL"),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("price_at_activation", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_subscriptions_tenant_id", "subscriptions", ["tenant_id"])

    op.create_table(
        "subscription_requests",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("plan_id", sa.String(36), sa.ForeignKey("plans.id"), nullable=False),
        sa.Column("price_at_request", sa.Numeric(10, 2), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="PENDING"),
        sa.Column("proof_reference", sa.String(120), nullable=True),
        sa.Column("payment_proof_url", sa.Text(), nullable=True),
        sa.Column("reviewed_by_id", sa.String(36), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_subscription_requests_tenant_id", "subscription_requests", ["tenant_id"])

    op.create_table(
        "platform_payment_methods",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("account_name_en", sa.String(100), nullable=False),
        sa.Column("account_name_ar", sa.String(100), nullable=False),
        sa.Column("account_number", sa.String(120), nullable=False),
        sa.Column("instructions_en", sa.Text(), nullable=False, server_default=""),
        sa.Column("instructions_ar", sa.Text(), nullable=False, server_default=""),
        sa.Column("badge_en", sa.String(40), nullable=True),
        sa.Column("badge_ar", sa.String(40), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )

    op.create_table(
        "platform_announcements",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("audience", sa.String(24), nullable=False, server_default="ALL"),
        sa.Column("title_en", sa.String(140), nullable=False),
        sa.Column("title_ar", sa.String(140), nullable=False),
        sa.Column("body_en", sa.Text(), nullable=False),
        sa.Column("body_ar", sa.Text(), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "platform_alerts",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("tenants.id"), nullable=True),
        sa.Column("severity", sa.String(20), nullable=False, server_default="attention"),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("is_resolved", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "offline_terminals",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("terminal_id", sa.String(64), nullable=False, unique=True),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("is_primary", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("last_sync_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_offline_terminals_tenant_id", "offline_terminals", ["tenant_id"])

    # Backfill tenant_settings and users updated_at for any existing tenants
    conn = op.get_bind()
    tenants = conn.execute(sa.text("SELECT id, name, currency FROM tenants")).fetchall()
    for t_id, t_name, t_cur in tenants:
        conn.execute(
            sa.text("UPDATE tenants SET updated_at = :now WHERE id = :id AND updated_at IS NULL"),
            {"now": now, "id": t_id},
        )
        exists = conn.execute(
            sa.text("SELECT id FROM tenant_settings WHERE tenant_id = :tid"),
            {"tid": t_id},
        ).fetchone()
        if not exists:
            conn.execute(
                sa.text(
                    "INSERT INTO tenant_settings (id, tenant_id, currency, currency_symbol, timezone, "
                    "round_to_nearest_5, discount_enabled, service_enabled, service_type, service_value, "
                    "print_enabled, paper_size, copies, auto_print, receipt_header, updated_at) "
                    "VALUES (:id, :tid, :cur, :sym, :tz, :r5, :de, :se, :st, :sv, :pe, :ps, :cp, :ap, :rh, :ua)"
                ),
                {
                    "id": str(uuid.uuid4()),
                    "tid": t_id,
                    "cur": t_cur or "EGP",
                    "sym": "ج.م",
                    "tz": "Africa/Cairo",
                    "r5": False,
                    "de": True,
                    "se": False,
                    "st": "PERCENTAGE",
                    "sv": 0,
                    "pe": True,
                    "ps": "80MM",
                    "cp": 1,
                    "ap": False,
                    "rh": t_name,
                    "ua": now,
                },
            )
    conn.execute(
        sa.text("UPDATE users SET updated_at = :now WHERE updated_at IS NULL"),
        {"now": now},
    )
    conn.execute(
        sa.text("UPDATE users SET permissions_json = :p WHERE permissions_json IS NULL"),
        {"p": json.dumps([])},
    )


def downgrade() -> None:
    for tbl in [
        "offline_terminals",
        "platform_alerts",
        "platform_announcements",
        "platform_payment_methods",
        "subscription_requests",
        "subscriptions",
        "plans",
        "invoice_payments",
        "invoices",
        "finance_transactions",
        "reward_rules",
        "promotions",
        "device_price_history",
        "device_types",
        "tenant_settings",
    ]:
        op.drop_table(tbl)
