"""currency_minor_units

Revision ID: 5d8e2a1c7b94
Revises: 2b9f4c7e1d30
Create Date: 2026-11-29 22:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "5d8e2a1c7b94"
down_revision: Union[str, None] = "2b9f4c7e1d30"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_MINOR_UNITS: int = 2
MINOR_UNITS: dict[str, int] = {
    "BHD": 3,
    "BIF": 0,
    "CLP": 0,
    "DJF": 0,
    "GNF": 0,
    "IQD": 3,
    "ISK": 0,
    "JOD": 3,
    "JPY": 0,
    "KMF": 0,
    "KRW": 0,
    "KWD": 3,
    "LYD": 3,
    "OMR": 3,
    "PYG": 0,
    "RWF": 0,
    "TND": 3,
    "UGX": 0,
    "VND": 0,
    "VUV": 0,
    "XAF": 0,
    "XOF": 0,
    "XPF": 0,
}


def upgrade() -> None:
    op.add_column("currencies", sa.Column("minor_units", sa.SmallInteger(), nullable=True))
    currencies = sa.table("currencies", sa.column("code", sa.String), sa.column("minor_units", sa.SmallInteger))
    op.execute(
        currencies.update().values(minor_units=sa.case(MINOR_UNITS, value=currencies.c.code, else_=DEFAULT_MINOR_UNITS))
    )
    op.alter_column("currencies", "minor_units", existing_type=sa.SmallInteger(), nullable=False)


def downgrade() -> None:
    op.drop_column("currencies", "minor_units")
