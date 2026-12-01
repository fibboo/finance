from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from typing import Literal
from uuid import UUID

from fastapi_pagination import Params
from pydantic import BaseModel, ConfigDict

from app.schemas.accounting.account import AccountName, CategoryPurpose
from app.schemas.accounting.transaction import TransactionType
from app.schemas.base import CurrencyCode
from app.schemas.error_response import ErrorCodeType

TRANSACTIONS_SHEET: str = "Transactions"


class ImportFileFormat(StrEnum):
    XLSX = "XLSX"
    CSV = "CSV"


class ImportColumn(StrEnum):
    TYPE = "TYPE"
    DATE = "DATE"
    FROM = "FROM"
    TO = "TO"
    AMOUNT = "AMOUNT"
    CURRENCY = "CURRENCY"
    TO_AMOUNT = "TO_AMOUNT"
    TO_CURRENCY = "TO_CURRENCY"
    BASE_AMOUNT = "BASE_AMOUNT"
    INCOME_MONTH = "INCOME_MONTH"
    LOCATION = "LOCATION"
    COMMENT = "COMMENT"


IMPORT_COLUMN_HEADERS: frozendict[ImportColumn, str] = frozendict(
    {
        ImportColumn.TYPE: "Type",
        ImportColumn.DATE: "Date",
        ImportColumn.FROM: "From",
        ImportColumn.TO: "To",
        ImportColumn.AMOUNT: "Amount",
        ImportColumn.CURRENCY: "Currency",
        ImportColumn.TO_AMOUNT: "To amount",
        ImportColumn.TO_CURRENCY: "To currency",
        ImportColumn.BASE_AMOUNT: "Base amount",
        ImportColumn.INCOME_MONTH: "Income month",
        ImportColumn.LOCATION: "Location",
        ImportColumn.COMMENT: "Comment",
    }
)


class TransactionImportStatus(StrEnum):
    REVIEW = "REVIEW"
    PREVIEWING = "PREVIEWING"
    APPLYING = "APPLYING"
    APPLIED = "APPLIED"
    CANCELLED = "CANCELLED"


TRANSACTION_IMPORT_STATUS_LABELS: frozendict[TransactionImportStatus, str] = frozendict(
    {
        TransactionImportStatus.REVIEW: "In review",
        TransactionImportStatus.PREVIEWING: "Previewing",
        TransactionImportStatus.APPLYING: "Applying",
        TransactionImportStatus.APPLIED: "Applied",
        TransactionImportStatus.CANCELLED: "Cancelled",
    }
)


class ImportEntityKind(StrEnum):
    MONEY_ACCOUNT = "MONEY_ACCOUNT"
    CATEGORY = "CATEGORY"
    INCOME_SOURCE = "INCOME_SOURCE"
    LOCATION = "LOCATION"


IMPORT_ENTITY_KIND_LABELS: frozendict[ImportEntityKind, str] = frozendict(
    {
        ImportEntityKind.MONEY_ACCOUNT: "Money account",
        ImportEntityKind.CATEGORY: "Category",
        ImportEntityKind.INCOME_SOURCE: "Income source",
        ImportEntityKind.LOCATION: "Location",
    }
)


class ImportEntityAction(StrEnum):
    USE_EXISTING = "USE_EXISTING"
    CREATE = "CREATE"


class ImportMatchIssue(StrEnum):
    AMBIGUOUS = "AMBIGUOUS"
    CURRENCY_MISMATCH = "CURRENCY_MISMATCH"
    DELETED = "DELETED"
    CURRENCY_CONFLICT = "CURRENCY_CONFLICT"
    UNASSIGNED = "UNASSIGNED"


IMPORT_MATCH_ISSUE_LABELS: frozendict[ImportMatchIssue, str] = frozendict(
    {
        ImportMatchIssue.AMBIGUOUS: "Several matches",
        ImportMatchIssue.CURRENCY_MISMATCH: "Other currency",
        ImportMatchIssue.DELETED: "Deleted",
        ImportMatchIssue.CURRENCY_CONFLICT: "Conflicting currencies",
        ImportMatchIssue.UNASSIGNED: "Not assigned",
    }
)


class ImportNewEntity(BaseModel):
    name: AccountName
    currency: CurrencyCode | None = None
    classification_id: UUID | None = None
    category_purpose: CategoryPurpose | None = None


class ImportEntityDecision(BaseModel):
    kind: ImportEntityKind
    name: str | None
    currency: CurrencyCode | None
    row_numbers: list[int] | None = None
    column: Literal[ImportColumn.FROM, ImportColumn.TO] | None = None
    action: ImportEntityAction
    entity_id: UUID | None = None
    new_entity: ImportNewEntity | None = None


class ImportEntityGroup(BaseModel):
    kind: ImportEntityKind
    name: str | None
    currency: CurrencyCode | None
    row_count: int
    issue: ImportMatchIssue | None
    candidate_ids: list[UUID]
    decisions: list[ImportEntityDecision]


class ImportDuplicateDecision(BaseModel):
    row_number: int
    is_kept: bool
    duplicate_transaction_id: UUID


class ImportDecisionsRequest(BaseModel):
    entities: list[ImportEntityDecision]
    duplicates: list[ImportDuplicateDecision]


class ImportRowErrorCode(StrEnum):
    FIELD_REQUIRED = "FIELD_REQUIRED"
    FIELD_NOT_ALLOWED = "FIELD_NOT_ALLOWED"
    INVALID_TYPE = "INVALID_TYPE"
    INVALID_DATE = "INVALID_DATE"
    INVALID_AMOUNT = "INVALID_AMOUNT"
    AMOUNT_PRECISION = "AMOUNT_PRECISION"
    UNKNOWN_CURRENCY = "UNKNOWN_CURRENCY"
    FORMULA_NOT_ALLOWED = "FORMULA_NOT_ALLOWED"
    SAME_ACCOUNT = "SAME_ACCOUNT"
    INVALID_COMMENT = "INVALID_COMMENT"
    TO_AMOUNT_MISMATCH = "TO_AMOUNT_MISMATCH"
    TRANSACTION_REFUSED = "TRANSACTION_REFUSED"


class ImportRowError(BaseModel):
    column: ImportColumn | None
    code: ImportRowErrorCode | ImportMatchIssue | ErrorCodeType
    message: str
    correction: str | None


class ImportRowErrors(BaseModel):
    row_number: int
    errors: list[ImportRowError]


class ImportBalanceChange(BaseModel):
    account_id: UUID | None
    name: str
    currency: CurrencyCode
    is_new: bool
    balance_before: Decimal
    balance_change: Decimal
    balance_after: Decimal
    base_currency_balance_before: Decimal
    base_currency_balance_after: Decimal
    estimated_base_balance_after: Decimal | None


class ImportProblem(BaseModel):
    code: ErrorCodeType
    message: str
    account_id: UUID | None


class ImportPreview(BaseModel):
    added_count: int
    skipped_count: int
    error_row_count: int
    created_entity_count: int
    import_errors: list[ImportProblem]
    balances: list[ImportBalanceChange]
    computed_at: datetime


class ImportResult(BaseModel):
    transaction_count: int
    created_entity_count: int
    date_from: date
    date_to: date
    applied_at: datetime


class TransactionImportSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    status: TransactionImportStatus
    file_name: str
    file_format: ImportFileFormat
    row_count: int
    created_at: datetime
    result: ImportResult | None


class StoredImportPreview(ImportPreview):
    row_errors: list[ImportRowErrors]


class TransactionImportRow(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    row_number: int
    transaction_type: TransactionType | None
    transaction_date: date | None
    from_name: str | None
    to_name: str | None
    amount: Decimal | None
    currency: CurrencyCode | None
    to_amount: Decimal | None
    to_currency: CurrencyCode | None
    base_currency_amount: Decimal | None
    income_period: date | None
    location_name: str | None
    comment: str | None
    errors: list[ImportRowError]
    duplicate_transaction_id: UUID | None = None
    is_kept: bool | None = None


class TransactionImportRowsRequest(Params):
    has_errors: bool | None = None
    is_duplicate: bool | None = None
    entity_kind: ImportEntityKind | None = None
    entity_name: str | None = None
    entity_currency: CurrencyCode | None = None


class TransactionImport(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    status: TransactionImportStatus
    file_name: str
    file_format: ImportFileFormat
    row_count: int
    error_row_count: int
    file_error_row_count: int
    entities: list[ImportEntityGroup]
    duplicate_row_count: int
    undecided_duplicate_count: int
    is_ready_for_preview: bool
    ignored_columns: list[str]
    already_imported_on: date | None
    preview: ImportPreview | None
    result: ImportResult | None
    failure: str | None
    created_at: datetime
    updated_at: datetime
