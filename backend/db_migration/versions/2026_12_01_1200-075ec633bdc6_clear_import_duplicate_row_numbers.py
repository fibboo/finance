"""clear_import_duplicate_row_numbers

Revision ID: 075ec633bdc6
Revises: 5d8e2a1c7b94
Create Date: 2026-12-01 12:00:00.000000

"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "075ec633bdc6"
down_revision: Union[str, None] = "5d8e2a1c7b94"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("UPDATE transaction_imports SET preview = NULL WHERE status IN ('REVIEW', 'PREVIEWING', 'APPLYING') AND preview IS NOT NULL")
    op.execute(
        """
        UPDATE transaction_imports
        SET decisions = jsonb_set(
            decisions,
            '{duplicates}',
            COALESCE(
                (
                    SELECT jsonb_agg(
                        (duplicate - 'duplicate_row_number')
                        || jsonb_build_object(
                            'duplicate_transaction_id',
                            COALESCE(duplicate ->> 'duplicate_transaction_id', row.duplicate_transaction_id::text)
                        )
                    )
                    FROM jsonb_array_elements(transaction_imports.decisions -> 'duplicates') AS duplicate
                    LEFT JOIN transaction_import_rows AS row
                        ON row.import_id = transaction_imports.id
                        AND row.row_number = (duplicate ->> 'row_number')::int
                        AND duplicate ->> 'duplicate_row_number' IS NULL
                    WHERE COALESCE(duplicate ->> 'duplicate_transaction_id', row.duplicate_transaction_id::text) IS NOT NULL
                ),
                '[]'::jsonb
            )
        )
        WHERE decisions IS NOT NULL
        """
    )
    op.execute("UPDATE transaction_import_rows SET duplicate_row_number = NULL WHERE duplicate_row_number IS NOT NULL")


def downgrade() -> None:
    pass
