"""classification color

Revision ID: a7c3e91d4b28
Revises: 075ec633bdc6
Create Date: 2026-12-05 17:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a7c3e91d4b28"
down_revision: Union[str, None] = "075ec633bdc6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PALETTE: tuple[str, ...] = (
    "#4D8FBF",
    "#2E8C7A",
    "#5B6CD9",
    "#A15CB8",
    "#B8862C",
    "#C2613F",
    "#C24E6E",
    "#6E8A3A",
    "#8A6FD1",
    "#2F9BB3",
    "#3E9A5C",
    "#4F6D8F",
    "#D07FA8",
    "#9C7A5B",
    "#C9A227",
    "#D9743A",
    "#B05C9E",
    "#7A8A99",
)


def upgrade() -> None:
    op.add_column("classifications", sa.Column("color", sa.String(length=7), nullable=True))
    op.create_check_constraint(
        "classification_color_by_kind", "classifications", "color IS NULL OR kind = 'EXPENSE_CATEGORY'"
    )
    palette: str = ", ".join(f"'{color}'" for color in PALETTE)
    op.execute(f"""
        UPDATE classifications
        SET color = (ARRAY[{palette}])[(ranked.position - 1) % {len(PALETTE)} + 1]
        FROM (
            SELECT
                id,
                row_number() OVER (PARTITION BY user_id ORDER BY is_default DESC, lower(name)) AS position
            FROM classifications
            WHERE kind = 'EXPENSE_CATEGORY'
        ) AS ranked
        WHERE classifications.id = ranked.id
        """)


def downgrade() -> None:
    op.drop_constraint("classification_color_by_kind", "classifications", type_="check")
    op.drop_column("classifications", "color")
