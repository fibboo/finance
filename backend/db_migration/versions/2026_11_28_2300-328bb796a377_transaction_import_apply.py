"""transaction_import_apply

Revision ID: 328bb796a377
Revises: 16e023157298
Create Date: 2026-11-28 23:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "328bb796a377"
down_revision: Union[str, None] = "16e023157298"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "transaction_imports",
        sa.Column("result", postgresql.JSONB(none_as_null=True, astext_type=sa.Text()), nullable=True),
    )
    op.add_column("transactions", sa.Column("import_id", sa.UUID(), nullable=True))
    op.create_index(op.f("ix_transactions_import_id"), "transactions", ["import_id"], unique=False)
    op.create_foreign_key(
        "transactions_import_id_fkey",
        "transactions",
        "transaction_imports",
        ["import_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.drop_index(
        "transaction_import_one_open_per_user",
        table_name="transaction_imports",
        postgresql_where=sa.text("status IN ('REVIEW', 'PREVIEWING')"),
    )
    op.create_index(
        "transaction_import_one_open_per_user",
        "transaction_imports",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('REVIEW', 'PREVIEWING', 'APPLYING')"),
    )


def downgrade() -> None:
    op.execute("UPDATE transaction_imports SET status = 'REVIEW' WHERE status = 'APPLYING'")
    op.execute("UPDATE transaction_imports SET status = 'CANCELLED' WHERE status = 'APPLIED'")
    op.drop_index(
        "transaction_import_one_open_per_user",
        table_name="transaction_imports",
        postgresql_where=sa.text("status IN ('REVIEW', 'PREVIEWING', 'APPLYING')"),
    )
    op.create_index(
        "transaction_import_one_open_per_user",
        "transaction_imports",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('REVIEW', 'PREVIEWING')"),
    )
    op.drop_constraint("transactions_import_id_fkey", "transactions", type_="foreignkey")
    op.drop_index(op.f("ix_transactions_import_id"), table_name="transactions")
    op.drop_column("transactions", "import_id")
    op.drop_column("transaction_imports", "result")
