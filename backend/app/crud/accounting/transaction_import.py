from datetime import date, datetime
from decimal import Decimal
from typing import Any, NamedTuple
from uuid import UUID

from fastapi_pagination import Page, Params
from fastapi_pagination.ext.sqlalchemy import apaginate
from sqlalchemy import (
    case,
    column,
    Date,
    func,
    insert,
    literal,
    Numeric,
    or_,
    Row,
    select,
    Select,
    String,
    update,
    Update,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased
from sqlalchemy.sql.selectable import ScalarSelect

from app.crud.base import CRUDBase
from app.models.accounting.posting import Posting
from app.models.accounting.transaction import Transaction
from app.models.accounting.transaction_import import (
    OPEN_IMPORT_STATUSES,
    RUNNING_IMPORT_STATUSES,
    TransactionImport,
    TransactionImportRow,
)
from app.schemas.accounting.transaction import TransactionType
from app.schemas.accounting.transaction_import import (
    TransactionImport as ImportSchema,
    TransactionImportRow as ImportRowSchema,
    TransactionImportStatus,
)
from app.schemas.base import EntityStatusType


class ImportTransactionKey(NamedTuple):
    transaction_type: TransactionType
    transaction_date: date
    from_id: UUID | None
    to_id: UUID | None
    amount: Decimal
    currency: str


class CRUDTransactionImport(CRUDBase[TransactionImport, ImportSchema, ImportSchema]):
    async def get_imports(self, *, db: AsyncSession, user_id: UUID, request: Params) -> Page[Row]:
        row_count: ScalarSelect = (
            select(func.count(TransactionImportRow.id))
            .where(TransactionImportRow.import_id == self.model.id)
            .correlate(self.model)
            .scalar_subquery()
        )
        query: Select = (
            select(
                self.model.id,
                self.model.status,
                self.model.file_name,
                self.model.file_format,
                row_count.label("row_count"),
                self.model.created_at,
                case((self.model.status == TransactionImportStatus.APPLIED, self.model.result)).label("result"),
            )
            .where(self.model.user_id == user_id)
            .order_by(self.model.created_at.desc(), self.model.id.desc())
        )
        imports: Page[Row] = await apaginate(db, query, request, unwrap_mode="no-unwrap", unique=False)
        return imports

    async def get_open(
        self, *, db: AsyncSession, user_id: UUID, with_for_update: bool = False
    ) -> TransactionImport | None:
        query: Select = select(self.model).where(
            self.model.user_id == user_id, self.model.status.in_(OPEN_IMPORT_STATUSES)
        )
        if with_for_update:
            query = query.with_for_update()

        result: TransactionImport | None = await db.scalar(query)
        return result

    async def has_running(self, *, db: AsyncSession, user_ids: list[UUID]) -> bool:
        query: Select = select(
            select(self.model.id)
            .where(self.model.user_id.in_(user_ids), self.model.status.in_(RUNNING_IMPORT_STATUSES))
            .exists()
        )
        has_running: bool = await db.scalar(query)
        return has_running

    async def return_to_review(self, *, db: AsyncSession, status: TransactionImportStatus, failure: str) -> None:
        query: Update = (
            update(self.model)
            .where(self.model.status == status)
            .values(status=TransactionImportStatus.REVIEW, failure=failure)
        )
        await db.execute(query)
        await db.flush()

    async def get_last_applied_at(self, *, db: AsyncSession, user_id: UUID, file_hash: str) -> datetime | None:
        query: Select = select(func.max(self.model.updated_at)).where(
            self.model.user_id == user_id,
            self.model.file_hash == file_hash,
            self.model.status == TransactionImportStatus.APPLIED,
        )
        applied_at: datetime | None = await db.scalar(query)
        return applied_at


class CRUDTransactionImportRow(CRUDBase[TransactionImportRow, ImportRowSchema, ImportRowSchema]):
    async def insert_rows(self, *, db: AsyncSession, rows: list[dict[str, Any]]) -> None:
        if len(rows) > 0:
            await db.execute(insert(self.model), rows)

    async def get_rows(self, *, db: AsyncSession, import_id: UUID) -> list[TransactionImportRow]:
        query: Select = select(self.model).where(self.model.import_id == import_id).order_by(self.model.row_number)
        rows: list[TransactionImportRow] = list(await db.scalars(query))
        return rows

    async def update_reviews(self, *, db: AsyncSession, reviews: list[dict[str, Any]]) -> None:
        if len(reviews) > 0:
            await db.execute(update(self.model), reviews)
            await db.flush()

    async def find_duplicate_transactions(
        self, *, db: AsyncSession, user_id: UUID, keys: set[ImportTransactionKey], equity_ids: list[UUID]
    ) -> dict[ImportTransactionKey, list[UUID]]:
        if len(keys) == 0:
            return {}

        records: list[dict[str, str | None]] = [
            {
                "kind": key.transaction_type,
                "day": key.transaction_date.isoformat(),
                "from_id": str(key.from_id) if key.from_id is not None else None,
                "to_id": str(key.to_id) if key.to_id is not None else None,
                "amount": str(key.amount),
                "currency": key.currency,
            }
            for key in keys
        ]
        imported = (
            func.jsonb_to_recordset(literal(records, type_=JSONB))
            .table_valued(
                column("kind", String),
                column("day", Date),
                column("from_id", Uuid),
                column("to_id", Uuid),
                column("amount", Numeric),
                column("currency", String),
            )
            .render_derived(name="imported", with_types=True)
        )
        debit = aliased(Posting)
        credit = aliased(Posting)
        is_adjustment = Transaction.transaction_type == TransactionType.ADJUSTMENT
        is_credit_adjustment = is_adjustment & debit.account_id.in_(equity_ids)
        from_id = case((is_credit_adjustment, credit.account_id), else_=debit.account_id)
        to_id = case((is_adjustment, None), else_=credit.account_id)
        amount = case((is_credit_adjustment, credit.amount), (is_adjustment, debit.amount), else_=-debit.amount)
        is_purchase = (imported.c.kind == TransactionType.EXPENSE) & imported.c.from_id.is_(None)
        compared_amount = case((is_purchase, credit.amount), else_=amount)
        compared_currency = case((is_purchase, credit.currency), else_=debit.currency)
        query: Select = (
            select(
                Transaction.transaction_type,
                Transaction.transaction_date,
                imported.c.from_id,
                imported.c.to_id,
                imported.c.amount,
                imported.c.currency,
                Transaction.id,
            )
            .select_from(imported)
            .join(
                Transaction,
                (Transaction.transaction_type == imported.c.kind) & (Transaction.transaction_date == imported.c.day),
            )
            .join(debit, (debit.transaction_id == Transaction.id) & (debit.amount < 0))
            .join(credit, (credit.transaction_id == Transaction.id) & (credit.amount > 0))
            .where(
                Transaction.user_id == user_id,
                Transaction.status == EntityStatusType.ACTIVE,
                or_(imported.c.from_id.is_(None), from_id == imported.c.from_id),
                or_(imported.c.to_id.is_(None), to_id == imported.c.to_id),
                compared_amount == imported.c.amount,
                compared_currency == imported.c.currency,
            )
            .order_by(Transaction.id.desc())
        )
        matches: dict[ImportTransactionKey, list[UUID]] = {}
        for kind, day, from_id, to_id, amount, currency, transaction_id in await db.execute(query):
            key = ImportTransactionKey(kind, day, from_id, to_id, amount, currency)
            matches.setdefault(key, []).append(transaction_id)

        return matches


transaction_import_crud = CRUDTransactionImport(model=TransactionImport)
transaction_import_row_crud = CRUDTransactionImportRow(model=TransactionImportRow)
