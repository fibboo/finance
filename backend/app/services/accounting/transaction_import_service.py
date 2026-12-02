import csv
import re
from dataclasses import dataclass
from datetime import date, datetime, UTC
from decimal import Decimal
from hashlib import sha256
from io import StringIO
from pathlib import PureWindowsPath
from typing import Any, TypeAlias
from uuid import UUID

from fastapi import UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi_pagination import Page
from pydantic import StringConstraints, TypeAdapter, ValidationError
from sqlalchemy import Row
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, AsyncSessionTransaction

from app.configs.logging_settings import get_logger
from app.crud.accounting.account import account_crud
from app.crud.accounting.classification import classification_crud
from app.crud.accounting.currency import currency_crud
from app.crud.accounting.location import location_crud
from app.crud.accounting.posting import posting_crud
from app.crud.accounting.transaction import transaction_crud
from app.crud.accounting.transaction_import import (
    ImportTransactionKey,
    transaction_import_crud,
    transaction_import_row_crud,
)
from app.crud.user.user import user_crud
from app.db.postgres import session_maker
from app.exceptions.base import AppBaseException
from app.exceptions.conflict_409 import ImportInProgress, ImportNotReady
from app.exceptions.forbidden_403 import DeletedAccountTransactionForbidden
from app.exceptions.not_fount_404 import EntityNotFound
from app.exceptions.unprocessable_422 import ImportDecisionsInvalid, ImportFileInvalid
from app.models.accounting.account import Account as AccountModel
from app.models.accounting.transaction import Transaction as TransactionModel
from app.models.accounting.transaction_import import (
    TransactionImport as ImportModel,
    TransactionImportRow as ImportRowModel,
)
from app.schemas.accounting.account import Account, AccountCreateRequest, AccountKind, AdjustmentCreate
from app.schemas.accounting.currency import Currency
from app.schemas.accounting.location import Location, LocationCreateRequest
from app.schemas.accounting.transaction import MovementRequest, TRANSACTION_TYPE_LABELS, TransactionType
from app.schemas.accounting.transaction_import import (
    IMPORT_COLUMN_HEADERS,
    ImportBalanceChange,
    ImportBalanceDecision,
    ImportColumn,
    ImportDecisionsRequest,
    ImportDuplicateDecision,
    ImportEntityKind,
    ImportFileFormat,
    ImportMatchIssue,
    ImportPreview,
    ImportProblem,
    ImportResult,
    ImportRowError,
    ImportRowErrorCode,
    ImportRowErrors,
    StoredImportPreview,
    TransactionImport,
    TransactionImportRow,
    TransactionImportRowsRequest,
    TransactionImportStatus,
)
from app.schemas.base import AMOUNT_MAX_DIGITS, CurrencyCode, EntityStatusType, TransactionComment
from app.schemas.error_response import ErrorCodeType
from app.services.accounting import (
    account_service,
    currency_service,
    exchange_rate_service,
    ledger_service,
    location_service,
    transaction_import_matching,
    transaction_import_reader,
)
from app.services.accounting.transaction_import_matching import EntityIdentity, EntityMatches
from app.services.accounting.transaction_import_reader import CellValue, ImportFileRows, RawRow
from app.services.accounting.transaction_processor import factory
from app.services.accounting.transaction_processor.base import TransactionProcessor
from app.utils import utils

logger = get_logger(logger_name=__name__)

_COMMENT_ADAPTER: TypeAdapter[str] = TypeAdapter(TransactionComment)

_COLUMN_FIELDS: frozendict[ImportColumn, str] = frozendict(
    {
        ImportColumn.TYPE: "transaction_type",
        ImportColumn.DATE: "transaction_date",
        ImportColumn.FROM: "from_name",
        ImportColumn.TO: "to_name",
        ImportColumn.AMOUNT: "amount",
        ImportColumn.CURRENCY: "currency",
        ImportColumn.TO_AMOUNT: "to_amount",
        ImportColumn.TO_CURRENCY: "to_currency",
        ImportColumn.BASE_AMOUNT: "base_currency_amount",
        ImportColumn.INCOME_MONTH: "income_period",
        ImportColumn.LOCATION: "location_name",
        ImportColumn.COMMENT: "comment",
    }
)
_REQUIRED_COLUMNS: frozenset[ImportColumn] = frozenset(
    (ImportColumn.TYPE, ImportColumn.DATE, ImportColumn.AMOUNT, ImportColumn.CURRENCY)
)
_REQUIRED_BY_TYPE: frozendict[TransactionType, frozenset[ImportColumn]] = frozendict(
    {
        TransactionType.EXPENSE: frozenset((ImportColumn.TO,)),
        TransactionType.INCOME: frozenset((ImportColumn.FROM, ImportColumn.TO_CURRENCY, ImportColumn.INCOME_MONTH)),
        TransactionType.TRANSFER: frozenset((ImportColumn.TO_CURRENCY,)),
        TransactionType.ADJUSTMENT: frozenset(),
    }
)
_ALLOWED_BY_TYPE: frozendict[ImportColumn, frozenset[TransactionType]] = frozendict(
    {
        ImportColumn.TO: frozenset((TransactionType.EXPENSE, TransactionType.INCOME, TransactionType.TRANSFER)),
        ImportColumn.TO_AMOUNT: frozenset((TransactionType.EXPENSE, TransactionType.INCOME, TransactionType.TRANSFER)),
        ImportColumn.TO_CURRENCY: frozenset(
            (TransactionType.EXPENSE, TransactionType.INCOME, TransactionType.TRANSFER)
        ),
        ImportColumn.BASE_AMOUNT: frozenset((TransactionType.INCOME, TransactionType.ADJUSTMENT)),
        ImportColumn.INCOME_MONTH: frozenset((TransactionType.INCOME,)),
        ImportColumn.LOCATION: frozenset((TransactionType.EXPENSE,)),
    }
)
_TRANSACTION_TYPES: frozendict[str, TransactionType] = frozendict(
    {
        name.casefold(): transaction_type
        for transaction_type, label in TRANSACTION_TYPE_LABELS.items()
        for name in (transaction_type.value, label)
    }
)
_AMOUNT_COLUMNS: frozenset[ImportColumn] = frozenset(
    (ImportColumn.AMOUNT, ImportColumn.TO_AMOUNT, ImportColumn.BASE_AMOUNT)
)
_DATE_TEXT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
_MONTH_TEXT = re.compile(r"[0-9]{4}-[0-9]{2}")
_DECIMAL_TEXT = re.compile(r"-?[0-9]+(?:\.[0-9]+)?")
_COMMA_DECIMAL_TEXT = re.compile(r"-?[0-9]+,[0-9]{1,2}")
_ENTITY_COLUMNS: tuple[ImportColumn, ...] = (ImportColumn.FROM, ImportColumn.TO, ImportColumn.LOCATION)
PREVIEW_FAILURE: str = "The preview failed. Run it again."
PREVIEW_INTERRUPTED: str = "The preview was interrupted. Run it again."
APPLY_FAILURE: str = "The import failed and nothing was imported. Confirm it again."
APPLY_INTERRUPTED: str = "The import was interrupted and nothing was imported. Confirm it again."
LEDGER_CHANGED: str = "The ledger changed since the preview. Check the new preview and confirm again."


async def upload(*, db: AsyncSession, user_id: UUID, file: UploadFile) -> TransactionImport:
    filename = PureWindowsPath(file.filename or "")
    file_name: str = filename.name
    extension: str = filename.suffix.removeprefix(".").upper()
    if extension not in ImportFileFormat or "\x00" in file_name:
        raise ImportFileInvalid(problems=["Choose an XLSX or CSV file"], logger=logger)

    file_format = ImportFileFormat(extension)
    content: bytes = await file.read(transaction_import_reader.MAX_IMPORT_BYTES + 1)
    file_rows: ImportFileRows = await run_in_threadpool(
        transaction_import_reader.read_rows, file_format=file_format, content=content
    )
    base_currency: Currency = await currency_service.get_base_currency(db=db, user_id=user_id)
    minor_units: dict[CurrencyCode, int] = {
        currency.code: currency.minor_units for currency in await currency_crud.get_currencies(db=db)
    }
    rows: list[TransactionImportRow] = [
        _validate_row(row=row, minor_units=minor_units, base_currency=base_currency.code) for row in file_rows.rows
    ]

    await user_crud.get_no_key_locked(db=db, user_id=user_id)
    open_import: ImportModel | None = await transaction_import_crud.get_open(
        db=db, user_id=user_id, with_for_update=True
    )
    if open_import is not None:
        if open_import.status != TransactionImportStatus.REVIEW:
            raise ImportInProgress(logger=logger)

        await transaction_import_crud.update_orm(
            db=db, id=open_import.id, obj_in={"status": TransactionImportStatus.CANCELLED}
        )

    import_db: ImportModel = await transaction_import_crud.create(
        db=db,
        obj_in={
            "user_id": user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": file_name,
            "file_format": file_format,
            "file_hash": sha256(content).hexdigest(),
            "ignored_columns": file_rows.ignored_columns,
        },
    )
    review: _ImportReview = await _review_import(db=db, import_db=import_db, rows=rows)
    records: list[dict[str, Any]] = []
    for row in rows:
        record: dict[str, Any] = row.model_dump(exclude={"errors"})
        record["errors"] = [error.model_dump(mode="json") for error in row.errors]
        record["import_id"] = import_db.id
        records.append(record)

    await transaction_import_row_crud.insert_rows(db=db, rows=records)
    result: TransactionImport = await _serialize_import(db=db, import_db=import_db, review=review)
    return result


async def get_current(*, db: AsyncSession, user_id: UUID) -> TransactionImport:
    import_db: ImportModel | None = await transaction_import_crud.get_open(db=db, user_id=user_id)
    if import_db is None:
        raise EntityNotFound(entity=ImportModel, search_params={"user_id": user_id, "open": True}, logger=logger)

    result: TransactionImport = await _serialize_import(db=db, import_db=import_db)
    return result


async def get_import(*, db: AsyncSession, user_id: UUID, import_id: UUID) -> TransactionImport:
    import_db: ImportModel = await _get_owned_import(db=db, user_id=user_id, import_id=import_id)
    result: TransactionImport = await _serialize_import(db=db, import_db=import_db)
    return result


async def get_rows(
    *, db: AsyncSession, user_id: UUID, import_id: UUID, request: TransactionImportRowsRequest
) -> Page[TransactionImportRow]:
    import_db: ImportModel = await _get_owned_import(db=db, user_id=user_id, import_id=import_id)
    review: _ImportReview = await _review_import(db=db, import_db=import_db)
    group_row_numbers: set[int] | None = None
    if request.entity_kind is not None:
        group_row_numbers = set(
            transaction_import_matching.get_group_row_numbers(
                matches=review.matches,
                kind=request.entity_kind,
                name=request.entity_name,
                currency=request.entity_currency,
            )
        )

    rows: list[TransactionImportRow] = [
        row
        for row in review.rows
        if (request.has_errors is None or (len(row.errors) > 0) == request.has_errors)
        and (request.is_duplicate is None or _is_duplicate(row=row) == request.is_duplicate)
        and (group_row_numbers is None or row.row_number in group_row_numbers)
    ]
    page_rows: list[TransactionImportRow] = rows[request.to_raw_params().as_slice()]
    result: Page[TransactionImportRow] = Page[TransactionImportRow].create(page_rows, params=request, total=len(rows))
    return result


async def save_decisions(
    *, db: AsyncSession, user_id: UUID, import_id: UUID, request: ImportDecisionsRequest
) -> TransactionImport:
    import_db: ImportModel = await _get_owned_import(db=db, user_id=user_id, import_id=import_id, with_for_update=True)
    if import_db.status != TransactionImportStatus.REVIEW:
        raise ImportInProgress(logger=logger)

    stored_rows: list[ImportRowModel] = await transaction_import_row_crud.get_rows(db=db, import_id=import_id)
    rows: list[TransactionImportRow] = [TransactionImportRow.model_validate(row) for row in stored_rows]
    review: _ImportReview = await _review_import(db=db, import_db=import_db, rows=rows, request=request)
    saved = ImportDecisionsRequest(
        entities=request.entities,
        balances=review.balance_decisions,
        duplicates=[
            ImportDuplicateDecision(
                row_number=row.row_number,
                is_kept=row.is_kept,
                duplicate_transaction_id=row.duplicate_transaction_id,
            )
            for row in review.rows
            if row.is_kept is not None
        ],
    )
    updated_import: ImportModel = await transaction_import_crud.update_api(
        db=db, db_obj=import_db, obj_in={"decisions": saved.model_dump(mode="json"), "preview": None}
    )
    reviews: list[dict[str, Any]] = []
    for stored, row in zip(stored_rows, review.rows, strict=True):
        errors: list[dict] = [error.model_dump(mode="json") for error in row.errors]
        if (stored.errors, stored.duplicate_transaction_id, stored.is_kept) != (
            errors,
            row.duplicate_transaction_id,
            row.is_kept,
        ):
            reviews.append(
                {
                    "id": stored.id,
                    "errors": errors,
                    "duplicate_transaction_id": row.duplicate_transaction_id,
                    "is_kept": row.is_kept,
                }
            )

    await transaction_import_row_crud.update_reviews(db=db, reviews=reviews)
    result: TransactionImport = await _serialize_import(db=db, import_db=updated_import, review=review)
    return result


async def get_report(*, db: AsyncSession, user_id: UUID, import_id: UUID) -> str:
    import_db: ImportModel = await _get_owned_import(db=db, user_id=user_id, import_id=import_id)
    review: _ImportReview = await _review_import(db=db, import_db=import_db)
    with StringIO(newline="") as report:
        writer = csv.writer(report)
        writer.writerow(("Row", "Column", "Problem", "Correction"))
        for row in review.rows:
            for error in row.errors:
                column: str = IMPORT_COLUMN_HEADERS[error.column] if error.column is not None else ""
                writer.writerow((row.row_number, column, error.message, error.correction))

        result: str = report.getvalue()
    return result


async def discard(*, db: AsyncSession, user_id: UUID, import_id: UUID) -> TransactionImport:
    import_db: ImportModel = await _get_owned_import(db=db, user_id=user_id, import_id=import_id, with_for_update=True)
    if import_db.status != TransactionImportStatus.REVIEW:
        raise ImportInProgress(logger=logger)

    updated_import: ImportModel = await transaction_import_crud.update_api(
        db=db, db_obj=import_db, obj_in={"status": TransactionImportStatus.CANCELLED}
    )
    result: TransactionImport = await _serialize_import(db=db, import_db=updated_import)
    return result


async def start_preview(*, db: AsyncSession, user_id: UUID, import_id: UUID) -> TransactionImport:
    import_db: ImportModel = await _get_owned_import(db=db, user_id=user_id, import_id=import_id)
    if import_db.status != TransactionImportStatus.REVIEW:
        raise ImportInProgress(logger=logger)

    review: _ImportReview = await _review_import(db=db, import_db=import_db)
    is_review_clean: bool = _is_review_clean(review=review)
    if not is_review_clean:
        raise ImportNotReady(import_id=import_id, logger=logger)

    started_import: ImportModel | None = await transaction_import_crud.update_orm(
        db=db,
        obj_in={"status": TransactionImportStatus.PREVIEWING, "preview": None, "failure": None},
        id=import_id,
        status=TransactionImportStatus.REVIEW,
    )
    if started_import is None:
        raise ImportInProgress(logger=logger)

    result: TransactionImport = await _serialize_import(db=db, import_db=started_import)
    return result


async def run_preview(*, import_id: UUID) -> None:
    try:
        async with session_maker.begin() as db:
            import_db: ImportModel = await transaction_import_crud.get(
                db=db, id=import_id, status=TransactionImportStatus.PREVIEWING
            )
            user_id: UUID = import_db.user_id
            base_currency: Currency = await currency_service.get_base_currency(db=db, user_id=user_id)
            review: _ImportReview = await _review_import(db=db, import_db=import_db)
            await account_crud.lock_money_accounts(db=db, user_id=user_id)
            savepoint: AsyncSessionTransaction = await db.begin_nested()
            run: _ImportRun = await _write_import(
                db=db, user_id=user_id, review=review, base_currency=base_currency, import_id=None
            )
            await savepoint.rollback()

        base_currency_rates: dict[CurrencyCode, Decimal] = {}
        if any(balance.unvalued_amount is not None for balance in run.balances):
            async with session_maker() as db:
                base_currency_rates = await exchange_rate_service.get_base_currency_rates(db=db, user_id=user_id)

        preview: StoredImportPreview = _build_preview(
            run=run,
            skipped_count=sum(row.is_kept is False for row in review.rows),
            base_currency_rates=base_currency_rates,
            base_minor_units=base_currency.minor_units,
        )
        finished: dict[str, Any] = {
            "status": TransactionImportStatus.REVIEW,
            "preview": preview.model_dump(mode="json"),
        }

    except Exception:
        logger.exception(f"Preview of transaction import `{import_id}` failed")
        finished: dict[str, Any] = {"status": TransactionImportStatus.REVIEW, "failure": PREVIEW_FAILURE}

    try:
        async with session_maker.begin() as db:
            await transaction_import_crud.update_orm(
                db=db, obj_in=finished, id=import_id, status=TransactionImportStatus.PREVIEWING
            )

    except Exception:
        logger.exception(f"Transaction import `{import_id}` stays in preview until the next start")


async def start_apply(*, db: AsyncSession, user_id: UUID, import_id: UUID) -> TransactionImport:
    import_db: ImportModel = await _get_owned_import(db=db, user_id=user_id, import_id=import_id)
    if import_db.status in (TransactionImportStatus.APPLYING, TransactionImportStatus.APPLIED):
        current: TransactionImport = await _serialize_import(db=db, import_db=import_db)
        return current

    if import_db.status != TransactionImportStatus.REVIEW:
        raise ImportInProgress(logger=logger)

    preview: StoredImportPreview | None = _get_stored_preview(import_db=import_db)
    review: _ImportReview = await _review_import(db=db, import_db=import_db)
    is_ready_to_apply: bool = (
        _is_review_clean(review=review)
        and preview is not None
        and preview.added_count + preview.adjustment_count > 0
        and preview.error_row_count == 0
        and len(preview.import_errors) == 0
    )
    if not is_ready_to_apply:
        raise ImportNotReady(import_id=import_id, logger=logger)

    started_import: ImportModel | None = await transaction_import_crud.update_orm(
        db=db,
        obj_in={"status": TransactionImportStatus.APPLYING, "failure": None},
        id=import_id,
        status=TransactionImportStatus.REVIEW,
    )
    if started_import is None:
        raise ImportInProgress(logger=logger)

    result: TransactionImport = await _serialize_import(db=db, import_db=started_import)
    return result


async def run_apply(*, import_id: UUID) -> None:
    try:
        async with session_maker.begin() as db:
            import_db: ImportModel | None = await transaction_import_crud.get_or_none(
                db=db, id=import_id, status=TransactionImportStatus.APPLYING
            )
            if import_db is None:
                return

            user_id: UUID = import_db.user_id
            await account_crud.lock_money_accounts(db=db, user_id=user_id)
            import_db: ImportModel | None = await transaction_import_crud.get_or_none(
                db=db, id=import_id, status=TransactionImportStatus.APPLYING
            )
            if import_db is None:
                return

            confirmed: StoredImportPreview | None = _get_stored_preview(import_db=import_db)
            base_currency: Currency = await currency_service.get_base_currency(db=db, user_id=user_id)
            review: _ImportReview = await _review_import(db=db, import_db=import_db)
            skipped_count: int = sum(row.is_kept is False for row in review.rows)
            is_review_clean: bool = _is_review_clean(review=review)
            run: _ImportRun | None = None
            is_confirmed: bool = False
            if is_review_clean and confirmed is not None:
                savepoint: AsyncSessionTransaction = await db.begin_nested()
                run = await _write_import(
                    db=db, user_id=user_id, review=review, base_currency=base_currency, import_id=import_id
                )
                ledger_preview: StoredImportPreview = _build_preview(
                    run=run,
                    skipped_count=skipped_count,
                    base_currency_rates={},
                    base_minor_units=base_currency.minor_units,
                )
                is_confirmed = _is_confirmed(preview=ledger_preview, confirmed=confirmed)
                if is_confirmed:
                    await savepoint.commit()
                    result = ImportResult(
                        transaction_count=run.added_count + run.adjustment_count,
                        created_entity_count=run.created_entity_count,
                        date_from=min(run.transaction_dates),
                        date_to=max(run.transaction_dates),
                        applied_at=datetime.now(UTC),
                    )
                    applied_import: ImportModel | None = await transaction_import_crud.update_orm(
                        db=db,
                        obj_in={"status": TransactionImportStatus.APPLIED, "result": result.model_dump(mode="json")},
                        id=import_id,
                        status=TransactionImportStatus.APPLYING,
                    )
                    if applied_import is None:
                        raise ImportInProgress(logger=logger)

                else:
                    await savepoint.rollback()

        if is_confirmed:
            return

        finished: dict[str, Any] = {
            "status": TransactionImportStatus.REVIEW,
            "preview": None,
            "failure": LEDGER_CHANGED,
        }
        if run is not None:
            base_currency_rates: dict[CurrencyCode, Decimal] = {}
            if any(balance.unvalued_amount is not None for balance in run.balances):
                async with session_maker() as db:
                    base_currency_rates = await exchange_rate_service.get_base_currency_rates(db=db, user_id=user_id)

            preview: StoredImportPreview = _build_preview(
                run=run,
                skipped_count=skipped_count,
                base_currency_rates=base_currency_rates,
                base_minor_units=base_currency.minor_units,
            )
            finished["preview"] = preview.model_dump(mode="json")

    except Exception:
        logger.exception(f"Apply of transaction import `{import_id}` failed")
        finished: dict[str, Any] = {"status": TransactionImportStatus.REVIEW, "failure": APPLY_FAILURE}

    try:
        async with session_maker.begin() as db:
            await transaction_import_crud.update_orm(
                db=db, obj_in=finished, id=import_id, status=TransactionImportStatus.APPLYING
            )

    except Exception:
        logger.exception(f"Transaction import `{import_id}` stays applying until the next start")


async def recover_interrupted() -> None:
    try:
        async with session_maker.begin() as db:
            await transaction_import_crud.return_to_review(
                db=db, status=TransactionImportStatus.PREVIEWING, failure=PREVIEW_INTERRUPTED
            )
            await transaction_import_crud.return_to_review(
                db=db, status=TransactionImportStatus.APPLYING, failure=APPLY_INTERRUPTED
            )

    except OSError, OperationalError:
        logger.exception("Interrupted transaction imports were not returned to review: the database is unreachable")


async def _write_import(
    *, db: AsyncSession, user_id: UUID, review: _ImportReview, base_currency: Currency, import_id: UUID | None
) -> _ImportRun:
    money_accounts_db: list[AccountModel] = [
        account_db
        for account_db in await account_crud.get_user_accounts(db=db, user_id=user_id)
        if account_db.kind == AccountKind.ASSET
    ]
    balances_before: dict[UUID, tuple[Decimal, Decimal]] = {
        account_db.id: (account_db.balance, account_db.base_balance) for account_db in money_accounts_db
    }
    account_names: dict[UUID, str] = {account_db.id: account_db.name for account_db in money_accounts_db}
    account_keys: dict[UUID, str] = {
        account_db.id: _AccountBalance.get_key(identity=account_db.id, currency=account_db.currency)
        for account_db in money_accounts_db
    }

    created_ids: dict[EntityIdentity, UUID] = {}
    entity_failures: dict[EntityIdentity, AppBaseException] = {}
    for identity, new_entity in review.matches.planned.items():
        entity_kind: ImportEntityKind = identity[0]
        try:
            async with db.begin_nested():
                if entity_kind == ImportEntityKind.LOCATION:
                    location_data = LocationCreateRequest(name=new_entity.name)
                    created: Location | Account = await location_service.create_location(
                        db=db, create_data=location_data, user_id=user_id
                    )
                else:
                    account_data = AccountCreateRequest(
                        kind=transaction_import_matching.ACCOUNT_KINDS[entity_kind],
                        **new_entity.model_dump(exclude_none=True),
                    )
                    created: Location | Account = await account_service.create_account(
                        db=db, create_data=account_data, user_id=user_id
                    )

        except AppBaseException as exc:
            entity_failures[identity] = exc
            continue

        created_ids[identity] = created.id
        if entity_kind == ImportEntityKind.MONEY_ACCOUNT:
            account_names[created.id] = new_entity.name
            account_keys[created.id] = _AccountBalance.get_key(identity=identity, currency=new_entity.currency)

    kept_rows: list[TransactionImportRow] = sorted(
        (row for row in review.rows if row.is_kept is not False),
        key=lambda row: (row.transaction_date, row.row_number),
    )
    row_errors: dict[int, list[ImportRowError]] = {}
    added_ids: dict[int, UUID] = {}
    derived_transfers: dict[int, TransactionImportRow] = {}
    account_dates: list[dict[UUID, date]] = []
    for row in kept_rows:
        entity_ids: dict[ImportColumn, UUID] = {}
        for column in _ENTITY_COLUMNS:
            identity: EntityIdentity | None = review.matches.assignments.get((row.row_number, column))
            if identity in entity_failures:
                row_errors.setdefault(row.row_number, []).append(
                    _get_run_error(column=column, exception=entity_failures[identity])
                )
            elif identity is not None:
                entity_ids[column] = identity if isinstance(identity, UUID) else created_ids[identity]

        if row.row_number in row_errors:
            continue

        request: MovementRequest | AdjustmentCreate = _build_request(
            row=row, entity_ids=entity_ids, base_currency=base_currency.code
        )

        processor: TransactionProcessor = factory.get_processor(
            db=db, user_id=user_id, transaction_type=row.transaction_type
        )
        try:
            async with db.begin_nested():
                transaction_id, transaction_dates = await processor.add(data=request, import_id=import_id)

        except AppBaseException as exc:
            row_errors[row.row_number] = [_get_run_error(column=None, exception=exc)]
            continue

        added_ids[row.row_number] = transaction_id
        account_dates.append(transaction_dates)
        is_derived_transfer: bool = (
            isinstance(request, MovementRequest)
            and row.transaction_type == TransactionType.TRANSFER
            and request.destination_amount is None
            and row.to_amount is not None
        )
        if is_derived_transfer:
            derived_transfers[transaction_id] = row

    import_errors: list[ImportProblem] = []
    earliest_dates: dict[UUID, date] = ledger_service.get_earliest_account_dates(account_dates=account_dates)
    try:
        async with db.begin_nested():
            await ledger_service.recalculate_accounts(
                db=db,
                account_dates=earliest_dates,
                base_currency=base_currency.code,
                base_minor_units=base_currency.minor_units,
            )

    except DeletedAccountTransactionForbidden as exc:
        import_errors.append(
            ImportProblem(
                code=exc.error_code,
                message=f"The import changes the balance of the deleted account {account_names[exc.account_id]}. "
                "Restore it to import these rows.",
                account_id=exc.account_id,
            )
        )

    except AppBaseException as exc:
        import_errors.append(ImportProblem(code=exc.error_code, message=exc.message, account_id=None))

    checked_transfer_ids: list[UUID] = list(derived_transfers) if len(import_errors) == 0 else []
    credit_amounts: dict[UUID, Decimal] = await posting_crud.get_credit_amounts(
        db=db, transaction_ids=checked_transfer_ids
    )
    for transaction_id, derived_amount in credit_amounts.items():
        row: TransactionImportRow = derived_transfers[transaction_id]
        if derived_amount != row.to_amount:
            header: str = IMPORT_COLUMN_HEADERS[ImportColumn.TO_AMOUNT]
            row_errors[row.row_number] = [
                ImportRowError(
                    column=ImportColumn.TO_AMOUNT,
                    code=ImportRowErrorCode.TO_AMOUNT_MISMATCH,
                    message=f"{header} {row.to_amount} differs from the amount the ledger derives, {derived_amount}",
                    correction=str(derived_amount),
                )
            ]

    new_account_ids: list[UUID] = [account_id for account_id in account_names if account_id not in balances_before]
    accounts_after_db: dict[UUID, AccountModel] = await account_crud.get_locked_by_ids(
        db=db, ids=list(account_names), user_id=user_id
    )
    balances_after_import: dict[UUID, Decimal] = {
        account_id: account_db.balance for account_id, account_db in accounts_after_db.items()
    }
    affected_ids: set[UUID] = set(earliest_dates) | set(new_account_ids)
    matched_ids: set[UUID] = {
        identity for identity in review.matches.assignments.values() if isinstance(identity, UUID)
    }
    for account_id, account_db in accounts_after_db.items():
        before: tuple[Decimal, Decimal] = balances_before.get(account_id, (Decimal(0), Decimal(0)))
        if account_id in matched_ids or before != (account_db.balance, account_db.base_balance):
            affected_ids.add(account_id)

    adjustment_date: date | None = max(
        (row.transaction_date for row in review.rows if row.transaction_date is not None), default=None
    )
    decisions_by_key: dict[str, ImportBalanceDecision] = {
        decision.account_key: decision for decision in review.balance_decisions
    }
    eligible_keys: set[str] = {
        account_keys[account_id]
        for account_id in affected_ids
        if account_id in accounts_after_db and accounts_after_db[account_id].status == EntityStatusType.ACTIVE
    }
    account_ids_by_key: dict[str, UUID] = {key: account_id for account_id, key in account_keys.items()}
    for decision in review.balance_decisions:
        if decision.account_key in eligible_keys:
            continue

        stale_id: UUID | None = account_ids_by_key.get(decision.account_key)
        if stale_id is None:
            message: str = "A balance decision no longer refers to an active account in Preview. Update the decisions."
        else:
            message: str = (
                f"{account_names[stale_id]}: the balance decision no longer refers to an active account in Preview. Update the decisions."
            )

        import_errors.append(
            ImportProblem(
                code=ErrorCodeType.IMPORT_NOT_READY,
                message=message,
                account_id=stale_id if stale_id in balances_before else None,
            )
        )

    needs_base_amount: dict[UUID, bool] = {}
    adjustment_amounts: dict[UUID, Decimal] = {}
    adjustment_base_amounts: dict[UUID, Decimal] = {}
    adjustment_ids: dict[UUID, UUID] = {}
    adjustment_dates: list[dict[UUID, date]] = []
    can_reconcile: bool = len(import_errors) == 0 and len(row_errors) == 0 and adjustment_date is not None
    for account_id in sorted(affected_ids):
        account_db: AccountModel | None = accounts_after_db.get(account_id)
        if account_db is None or account_db.status != EntityStatusType.ACTIVE or adjustment_date is None:
            continue

        balance_on_date, base_balance_on_date = await ledger_service.get_balances_at_date(
            db=db, account_db=account_db, transaction_date=adjustment_date
        )
        has_rate: bool = ledger_service.has_base_currency_rate(
            currency=account_db.currency,
            balance=balance_on_date,
            base_balance=base_balance_on_date,
            base_currency=base_currency.code,
        )
        needs_base_amount[account_id] = not has_rate
        decision: ImportBalanceDecision | None = decisions_by_key.get(account_keys[account_id])
        if decision is None:
            continue

        difference: Decimal = decision.real_balance - balances_after_import[account_id]
        adjustment_amounts[account_id] = difference
        if difference == 0:
            needs_base_amount[account_id] = False
            if decision.base_currency_amount is not None:
                import_errors.append(
                    ImportProblem(
                        code=ErrorCodeType.BASE_CURRENCY_AMOUNT_NOT_ALLOWED,
                        message=f"{account_db.name}: a zero adjustment takes no base currency amount.",
                        account_id=account_id if account_id in balances_before else None,
                    )
                )

            continue

        if not can_reconcile:
            continue

        processor: TransactionProcessor = factory.get_processor(
            db=db, user_id=user_id, transaction_type=TransactionType.ADJUSTMENT
        )
        try:
            async with db.begin_nested():
                currency_db: Currency = await currency_service.get_currency(db=db, code=account_db.currency)
                currency_service.validate_amount_precision(
                    field="real_balance",
                    amount=decision.real_balance,
                    currency=currency_db.code,
                    minor_units=currency_db.minor_units,
                )
                adjustment = AdjustmentCreate(
                    account_id=account_id,
                    transaction_date=adjustment_date,
                    amount=difference,
                    base_currency_amount=decision.base_currency_amount,
                )
                adjustment_id, adjusted_dates = await processor.add(data=adjustment, import_id=import_id)

        except AppBaseException as exc:
            import_errors.append(
                ImportProblem(
                    code=exc.error_code or ErrorCodeType.IMPORT_NOT_READY,
                    message=f"{account_names[account_id]}: {exc.message}",
                    account_id=account_id if account_id in balances_before else None,
                )
            )
            continue

        except ValidationError:
            import_errors.append(
                ImportProblem(
                    code=ErrorCodeType.IMPORT_NOT_READY,
                    message=f"{account_names[account_id]}: the adjustment exceeds the supported amount precision.",
                    account_id=account_id if account_id in balances_before else None,
                )
            )
            continue

        adjustment_dates.append(adjusted_dates)
        adjustment_ids[account_id] = adjustment_id

    if len(adjustment_dates) > 0:
        try:
            async with db.begin_nested():
                await ledger_service.recalculate_accounts(
                    db=db,
                    account_dates=ledger_service.get_earliest_account_dates(account_dates=adjustment_dates),
                    base_currency=base_currency.code,
                    base_minor_units=base_currency.minor_units,
                )

        except AppBaseException as exc:
            import_errors.append(
                ImportProblem(
                    code=exc.error_code or ErrorCodeType.IMPORT_NOT_READY, message=exc.message, account_id=None
                )
            )

        accounts_after_db = await account_crud.get_locked_by_ids(db=db, ids=list(account_names), user_id=user_id)
        for account_id, adjustment_id in adjustment_ids.items():
            adjusted_transaction: TransactionModel = await transaction_crud.get_refreshed(
                db=db, transaction_id=adjustment_id
            )
            adjustment_base_amounts[account_id] = adjusted_transaction.base_currency_amount

    unvalued_sums: list[Row] = await posting_crud.get_unvalued_sums(db=db, account_ids=list(account_names))
    unvalued_amounts: dict[UUID, Decimal] = {unvalued.account_id: unvalued.amount for unvalued in unvalued_sums}
    balances: list[_AccountBalance] = []
    for account_id, account_db in accounts_after_db.items():
        balance_before, base_balance_before = balances_before.get(account_id, (Decimal("0"), Decimal("0")))
        is_affected: bool = account_id in affected_ids or (balance_before, base_balance_before) != (
            account_db.balance,
            account_db.base_balance,
        )
        if is_affected:
            decision: ImportBalanceDecision | None = decisions_by_key.get(account_keys[account_id])
            if (
                can_reconcile
                and len(import_errors) == 0
                and decision is not None
                and account_db.balance != decision.real_balance
            ):
                import_errors.append(
                    ImportProblem(
                        code=ErrorCodeType.IMPORT_NOT_READY,
                        message=f"{account_db.name}: recalculating later transactions changed the requested balance. Review the history before reconciling.",
                        account_id=account_id if account_id in balances_before else None,
                    )
                )

            balances.append(
                _AccountBalance(
                    account_id=account_id if account_id in balances_before else None,
                    account_key=account_keys[account_id],
                    name=account_db.name,
                    currency=account_db.currency,
                    is_active=account_db.status == EntityStatusType.ACTIVE,
                    balance_before=balance_before,
                    base_balance_before=base_balance_before,
                    balance_after_import=balances_after_import[account_id],
                    balance_after=account_db.balance,
                    real_balance=decision.real_balance if decision is not None else None,
                    adjustment_amount=adjustment_amounts.get(account_id),
                    adjustment_base_currency_amount=adjustment_base_amounts.get(account_id),
                    needs_base_currency_amount=needs_base_amount.get(account_id, False),
                    base_balance_after=account_db.base_balance,
                    unvalued_amount=unvalued_amounts.get(account_id),
                )
            )

    result = _ImportRun(
        added_count=sum(row_number not in row_errors for row_number in added_ids),
        adjustment_count=len(adjustment_dates),
        adjustment_date=adjustment_date,
        transaction_dates=[row.transaction_date for row in kept_rows if row.row_number in added_ids]
        + [adjustment_date for _ in adjustment_dates],
        created_entity_count=len(created_ids),
        row_errors=[
            ImportRowErrors(row_number=row_number, errors=errors) for row_number, errors in sorted(row_errors.items())
        ],
        import_errors=import_errors,
        balances=sorted(balances, key=lambda balance: (balance.name.lower(), balance.currency)),
    )
    return result


def _get_run_error(*, column: ImportColumn | None, exception: AppBaseException) -> ImportRowError:
    code: ErrorCodeType | ImportRowErrorCode = exception.error_code or ImportRowErrorCode.TRANSACTION_REFUSED
    run_error = ImportRowError(column=column, code=code, message=exception.message, correction=None)
    return run_error


def _build_request(
    *, row: TransactionImportRow, entity_ids: dict[ImportColumn, UUID], base_currency: CurrencyCode
) -> MovementRequest | AdjustmentCreate:
    if row.transaction_type == TransactionType.ADJUSTMENT:
        adjustment = AdjustmentCreate(
            account_id=entity_ids[ImportColumn.FROM],
            transaction_date=row.transaction_date,
            comment=row.comment,
            amount=row.amount,
            base_currency_amount=row.base_currency_amount,
        )
        return adjustment

    is_derived_amount: bool = (
        row.transaction_type == TransactionType.TRANSFER
        and row.to_currency == base_currency
        and row.currency != base_currency
    )
    movement = MovementRequest(
        transaction_date=row.transaction_date,
        comment=row.comment,
        from_account_id=entity_ids[ImportColumn.FROM],
        to_account_id=entity_ids[ImportColumn.TO],
        source_amount=row.amount,
        source_currency=row.currency,
        destination_amount=None if is_derived_amount else row.to_amount,
        destination_currency=row.to_currency,
        base_currency_amount=row.base_currency_amount,
        location_id=entity_ids.get(ImportColumn.LOCATION),
        income_period=row.income_period,
    )
    return movement


def _build_preview(
    *, run: _ImportRun, skipped_count: int, base_currency_rates: dict[CurrencyCode, Decimal], base_minor_units: int
) -> StoredImportPreview:
    balances: list[ImportBalanceChange] = []
    for balance in run.balances:
        base_currency_balance_after: Decimal = utils.round_to_minor_units(
            amount=balance.base_balance_after, minor_units=base_minor_units
        )
        estimated_base_balance_after: Decimal | None = None
        if balance.unvalued_amount is not None:
            estimate: Decimal | None = exchange_rate_service.get_estimate(
                amount=balance.unvalued_amount,
                currency=balance.currency,
                base_currency_rates=base_currency_rates,
                base_minor_units=base_minor_units,
            )
            if estimate is not None:
                estimated_base_balance_after = base_currency_balance_after + estimate

        balances.append(
            ImportBalanceChange(
                account_id=balance.account_id,
                account_key=balance.account_key,
                name=balance.name,
                currency=balance.currency,
                is_new=balance.account_id is None,
                is_active=balance.is_active,
                balance_before=balance.balance_before,
                balance_change=balance.balance_after - balance.balance_before,
                balance_after_import=balance.balance_after_import,
                balance_after=balance.balance_after,
                real_balance=balance.real_balance,
                adjustment_amount=balance.adjustment_amount,
                adjustment_base_currency_amount=balance.adjustment_base_currency_amount,
                needs_base_currency_amount=balance.needs_base_currency_amount,
                base_currency_balance_before=utils.round_to_minor_units(
                    amount=balance.base_balance_before, minor_units=base_minor_units
                ),
                base_currency_balance_after=base_currency_balance_after,
                estimated_base_balance_after=estimated_base_balance_after,
            )
        )

    preview = StoredImportPreview(
        added_count=run.added_count,
        adjustment_count=run.adjustment_count,
        adjustment_date=run.adjustment_date,
        skipped_count=skipped_count,
        error_row_count=len(run.row_errors),
        created_entity_count=run.created_entity_count,
        import_errors=run.import_errors,
        balances=balances,
        computed_at=datetime.now(UTC),
        row_errors=run.row_errors,
    )
    return preview


def _get_stored_preview(*, import_db: ImportModel) -> StoredImportPreview | None:
    preview: StoredImportPreview | None = None
    if import_db.preview is not None and "adjustment_count" in import_db.preview:
        preview = StoredImportPreview.model_validate(import_db.preview)

    return preview


def _is_confirmed(*, preview: StoredImportPreview, confirmed: StoredImportPreview) -> bool:
    compared: dict[str, Any] = {"computed_at": True, "balances": {"__all__": {"estimated_base_balance_after"}}}
    is_confirmed: bool = (
        len(preview.row_errors) == 0
        and len(preview.import_errors) == 0
        and preview.model_dump(exclude=compared) == confirmed.model_dump(exclude=compared)
    )
    return is_confirmed


def _is_review_clean(*, review: _ImportReview) -> bool:
    is_clean: bool = (
        review.review_error_row_count == 0
        and all(row.is_kept is not None for row in review.rows if _is_duplicate(row=row))
        and all(group.issue is None for group in review.matches.groups)
    )
    return is_clean


async def _get_owned_import(
    *, db: AsyncSession, user_id: UUID, import_id: UUID, with_for_update: bool = False
) -> ImportModel:
    import_db: ImportModel | None = await transaction_import_crud.get_or_none(
        db=db, id=import_id, user_id=user_id, with_for_update=with_for_update
    )
    if import_db is None:
        raise EntityNotFound(entity=ImportModel, search_params={"id": import_id}, logger=logger)

    return import_db


async def _serialize_import(
    *, db: AsyncSession, import_db: ImportModel, review: _ImportReview | None = None
) -> TransactionImport:
    if review is None:
        review = await _review_import(db=db, import_db=import_db)

    error_row_count: int = sum(len(row.errors) > 0 for row in review.rows)
    duplicates: list[TransactionImportRow] = [row for row in review.rows if _is_duplicate(row=row)]
    undecided_duplicate_count: int = sum(row.is_kept is None for row in duplicates)
    is_ready_for_preview: bool = import_db.status == TransactionImportStatus.REVIEW and _is_review_clean(review=review)
    stored_preview: StoredImportPreview | None = _get_stored_preview(import_db=import_db)
    preview: ImportPreview | None = None
    if stored_preview is not None:
        preview = ImportPreview.model_validate(import_db.preview)

    result: ImportResult | None = None
    if import_db.result is not None:
        result = ImportResult.model_validate(import_db.result)

    applied_at: datetime | None = await transaction_import_crud.get_last_applied_at(
        db=db, user_id=import_db.user_id, file_hash=import_db.file_hash
    )
    serialized = TransactionImport(
        id=import_db.id,
        status=import_db.status,
        file_name=import_db.file_name,
        file_format=import_db.file_format,
        row_count=len(review.rows),
        entities=review.matches.groups,
        balance_decisions=review.balance_decisions,
        duplicate_row_count=len(duplicates),
        undecided_duplicate_count=undecided_duplicate_count,
        is_ready_for_preview=is_ready_for_preview,
        error_row_count=error_row_count,
        file_error_row_count=review.file_error_row_count,
        ignored_columns=import_db.ignored_columns,
        already_imported_on=applied_at.astimezone(UTC).date() if applied_at is not None else None,
        preview=preview,
        result=result,
        failure=import_db.failure,
        created_at=import_db.created_at,
        updated_at=import_db.updated_at,
    )
    return serialized


@dataclass(frozen=True)
class _ImportReview:
    rows: list[TransactionImportRow]
    matches: EntityMatches
    balance_decisions: list[ImportBalanceDecision]
    review_error_row_count: int
    file_error_row_count: int


@dataclass(frozen=True)
class _AccountBalance:
    account_id: UUID | None
    account_key: str
    name: str
    currency: CurrencyCode
    is_active: bool
    balance_before: Decimal
    base_balance_before: Decimal
    balance_after_import: Decimal
    balance_after: Decimal
    real_balance: Decimal | None
    adjustment_amount: Decimal | None
    adjustment_base_currency_amount: Decimal | None
    needs_base_currency_amount: bool
    base_balance_after: Decimal
    unvalued_amount: Decimal | None

    @staticmethod
    def get_key(*, identity: EntityIdentity, currency: CurrencyCode) -> str:
        if isinstance(identity, UUID):
            key: str = f"existing:{identity}"
        else:
            kind, name, classification_id = identity
            fingerprint: str = f"{kind}:{name.casefold()}:{classification_id}:{currency}"
            key: str = f"new:{sha256(fingerprint.encode()).hexdigest()}"

        return key


@dataclass(frozen=True)
class _ImportRun:
    added_count: int
    adjustment_count: int
    adjustment_date: date | None
    transaction_dates: list[date]
    created_entity_count: int
    row_errors: list[ImportRowErrors]
    import_errors: list[ImportProblem]
    balances: list[_AccountBalance]


DuplicateKey: TypeAlias = tuple[TransactionType, date, EntityIdentity, EntityIdentity | None, Decimal]


async def _review_import(
    *,
    db: AsyncSession,
    import_db: ImportModel,
    rows: list[TransactionImportRow] | None = None,
    request: ImportDecisionsRequest | None = None,
) -> _ImportReview:
    if rows is None:
        stored: list[ImportRowModel] = await transaction_import_row_crud.get_rows(db=db, import_id=import_db.id)
        rows = [TransactionImportRow.model_validate(row) for row in stored]

    decisions: ImportDecisionsRequest = request or ImportDecisionsRequest.model_validate(
        import_db.decisions or {"entities": [], "duplicates": []}
    )
    for row in rows:
        row.errors = _file_errors(row=row)

    file_error_row_count: int = sum(len(row.errors) > 0 for row in rows)

    accounts = await account_crud.get_user_accounts(db=db, user_id=import_db.user_id)
    locations = await location_crud.get_user_locations(db=db, user_id=import_db.user_id)
    classifications = await classification_crud.get_user_classifications(db=db, user_id=import_db.user_id)
    matches: EntityMatches = transaction_import_matching.match_entities(
        rows=rows,
        accounts=accounts,
        locations=locations,
        classifications=classifications,
        decisions=decisions.entities,
        validate_decisions=request is not None,
    )
    row_keys: dict[int, ImportTransactionKey] = {}
    for row in rows:
        key: DuplicateKey | None = _get_duplicate_key(row=row, matches=matches)
        ledger_key: ImportTransactionKey | None = None if key is None else _get_ledger_key(key=key, row=row)
        if ledger_key is not None:
            row_keys[row.row_number] = ledger_key

    transaction_keys: set[ImportTransactionKey] = set(row_keys.values())

    ledger_matches: dict[ImportTransactionKey, list[UUID]] = (
        await transaction_import_row_crud.find_duplicate_transactions(
            db=db,
            user_id=import_db.user_id,
            keys=transaction_keys,
            equity_ids=[account.id for account in accounts if account.kind == AccountKind.EQUITY],
        )
    )
    ledger_duplicates: dict[int, UUID] = _get_ledger_duplicates(row_keys=row_keys, ledger_matches=ledger_matches)
    duplicate_decisions: dict[int, ImportDuplicateDecision] = {}
    for decision in decisions.duplicates:
        if request is not None:
            if decision.row_number in duplicate_decisions:
                raise ImportDecisionsInvalid(reason="A duplicate row can only be decided once", logger=logger)

        duplicate_decisions[decision.row_number] = decision

    decision_rows: set[int] = set()
    for row in rows:
        old_transaction_id: UUID | None = row.duplicate_transaction_id
        row.duplicate_transaction_id = ledger_duplicates.get(row.row_number)
        row.is_kept = None

        if _is_duplicate(row=row):
            decision_rows.add(row.row_number)
            decision: ImportDuplicateDecision | None = duplicate_decisions.get(row.row_number)
            if decision is not None and decision.duplicate_transaction_id == row.duplicate_transaction_id:
                row.is_kept = decision.is_kept

        if old_transaction_id is not None:
            decision_rows.add(row.row_number)

    if request is not None and not duplicate_decisions.keys() <= decision_rows:
        raise ImportDecisionsInvalid(reason="Duplicate decision refers to a row without a duplicate", logger=logger)

    review_error_row_count: int = sum(len(row.errors) > 0 for row in rows)
    balance_decisions: list[ImportBalanceDecision] = decisions.balances or []
    stored_preview: StoredImportPreview | None = _get_stored_preview(import_db=import_db)
    stored_decisions: ImportDecisionsRequest = ImportDecisionsRequest.model_validate(
        import_db.decisions or {"entities": [], "duplicates": []}
    )
    if request is not None and request.balances is None:
        balance_decisions = stored_decisions.balances or []

    if request is not None and request.balances is not None:
        eligible_currencies: dict[str, CurrencyCode] = {}
        account_by_id: dict[UUID, AccountModel] = {account.id: account for account in accounts}
        matched_identities: set[EntityIdentity] = set(matches.assignments.values()) | set(matches.planned)
        for identity in matched_identities:
            if isinstance(identity, UUID):
                account_db: AccountModel | None = account_by_id.get(identity)
                if account_db is None or account_db.kind != AccountKind.ASSET:
                    continue

                if account_db.status != EntityStatusType.ACTIVE:
                    continue

                currency: CurrencyCode = account_db.currency
            elif identity[0] == ImportEntityKind.MONEY_ACCOUNT:
                currency: CurrencyCode = matches.planned[identity].currency
            else:
                continue

            key: str = _AccountBalance.get_key(identity=identity, currency=currency)
            eligible_currencies[key] = currency

        requested_entities: set[str] = {entity.model_dump_json() for entity in request.entities}
        stored_entities: set[str] = {entity.model_dump_json() for entity in stored_decisions.entities}
        if requested_entities == stored_entities:
            previous_keys: set[str] = {decision.account_key for decision in stored_decisions.balances or []}
            if stored_preview is not None:
                previous_keys.update(balance.account_key for balance in stored_preview.balances)

            for account_db in accounts:
                key: str = _AccountBalance.get_key(identity=account_db.id, currency=account_db.currency)
                if (
                    key in previous_keys
                    and account_db.kind == AccountKind.ASSET
                    and account_db.status == EntityStatusType.ACTIVE
                ):
                    eligible_currencies[key] = account_db.currency

        decided_keys: set[str] = set()
        for decision in balance_decisions:
            if decision.account_key in decided_keys or decision.account_key not in eligible_currencies:
                raise ImportDecisionsInvalid(
                    reason="Balance decision refers to an ineligible or repeated account", logger=logger
                )

            decided_keys.add(decision.account_key)
            currency_db: Currency = await currency_service.get_currency(
                db=db, code=eligible_currencies[decision.account_key]
            )
            currency_service.validate_amount_precision(
                field="real_balance",
                amount=decision.real_balance,
                currency=currency_db.code,
                minor_units=currency_db.minor_units,
            )

    if request is None and stored_preview is not None:
        rows_by_number: dict[int, TransactionImportRow] = {row.row_number: row for row in rows}
        for row_errors in stored_preview.row_errors:
            rows_by_number[row_errors.row_number].errors.extend(row_errors.errors)

    result = _ImportReview(
        rows=rows,
        matches=matches,
        balance_decisions=balance_decisions,
        review_error_row_count=review_error_row_count,
        file_error_row_count=file_error_row_count,
    )
    return result


def _file_errors(*, row: TransactionImportRow) -> list[ImportRowError]:
    errors: list[ImportRowError] = []
    required: frozenset[ImportColumn] = _REQUIRED_COLUMNS | _REQUIRED_BY_TYPE.get(row.transaction_type, frozenset())
    for error in row.errors:
        if isinstance(error.code, ImportMatchIssue) or error.code == ImportRowErrorCode.SAME_ACCOUNT:
            continue

        is_entity_column: bool = error.column in _ENTITY_COLUMNS
        if error.code == ImportRowErrorCode.FIELD_REQUIRED and is_entity_column and error.column not in required:
            continue

        if error.code == ImportRowErrorCode.INVALID_COMMENT:
            continue

        errors.append(error)

    if row.comment is not None:
        comment_limits: StringConstraints = TransactionComment.__metadata__[0]
        try:
            _COMMENT_ADAPTER.validate_python(row.comment)
        except ValidationError:
            header: str = IMPORT_COLUMN_HEADERS[ImportColumn.COMMENT]
            errors.append(
                ImportRowError(
                    column=ImportColumn.COMMENT,
                    code=ImportRowErrorCode.INVALID_COMMENT,
                    message=f"{header} must be {comment_limits.min_length} to {comment_limits.max_length} characters",
                    correction=None,
                )
            )

    return errors


def _get_ledger_duplicates(
    *, row_keys: dict[int, ImportTransactionKey], ledger_matches: dict[ImportTransactionKey, list[UUID]]
) -> dict[int, UUID]:
    ordered_rows: list[tuple[int, ImportTransactionKey]] = sorted(
        row_keys.items(),
        key=lambda item: (
            item[1].from_id is None or (item[1].transaction_type == TransactionType.INCOME and item[1].to_id is None),
            item[0],
        ),
    )
    used_ids: set[UUID] = set()
    duplicates: dict[int, UUID] = {}
    for row_number, key in ordered_rows:
        for transaction_id in ledger_matches.get(key, []):
            if transaction_id not in used_ids:
                used_ids.add(transaction_id)
                duplicates[row_number] = transaction_id
                break

    return duplicates


def _get_ledger_key(*, key: DuplicateKey, row: TransactionImportRow) -> ImportTransactionKey | None:
    kind, day, from_identity, to_identity, amount = key
    from_id: UUID | None = from_identity if isinstance(from_identity, UUID) else None
    to_id: UUID | None = to_identity if isinstance(to_identity, UUID) else None
    is_from_known: bool = from_id is not None or kind == TransactionType.EXPENSE
    is_to_known: bool = to_id is not None or to_identity is None or kind == TransactionType.INCOME
    has_known_entity: bool = from_id is not None or to_id is not None
    if not (is_from_known and is_to_known and has_known_entity) or row.currency is None:
        return None

    is_purchase: bool = kind == TransactionType.EXPENSE and from_id is None
    has_purchase: bool = is_purchase and row.to_amount is not None and row.to_currency is not None
    compared_amount: Decimal = row.to_amount if has_purchase and row.to_amount is not None else amount
    compared_currency: CurrencyCode = row.to_currency if has_purchase and row.to_currency is not None else row.currency
    result = ImportTransactionKey(kind, day, from_id, to_id, compared_amount, compared_currency)
    return result


def _get_duplicate_key(*, row: TransactionImportRow, matches: EntityMatches) -> DuplicateKey | None:
    from_id: EntityIdentity | None = matches.assignments.get((row.row_number, ImportColumn.FROM))
    to_id: EntityIdentity | None = matches.assignments.get((row.row_number, ImportColumn.TO))
    if row.transaction_type == TransactionType.TRANSFER and from_id is not None and from_id == to_id:
        row.errors.append(
            ImportRowError(
                column=ImportColumn.TO,
                code=ImportRowErrorCode.SAME_ACCOUNT,
                message="A transfer needs two different accounts",
                correction=None,
            )
        )
        return None

    if (
        from_id is None
        or row.transaction_type is None
        or row.transaction_date is None
        or row.amount is None
        or (row.transaction_type != TransactionType.ADJUSTMENT and to_id is None)
    ):
        return None

    result: DuplicateKey = (row.transaction_type, row.transaction_date, from_id, to_id, row.amount)
    return result


def _is_duplicate(*, row: TransactionImportRow) -> bool:
    result: bool = row.duplicate_transaction_id is not None
    return result


def _validate_row(
    *, row: RawRow, minor_units: dict[CurrencyCode, int], base_currency: CurrencyCode
) -> TransactionImportRow:
    type_cell = row.cells.get(ImportColumn.TYPE)
    transaction_type: TransactionType | None = None
    if type_cell is not None and isinstance(type_cell.value, str) and not type_cell.is_formula:
        transaction_type = _TRANSACTION_TYPES.get(type_cell.value.strip().casefold())

    required: frozenset[ImportColumn] = _REQUIRED_COLUMNS | _REQUIRED_BY_TYPE.get(transaction_type, frozenset())
    values: dict[str, Any] = {}
    errors_by_column: dict[ImportColumn, ImportRowError] = {}
    blank_columns: set[ImportColumn] = set()
    for column, field in _COLUMN_FIELDS.items():
        cell = row.cells.get(column)
        value: CellValue = cell.value if cell is not None else None
        text: str = str(value).strip() if value is not None else ""
        header: str = IMPORT_COLUMN_HEADERS[column]
        allowed: frozenset[TransactionType] | None = _ALLOWED_BY_TYPE.get(column)
        error: ImportRowError | None = None
        parsed: Any = None
        if cell is not None and cell.is_formula:
            error = ImportRowError(
                column=column,
                code=ImportRowErrorCode.FORMULA_NOT_ALLOWED,
                message=f"{header} contains a formula",
                correction="Paste values",
            )
        elif text == "":
            blank_columns.add(column)
            if column in required:
                error = ImportRowError(
                    column=column,
                    code=ImportRowErrorCode.FIELD_REQUIRED,
                    message=f"{header} is required",
                    correction=None,
                )
        elif transaction_type is not None and allowed is not None and transaction_type not in allowed:
            error = ImportRowError(
                column=column,
                code=ImportRowErrorCode.FIELD_NOT_ALLOWED,
                message=f"{header} is not allowed for {TRANSACTION_TYPE_LABELS[transaction_type]}",
                correction=None,
            )
        elif column == ImportColumn.TYPE:
            parsed = transaction_type
            if parsed is None:
                error = ImportRowError(
                    column=column, code=ImportRowErrorCode.INVALID_TYPE, message="Type is unknown", correction=None
                )
        elif column in (ImportColumn.DATE, ImportColumn.INCOME_MONTH):
            parsed = _parse_date(value=value, text=text, is_month=column == ImportColumn.INCOME_MONTH)
            if parsed is None:
                error = ImportRowError(
                    column=column,
                    code=ImportRowErrorCode.INVALID_DATE,
                    message=f"{header} is invalid",
                    correction="Use YYYY-MM" if column == ImportColumn.INCOME_MONTH else "Use YYYY-MM-DD",
                )
        elif column in _AMOUNT_COLUMNS:
            amount_text: str = format(Decimal(text), "f") if isinstance(value, float) else text
            is_signed: bool = transaction_type == TransactionType.ADJUSTMENT and column == ImportColumn.AMOUNT
            parsed, error = _parse_amount(column=column, text=amount_text, is_signed=is_signed)
        elif column in (ImportColumn.CURRENCY, ImportColumn.TO_CURRENCY):
            if text.upper() in minor_units:
                parsed = text.upper()
            else:
                error = ImportRowError(
                    column=column,
                    code=ImportRowErrorCode.UNKNOWN_CURRENCY,
                    message=f"{header} is unknown",
                    correction=None,
                )
        else:
            parsed = value if isinstance(value, str) else str(value)

        values[field] = parsed
        if error is not None:
            errors_by_column[column] = error

    if transaction_type == TransactionType.EXPENSE and ImportColumn.TO_CURRENCY in blank_columns:
        values["to_currency"] = values["currency"]

    amount_currencies: dict[ImportColumn, CurrencyCode | None] = {
        ImportColumn.AMOUNT: values["currency"],
        ImportColumn.TO_AMOUNT: values["to_currency"],
        ImportColumn.BASE_AMOUNT: base_currency,
    }
    for column, currency in amount_currencies.items():
        amount: Decimal | None = values[_COLUMN_FIELDS[column]]
        if amount is None or currency is None or column in errors_by_column:
            continue

        header: str = IMPORT_COLUMN_HEADERS[column]
        currency_minor_units: int = minor_units[currency]
        max_integer_digits: int = currency_service.get_max_integer_digits(minor_units=currency_minor_units)
        is_within_precision: bool = currency_service.is_within_minor_units(
            amount=amount, minor_units=currency_minor_units
        )
        amount_error: ImportRowError | None = None
        if not is_within_precision:
            amount_error = ImportRowError(
                column=column,
                code=ImportRowErrorCode.AMOUNT_PRECISION,
                message=currency_service.get_amount_precision_message(
                    field=header, currency=currency, minor_units=currency_minor_units
                ),
                correction=None,
            )
        elif amount.adjusted() + 1 > max_integer_digits:
            amount_error = ImportRowError(
                column=column,
                code=ImportRowErrorCode.INVALID_AMOUNT,
                message=f"{header} has more than {max_integer_digits} integer digits for {currency}",
                correction=None,
            )

        if amount_error is not None:
            values[_COLUMN_FIELDS[column]] = None
            errors_by_column[column] = amount_error

    if ImportColumn.TO_AMOUNT in blank_columns:
        if transaction_type == TransactionType.EXPENSE:
            values["to_amount"] = values["amount"]
        elif (
            transaction_type == TransactionType.INCOME
            and values["currency"] is not None
            and values["to_currency"] is not None
        ):
            if values["currency"] == values["to_currency"]:
                values["to_amount"] = values["amount"]
            else:
                errors_by_column[ImportColumn.TO_AMOUNT] = ImportRowError(
                    column=ImportColumn.TO_AMOUNT,
                    code=ImportRowErrorCode.FIELD_REQUIRED,
                    message=f"{IMPORT_COLUMN_HEADERS[ImportColumn.TO_AMOUNT]} is required",
                    correction=None,
                )

    errors: list[ImportRowError] = [errors_by_column[column] for column in _COLUMN_FIELDS if column in errors_by_column]
    result = TransactionImportRow(row_number=row.row_number, errors=errors, **values)
    return result


def _parse_date(*, value: CellValue, text: str, is_month: bool) -> date | None:
    parsed: date | None = None
    if isinstance(value, datetime):
        parsed = value.date()
    elif isinstance(value, date):
        parsed = value
    else:
        if is_month and _MONTH_TEXT.fullmatch(text) is not None:
            text = f"{text}-01"

        if _DATE_TEXT.fullmatch(text) is not None:
            try:
                parsed = date.fromisoformat(text)
            except ValueError:
                parsed = None

    if parsed is not None and is_month:
        parsed = parsed.replace(day=1)

    return parsed


def _parse_amount(*, column: ImportColumn, text: str, is_signed: bool) -> tuple[Decimal | None, ImportRowError | None]:
    header: str = IMPORT_COLUMN_HEADERS[column]
    amount: Decimal | None = None
    code: ImportRowErrorCode | None = None
    correction: str | None = None
    message: str = f"{header} must be a {'non-zero' if is_signed else 'positive'} decimal amount"
    if _COMMA_DECIMAL_TEXT.fullmatch(text) is not None:
        code = ImportRowErrorCode.INVALID_AMOUNT
        message = f"{header} uses a comma as the decimal separator"
        correction = text.replace(",", ".")
    elif (
        _DECIMAL_TEXT.fullmatch(text) is None or len(text.lstrip("-").split(".", 1)[0].lstrip("0")) > AMOUNT_MAX_DIGITS
    ):
        code = ImportRowErrorCode.INVALID_AMOUNT
        if "," in text:
            message = f"{header} has an ambiguous comma or grouping separator"
    else:
        parsed = Decimal(text)
        if parsed == 0 or not is_signed and parsed < 0:
            code = ImportRowErrorCode.INVALID_AMOUNT
        else:
            amount = parsed

    error: ImportRowError | None = None
    if code is not None:
        error = ImportRowError(column=column, code=code, message=message, correction=correction)

    result: tuple[Decimal | None, ImportRowError | None] = (amount, error)
    return result
