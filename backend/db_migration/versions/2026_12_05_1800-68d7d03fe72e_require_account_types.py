"""require_account_types

Revision ID: 68d7d03fe72e
Revises: 075ec633bdc6
Create Date: 2026-12-05 18:00:00.000000

"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "68d7d03fe72e"
down_revision: Union[str, None] = "075ec633bdc6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_CLASSIFICATIONS = "('MONEY_ACCOUNT', 'Asset'), ('EXPENSE_CATEGORY', 'Variable')"
ACCOUNT_CLASSIFICATION_KIND = "CASE WHEN accounts.kind = 'EXPENSE' THEN 'EXPENSE_CATEGORY' ELSE 'MONEY_ACCOUNT' END"


def upgrade() -> None:
    op.execute("DROP TRIGGER user_default_classifications ON users")
    op.execute("DROP FUNCTION create_user_default_classifications()")
    op.execute(f"""
        INSERT INTO classifications (user_id, kind, name, is_default)
        SELECT DISTINCT accounts.user_id, defaults.kind, defaults.name, true
        FROM accounts
        JOIN users ON users.id = accounts.user_id
        JOIN (VALUES {DEFAULT_CLASSIFICATIONS}) AS defaults(kind, name)
          ON defaults.kind = {ACCOUNT_CLASSIFICATION_KIND}
        WHERE accounts.kind IN ('ASSET', 'EXPENSE') AND accounts.classification_id IS NULL
        ON CONFLICT DO NOTHING
    """)
    op.execute(f"""
        UPDATE accounts SET classification_id = classifications.id
        FROM classifications
        WHERE classifications.user_id = accounts.user_id
          AND classifications.is_default
          AND classifications.kind = {ACCOUNT_CLASSIFICATION_KIND}
          AND accounts.kind IN ('ASSET', 'EXPENSE')
          AND accounts.classification_id IS NULL
    """)
    op.execute("UPDATE accounts SET category_purpose = 'PERSONAL' WHERE kind = 'EXPENSE' AND category_purpose IS NULL")
    op.drop_constraint("account_classification_by_kind", "accounts", type_="check")
    op.create_check_constraint(
        "account_classification_by_kind", "accounts", "(classification_id IS NOT NULL) = (kind IN ('ASSET', 'EXPENSE'))"
    )
    op.drop_constraint("account_category_purpose_by_kind", "accounts", type_="check")
    op.create_check_constraint(
        "account_category_purpose_by_kind", "accounts", "(category_purpose IS NOT NULL) = (kind = 'EXPENSE')"
    )


def downgrade() -> None:
    op.drop_constraint("account_category_purpose_by_kind", "accounts", type_="check")
    op.create_check_constraint(
        "account_category_purpose_by_kind", "accounts", "category_purpose IS NULL OR kind = 'EXPENSE'"
    )
    op.drop_constraint("account_classification_by_kind", "accounts", type_="check")
    op.create_check_constraint(
        "account_classification_by_kind", "accounts", "classification_id IS NULL OR kind IN ('ASSET', 'EXPENSE')"
    )
    op.execute(f"""
        CREATE FUNCTION create_user_default_classifications() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            INSERT INTO classifications (user_id, kind, name, is_default)
            SELECT NEW.id, kind, name, true FROM (VALUES {DEFAULT_CLASSIFICATIONS}) AS defaults(kind, name);
            RETURN NEW;
        END
        $$;
        CREATE TRIGGER user_default_classifications
        AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION create_user_default_classifications();
    """)
