"""Add device qr_token and order source/customer_note for QR self-ordering.

Revision ID: 0002_device_qr_ordering
Revises: 0001_initial_schema
Create Date: 2026-11-28
"""

import secrets
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0002_device_qr_ordering"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("devices", sa.Column("qr_token", sa.String(64), nullable=True))

    conn = op.get_bind()
    device_ids = [row[0] for row in conn.execute(sa.text("SELECT id FROM devices")).fetchall()]
    for dev_id in device_ids:
        conn.execute(
            sa.text("UPDATE devices SET qr_token = :token WHERE id = :id"),
            {"token": secrets.token_urlsafe(16), "id": dev_id},
        )

    with op.batch_alter_table("devices") as batch_op:
        batch_op.alter_column("qr_token", existing_type=sa.String(64), nullable=False)
        batch_op.create_index("ix_devices_qr_token", ["qr_token"], unique=True)

    with op.batch_alter_table("orders") as batch_op:
        batch_op.alter_column("created_by", existing_type=sa.String(36), nullable=True)
        batch_op.add_column(sa.Column("source", sa.String(20), nullable=False, server_default="staff"))
        batch_op.add_column(sa.Column("customer_note", sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("orders") as batch_op:
        batch_op.drop_column("customer_note")
        batch_op.drop_column("source")
        batch_op.alter_column("created_by", existing_type=sa.String(36), nullable=False)

    with op.batch_alter_table("devices") as batch_op:
        batch_op.drop_index("ix_devices_qr_token")
        batch_op.drop_column("qr_token")
