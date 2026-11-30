"""outbox_messages: Meetings "Sent" history in the database instead of a file

Revision ID: 7b1e2c9d4f10
Revises: 42c79a2e0700
Create Date: 2026-11-29 12:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "7b1e2c9d4f10"
down_revision: Union[str, Sequence[str], None] = "42c79a2e0700"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create the table and its two indexes (who sent it, and when)."""
    op.create_table(
        "outbox_messages",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("kind", sa.String(length=10), nullable=False),
        sa.Column("sent_by", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_outbox_messages_sent_by", "outbox_messages", ["sent_by"])
    op.create_index("ix_outbox_messages_created_at", "outbox_messages", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_outbox_messages_created_at", table_name="outbox_messages")
    op.drop_index("ix_outbox_messages_sent_by", table_name="outbox_messages")
    op.drop_table("outbox_messages")
