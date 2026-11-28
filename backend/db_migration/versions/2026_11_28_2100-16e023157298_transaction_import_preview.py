"""transaction_import_preview

Revision ID: 16e023157298
Revises: f8422c8d9af2
Create Date: 2026-11-28 21:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "16e023157298"
down_revision: Union[str, None] = "f8422c8d9af2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_index(
        "transaction_import_one_open_per_user",
        table_name="transaction_imports",
        postgresql_where=sa.text("status IN ('REVIEW')"),
    )
    op.create_index(
        "transaction_import_one_open_per_user",
        "transaction_imports",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('REVIEW', 'PREVIEWING')"),
    )


def downgrade() -> None:
    op.execute("UPDATE transaction_imports SET status = 'REVIEW' WHERE status = 'PREVIEWING'")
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
        postgresql_where=sa.text("status IN ('REVIEW')"),
    )
