import asyncio
import csv
from datetime import date, datetime, UTC
from decimal import Decimal
from hashlib import sha256
from io import BytesIO, StringIO
from uuid import UUID, uuid4

import pytest
from fastapi import UploadFile
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.crud.accounting.account import account_crud
from app.crud.accounting.location import location_crud
from app.crud.accounting.posting import posting_crud
from app.crud.accounting.transaction import transaction_crud
from app.crud.accounting.transaction_import import transaction_import_crud, transaction_import_row_crud
from app.crud.user.refresh_token import refresh_token_crud
from app.crud.user.user import user_crud
from app.exceptions.conflict_409 import ImportInProgress, ImportNotReady
from app.exceptions.not_fount_404 import EntityNotFound
from app.exceptions.unprocessable_422 import AmountPrecisionExceeded, ImportDecisionsInvalid, ImportFileInvalid
from app.schemas.accounting.account import AccountKind, AdjustmentCreate, CategoryPurpose
from app.schemas.accounting.classification import ClassificationKind
from app.schemas.accounting.transaction import MovementRequest, TransactionType
from app.schemas.accounting.transaction_import import (
    IMPORT_COLUMN_HEADERS,
    ImportBalanceDecision,
    ImportColumn,
    ImportDecisionsRequest,
    ImportDuplicateDecision,
    ImportEntityAction,
    ImportEntityDecision,
    ImportEntityKind,
    ImportMatchIssue,
    ImportNewEntity,
    ImportProblem,
    ImportRowErrorCode,
    TransactionImportRowsRequest,
    TransactionImportStatus,
)
from app.schemas.base import EntityStatusType, TransactionComment
from app.schemas.error_response import ErrorCodeType
from app.schemas.user.external_user import ProviderType
from app.schemas.user.user import UserCreate
from app.services.accounting import classification_service, transaction_import_service
from app.services.accounting.transaction_import_service import (
    APPLY_FAILURE,
    APPLY_INTERRUPTED,
    discard,
    get_current,
    get_import,
    get_report,
    get_rows,
    LEDGER_CHANGED,
    PREVIEW_FAILURE,
    PREVIEW_INTERRUPTED,
    recover_interrupted,
    run_apply,
    run_preview,
    save_decisions,
    start_apply,
    start_preview,
    upload,
)
from app.services.accounting.transaction_processor.factory import get_processor

PREVIEW_OK: dict = {
    "added_count": 1,
    "adjustment_count": 0,
    "adjustment_date": None,
    "skipped_count": 0,
    "error_row_count": 0,
    "created_entity_count": 0,
    "import_errors": [],
    "balances": [],
    "computed_at": "2026-11-28T10:00:00Z",
    "row_errors": [],
}


@pytest.mark.parametrize(
    ("currency", "balance", "base_balance", "real_balance", "base_amount", "expected_error"),
    [
        ("USD", "100", "100", "90", None, None),
        ("USD", "100", "100", "120", None, None),
        ("USD", "100", "100", "0", None, None),
        ("USD", "100", "100", "110", None, None),
        ("USD", "100", "100", None, None, None),
        ("USD", "100", "100", "110", "1", ErrorCodeType.BASE_CURRENCY_AMOUNT_NOT_ALLOWED),
        ("USD", "100", "100", "120", "1", ErrorCodeType.BASE_CURRENCY_AMOUNT_NOT_ALLOWED),
        ("EUR", "100", "200", "90", None, None),
        ("EUR", "0", "0", "0", "9", None),
        ("EUR", "0", "0", "-20", "8", None),
        ("EUR", "0", "0", "-20", None, ErrorCodeType.NO_ACCOUNT_BASE_CURRENCY_RATE),
        ("EUR", "0", "0", "-10", None, None),
        ("EUR", "0", "0", "-20", "0.001", ErrorCodeType.AMOUNT_PRECISION),
    ],
)
async def test_reconciliation_preview_uses_the_ledger_and_rolls_back(
    db,
    db_transaction_factory,
    import_user_id,
    monkeypatch,
    httpx_mock,
    currency,
    balance,
    base_balance,
    real_balance,
    base_amount,
    expected_error,
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    if currency == "EUR" and balance == "0":
        httpx_mock.add_response(url="https://open.er-api.test/v6/latest/USD", status_code=503)
    wallet = await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "name": "Wallet",
            "kind": AccountKind.ASSET,
            "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": currency,
            "balance": Decimal(balance),
            "base_balance": Decimal(base_balance),
        },
    )
    await account_crud.create(
        db=db,
        commit=True,
        obj_in={"user_id": import_user_id, "name": "Adjustments", "kind": AccountKind.EQUITY},
    )
    decisions = (
        []
        if real_balance is None
        else [
            {
                "account_key": f"existing:{wallet.id}",
                "real_balance": real_balance,
                "base_currency_amount": base_amount,
            }
        ]
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.PREVIEWING,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "b" * 64,
            "ignored_columns": [],
            "decisions": {"entities": [], "duplicates": [], "balances": decisions},
        },
    )
    if currency == "EUR" and balance == "0":
        row = {
            "transaction_type": TransactionType.EXPENSE,
            "to_name": "Food",
            "to_amount": Decimal(10),
            "to_currency": "EUR",
            "amount": Decimal(10),
        }
        after_import = Decimal(-10)
    else:
        row = {"transaction_type": TransactionType.ADJUSTMENT, "amount": Decimal(10)}
        after_import = Decimal(balance) + 10

    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            **row,
            "import_id": imported.id,
            "row_number": 2,
            "transaction_date": date(2025, 3, 1),
            "from_name": "Wallet",
            "currency": currency,
            "errors": [],
        },
    )

    # act
    await run_preview(import_id=imported.id)

    # assert
    await db.refresh(imported)
    previewed = await get_import(db=db, user_id=import_user_id, import_id=imported.id)
    assert previewed.failure is None
    assert previewed.preview is not None
    preview = previewed.preview
    assert preview.added_count == 1
    assert preview.adjustment_date == date(2025, 3, 1)
    assert [problem.code for problem in preview.import_errors] == ([] if expected_error is None else [expected_error])
    account = next(account for account in preview.balances if account.account_id == wallet.id)
    assert account.balance_after_import == after_import
    assert account.real_balance == (None if real_balance is None else Decimal(real_balance))
    difference = None if real_balance is None else Decimal(real_balance) - after_import
    assert account.adjustment_amount == difference
    has_adjustment = difference is not None and difference != 0 and expected_error is None
    assert preview.adjustment_count == int(has_adjustment)
    assert account.balance_after == (Decimal(real_balance) if has_adjustment else after_import)
    assert account.balance_change == account.balance_after - Decimal(balance)
    assert account.needs_base_currency_amount == (currency == "EUR" and balance == "0" and difference != 0)
    if has_adjustment:
        expected_base = (
            Decimal(base_amount)
            if base_amount is not None
            else abs(difference) * Decimal(base_balance) / Decimal(balance)
        )
        assert account.adjustment_base_currency_amount == expected_base

    assert await transaction_crud.get_batch(db=db, user_id=import_user_id) == []
    await db.refresh(wallet)
    assert (wallet.balance, wallet.base_balance) == (Decimal(balance), Decimal(base_balance))


@pytest.mark.parametrize("is_ledger_changed", [False, True])
async def test_reconciliation_apply_commits_all_accounts_or_returns_a_new_preview(
    db,
    db_transaction_factory,
    import_user_id,
    monkeypatch,
    is_ledger_changed,
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    accounts = await account_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "user_id": import_user_id,
                "name": name,
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": currency,
                "balance": Decimal(100),
                "base_balance": Decimal(100),
            }
            for name, currency in [("Wallet", "USD"), ("Card", "EUR")]
        ],
    )
    await account_crud.create(
        db=db,
        commit=True,
        obj_in={"user_id": import_user_id, "name": "Adjustments", "kind": AccountKind.EQUITY},
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.PREVIEWING,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "c" * 64,
            "ignored_columns": [],
            "decisions": {
                "entities": [],
                "duplicates": [],
                "balances": [
                    {"account_key": f"existing:{account.id}", "real_balance": "80", "base_currency_amount": None}
                    for account in accounts
                ],
            },
        },
    )
    await transaction_import_row_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "import_id": imported.id,
                "row_number": row_number,
                "transaction_type": TransactionType.ADJUSTMENT,
                "transaction_date": transaction_date,
                "from_name": account.name,
                "currency": account.currency,
                "amount": Decimal(10),
                "errors": [],
            }
            for row_number, account, transaction_date in [
                (2, accounts[0], date(2025, 3, 1)),
                (3, accounts[1], date(2025, 3, 3)),
            ]
        ],
    )
    await run_preview(import_id=imported.id)
    if is_ledger_changed:
        async with db_transaction_factory.begin() as session:
            await get_processor(db=session, user_id=import_user_id, transaction_type=TransactionType.ADJUSTMENT).create(
                data=AdjustmentCreate(account_id=accounts[0].id, transaction_date=date(2025, 4, 1), amount=Decimal(5)),
            )

    await transaction_import_crud.update_orm(
        db=db,
        commit=True,
        id=imported.id,
        obj_in={"status": TransactionImportStatus.APPLYING},
    )

    # act
    await run_apply(import_id=imported.id)

    # assert
    await db.refresh(imported)
    transactions = await transaction_crud.get_batch(db=db, import_id=imported.id)
    if is_ledger_changed:
        assert (imported.status, imported.failure, imported.result) == (
            TransactionImportStatus.REVIEW,
            LEDGER_CHANGED,
            None,
        )
        assert transactions == []
        assert imported.preview["adjustment_count"] == 2
        assert [Decimal(balance["balance_after"]) for balance in imported.preview["balances"]] == [
            Decimal(80),
            Decimal(80),
        ]
    else:
        assert (imported.status, imported.failure) == (TransactionImportStatus.APPLIED, None)
        assert imported.result["transaction_count"] == 4
        assert (imported.result["date_from"], imported.result["date_to"]) == ("2025-03-01", "2025-03-03")
        assert len(transactions) == 4
        corrections = [transaction for transaction in transactions if transaction.base_currency_amount == Decimal(30)]
        assert len(corrections) == 2
        assert {transaction.transaction_date for transaction in corrections} == {date(2025, 3, 3)}

    for index, account in enumerate(accounts):
        await db.refresh(account)
        expected_balance = Decimal(105) if is_ledger_changed and index == 0 else Decimal(100)
        assert account.balance == (expected_balance if is_ledger_changed else Decimal(80))


@pytest.mark.parametrize("balance_update", [None, [], "replacement"])
async def test_balance_decisions_survive_reload_and_omitted_updates(
    db,
    db_transaction,
    import_user_id,
    balance_update,
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    wallet = await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "name": "Wallet",
            "kind": AccountKind.ASSET,
            "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": "USD",
        },
    )
    original = ImportBalanceDecision(account_key=f"existing:{wallet.id}", real_balance=Decimal(0))
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "d" * 64,
            "ignored_columns": [],
            "preview": PREVIEW_OK,
            "decisions": {"entities": [], "duplicates": [], "balances": [original.model_dump(mode="json")]},
        },
    )
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.ADJUSTMENT,
            "transaction_date": date(2025, 3, 1),
            "from_name": "Wallet",
            "currency": "USD",
            "amount": Decimal(10),
            "errors": [],
        },
    )
    balances = balance_update
    if balance_update == "replacement":
        balances = [ImportBalanceDecision(account_key=original.account_key, real_balance=Decimal(-5))]

    # act
    saved = await save_decisions(
        db=db_transaction,
        user_id=import_user_id,
        import_id=imported.id,
        request=ImportDecisionsRequest(entities=[], duplicates=[], balances=balances),
    )
    await db_transaction.commit()

    # assert
    expected = [original] if balance_update is None else balances
    assert saved.balance_decisions == expected
    assert saved.preview is None
    await db.refresh(imported)
    reloaded = await get_import(db=db, user_id=import_user_id, import_id=imported.id)
    assert reloaded.balance_decisions == expected
    assert reloaded.preview is None


async def test_save_decisions_keeps_a_stale_balance_decision_it_did_not_receive(db, db_transaction, import_user_id):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    wallet, other = await account_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "user_id": import_user_id,
                "name": name,
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "USD",
            }
            for name in ("Wallet", "Other")
        ],
    )
    # the decision was saved while the file's rows still went to Other
    stale = ImportBalanceDecision(account_key=f"existing:{other.id}", real_balance=Decimal(5))
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "decisions": {"entities": [], "duplicates": [], "balances": [stale.model_dump(mode="json")]},
        },
    )
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.ADJUSTMENT,
            "transaction_date": date(2025, 3, 1),
            "from_name": "Wallet",
            "currency": "USD",
            "amount": Decimal(10),
            "errors": [],
        },
    )

    # act
    saved = await save_decisions(
        db=db_transaction,
        user_id=import_user_id,
        import_id=imported.id,
        request=ImportDecisionsRequest(entities=[], duplicates=[]),
    )
    await db_transaction.commit()

    # assert
    assert saved.balance_decisions == [stale]
    await db.refresh(imported)
    assert imported.decisions["balances"] == [stale.model_dump(mode="json")]


async def test_save_decisions_accepts_a_balance_of_a_previewed_account_whatever_the_order_of_entity_decisions(
    db, db_transaction, import_user_id
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    visa, wallet, savings = await account_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "user_id": import_user_id,
                "name": name,
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "USD",
            }
            for name in ("Visa", "Wallet", "Savings")
        ],
    )
    selections = [
        ImportEntityDecision(
            kind=ImportEntityKind.MONEY_ACCOUNT,
            name=name,
            currency="USD",
            action=ImportEntityAction.USE_EXISTING,
            entity_id=account.id,
        )
        for name, account in (("Card", visa), ("Cash", wallet))
    ]
    # Savings is in the preview only because the recalculation reached it, no row names it
    savings_key = f"existing:{savings.id}"
    savings_balance = {
        "account_id": str(savings.id),
        "account_key": savings_key,
        "name": "Savings",
        "currency": "USD",
        "is_new": False,
        "is_active": True,
        "balance_before": "0",
        "balance_change": "0",
        "balance_after_import": "0",
        "balance_after": "0",
        "real_balance": None,
        "adjustment_amount": None,
        "adjustment_base_currency_amount": None,
        "needs_base_currency_amount": False,
        "base_currency_balance_before": "0",
        "base_currency_balance_after": "1",
        "estimated_base_balance_after": None,
    }
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "decisions": ImportDecisionsRequest(entities=selections, duplicates=[]).model_dump(mode="json"),
            "preview": {**PREVIEW_OK, "balances": [savings_balance]},
        },
    )
    await transaction_import_row_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "import_id": imported.id,
                "row_number": row_number,
                "transaction_type": TransactionType.ADJUSTMENT,
                "transaction_date": date(2025, 3, 1),
                "from_name": from_name,
                "currency": "USD",
                "amount": Decimal(10),
                "errors": [],
            }
            for row_number, from_name in ((2, "Card"), (3, "Cash"))
        ],
    )
    decision = ImportBalanceDecision(account_key=savings_key, real_balance=Decimal(5))

    # act
    saved = await save_decisions(
        db=db_transaction,
        user_id=import_user_id,
        import_id=imported.id,
        request=ImportDecisionsRequest(entities=selections[::-1], duplicates=[], balances=[decision]),
    )
    await db_transaction.commit()

    # assert
    assert saved.balance_decisions == [decision]


async def test_reconciliation_preview_names_the_account_of_a_stale_balance_decision(
    db, db_transaction_factory, import_user_id, monkeypatch
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    wallet, other = await account_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "user_id": import_user_id,
                "name": name,
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "USD",
            }
            for name in ("Wallet", "Other")
        ],
    )
    await account_crud.create(
        db=db, commit=True, obj_in={"user_id": import_user_id, "name": "Adjustments", "kind": AccountKind.EQUITY}
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.PREVIEWING,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "decisions": {
                "entities": [],
                "duplicates": [],
                "balances": [
                    {"account_key": f"existing:{other.id}", "real_balance": "5", "base_currency_amount": None},
                    {"account_key": "new:gone", "real_balance": "5", "base_currency_amount": None},
                ],
            },
        },
    )
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.ADJUSTMENT,
            "transaction_date": date(2025, 3, 1),
            "from_name": "Wallet",
            "currency": "USD",
            "amount": Decimal(10),
            "errors": [],
        },
    )

    # act
    await run_preview(import_id=imported.id)

    # assert
    await db.refresh(imported)
    previewed = await get_import(db=db, user_id=import_user_id, import_id=imported.id)
    assert [(problem.code, problem.account_id) for problem in previewed.preview.import_errors] == [
        (ErrorCodeType.IMPORT_NOT_READY, other.id),
        (ErrorCodeType.IMPORT_NOT_READY, None),
    ]
    assert previewed.preview.import_errors[0].message.startswith("Other: ")
    assert previewed.preview.adjustment_count == 0


@pytest.mark.parametrize("invalid_decision", ["unknown", "foreign", "unaffected", "deleted", "duplicate", "precision"])
async def test_balance_decisions_reject_ineligible_accounts_and_precision(
    db,
    db_transaction,
    import_user_id,
    invalid_decision,
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    accounts = await account_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "user_id": import_user_id,
                "name": name,
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "JPY",
                "status": status,
            }
            for name, status in [
                ("Wallet", EntityStatusType.ACTIVE),
                ("Other", EntityStatusType.ACTIVE),
                ("Deleted", EntityStatusType.DELETED),
            ]
        ],
    )
    other_user = await user_crud.create(
        db=db,
        commit=True,
        obj_in=UserCreate(
            username="other-reconciler", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
        ),
    )
    other_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=other_user.id
    )
    await db.commit()
    foreign = await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": other_user.id,
            "name": "Wallet",
            "kind": AccountKind.ASSET,
            "classification_id": other_user_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": "JPY",
        },
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "e" * 64,
            "ignored_columns": [],
        },
    )
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.ADJUSTMENT,
            "transaction_date": date(2025, 3, 1),
            "from_name": "Wallet",
            "currency": "JPY",
            "amount": Decimal(10),
            "errors": [],
        },
    )
    selected_id = {
        "unknown": uuid4(),
        "foreign": foreign.id,
        "unaffected": accounts[1].id,
        "deleted": accounts[2].id,
    }.get(invalid_decision, accounts[0].id)
    decision = ImportBalanceDecision(
        account_key=f"existing:{selected_id}",
        real_balance=Decimal("1.1" if invalid_decision == "precision" else "0"),
    )
    balances = [decision, decision] if invalid_decision == "duplicate" else [decision]

    # act / assert
    expected_exception = ImportDecisionsInvalid if invalid_decision != "precision" else AmountPrecisionExceeded
    with pytest.raises(expected_exception):
        await save_decisions(
            db=db_transaction,
            user_id=import_user_id,
            import_id=imported.id,
            request=ImportDecisionsRequest(entities=[], duplicates=[], balances=balances),
        )

    await db.refresh(imported)
    assert imported.decisions is None


async def test_reconciliation_preview_dates_adjustments_on_the_last_file_date_and_reconciles_a_new_account(
    db, db_transaction_factory, import_user_id, monkeypatch
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    wallet = await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "name": "Wallet",
            "kind": AccountKind.ASSET,
            "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": "USD",
            "balance": Decimal(100),
            "base_balance": Decimal(100),
        },
    )
    await account_crud.create(
        db=db, commit=True, obj_in={"user_id": import_user_id, "name": "Adjustments", "kind": AccountKind.EQUITY}
    )
    # the duplicate of the file's last row, and a transaction later than the whole file
    async with db_transaction_factory.begin() as session:
        processor = get_processor(db=session, user_id=import_user_id, transaction_type=TransactionType.ADJUSTMENT)
        duplicate = await processor.create(
            data=AdjustmentCreate(account_id=wallet.id, transaction_date=date(2025, 3, 5), amount=Decimal(7))
        )
        await processor.create(
            data=AdjustmentCreate(account_id=wallet.id, transaction_date=date(2025, 4, 1), amount=Decimal(3))
        )

    new_account = ImportEntityDecision(
        kind=ImportEntityKind.MONEY_ACCOUNT,
        name="Cash",
        currency="USD",
        action=ImportEntityAction.CREATE,
        new_entity=ImportNewEntity(name="Cash", currency="USD", classification_id=None),
    )
    skipped = ImportDuplicateDecision(row_number=4, duplicate_transaction_id=duplicate.id, is_kept=False)
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.PREVIEWING,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "f" * 64,
            "ignored_columns": [],
            "decisions": ImportDecisionsRequest(entities=[new_account], duplicates=[skipped]).model_dump(mode="json"),
        },
    )
    await transaction_import_row_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "import_id": imported.id,
                "row_number": row_number,
                "transaction_type": TransactionType.ADJUSTMENT,
                "transaction_date": transaction_date,
                "from_name": from_name,
                "currency": "USD",
                "amount": Decimal(amount),
                "errors": [],
            }
            for row_number, from_name, transaction_date, amount in [
                (2, "Wallet", date(2025, 3, 1), 10),
                (3, "Cash", date(2025, 3, 2), 5),
                (4, "Wallet", date(2025, 3, 5), 7),
            ]
        ],
    )
    # the keys of the accounts come from a first preview, as the client reads them
    await run_preview(import_id=imported.id)
    await db.refresh(imported)
    first = await get_import(db=db, user_id=import_user_id, import_id=imported.id)
    keys = {balance.name: balance.account_key for balance in first.preview.balances}
    async with db_transaction_factory.begin() as session:
        await save_decisions(
            db=session,
            user_id=import_user_id,
            import_id=imported.id,
            request=ImportDecisionsRequest(
                entities=[new_account],
                duplicates=[skipped],
                balances=[
                    ImportBalanceDecision(account_key=keys["Wallet"], real_balance=Decimal(150)),
                    ImportBalanceDecision(account_key=keys["Cash"], real_balance=Decimal(20)),
                ],
            ),
        )

    await transaction_import_crud.update_orm(
        db=db, commit=True, id=imported.id, obj_in={"status": TransactionImportStatus.PREVIEWING}
    )

    # act
    await run_preview(import_id=imported.id)

    # assert
    await db.refresh(imported)
    previewed = await get_import(db=db, user_id=import_user_id, import_id=imported.id)
    preview = previewed.preview
    assert (preview.added_count, preview.skipped_count, preview.adjustment_count) == (2, 1, 2)
    assert preview.adjustment_date == date(2025, 3, 5)
    assert preview.import_errors == []
    balances = {
        balance.name: (
            balance.is_new,
            balance.balance_before,
            balance.balance_after_import,
            balance.real_balance,
            balance.adjustment_amount,
            balance.balance_after,
            balance.balance_change,
        )
        for balance in preview.balances
    }
    assert balances == {
        "Wallet": (False, Decimal(110), Decimal(120), Decimal(150), Decimal(30), Decimal(150), Decimal(40)),
        "Cash": (True, Decimal(0), Decimal(5), Decimal(20), Decimal(15), Decimal(20), Decimal(20)),
    }
    assert len(await transaction_crud.get_batch(db=db, user_id=import_user_id)) == 2
    await db.refresh(wallet)
    assert wallet.balance == Decimal(110)
    accounts = await account_crud.get_user_accounts(db=db, user_id=import_user_id)
    assert sorted(account.name for account in accounts) == ["Adjustments", "Wallet"]


async def test_get_import_reads_decisions_and_a_preview_stored_before_reconciliation(db, import_user_id):
    # arrange
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "decisions": {"entities": [], "duplicates": []},
            "preview": {
                key: value for key, value in PREVIEW_OK.items() if key not in {"adjustment_count", "adjustment_date"}
            },
        },
    )

    # act
    loaded = await get_import(db=db, user_id=import_user_id, import_id=imported.id)

    # assert
    assert (loaded.balance_decisions, loaded.preview) == ([], None)


@pytest.mark.parametrize(
    ("length", "is_refused"),
    [
        (TransactionComment.__metadata__[0].min_length, False),
        (TransactionComment.__metadata__[0].max_length, False),
        (TransactionComment.__metadata__[0].max_length + 1, True),
    ],
)
async def test_upload_reports_a_comment_the_ledger_refuses_as_a_file_error(
    db, db_transaction, import_user_id, length, is_refused
):
    # arrange
    content = (
        ",".join(IMPORT_COLUMN_HEADERS.values()) + "\n" + f"Expense,2025-03-01,Card,Food,5,EUR,,,,,,{'x' * length}\n"
    ).encode()

    # act
    result = await upload(
        db=db_transaction, user_id=import_user_id, file=UploadFile(file=BytesIO(content), filename="bank.csv")
    )
    await db_transaction.commit()

    # assert
    assert result.file_error_row_count == int(is_refused)
    page = await get_rows(db=db, user_id=import_user_id, import_id=result.id, request=TransactionImportRowsRequest())
    assert [(error.column, error.code) for error in page.items[0].errors if error.column == ImportColumn.COMMENT] == (
        [(ImportColumn.COMMENT, ImportRowErrorCode.INVALID_COMMENT)] if is_refused else []
    )


async def test_review_refuses_a_stored_comment_the_ledger_refuses(db, import_user_id):
    # arrange
    import_db = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )
    await transaction_import_row_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {"import_id": import_db.id, "row_number": 2, "comment": "x" * 256, "errors": []},
            {"import_id": import_db.id, "row_number": 3, "comment": "x" * 257, "errors": []},
        ],
    )

    # act
    result = await get_import(db=db, user_id=import_user_id, import_id=import_db.id)

    # assert
    assert result.file_error_row_count == 1
    page = await get_rows(
        db=db,
        user_id=import_user_id,
        import_id=import_db.id,
        request=TransactionImportRowsRequest(has_errors=True),
    )
    assert [(row.row_number, [error.code for error in row.errors]) for row in page.items] == [
        (3, [ImportRowErrorCode.INVALID_COMMENT])
    ]


async def test_upload_validates_rows_and_preserves_entered_names(db, db_transaction, import_user_id):
    # arrange
    content = (
        ",".join(IMPORT_COLUMN_HEADERS.values()) + ",Balance\n"
        "eXpEnSe,2025-03-01, Main card ,Groceries,25.00,EUR,,,,,Market,Lunch,100\n"
        'EXPENSE,2025-03-02,Card,Groceries,"12,50",EUR,1.234,QQQ,,,,,100\n'
        'Expense,2025-02-30,Card,Groceries,"1,234",EUR,,,,,,,100\n'
        "Income,2025-03-03,Employer,Dollars,200,USD,,USD,,2025-02-17,,,100\n"
        "Transfer,2025-03-04,Card,Dollars,5,EUR,,USD,3,,Market,=1+2,100\n"
        "Adjustment,2025-03-05,Card,Cash,-5,EUR,12,USD,3,2025-03,Market,,100\n"
        "Adjustment,2025-03-06,Card,,0,EUR,,,,,,,100\n"
        "Income,2025-03-07,Employer,,20,USD,,,,,,,100\n"
        "Transfer,2025-03-08,Card,Cash,5,EUR,,EUR,,,,,100\n"
    ).encode()
    file = UploadFile(file=BytesIO(content), filename="bank.CSV")

    # act
    result = await upload(db=db_transaction, user_id=import_user_id, file=file)
    await db_transaction.commit()

    # assert
    assert result.status == TransactionImportStatus.REVIEW
    assert result.file_name == "bank.CSV"
    assert result.ignored_columns == ["Balance"]
    assert (result.row_count, result.error_row_count) == (9, 6)
    stored_import = await transaction_import_crud.get(db=db, id=result.id)
    assert stored_import.file_hash == sha256(content).hexdigest()
    page = await get_rows(db=db, user_id=import_user_id, import_id=result.id, request=TransactionImportRowsRequest())
    expense, invalid_expense, ambiguous_expense, income, transfer, adjustment, zero, incomplete, same_currency = (
        page.items
    )
    assert expense.from_name == " Main card "
    assert expense.transaction_type == TransactionType.EXPENSE
    assert expense.amount == expense.to_amount == Decimal("25.00")
    assert expense.currency == expense.to_currency == "EUR"
    assert expense.location_name == "Market"
    assert expense.errors == []
    assert invalid_expense.amount is None
    assert invalid_expense.to_amount == Decimal("1.234")
    assert invalid_expense.to_currency is None
    assert [(error.column, error.code, error.correction) for error in invalid_expense.errors] == [
        (ImportColumn.AMOUNT, ImportRowErrorCode.INVALID_AMOUNT, "12.50"),
        (ImportColumn.TO_CURRENCY, ImportRowErrorCode.UNKNOWN_CURRENCY, None),
    ]
    assert ambiguous_expense.transaction_date is None
    assert ambiguous_expense.amount is None
    assert [error.code for error in ambiguous_expense.errors] == [
        ImportRowErrorCode.INVALID_DATE,
        ImportRowErrorCode.INVALID_AMOUNT,
    ]
    assert ambiguous_expense.errors[1].correction is None
    assert income.income_period == date(2025, 2, 1)
    assert income.to_amount == Decimal(200)
    assert [error.code for error in transfer.errors] == [
        ImportRowErrorCode.FIELD_NOT_ALLOWED,
        ImportRowErrorCode.FIELD_NOT_ALLOWED,
        ImportRowErrorCode.FORMULA_NOT_ALLOWED,
    ]
    assert adjustment.amount == Decimal(-5)
    assert adjustment.base_currency_amount == Decimal(3)
    assert [error.column for error in adjustment.errors] == [
        ImportColumn.TO,
        ImportColumn.TO_AMOUNT,
        ImportColumn.TO_CURRENCY,
        ImportColumn.INCOME_MONTH,
        ImportColumn.LOCATION,
    ]
    assert zero.amount is None
    assert [error.code for error in zero.errors] == [ImportRowErrorCode.INVALID_AMOUNT]
    assert [error.column for error in incomplete.errors] == [
        ImportColumn.TO_CURRENCY,
        ImportColumn.INCOME_MONTH,
    ]
    assert same_currency.to_amount is None
    assert same_currency.errors == []


async def test_upload_counts_the_rows_with_file_errors_apart_from_matching_errors(db, db_transaction, import_user_id):
    # arrange
    content = (
        ",".join(IMPORT_COLUMN_HEADERS.values()) + "\n"
        "Transfer,2025-03-01,Card,Card,25.00,EUR,,EUR,,,,,\n"
        "Expense,2025-02-30,Unknown card,Unknown category,12.00,EUR,,,,,Unknown place,,\n"
    ).encode()
    file = UploadFile(file=BytesIO(content), filename="bank.csv")

    # act
    result = await upload(db=db_transaction, user_id=import_user_id, file=file)
    await db_transaction.commit()

    # assert
    assert (result.error_row_count, result.file_error_row_count) == (2, 1)


async def test_upload_checks_amount_precision_by_row_currency(db, db_transaction, import_user_id):
    # arrange
    # the user's base currency is USD; JPY has no decimals, EUR two and KWD three, and each amount sits just inside
    # or just past its currency's decimals
    content = (
        ",".join(IMPORT_COLUMN_HEADERS.values()) + "\n"
        "Expense,2025-03-01,Yen card,Groceries,100,JPY,,,,,,\n"
        "Expense,2025-03-01,Yen card,Groceries,100.00,JPY,,,,,,\n"
        "Expense,2025-03-01,Yen card,Groceries,100.5,JPY,,,,,,\n"
        "Expense,2025-03-01,Euro card,Groceries,1.23,EUR,,,,,,\n"
        "Expense,2025-03-01,Euro card,Groceries,1.234,EUR,,,,,,\n"
        "Expense,2025-03-01,Dinar card,Groceries,1.234,KWD,,,,,,\n"
        "Expense,2025-03-01,Dinar card,Groceries,1.2345,KWD,,,,,,\n"
        "Expense,2025-03-01,Euro card,Groceries,1.2345,EUR,1.5,JPY,,,,\n"
        "Income,2025-03-01,Employer,Dinar card,10,EUR,1.234,KWD,1.23,2025-02,,\n"
        "Income,2025-03-01,Employer,Dinar card,10,EUR,1.234,KWD,1.234,2025-02,,\n"
    ).encode()
    file = UploadFile(file=BytesIO(content), filename="precision.csv")

    # act
    result = await upload(db=db_transaction, user_id=import_user_id, file=file)
    await db_transaction.commit()

    # assert
    page = await get_rows(db=db, user_id=import_user_id, import_id=result.id, request=TransactionImportRowsRequest())
    assert [(row.amount, row.to_amount, row.base_currency_amount) for row in page.items] == [
        (Decimal("100"), Decimal("100"), None),
        (Decimal("100.00"), Decimal("100.00"), None),
        (None, None, None),
        (Decimal("1.23"), Decimal("1.23"), None),
        (None, None, None),
        (Decimal("1.234"), Decimal("1.234"), None),
        (None, None, None),
        (None, None, None),
        (Decimal("10"), Decimal("1.234"), Decimal("1.23")),
        (Decimal("10"), Decimal("1.234"), None),
    ]
    assert [[(error.column, error.code, error.message) for error in row.errors] for row in page.items] == [
        [],
        [],
        [(ImportColumn.AMOUNT, ImportRowErrorCode.AMOUNT_PRECISION, "Amount has more than 0 decimal places for JPY")],
        [],
        [(ImportColumn.AMOUNT, ImportRowErrorCode.AMOUNT_PRECISION, "Amount has more than 2 decimal places for EUR")],
        [],
        [(ImportColumn.AMOUNT, ImportRowErrorCode.AMOUNT_PRECISION, "Amount has more than 3 decimal places for KWD")],
        [
            (ImportColumn.AMOUNT, ImportRowErrorCode.AMOUNT_PRECISION, "Amount has more than 2 decimal places for EUR"),
            (
                ImportColumn.TO_AMOUNT,
                ImportRowErrorCode.AMOUNT_PRECISION,
                "To amount has more than 0 decimal places for JPY",
            ),
        ],
        [],
        [
            (
                ImportColumn.BASE_AMOUNT,
                ImportRowErrorCode.AMOUNT_PRECISION,
                "Base amount has more than 2 decimal places for USD",
            )
        ],
    ]


async def test_upload_checks_integer_digits_by_row_currency(db, db_transaction, import_user_id):
    # arrange
    # an amount takes at most 15 digits, so KWD with three decimals keeps 12 integer digits and EUR with two keeps 13
    content = (
        ",".join(IMPORT_COLUMN_HEADERS.values()) + "\n"
        "Expense,2025-03-01,Dinar card,Groceries,999999999999.999,KWD,,,,,,\n"
        "Expense,2025-03-01,Dinar card,Groceries,1000000000000.001,KWD,,,,,,\n"
        "Expense,2025-03-01,Euro card,Groceries,9999999999999.99,EUR,,,,,,\n"
        "Expense,2025-03-01,Euro card,Groceries,10000000000000,EUR,,,,,,\n"
    ).encode()
    file = UploadFile(file=BytesIO(content), filename="digits.csv")

    # act
    result = await upload(db=db_transaction, user_id=import_user_id, file=file)
    await db_transaction.commit()

    # assert
    page = await get_rows(db=db, user_id=import_user_id, import_id=result.id, request=TransactionImportRowsRequest())
    assert [row.amount for row in page.items] == [
        Decimal("999999999999.999"),
        None,
        Decimal("9999999999999.99"),
        None,
    ]
    assert [[(error.column, error.code, error.message) for error in row.errors] for row in page.items] == [
        [],
        [(ImportColumn.AMOUNT, ImportRowErrorCode.INVALID_AMOUNT, "Amount has more than 12 integer digits for KWD")],
        [],
        [(ImportColumn.AMOUNT, ImportRowErrorCode.INVALID_AMOUNT, "Amount has more than 13 integer digits for EUR")],
    ]


async def test_income_requires_to_amount_only_for_known_different_currencies(db, db_transaction, import_user_id):
    # arrange
    content = (
        ",".join(IMPORT_COLUMN_HEADERS.values()) + "\n"
        "Income,2025-03-01,Employer,Cash,200,USD,,USD,,2025-02,,\n"
        "Income,2025-03-01,Employer,Card,200,USD,,EUR,,2025-02,,\n"
        "Income,2025-03-01,Employer,Card,200,USD,,EUR,,,,\n"
        "Income,2025-03-01,Employer,Card,200,USD,185,EUR,,2025-02,,\n"
        "Income,2025-03-01,Employer,Card,200,USD,,QQQ,,2025-02,,\n"
    ).encode()
    file = UploadFile(file=BytesIO(content), filename="income.csv")

    # act
    result = await upload(db=db_transaction, user_id=import_user_id, file=file)
    await db_transaction.commit()

    # assert
    assert (result.row_count, result.error_row_count) == (5, 3)
    page = await get_rows(db=db, user_id=import_user_id, import_id=result.id, request=TransactionImportRowsRequest())
    same_currency, missing_amount, missing_amount_and_month, converted, unknown_currency = page.items
    assert same_currency.to_amount == Decimal(200)
    assert same_currency.errors == []
    assert missing_amount.to_amount is None
    assert [(error.column, error.code) for error in missing_amount.errors] == [
        (ImportColumn.TO_AMOUNT, ImportRowErrorCode.FIELD_REQUIRED)
    ]
    assert [(error.column, error.code) for error in missing_amount_and_month.errors] == [
        (ImportColumn.TO_AMOUNT, ImportRowErrorCode.FIELD_REQUIRED),
        (ImportColumn.INCOME_MONTH, ImportRowErrorCode.FIELD_REQUIRED),
    ]
    assert converted.to_amount == Decimal(185)
    assert converted.errors == []
    assert unknown_currency.to_amount is None
    assert [(error.column, error.code) for error in unknown_currency.errors] == [
        (ImportColumn.TO_CURRENCY, ImportRowErrorCode.UNKNOWN_CURRENCY)
    ]


async def test_rows_filter_and_page_by_file_row_number(db, import_user_id):
    # arrange
    import_db = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )

    error = {"column": "TYPE", "code": "INVALID_TYPE", "message": "Type is unknown", "correction": None}
    await transaction_import_row_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {"import_id": import_db.id, "row_number": 7, "errors": [error]},
            {"import_id": import_db.id, "row_number": 5, "errors": []},
            {"import_id": import_db.id, "row_number": 3, "errors": [error]},
        ],
    )

    # act
    page = await get_rows(
        db=db,
        user_id=import_user_id,
        import_id=import_db.id,
        request=TransactionImportRowsRequest(page=2, size=1, has_errors=True),
    )

    # assert
    assert page.total == 2
    assert page.pages == 2
    assert [row.row_number for row in page.items] == [7]


async def test_report_returns_each_error_in_file_order(db, db_transaction, import_user_id):
    # arrange
    content = (
        ",".join(IMPORT_COLUMN_HEADERS.values()) + "\n"
        'Expense,2025-03-01,Card,Food,"12,50",EUR,,,,,,\n'
        "Adjustment,2025-03-02,Card,Extra,-5,EUR,,,,,,\n"
        "Income,2025-03-03,Employer,Card,200,USD,,EUR,,,,\n"
    ).encode()
    imported = await upload(
        db=db_transaction, user_id=import_user_id, file=UploadFile(file=BytesIO(content), filename="bank.csv")
    )
    await db_transaction.commit()

    # act
    report = await get_report(db=db, user_id=import_user_id, import_id=imported.id)

    # assert
    assert list(csv.reader(StringIO(report))) == [
        ["Row", "Column", "Problem", "Correction"],
        ["2", "Amount", "Amount uses a comma as the decimal separator", "12.50"],
        ["3", "To", "To is not allowed for Adjustment", ""],
        ["4", "To amount", "To amount is required", ""],
        ["4", "Income month", "Income month is required", ""],
    ]


async def test_upload_lets_a_refresh_token_of_the_user_in(db_transaction, other_db_transaction, import_user_id):
    # arrange
    content = (",".join(IMPORT_COLUMN_HEADERS.values()) + "\n").encode()
    await upload(db=db_transaction, user_id=import_user_id, file=UploadFile(file=BytesIO(content), filename="bank.csv"))
    await other_db_transaction.execute(text("SET LOCAL lock_timeout = '1s'"))

    # act
    refresh_token = await refresh_token_crud.create(
        db=other_db_transaction,
        obj_in={
            "user_id": import_user_id,
            "token_hash": "a" * 64,
            "family_id": uuid4(),
            "expires_at": datetime(2030, 1, 1),
        },
    )

    # assert
    assert refresh_token.user_id == import_user_id


async def test_upload_replaces_review_and_finds_last_applied_hash(db, db_transaction, import_user_id):
    # arrange
    content = (",".join(IMPORT_COLUMN_HEADERS.values()) + "\n").encode()
    file_hash = sha256(content).hexdigest()
    another_user = await user_crud.create(
        db=db, obj_in=UserCreate(username="other-import-user", registration_provider=ProviderType.TELEGRAM), commit=True
    )
    original = {
        "user_id": import_user_id,
        "file_name": "bank.csv",
        "file_format": "CSV",
        "file_hash": file_hash,
        "ignored_columns": [],
    }
    old = await transaction_import_crud.create(
        db=db, obj_in={**original, "status": TransactionImportStatus.REVIEW}, commit=True
    )
    await transaction_import_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {**original, "status": "APPLIED", "updated_at": datetime(2025, 3, 1, tzinfo=UTC)},
            {**original, "status": "APPLIED", "updated_at": datetime(2025, 3, 2, tzinfo=UTC)},
            {
                **original,
                "status": "APPLIED",
                "updated_at": datetime(2025, 3, 3, tzinfo=UTC),
                "user_id": another_user.id,
            },
            {**original, "status": "APPLIED", "updated_at": datetime(2025, 3, 4, tzinfo=UTC), "file_hash": "a" * 64},
        ],
    )

    # act
    result = await upload(
        db=db_transaction, user_id=import_user_id, file=UploadFile(file=BytesIO(content), filename="new.csv")
    )
    await db_transaction.commit()

    # assert
    assert result.id != old.id
    assert result.already_imported_on == date(2025, 3, 2)
    await db.refresh(old)
    assert old.status == TransactionImportStatus.CANCELLED
    current = await get_current(db=db, user_id=import_user_id)
    assert current.id == result.id


async def test_bad_upload_keeps_existing_review(db, db_transaction, import_user_id):
    # arrange
    old = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )

    # act / assert
    with pytest.raises(ImportFileInvalid):
        await upload(
            db=db_transaction, user_id=import_user_id, file=UploadFile(file=BytesIO(b"bad"), filename="bank.csv")
        )

    current = await get_current(db=db, user_id=import_user_id)
    assert current.id == old.id


async def test_discard_clears_current_and_keeps_the_import_by_id(db, db_transaction, import_user_id):
    # arrange
    import_db = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )

    # act
    result = await discard(db=db_transaction, user_id=import_user_id, import_id=import_db.id)
    await db_transaction.commit()

    # assert
    assert result.status == TransactionImportStatus.CANCELLED
    await db.refresh(import_db)
    stored = await get_import(db=db, user_id=import_user_id, import_id=import_db.id)
    assert stored.status == TransactionImportStatus.CANCELLED
    with pytest.raises(EntityNotFound):
        await get_current(db=db, user_id=import_user_id)


@pytest.mark.parametrize("operation", [get_import, get_rows, get_report, discard, start_preview, start_apply])
async def test_import_endpoints_scope_access_to_owner(db, db_transaction, import_user_id, operation):
    # arrange
    import_db = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )
    kwargs = {"request": TransactionImportRowsRequest()} if operation is get_rows else {}

    # act / assert
    with pytest.raises(EntityNotFound):
        await operation(db=db_transaction, user_id=uuid4(), import_id=import_db.id, **kwargs)


async def test_concurrent_first_uploads_leave_one_open_import(db, db_transaction, other_db_transaction, import_user_id):
    # arrange
    content = (",".join(IMPORT_COLUMN_HEADERS.values()) + "\n").encode()
    first_file = UploadFile(file=BytesIO(content), filename="first.csv")
    second_file = UploadFile(file=BytesIO(content), filename="second.csv")
    async with asyncio.TaskGroup() as tasks:
        first = tasks.create_task(upload(db=db_transaction, user_id=import_user_id, file=first_file))
        second = tasks.create_task(upload(db=other_db_transaction, user_id=import_user_id, file=second_file))
        done, _ = await asyncio.wait((first, second), return_when=asyncio.FIRST_COMPLETED)
        if first in done:
            await db_transaction.commit()
            await second
            await other_db_transaction.commit()
        else:
            await other_db_transaction.commit()
            await first
            await db_transaction.commit()

    # assert
    current = await get_current(db=db, user_id=import_user_id)
    assert current.id in {first.result().id, second.result().id}
    previous = first.result() if second.result().id == current.id else second.result()
    stored = await get_import(db=db, user_id=import_user_id, import_id=previous.id)
    assert stored.status == TransactionImportStatus.CANCELLED


@pytest.mark.parametrize(
    ("assigned_rows", "last_account", "expected_issue", "expected_error"),
    [
        ([2, 3], None, ImportMatchIssue.UNASSIGNED, ImportMatchIssue.UNASSIGNED),
        (None, None, None, ImportRowErrorCode.SAME_ACCOUNT),
        ([2, 3], "second", None, None),
    ],
)
async def test_save_decisions_resolves_rows_recomputes_duplicates_and_clears_preview(
    db, db_transaction, import_user_id, assigned_rows, last_account, expected_issue, expected_error
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    first, second = await account_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "user_id": import_user_id,
                "name": "First card",
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "EUR",
            },
            {
                "user_id": import_user_id,
                "name": "Second card",
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "EUR",
            },
        ],
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "preview": {"row_count": 3},
        },
    )
    rows = {"import_id": imported.id, "transaction_date": date(2025, 3, 1), "currency": "EUR", "errors": []}
    await transaction_import_row_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {**rows, "row_number": 2, "transaction_type": TransactionType.ADJUSTMENT, "amount": Decimal(-5)},
            {**rows, "row_number": 3, "transaction_type": TransactionType.ADJUSTMENT, "amount": Decimal(-5)},
            {
                **rows,
                "row_number": 4,
                "transaction_type": TransactionType.TRANSFER,
                "amount": Decimal(5),
                "to_name": first.name,
                "to_currency": "EUR",
            },
        ],
    )
    selection = ImportEntityDecision(
        kind=ImportEntityKind.MONEY_ACCOUNT,
        name=None,
        currency="EUR",
        row_numbers=assigned_rows,
        action=ImportEntityAction.USE_EXISTING,
        entity_id=first.id,
    )
    entities = [selection]
    if last_account == "second":
        entities.append(selection.model_copy(update={"entity_id": second.id, "row_numbers": [4]}))

    # act
    saved = await save_decisions(
        db=db_transaction,
        user_id=import_user_id,
        import_id=imported.id,
        request=ImportDecisionsRequest(entities=entities, duplicates=[]),
    )
    await db_transaction.commit()

    # assert
    assert saved.entities[0].issue == expected_issue
    assert saved.entities[0].decisions == entities
    assert saved.is_ready_for_preview == (expected_error is None)
    assert saved.error_row_count == int(expected_error is not None)
    assert (saved.duplicate_row_count, saved.undecided_duplicate_count) == (0, 0)
    await db.refresh(imported)
    assert imported.preview is None
    assert imported.decisions["duplicates"] == []
    stored_repeat = await transaction_import_row_crud.get(db=db, import_id=imported.id, row_number=3)
    assert (stored_repeat.duplicate_transaction_id, stored_repeat.is_kept) == (None, None)
    stored_transfer = await transaction_import_row_crud.get(db=db, import_id=imported.id, row_number=4)
    assert [error["code"] for error in stored_transfer.errors] == ([expected_error] if expected_error else [])


@pytest.mark.parametrize("is_target", [True, False])
async def test_save_decisions_applies_a_duplicate_choice_only_to_its_target(
    db, db_transaction, import_user_id, is_target
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    card, equity = await account_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "user_id": import_user_id,
                "name": "Card",
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "EUR",
            },
            {"user_id": import_user_id, "name": "Adjustments", "kind": AccountKind.EQUITY},
        ],
    )
    adjustment = await transaction_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "transaction_type": TransactionType.ADJUSTMENT,
            "transaction_date": date(2025, 3, 1),
            "base_currency_amount": Decimal(5),
        },
    )
    await posting_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "transaction_id": adjustment.id,
                "account_id": account_id,
                "amount": Decimal(amount),
                "currency": "EUR",
                "base_amount": Decimal(amount),
            }
            for account_id, amount in ((card.id, -5), (equity.id, 5))
        ],
    )
    selection = ImportEntityDecision(
        kind=ImportEntityKind.MONEY_ACCOUNT,
        name=None,
        currency="EUR",
        row_numbers=[2],
        action=ImportEntityAction.USE_EXISTING,
        entity_id=card.id,
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.ADJUSTMENT,
            "transaction_date": date(2025, 3, 1),
            "currency": "EUR",
            "amount": Decimal(-5),
            "errors": [],
        },
    )
    decision = ImportDuplicateDecision(
        row_number=2, duplicate_transaction_id=adjustment.id if is_target else uuid4(), is_kept=False
    )

    # act
    saved = await save_decisions(
        db=db_transaction,
        user_id=import_user_id,
        import_id=imported.id,
        request=ImportDecisionsRequest(entities=[selection], duplicates=[decision]),
    )
    await db_transaction.commit()

    # assert
    assert saved.duplicate_row_count == 1
    assert saved.undecided_duplicate_count == int(not is_target)
    stored_row = await transaction_import_row_crud.get(db=db, import_id=imported.id, row_number=2)
    assert (stored_row.duplicate_transaction_id, stored_row.is_kept) == (adjustment.id, False if is_target else None)
    await db.refresh(imported)
    assert imported.decisions["duplicates"] == ([decision.model_dump(mode="json")] if is_target else [])


@pytest.mark.parametrize(
    ("amounts", "is_duplicate"),
    [
        ("5,EUR,,", True),
        ("5,USD,,", False),
        # paid in USD from the file's spending account, bought for the EUR the ledger's category holds
        ("0.06,USD,5,EUR", True),
        ("5,EUR,0.06,USD", False),
    ],
)
async def test_upload_matches_expenses_of_a_new_account_by_the_purchase_amount_and_currency(
    db, db_transaction, import_user_id, amounts, is_duplicate
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    card, food = await account_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "user_id": import_user_id,
                "name": "Card",
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "EUR",
            },
            {
                "user_id": import_user_id,
                "name": "Food",
                "kind": AccountKind.EXPENSE,
                "classification_id": import_user_types[ClassificationKind.EXPENSE_CATEGORY],
                "category_purpose": CategoryPurpose.PERSONAL,
            },
        ],
    )
    location = await location_crud.create(db=db, commit=True, obj_in={"user_id": import_user_id, "name": "No location"})
    expense = await transaction_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "transaction_type": TransactionType.EXPENSE,
            "transaction_date": date(2025, 3, 1),
            "base_currency_amount": None,
            "location_id": location.id,
        },
    )
    await posting_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "transaction_id": expense.id,
                "account_id": account_id,
                "amount": Decimal(amount),
                "currency": "EUR",
                "base_amount": None,
            }
            for account_id, amount in ((card.id, -5), (food.id, 5))
        ],
    )
    # the spending account of the file is not in the ledger, so the import plans to create it
    content = (
        ",".join(IMPORT_COLUMN_HEADERS.values()) + "\n"
        f"Expense,2025-03-01,Spending,Food,{amounts},,,,\n"
        f"Expense,2025-03-01,Spending,Food,{amounts},,,,\n"
    ).encode()

    # act
    imported = await upload(
        db=db_transaction, user_id=import_user_id, file=UploadFile(file=BytesIO(content), filename="log.csv")
    )
    await db_transaction.commit()

    # assert
    stored = await transaction_import_row_crud.get_rows(db=db, import_id=imported.id)
    assert [row.duplicate_transaction_id for row in stored] == ([expense.id, None] if is_duplicate else [None, None])


@pytest.mark.parametrize("transaction_type", [TransactionType.EXPENSE, TransactionType.INCOME])
async def test_upload_gives_a_ledger_transaction_to_the_row_of_a_known_account_before_a_new_one(
    db, db_transaction, import_user_id, transaction_type
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    card, food, salary = await account_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "user_id": import_user_id,
                "name": "Card",
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "USD",
            },
            {
                "user_id": import_user_id,
                "name": "Food",
                "kind": AccountKind.EXPENSE,
                "classification_id": import_user_types[ClassificationKind.EXPENSE_CATEGORY],
                "category_purpose": CategoryPurpose.PERSONAL,
            },
            {"user_id": import_user_id, "name": "Salary", "kind": AccountKind.INCOME},
        ],
    )
    location = await location_crud.create(db=db, commit=True, obj_in={"user_id": import_user_id, "name": "No location"})
    is_expense = transaction_type == TransactionType.EXPENSE
    transaction = await transaction_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "transaction_type": transaction_type,
            "transaction_date": date(2025, 3, 1),
            "base_currency_amount": Decimal(5),
            "location_id": location.id if is_expense else None,
            "income_period": None if is_expense else date(2025, 3, 1),
        },
    )
    debit_id, credit_id = (card.id, food.id) if is_expense else (salary.id, card.id)
    await posting_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "transaction_id": transaction.id,
                "account_id": account_id,
                "amount": Decimal(amount),
                "currency": "USD",
                "base_amount": Decimal(amount),
            }
            for account_id, amount in ((debit_id, -5), (credit_id, 5))
        ],
    )
    # the new account comes first in the file, the known one second
    if is_expense:
        lines = "Expense,2025-03-01,Spending,Food,5,USD,,,,,,\nExpense,2025-03-01,Card,Food,5,USD,,,,,,\n"
    else:
        lines = "Income,2025-03-01,Salary,Spending,5,USD,,USD,,2025-03,,\nIncome,2025-03-01,Salary,Card,5,USD,,USD,,2025-03,,\n"
    content = (",".join(IMPORT_COLUMN_HEADERS.values()) + "\n" + lines).encode()

    # act
    imported = await upload(
        db=db_transaction, user_id=import_user_id, file=UploadFile(file=BytesIO(content), filename="log.csv")
    )
    await db_transaction.commit()

    # assert
    stored = await transaction_import_row_crud.get_rows(db=db, import_id=imported.id)
    assert [row.duplicate_transaction_id for row in stored] == [None, transaction.id]


async def test_revised_upload_matches_newest_active_owned_transaction_and_preserves_adjustment_sign(
    db, db_transaction, import_user_id
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    card, category, equity = await account_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "user_id": import_user_id,
                "name": "Card",
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "EUR",
            },
            {
                "user_id": import_user_id,
                "name": "Food",
                "kind": AccountKind.EXPENSE,
                "classification_id": import_user_types[ClassificationKind.EXPENSE_CATEGORY],
                "category_purpose": CategoryPurpose.PERSONAL,
            },
            {"user_id": import_user_id, "name": "Adjustments", "kind": AccountKind.EQUITY},
        ],
    )
    location = await location_crud.create(db=db, commit=True, obj_in={"user_id": import_user_id, "name": "No location"})
    expense_fields = {
        "user_id": import_user_id,
        "transaction_type": TransactionType.EXPENSE,
        "base_currency_amount": None,
        "location_id": location.id,
    }
    older_expense, newest_expense, deleted, foreign, adjustment = await transaction_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {**expense_fields, "transaction_date": date(2025, 3, 1)},
            {**expense_fields, "transaction_date": date(2025, 3, 1)},
            {**expense_fields, "transaction_date": date(2025, 3, 2), "status": EntityStatusType.DELETED},
            {**expense_fields, "transaction_date": date(2025, 3, 3), "user_id": uuid4()},
            {
                "user_id": import_user_id,
                "transaction_type": TransactionType.ADJUSTMENT,
                "transaction_date": date(2025, 3, 4),
                "base_currency_amount": Decimal(5),
            },
        ],
    )
    await posting_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "transaction_id": transaction.id,
                "account_id": account_id,
                "amount": Decimal(amount),
                "currency": "EUR",
                "base_amount": None,
            }
            for transaction in (older_expense, newest_expense, deleted, foreign)
            for account_id, amount in ((card.id, -5), (category.id, 5))
        ]
        + [
            {
                "transaction_id": adjustment.id,
                "account_id": account_id,
                "amount": Decimal(amount),
                "currency": "EUR",
                "base_amount": Decimal(amount),
            }
            for account_id, amount in ((equity.id, -5), (card.id, 5))
        ],
    )
    content = (
        ",".join(IMPORT_COLUMN_HEADERS.values()) + "\n"
        "Expense,2025-03-01,Card,Food,5,EUR,,,,,,Revised comment\n"
        "Expense,2025-03-02,Card,Food,5,EUR,,,,,,\n"
        "Expense,2025-03-03,Card,Food,5,EUR,,,,,,\n"
        "Adjustment,2025-03-04,Card,,5,EUR,,,,,,\n"
        "Adjustment,2025-03-04,Card,,-5,EUR,,,,,,\n"
    ).encode()

    # act
    imported = await upload(
        db=db_transaction, user_id=import_user_id, file=UploadFile(file=BytesIO(content), filename="revised.csv")
    )
    await db_transaction.commit()

    # assert
    assert (imported.duplicate_row_count, imported.undecided_duplicate_count) == (2, 2)
    stored = await transaction_import_row_crud.get_rows(db=db, import_id=imported.id)
    assert [(row.row_number, row.duplicate_transaction_id, row.is_kept) for row in stored] == [
        (2, newest_expense.id, None),
        (3, None, None),
        (4, None, None),
        (5, adjustment.id, None),
        (6, None, None),
    ]


@pytest.mark.parametrize("invalid_account", ["other owner", "wrong currency", "equity", "deleted"])
async def test_save_decisions_rejects_invalid_existing_accounts(db, db_transaction, import_user_id, invalid_account):
    # arrange
    other_user_db = await user_crud.create(
        db=db, obj_in=UserCreate(username="other", registration_provider=ProviderType.TELEGRAM), commit=True
    )
    owner_id: UUID = other_user_db.id if invalid_account == "other owner" else import_user_id
    owner_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=owner_id)
    await db.commit()
    is_equity: bool = invalid_account == "equity"
    account = await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": owner_id,
            "name": "Alternate",
            "kind": AccountKind.EQUITY if is_equity else AccountKind.ASSET,
            "classification_id": None if is_equity else owner_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": {"wrong currency": "USD", "equity": None}.get(invalid_account, "EUR"),
            "status": EntityStatusType.DELETED if invalid_account == "deleted" else EntityStatusType.ACTIVE,
        },
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.ADJUSTMENT,
            "transaction_date": date(2025, 3, 1),
            "currency": "EUR",
            "from_name": "Card",
            "amount": Decimal(-5),
            "errors": [],
        },
    )
    request = ImportDecisionsRequest(
        entities=[
            ImportEntityDecision(
                kind=ImportEntityKind.MONEY_ACCOUNT,
                name="Card",
                currency="EUR",
                action=ImportEntityAction.USE_EXISTING,
                entity_id=account.id,
            )
        ],
        duplicates=[],
    )

    # act / assert
    with pytest.raises(ImportDecisionsInvalid):
        await save_decisions(db=db_transaction, user_id=import_user_id, import_id=imported.id, request=request)

    # assert
    await db.refresh(imported)
    assert imported.decisions is None


async def test_save_decisions_rejects_cancelled_import(db, db_transaction, import_user_id):
    # arrange
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.CANCELLED,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )

    # act / assert
    with pytest.raises(ImportInProgress):
        await save_decisions(
            db=db_transaction,
            user_id=import_user_id,
            import_id=imported.id,
            request=ImportDecisionsRequest(entities=[], duplicates=[]),
        )


@pytest.mark.parametrize(
    ("name", "has_unknown_classification", "is_valid"),
    [("Cash", False, True), ("Cash", True, False), ("Cash\x00", False, False)],
)
async def test_create_decisions_validate_account_fields_and_can_plan_a_new_entity(
    db, db_transaction, import_user_id, name, has_unknown_classification, is_valid
):
    # arrange
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "preview": {"row_count": 2},
        },
    )
    await transaction_import_row_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "import_id": imported.id,
                "row_number": row_number,
                "transaction_type": TransactionType.ADJUSTMENT,
                "transaction_date": date(2025, 3, 1),
                "currency": "EUR",
                "from_name": from_name,
                "amount": Decimal(-5),
                "errors": [],
            }
            for row_number, from_name in ((2, "Card"), (3, "Cash"))
        ],
    )
    new_account = ImportEntityDecision(
        kind=ImportEntityKind.MONEY_ACCOUNT,
        name="Card",
        currency="EUR",
        action=ImportEntityAction.CREATE,
        new_entity=ImportNewEntity(
            name=name,
            currency="EUR",
            classification_id=uuid4() if has_unknown_classification else None,
        ),
    )
    request = ImportDecisionsRequest(entities=[new_account], duplicates=[])
    if not is_valid:
        # act / assert
        with pytest.raises(ImportDecisionsInvalid):
            await save_decisions(db=db_transaction, user_id=import_user_id, import_id=imported.id, request=request)

        await db.refresh(imported)
        assert imported.decisions is None
        assert imported.preview == {"row_count": 2}
        return

    # act
    saved = await save_decisions(db=db_transaction, user_id=import_user_id, import_id=imported.id, request=request)
    await db_transaction.commit()

    # assert
    assert saved.entities[0].decisions == [new_account]
    assert (saved.duplicate_row_count, saved.undecided_duplicate_count) == (0, 0)
    await db.refresh(imported)
    assert imported.decisions == {**request.model_dump(mode="json"), "balances": []}
    assert await account_crud.get_user_accounts(db=db, user_id=import_user_id) == []


@pytest.mark.parametrize(("is_duplicate", "expected_rows"), [(True, [2]), (False, [3, 4])])
async def test_get_rows_filters_duplicates_matching_each_ledger_transaction_once(
    db, import_user_id, is_duplicate, expected_rows
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    card, equity = await account_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "user_id": import_user_id,
                "name": "Card",
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "EUR",
            },
            {"user_id": import_user_id, "name": "Adjustments", "kind": AccountKind.EQUITY},
        ],
    )
    adjustment = await transaction_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "transaction_type": TransactionType.ADJUSTMENT,
            "transaction_date": date(2025, 3, 1),
            "base_currency_amount": Decimal(5),
        },
    )
    await posting_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "transaction_id": adjustment.id,
                "account_id": account_id,
                "amount": Decimal(amount),
                "currency": "EUR",
                "base_amount": Decimal(amount),
            }
            for account_id, amount in ((card.id, -5), (equity.id, 5))
        ],
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )
    await transaction_import_row_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "import_id": imported.id,
                "row_number": number,
                "transaction_type": TransactionType.ADJUSTMENT,
                "transaction_date": date(2025, 3, 1),
                "currency": "EUR",
                "from_name": "Card",
                "amount": Decimal(amount),
                "errors": [],
            }
            for number, amount in ((2, -5), (3, -5), (4, 5))
        ],
    )

    # act
    page = await get_rows(
        db=db,
        user_id=import_user_id,
        import_id=imported.id,
        request=TransactionImportRowsRequest(is_duplicate=is_duplicate),
    )

    # assert
    assert [row.row_number for row in page.items] == expected_rows


@pytest.mark.parametrize(
    ("entity_kind", "entity_name", "entity_currency", "expected_rows"),
    [
        (ImportEntityKind.MONEY_ACCOUNT, None, "EUR", [2, 5]),
        (ImportEntityKind.MONEY_ACCOUNT, None, "USD", [4]),
        (ImportEntityKind.MONEY_ACCOUNT, " card ", None, [3, 5]),
        (ImportEntityKind.CATEGORY, "Food", None, [2, 3, 4]),
        (ImportEntityKind.MONEY_ACCOUNT, "Cash", None, []),
        (None, "Card", "EUR", [2, 3, 4, 5]),
    ],
)
async def test_get_rows_filters_entity_group(
    db, import_user_id, entity_kind, entity_name, entity_currency, expected_rows
):
    # arrange
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )
    await transaction_import_row_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "import_id": imported.id,
                "row_number": number,
                "transaction_type": TransactionType.EXPENSE,
                "transaction_date": date(2025, 3, number),
                "currency": currency,
                "from_name": from_name,
                "to_name": "Food",
                "amount": Decimal(5),
                "errors": [],
            }
            for number, from_name, currency in ((2, None, "EUR"), (3, "Card", "EUR"), (4, None, "USD"))
        ]
        + [
            {
                "import_id": imported.id,
                "row_number": 5,
                "transaction_type": TransactionType.TRANSFER,
                "transaction_date": date(2025, 3, 5),
                "currency": "EUR",
                "from_name": None,
                "to_name": "Card",
                "to_currency": "EUR",
                "amount": Decimal(5),
                "errors": [],
            }
        ],
    )

    # act
    page = await get_rows(
        db=db,
        user_id=import_user_id,
        import_id=imported.id,
        request=TransactionImportRowsRequest(
            entity_kind=entity_kind, entity_name=entity_name, entity_currency=entity_currency
        ),
    )

    # assert
    assert [row.row_number for row in page.items] == expected_rows
    assert page.total == len(expected_rows)


@pytest.mark.parametrize("assign_destination", [True, False])
async def test_save_decisions_assigns_same_currency_transfer_sides_independently(
    db, db_transaction, import_user_id, assign_destination
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    card, cash = await account_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "user_id": import_user_id,
                "name": "Card",
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "EUR",
            },
            {
                "user_id": import_user_id,
                "name": "Cash",
                "kind": AccountKind.ASSET,
                "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
                "currency": "EUR",
            },
        ],
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 14,
            "transaction_type": TransactionType.TRANSFER,
            "transaction_date": date(2025, 3, 1),
            "currency": "EUR",
            "to_currency": "EUR",
            "amount": Decimal(50),
            "errors": [],
        },
    )
    entities = [
        ImportEntityDecision(
            kind=ImportEntityKind.MONEY_ACCOUNT,
            name=None,
            currency="EUR",
            row_numbers=[14],
            column=ImportColumn.FROM,
            action=ImportEntityAction.USE_EXISTING,
            entity_id=card.id,
        ),
    ]
    if assign_destination:
        entities.append(
            ImportEntityDecision(
                kind=ImportEntityKind.MONEY_ACCOUNT,
                name=None,
                currency="EUR",
                row_numbers=[14],
                column=ImportColumn.TO,
                action=ImportEntityAction.USE_EXISTING,
                entity_id=cash.id,
            )
        )

    # act
    saved = await save_decisions(
        db=db_transaction,
        user_id=import_user_id,
        import_id=imported.id,
        request=ImportDecisionsRequest(entities=entities, duplicates=[]),
    )
    await db_transaction.commit()

    # assert
    (group,) = saved.entities
    assert (group.currency, group.row_count, group.decisions) == ("EUR", 1, entities)
    assert group.issue == (None if assign_destination else ImportMatchIssue.UNASSIGNED)
    assert saved.is_ready_for_preview == assign_destination
    assert saved.error_row_count == int(not assign_destination)
    await db.refresh(imported)
    assert imported.decisions["entities"] == [decision.model_dump(mode="json") for decision in entities]
    row = await transaction_import_row_crud.get(db=db, import_id=imported.id, row_number=14)
    assert [(error["column"], error["code"]) for error in row.errors] == (
        [] if assign_destination else [(ImportColumn.TO, ImportMatchIssue.UNASSIGNED)]
    )


async def test_start_preview_moves_review_to_previewing_once(db, db_transaction, other_db_transaction, import_user_id):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "failure": PREVIEW_FAILURE,
        },
    )
    await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "name": "Wallet",
            "kind": AccountKind.ASSET,
            "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": "USD",
        },
    )
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.ADJUSTMENT,
            "transaction_date": date(2025, 3, 1),
            "from_name": "Wallet",
            "amount": Decimal(5),
            "currency": "USD",
            "errors": [],
        },
    )

    # act
    started = await start_preview(db=db_transaction, user_id=import_user_id, import_id=imported.id)
    await db_transaction.commit()

    # assert
    assert (started.status, started.is_ready_for_preview, started.failure) == (
        TransactionImportStatus.PREVIEWING,
        False,
        None,
    )
    with pytest.raises(ImportInProgress):
        await start_preview(db=other_db_transaction, user_id=import_user_id, import_id=imported.id)


@pytest.mark.parametrize(
    ("status", "row_errors", "expected_exception"),
    [
        (
            TransactionImportStatus.REVIEW,
            [{"column": "DATE", "code": "INVALID_DATE", "message": "Date is invalid"}],
            ImportNotReady,
        ),
        (TransactionImportStatus.CANCELLED, [], ImportInProgress),
    ],
)
async def test_start_preview_refuses_an_import_that_is_not_ready(
    db, db_transaction, import_user_id, status, row_errors, expected_exception
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": status,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )
    await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "name": "Wallet",
            "kind": AccountKind.ASSET,
            "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": "USD",
        },
    )
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.ADJUSTMENT,
            "from_name": "Wallet",
            "amount": Decimal(5),
            "currency": "USD",
            "errors": [{**error, "correction": None} for error in row_errors],
        },
    )

    # act / assert
    with pytest.raises(expected_exception):
        await start_preview(db=db_transaction, user_id=import_user_id, import_id=imported.id)

    await db.refresh(imported)
    assert imported.status == status


async def test_run_preview_stores_the_effect_and_writes_nothing(
    db, db_transaction_factory, import_user_id, monkeypatch
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    wallet = await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "name": "Wallet",
            "kind": AccountKind.ASSET,
            "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": "USD",
            "balance": Decimal(100),
            "base_balance": Decimal(100),
        },
    )
    await account_crud.create(
        db=db, commit=True, obj_in={"user_id": import_user_id, "name": "Adjustments", "kind": AccountKind.EQUITY}
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.PREVIEWING,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "decisions": {"entities": [], "duplicates": []},
        },
    )
    adjustment = {
        "import_id": imported.id,
        "transaction_type": TransactionType.ADJUSTMENT,
        "transaction_date": date(2025, 3, 1),
        "from_name": "Wallet",
        "amount": Decimal(50),
        "currency": "USD",
        "errors": [],
    }
    expense = {
        "import_id": imported.id,
        "transaction_type": TransactionType.EXPENSE,
        "transaction_date": date(2025, 3, 2),
        "from_name": "Wallet",
        "to_name": "Food",
        "currency": "USD",
        "to_currency": "USD",
        "errors": [],
    }
    transfer = {"import_id": imported.id, "transaction_type": TransactionType.TRANSFER, "errors": []}
    await transaction_import_row_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {**adjustment, "row_number": 2},
            {**expense, "row_number": 3, "amount": Decimal(20), "to_amount": Decimal(20)},
            {
                **transfer,
                "row_number": 4,
                "transaction_date": date(2025, 3, 3),
                "from_name": "Wallet",
                "to_name": "Revolut",
                "amount": Decimal(20),
                "currency": "USD",
                "to_amount": Decimal(18),
                "to_currency": "EUR",
            },
            # 9 of the 18 EUR bought for 20 USD are worth 10 USD, not the 99 the file says
            {
                **transfer,
                "row_number": 7,
                "transaction_date": date(2025, 3, 4),
                "from_name": "Revolut",
                "to_name": "Wallet",
                "amount": Decimal(9),
                "currency": "EUR",
                "to_amount": Decimal(99),
                "to_currency": "USD",
            },
        ],
    )

    # act
    await run_preview(import_id=imported.id)

    # assert
    await db.refresh(imported)
    previewed = await get_import(db=db, user_id=import_user_id, import_id=imported.id)
    assert (previewed.status, previewed.failure, previewed.is_ready_for_preview) == (
        TransactionImportStatus.REVIEW,
        None,
        True,
    )
    preview = previewed.preview
    assert (
        preview.added_count,
        preview.skipped_count,
        preview.error_row_count,
        preview.created_entity_count,
        preview.import_errors,
    ) == (3, 0, 1, 3, [])
    assert [
        (
            balance.account_id,
            balance.name,
            balance.currency,
            balance.is_new,
            balance.balance_before,
            balance.balance_change,
            balance.balance_after,
            balance.base_currency_balance_before,
            balance.base_currency_balance_after,
            balance.estimated_base_balance_after,
        )
        for balance in preview.balances
    ] == [
        (None, "Revolut", "EUR", True, Decimal(0), Decimal(9), Decimal(9), Decimal(0), Decimal(10), None),
        (wallet.id, "Wallet", "USD", False, Decimal(100), Decimal(20), Decimal(120), Decimal(100), Decimal(120), None),
    ]
    rows = await get_rows(
        db=db, user_id=import_user_id, import_id=imported.id, request=TransactionImportRowsRequest(has_errors=True)
    )
    assert [(row.row_number, [(error.column, error.code) for error in row.errors]) for row in rows.items] == [
        (7, [(ImportColumn.TO_AMOUNT, ImportRowErrorCode.TO_AMOUNT_MISMATCH)]),
    ]
    assert rows.items[0].errors[0].correction == "10.00"
    assert await transaction_crud.get_batch(db=db, user_id=import_user_id) == []
    assert [account.name for account in await account_crud.get_user_accounts(db=db, user_id=import_user_id)] == [
        "Wallet",
        "Adjustments",
    ]
    await db.refresh(wallet)
    assert (wallet.balance, wallet.base_balance) == (Decimal(100), Decimal(100))
    assert await location_crud.get_user_locations(db=db, user_id=import_user_id) == []


async def test_run_preview_reports_a_change_to_a_deleted_account(
    db, db_transaction_factory, import_user_id, monkeypatch
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    card = await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "name": "Card",
            "kind": AccountKind.ASSET,
            "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": "EUR",
        },
    )
    wallet = await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "name": "Wallet",
            "kind": AccountKind.ASSET,
            "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": "USD",
        },
    )
    salary = await account_crud.create(
        db=db, commit=True, obj_in={"user_id": import_user_id, "name": "Salary", "kind": AccountKind.INCOME}
    )
    food = await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "name": "Food",
            "kind": AccountKind.EXPENSE,
            "classification_id": import_user_types[ClassificationKind.EXPENSE_CATEGORY],
            "category_purpose": CategoryPurpose.PERSONAL,
        },
    )
    shop = await location_crud.create(db=db, commit=True, obj_in={"user_id": import_user_id, "name": "Shop"})
    ledger = [
        (
            TransactionType.INCOME,
            MovementRequest(
                transaction_date=date(2025, 1, 1),
                from_account_id=salary.id,
                to_account_id=card.id,
                source_amount=Decimal(100),
                source_currency="USD",
                destination_amount=Decimal(100),
                destination_currency="EUR",
                income_period=date(2025, 1, 1),
            ),
        ),
        (
            TransactionType.TRANSFER,
            MovementRequest(
                transaction_date=date(2025, 1, 10),
                from_account_id=card.id,
                to_account_id=wallet.id,
                source_amount=Decimal(50),
                source_currency="EUR",
                destination_currency="USD",
            ),
        ),
        (
            TransactionType.EXPENSE,
            MovementRequest(
                transaction_date=date(2025, 1, 15),
                from_account_id=wallet.id,
                to_account_id=food.id,
                source_amount=Decimal(50),
                source_currency="USD",
                destination_amount=Decimal(50),
                destination_currency="USD",
                location_id=shop.id,
            ),
        ),
    ]
    for transaction_type, request in ledger:
        async with db_transaction_factory.begin() as session:
            await get_processor(db=session, user_id=import_user_id, transaction_type=transaction_type).create(
                data=request
            )

    await account_crud.update_api(db=db, db_obj=wallet, obj_in={"status": EntityStatusType.DELETED}, commit=True)
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.PREVIEWING,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )
    # a back-dated income changes the rate the transfer to the deleted Wallet was valued at
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.INCOME,
            "transaction_date": date(2025, 1, 5),
            "from_name": "Salary",
            "to_name": "Card",
            "amount": Decimal(300),
            "currency": "USD",
            "to_amount": Decimal(100),
            "to_currency": "EUR",
            "income_period": date(2025, 1, 1),
            "errors": [],
        },
    )

    # act
    await run_preview(import_id=imported.id)

    # assert
    await db.refresh(imported)
    previewed = await get_import(db=db, user_id=import_user_id, import_id=imported.id)
    assert previewed.preview.import_errors == [
        ImportProblem(
            code=ErrorCodeType.DELETED_ACCOUNT_TRANSACTION_FORBIDDEN,
            message="The import changes the balance of the deleted account Wallet. Restore it to import these rows.",
            account_id=wallet.id,
        )
    ]
    assert (previewed.preview.added_count, previewed.preview.error_row_count) == (1, 0)
    assert len(await transaction_crud.get_batch(db=db, user_id=import_user_id)) == 3


async def test_run_preview_reports_a_recalculation_that_needs_a_missing_equity_account(
    db, db_transaction_factory, import_user_id, monkeypatch
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    wallet = await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "name": "Wallet",
            "kind": AccountKind.ASSET,
            "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": "USD",
            "balance": Decimal(1000),
            "base_balance": Decimal(1000),
        },
    )
    card = await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "name": "Card",
            "kind": AccountKind.ASSET,
            "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": "EUR",
        },
    )
    equity = await account_crud.create(
        db=db, commit=True, obj_in={"user_id": import_user_id, "name": "Adjustments", "kind": AccountKind.EQUITY}
    )
    async with db_transaction_factory.begin() as session:
        await get_processor(db=session, user_id=import_user_id, transaction_type=TransactionType.ADJUSTMENT).create(
            data=AdjustmentCreate(
                account_id=card.id,
                transaction_date=date(2025, 1, 1),
                amount=Decimal(-600),
                base_currency_amount=Decimal(660),
            )
        )

    await account_crud.update_api(db=db, db_obj=equity, obj_in={"status": EntityStatusType.DELETED}, commit=True)
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.PREVIEWING,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )
    # repaying a debt valued at 660 USD with 650 USD leaves an exchange difference for the EQUITY account
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.TRANSFER,
            "transaction_date": date(2025, 1, 5),
            "from_name": "Wallet",
            "to_name": "Card",
            "amount": Decimal(650),
            "currency": "USD",
            "to_amount": Decimal(600),
            "to_currency": "EUR",
            "errors": [],
        },
    )

    # act
    await run_preview(import_id=imported.id)

    # assert
    await db.refresh(imported)
    previewed = await get_import(db=db, user_id=import_user_id, import_id=imported.id)
    assert (previewed.status, previewed.failure) == (TransactionImportStatus.REVIEW, None)
    assert [(problem.code, problem.account_id) for problem in previewed.preview.import_errors] == [
        (ErrorCodeType.ENTITY_NOT_FOUND, None)
    ]
    await db.refresh(wallet)
    assert (wallet.balance, wallet.base_balance) == (Decimal(1000), Decimal(1000))


async def test_run_preview_stores_failure_when_the_run_fails(db, db_transaction_factory, monkeypatch):
    # arrange
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    user = await user_crud.create(
        db=db, commit=True, obj_in=UserCreate(username="no-currency", registration_provider=ProviderType.TELEGRAM)
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": user.id,
            "status": TransactionImportStatus.PREVIEWING,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )

    # act
    await run_preview(import_id=imported.id)

    # assert
    await db.refresh(imported)
    assert (imported.status, imported.preview, imported.failure) == (
        TransactionImportStatus.REVIEW,
        None,
        PREVIEW_FAILURE,
    )


async def test_recover_interrupted_returns_running_imports_to_review(
    db, db_transaction_factory, import_user_id, monkeypatch
):
    # arrange
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    other_user = await user_crud.create(
        db=db, commit=True, obj_in=UserCreate(username="other-importer", registration_provider=ProviderType.TELEGRAM)
    )
    applying_user = await user_crud.create(
        db=db, commit=True, obj_in=UserCreate(username="applying-user", registration_provider=ProviderType.TELEGRAM)
    )
    imports = {"user_id": import_user_id, "file_name": "bank.csv", "file_format": "CSV", "ignored_columns": []}
    running, reviewed, applying = await transaction_import_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {**imports, "status": TransactionImportStatus.PREVIEWING, "file_hash": "a" * 64},
            {**imports, "user_id": other_user.id, "status": TransactionImportStatus.REVIEW, "file_hash": "b" * 64},
            {**imports, "user_id": applying_user.id, "status": TransactionImportStatus.APPLYING, "file_hash": "c" * 64},
        ],
    )

    # act
    await recover_interrupted()

    # assert
    await db.refresh(running)
    await db.refresh(reviewed)
    await db.refresh(applying)
    assert (running.status, running.failure) == (TransactionImportStatus.REVIEW, PREVIEW_INTERRUPTED)
    assert (reviewed.status, reviewed.failure) == (TransactionImportStatus.REVIEW, None)
    assert (applying.status, applying.failure) == (TransactionImportStatus.REVIEW, APPLY_INTERRUPTED)


async def test_recover_interrupted_skips_an_unreachable_database(db, import_user_id, monkeypatch):
    # arrange
    unreachable = create_async_engine("postgresql+asyncpg://finance:finance@127.0.0.1:1/finance")
    monkeypatch.setattr(transaction_import_service, "session_maker", async_sessionmaker(unreachable))
    running = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.PREVIEWING,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )

    # act
    await recover_interrupted()

    # assert
    await db.refresh(running)
    assert (running.status, running.failure) == (TransactionImportStatus.PREVIEWING, None)
    await unreachable.dispose()


@pytest.mark.parametrize(
    ("status", "preview", "expected_status"),
    [
        (TransactionImportStatus.REVIEW, PREVIEW_OK, TransactionImportStatus.APPLYING),
        (TransactionImportStatus.APPLYING, PREVIEW_OK, TransactionImportStatus.APPLYING),
        (TransactionImportStatus.APPLIED, PREVIEW_OK, TransactionImportStatus.APPLIED),
    ],
)
async def test_start_apply_starts_once_and_answers_a_started_import_as_it_is(
    db, db_transaction, import_user_id, status, preview, expected_status
):
    # arrange
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": status,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "preview": preview,
            "failure": LEDGER_CHANGED,
        },
    )

    # act
    started = await start_apply(db=db_transaction, user_id=import_user_id, import_id=imported.id)
    await db_transaction.commit()

    # assert
    assert started.status == expected_status
    await db.refresh(imported)
    assert imported.status == expected_status
    assert imported.failure == (None if status == TransactionImportStatus.REVIEW else LEDGER_CHANGED)


@pytest.mark.parametrize(
    ("status", "preview", "expected_exception"),
    [
        (TransactionImportStatus.REVIEW, None, ImportNotReady),
        (TransactionImportStatus.REVIEW, {**PREVIEW_OK, "added_count": 0}, ImportNotReady),
        (TransactionImportStatus.REVIEW, {**PREVIEW_OK, "error_row_count": 1}, ImportNotReady),
        (
            TransactionImportStatus.REVIEW,
            {**PREVIEW_OK, "import_errors": [{"code": "ENTITY_NOT_FOUND", "message": "Not found", "account_id": None}]},
            ImportNotReady,
        ),
        # a preview stored before reconciliation has to run again
        (
            TransactionImportStatus.REVIEW,
            {key: value for key, value in PREVIEW_OK.items() if key not in {"adjustment_count", "adjustment_date"}},
            ImportNotReady,
        ),
        (TransactionImportStatus.PREVIEWING, PREVIEW_OK, ImportInProgress),
        (TransactionImportStatus.CANCELLED, PREVIEW_OK, ImportInProgress),
    ],
)
async def test_start_apply_refuses_an_import_without_a_clean_preview(
    db, db_transaction, import_user_id, status, preview, expected_exception
):
    # arrange
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": status,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "preview": preview,
        },
    )

    # act / assert
    with pytest.raises(expected_exception):
        await start_apply(db=db_transaction, user_id=import_user_id, import_id=imported.id)

    await db.refresh(imported)
    assert imported.status == status


@pytest.mark.parametrize("is_ledger_changed", [False, True])
async def test_run_apply_commits_the_confirmed_preview_or_returns_a_new_one(
    db, db_transaction_factory, import_user_id, monkeypatch, is_ledger_changed
):
    # arrange
    import_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=import_user_id
    )
    await db.commit()
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    wallet = await account_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "name": "Wallet",
            "kind": AccountKind.ASSET,
            "classification_id": import_user_types[ClassificationKind.MONEY_ACCOUNT],
            "currency": "USD",
            "balance": Decimal(100),
            "base_balance": Decimal(100),
        },
    )
    await account_crud.create(
        db=db, commit=True, obj_in={"user_id": import_user_id, "name": "Adjustments", "kind": AccountKind.EQUITY}
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.PREVIEWING,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )
    await transaction_import_row_crud.create_batch(
        db=db,
        commit=True,
        objs_in=[
            {
                "import_id": imported.id,
                "row_number": 2,
                "transaction_type": TransactionType.ADJUSTMENT,
                "transaction_date": date(2025, 3, 1),
                "from_name": "Wallet",
                "amount": Decimal(50),
                "currency": "USD",
                "errors": [],
            },
            {
                "import_id": imported.id,
                "row_number": 3,
                "transaction_type": TransactionType.EXPENSE,
                "transaction_date": date(2025, 3, 2),
                "from_name": "Wallet",
                "to_name": "Food",
                "amount": Decimal(20),
                "currency": "USD",
                "to_amount": Decimal(20),
                "to_currency": "USD",
                "errors": [],
            },
        ],
    )
    await run_preview(import_id=imported.id)
    if is_ledger_changed:
        # an adjustment of the user after the preview changes Wallet's balance before the import
        async with db_transaction_factory.begin() as session:
            await get_processor(db=session, user_id=import_user_id, transaction_type=TransactionType.ADJUSTMENT).create(
                data=AdjustmentCreate(account_id=wallet.id, transaction_date=date(2025, 2, 1), amount=Decimal(10))
            )

    await transaction_import_crud.update_orm(
        db=db, commit=True, obj_in={"status": TransactionImportStatus.APPLYING}, id=imported.id
    )

    # act
    await run_apply(import_id=imported.id)

    # assert
    await db.refresh(imported)
    applied = await get_import(db=db, user_id=import_user_id, import_id=imported.id)
    imported_transactions = await transaction_crud.get_batch(db=db, import_id=imported.id)
    await db.refresh(wallet)
    if is_ledger_changed:
        assert (applied.status, applied.failure, applied.result) == (
            TransactionImportStatus.REVIEW,
            LEDGER_CHANGED,
            None,
        )
        assert [(balance.name, balance.balance_before) for balance in applied.preview.balances] == [
            ("Wallet", Decimal(110))
        ]
        assert imported_transactions == []
        assert (wallet.balance, wallet.base_balance) == (Decimal(110), Decimal(110))
        return

    assert (applied.status, applied.failure) == (TransactionImportStatus.APPLIED, None)
    assert (
        applied.result.transaction_count,
        applied.result.created_entity_count,
        applied.result.date_from,
        applied.result.date_to,
    ) == (2, 2, date(2025, 3, 1), date(2025, 3, 2))
    assert sorted(transaction.transaction_type for transaction in imported_transactions) == [
        TransactionType.ADJUSTMENT,
        TransactionType.EXPENSE,
    ]
    assert (wallet.balance, wallet.base_balance) == (Decimal(130), Decimal(130))
    assert [location.name for location in await location_crud.get_user_locations(db=db, user_id=import_user_id)] == [
        "No location"
    ]


async def test_run_apply_leaves_an_applied_import_alone(db, db_transaction_factory, import_user_id, monkeypatch):
    # arrange
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.APPLIED,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "preview": PREVIEW_OK,
        },
    )
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.ADJUSTMENT,
            "transaction_date": date(2025, 3, 1),
            "from_name": "Wallet",
            "amount": Decimal(50),
            "currency": "USD",
            "errors": [],
        },
    )

    # act
    await run_apply(import_id=imported.id)

    # assert
    await db.refresh(imported)
    assert (imported.status, imported.failure) == (TransactionImportStatus.APPLIED, None)
    assert await transaction_crud.get_batch(db=db, user_id=import_user_id) == []


async def test_run_apply_stores_failure_when_the_run_fails(db, db_transaction_factory, monkeypatch):
    # arrange
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    user = await user_crud.create(
        db=db, commit=True, obj_in=UserCreate(username="no-currency", registration_provider=ProviderType.TELEGRAM)
    )
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": user.id,
            "status": TransactionImportStatus.APPLYING,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "preview": PREVIEW_OK,
        },
    )

    # act
    await run_apply(import_id=imported.id)

    # assert
    await db.refresh(imported)
    assert (imported.status, imported.failure, imported.result) == (
        TransactionImportStatus.REVIEW,
        APPLY_FAILURE,
        None,
    )
    assert imported.preview == PREVIEW_OK


async def test_start_apply_refuses_an_import_whose_review_is_no_longer_clean(db, db_transaction, import_user_id):
    # arrange
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.REVIEW,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "preview": PREVIEW_OK,
        },
    )
    # the account the preview used is gone, so the row is unassigned again
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.ADJUSTMENT,
            "transaction_date": date(2025, 3, 1),
            "amount": Decimal(50),
            "currency": "USD",
            "errors": [],
        },
    )

    # act / assert
    with pytest.raises(ImportNotReady):
        await start_apply(db=db_transaction, user_id=import_user_id, import_id=imported.id)

    await db.refresh(imported)
    assert imported.status == TransactionImportStatus.REVIEW


async def test_run_apply_returns_an_import_whose_review_is_no_longer_clean(
    db, db_transaction_factory, import_user_id, monkeypatch
):
    # arrange
    monkeypatch.setattr(transaction_import_service, "session_maker", db_transaction_factory)
    imported = await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id,
            "status": TransactionImportStatus.APPLYING,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
            "preview": PREVIEW_OK,
        },
    )
    # the account the preview used is gone, so the row is unassigned again
    await transaction_import_row_crud.create(
        db=db,
        commit=True,
        obj_in={
            "import_id": imported.id,
            "row_number": 2,
            "transaction_type": TransactionType.ADJUSTMENT,
            "transaction_date": date(2025, 3, 1),
            "amount": Decimal(50),
            "currency": "USD",
            "errors": [],
        },
    )

    # act
    await run_apply(import_id=imported.id)

    # assert
    await db.refresh(imported)
    assert (imported.status, imported.preview, imported.failure) == (
        TransactionImportStatus.REVIEW,
        None,
        LEDGER_CHANGED,
    )
    assert await transaction_crud.get_batch(db=db, user_id=import_user_id) == []
