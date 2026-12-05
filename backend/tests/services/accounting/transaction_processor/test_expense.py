import asyncio
from copy import copy
from datetime import date
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from starlette import status

from app.configs.logging_settings import LogLevelType
from app.crud.accounting.account import account_crud
from app.crud.accounting.location import location_crud
from app.crud.accounting.transaction import transaction_crud
from app.crud.user.user import user_crud
from app.exceptions.forbidden_403 import (
    CurrencyMismatchException,
    DeletedAccountTransactionForbidden,
)
from app.exceptions.not_fount_404 import EntityNotFound
from app.exceptions.unprocessable_422 import (
    AccountKindMismatch,
    AmountPrecisionExceeded,
    BaseCurrencyAmountNotAllowed,
    FieldNotAllowed,
    FieldRequired,
)
from app.models.accounting.account import Account as AccountModel
from app.models.accounting.location import Location as LocationModel
from app.models.accounting.posting import Posting as PostingModel
from app.models.accounting.transaction import Transaction as TransactionModel
from app.schemas.accounting.account import Account, AccountCreate, AccountCreateRequest, AccountKind, CategoryPurpose
from app.schemas.accounting.classification import ClassificationKind
from app.schemas.accounting.location import LocationCreate
from app.schemas.accounting.posting import PostingCreate
from app.schemas.accounting.transaction import MovementRequest, Transaction, TransactionCreate, TransactionType
from app.schemas.base import EntityStatusType
from app.schemas.error_response import ErrorCodeType
from app.schemas.user.external_user import ProviderType
from app.schemas.user.user import User as UserModel, UserCreate
from app.services.accounting import account_service, classification_service
from app.services.accounting.transaction_processor import factory
from app.services.accounting.transaction_processor.base import TransactionProcessor


async def test_create_expense_ok(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Checking USD",
        "currency": "USD",
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)
    account_balance_before: Decimal = copy(account_db.balance)
    base_balance_before: Decimal = copy(account_db.base_balance)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="USD",
        destination_amount=Decimal("111"),
        destination_currency="RSD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.create(data=expense_create_data)
    await db_transaction.commit()

    # Assert
    assert transaction.transaction_type == TransactionType.EXPENSE
    assert transaction.transaction_date == expense_create_data.transaction_date
    assert transaction.comment is None
    assert transaction.base_currency_amount == Decimal("1")
    assert transaction.income_period is None
    assert [
        (posting.account.id, posting.amount, posting.currency, posting.base_amount) for posting in transaction.postings
    ] == [
        (account_db.id, Decimal("-1"), "USD", Decimal("-1")),
        (category_db.id, Decimal("111"), "RSD", Decimal("1")),
    ]
    assert transaction.postings[0].account.balance == Decimal("-1") != account_balance_before
    assert transaction.postings[0].account.base_balance == Decimal("-1")
    assert transaction.postings[0].account.base_currency_rate == Decimal("1")
    assert transaction.postings[1].account.kind == AccountKind.EXPENSE
    assert transaction.location.id == location_db.id

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 1
    assert transactions[0].location_id == location_db.id
    assert transactions[0].income_period is None

    postings: list[PostingModel] = (
        await db.scalars(
            select(PostingModel).where(PostingModel.transaction_id == transaction.id).order_by(PostingModel.amount)
        )
    ).all()
    assert [(posting.account_id, posting.amount, posting.currency, posting.base_amount) for posting in postings] == [
        (account_db.id, Decimal("-1"), "USD", Decimal("-1")),
        (category_db.id, Decimal("111"), "RSD", Decimal("1")),
    ]

    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == Decimal("-1")
    assert account_db_after.base_balance == Decimal("-1")
    assert account_db_after.base_balance == Decimal("-1")
    category_db_after: AccountModel = await account_crud.get(db=db, id=category_db.id)
    await db.refresh(category_db_after)
    assert category_db_after.balance == Decimal("0")
    assert category_db_after.base_balance == Decimal("0")


# 100 of 300 EUR worth 315.01 USD is 105.0033... USD, more than the two places an amount keeps,
# and 0.50 of 200 RSD worth 1.71 USD is 0.0042... USD, which rounds below a cent and is kept at 0.01
@pytest.mark.parametrize(
    "currency, balance, base_balance, amount, expected_base_currency_amount",
    [
        ("EUR", Decimal("300"), Decimal("315.01"), Decimal("100"), Decimal("105.00")),
        ("RSD", Decimal("200"), Decimal("1.71"), Decimal("0.50"), Decimal("0.01")),
    ],
)
async def test_create_expense_other_currency_rounds_base_amount(
    db: AsyncSession,
    db_transaction: AsyncSession,
    currency: str,
    balance: Decimal,
    base_balance: Decimal,
    amount: Decimal,
    expected_base_currency_amount: Decimal,
):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": f"Wallet {currency}",
        "currency": currency,
        "balance": balance,
        "base_balance": base_balance,
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=amount,
        source_currency=currency,
        destination_amount=amount,
        destination_currency=currency,
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.create(data=expense_create_data)
    await db_transaction.commit()

    # Assert
    assert transaction.base_currency_amount == expected_base_currency_amount

    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == balance - amount
    assert account_db_after.base_balance == base_balance - expected_base_currency_amount


async def test_create_expense_account_not_found(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    from_account_id: UUID = uuid4()
    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="USD",
        destination_amount=Decimal("111"),
        destination_currency="RSD",
        from_account_id=from_account_id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )
    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(EntityNotFound) as exc:
        await transaction_processor.create(data=expense_create_data)
        await db_transaction.commit()

    # Assert
    assert exc.value.status_code == status.HTTP_404_NOT_FOUND
    assert exc.value.message == "Entity not found"
    assert exc.value.log_message == f"Account not found by {{'id': UUID('{from_account_id}')}}"
    assert exc.value.logger is not None
    assert exc.value.log_level == LogLevelType.ERROR
    assert exc.value.error_code == ErrorCodeType.ENTITY_NOT_FOUND

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0


async def test_create_expense_no_base_rate_stores_unvalued(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: AccountCreate = AccountCreate(
        kind=AccountKind.ASSET,
        classification_id=user_types[ClassificationKind.MONEY_ACCOUNT],
        user_id=user_id,
        name="Income EUR",
        currency="EUR",
    )
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="EUR",
        destination_amount=Decimal("111"),
        destination_currency="RSD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )
    await db.close()

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.create(data=expense_create_data)
    await db_transaction.commit()

    # Assert
    assert transaction.base_currency_amount is None
    assert [posting.base_amount for posting in transaction.postings] == [None, None]

    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    assert account_db_after.balance == Decimal("-1")
    assert account_db_after.base_balance == Decimal("0")


async def test_create_expense_currency_mismatch(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Checking USD",
        "currency": "USD",
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)
    account_balance_before: Decimal = copy(account_db.balance)
    base_balance_before: Decimal = copy(account_db.base_balance)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="RSD",
        destination_amount=Decimal("111"),
        destination_currency="RSD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )
    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(CurrencyMismatchException) as exc:
        await transaction_processor.create(data=expense_create_data)
        await db_transaction.commit()

    # Assert
    assert exc.value.status_code == status.HTTP_403_FORBIDDEN
    assert exc.value.message == "Account and transaction currency mismatch"
    assert exc.value.log_message == (
        f"Transaction currency {expense_create_data.source_currency} differs "
        f"from account `{account_db.id}` currency {account_db.currency}"
    )
    assert exc.value.logger is not None
    assert exc.value.log_level == LogLevelType.ERROR
    assert exc.value.error_code == ErrorCodeType.CURRENCY_MISMATCH

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0
    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == account_balance_before
    assert account_db_after.base_balance == base_balance_before


async def test_create_expense_unknown_destination_currency(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Wallet",
        "currency": "USD",
        "balance": Decimal("100"),
        "base_balance": Decimal("100"),
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="USD",
        destination_amount=Decimal("1"),
        destination_currency="XXX",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(EntityNotFound) as exc:
        await transaction_processor.create(data=expense_create_data)
        await db_transaction.commit()

    # Assert
    assert exc.value.status_code == status.HTTP_404_NOT_FOUND
    assert exc.value.log_message == "Currency not found by {'code': 'XXX'}"
    assert exc.value.error_code == ErrorCodeType.ENTITY_NOT_FOUND

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0
    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == Decimal("100")


async def test_create_expense_category_of_other_user(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    other_user_create_data: UserCreate = UserCreate(
        username="other", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    other_user_db: UserModel = await user_crud.create(db=db, obj_in=other_user_create_data, commit=True)
    other_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=other_user_db.id
    )
    await db.commit()

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Checking USD",
        "currency": "USD",
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)
    account_balance_before: Decimal = copy(account_db.balance)
    base_balance_before: Decimal = copy(account_db.base_balance)

    category_create_data: AccountCreate = AccountCreate(
        user_id=other_user_db.id,
        kind=AccountKind.EXPENSE,
        classification_id=other_user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="USD",
        destination_amount=Decimal("111"),
        destination_currency="RSD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(AccountKindMismatch) as exc:
        await transaction_processor.create(data=expense_create_data)
        await db_transaction.commit()

    # Assert
    assert exc.value.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert exc.value.message == "Account kind mismatch"
    assert exc.value.log_message == f"Account `{category_db.id}` is not an active account of kind EXPENSE"
    assert exc.value.error_code == ErrorCodeType.ACCOUNT_KIND_MISMATCH

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0
    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == account_balance_before
    assert account_db_after.base_balance == base_balance_before


async def test_create_expense_deleted_category(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Checking USD",
        "currency": "USD",
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)
    account_balance_before: Decimal = copy(account_db.balance)
    base_balance_before: Decimal = copy(account_db.base_balance)

    category_create_data: dict = {
        "kind": AccountKind.EXPENSE,
        "classification_id": user_types[ClassificationKind.EXPENSE_CATEGORY],
        "category_purpose": CategoryPurpose.PERSONAL,
        "user_id": user_id,
        "name": "Food",
        "status": EntityStatusType.DELETED,
    }
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="USD",
        destination_amount=Decimal("111"),
        destination_currency="RSD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(AccountKindMismatch) as exc:
        await transaction_processor.create(data=expense_create_data)
        await db_transaction.commit()

    # Assert
    assert exc.value.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert exc.value.message == "Account kind mismatch"
    assert exc.value.log_message == f"Account `{category_db.id}` is not an active account of kind EXPENSE"
    assert exc.value.error_code == ErrorCodeType.ACCOUNT_KIND_MISMATCH

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0
    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == account_balance_before
    assert account_db_after.base_balance == base_balance_before


async def test_create_expense_location_of_other_user(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    other_user_create_data: UserCreate = UserCreate(
        username="other", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    other_user_db: UserModel = await user_crud.create(db=db, obj_in=other_user_create_data, commit=True)

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Checking USD",
        "currency": "USD",
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)
    account_balance_before: Decimal = copy(account_db.balance)
    base_balance_before: Decimal = copy(account_db.base_balance)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=other_user_db.id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="USD",
        destination_amount=Decimal("111"),
        destination_currency="RSD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(EntityNotFound) as exc:
        await transaction_processor.create(data=expense_create_data)
        await db_transaction.commit()

    # Assert
    assert exc.value.status_code == status.HTTP_404_NOT_FOUND
    assert exc.value.message == "Entity not found"
    assert (
        exc.value.log_message
        == f"Location not found by {{'id': UUID('{location_db.id}'), 'user_id': UUID('{user_id}')}}"
    )
    assert exc.value.logger is not None
    assert exc.value.log_level == LogLevelType.ERROR
    assert exc.value.error_code == ErrorCodeType.ENTITY_NOT_FOUND

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0
    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == account_balance_before
    assert account_db_after.base_balance == base_balance_before


async def test_create_expense_deleted_location(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Checking USD",
        "currency": "USD",
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)
    account_balance_before: Decimal = copy(account_db.balance)
    base_balance_before: Decimal = copy(account_db.base_balance)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: dict = {"user_id": user_id, "name": "Some shop", "status": EntityStatusType.DELETED}
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="USD",
        destination_amount=Decimal("111"),
        destination_currency="RSD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(EntityNotFound) as exc:
        await transaction_processor.create(data=expense_create_data)
        await db_transaction.commit()

    # Assert
    assert exc.value.status_code == status.HTTP_404_NOT_FOUND
    assert exc.value.message == "Entity not found"
    assert (
        exc.value.log_message
        == f"Location not found by {{'id': UUID('{location_db.id}'), 'user_id': UUID('{user_id}')}}"
    )
    assert exc.value.logger is not None
    assert exc.value.log_level == LogLevelType.ERROR
    assert exc.value.error_code == ErrorCodeType.ENTITY_NOT_FOUND

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0
    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == account_balance_before
    assert account_db_after.base_balance == base_balance_before


async def test_delete_ok(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Checking USD",
        "currency": "USD",
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="USD",
        destination_amount=Decimal("111"),
        destination_currency="RSD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction_before: Transaction = await transaction_processor.create(data=expense_create_data)
    await db.commit()
    await db.close()

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.delete(transaction_id=transaction_before.id)
    await db_transaction.commit()
    await db_transaction.close()

    # Assert
    assert transaction.status == EntityStatusType.DELETED != transaction_before.status

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 1

    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == Decimal("0")
    assert account_db_after.base_balance == Decimal("0")

    postings: list[PostingModel] = (
        await db.scalars(select(PostingModel).where(PostingModel.transaction_id == transaction.id))
    ).all()
    assert len(postings) == 2


# a debit that empties the account takes its whole base balance and leaves both sums at zero
async def test_create_expense_emptying_account_takes_base_balance(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Card EUR",
        "currency": "EUR",
        "balance": Decimal("30"),
        "base_balance": Decimal("10.01"),
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("30"),
        source_currency="EUR",
        destination_amount=Decimal("30"),
        destination_currency="EUR",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.create(data=expense_create_data)
    await db_transaction.commit()

    # Assert
    assert transaction.base_currency_amount == Decimal("10.01")

    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == Decimal("0")
    assert account_db_after.base_balance == Decimal("0")


# the emptied account keeps no rate, so a further debit is stored unvalued
async def test_create_expense_from_emptied_account_stores_unvalued(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Card EUR",
        "currency": "EUR",
        "balance": Decimal("30"),
        "base_balance": Decimal("33"),
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("30"),
        source_currency="EUR",
        destination_amount=Decimal("30"),
        destination_currency="EUR",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    await transaction_processor.create(data=expense_create_data)
    await db.commit()
    await db.close()

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.create(data=expense_create_data)
    await db_transaction.commit()

    # Assert
    assert transaction.base_currency_amount is None

    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == Decimal("-30")
    assert account_db_after.base_balance == Decimal("0")


async def test_create_expense_opposite_signs_stores_unvalued(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    # a balance and a base value of opposite signs, which a deleted earlier income can leave, give no rate
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Card EUR",
        "currency": "EUR",
        "balance": Decimal("90"),
        "base_balance": Decimal("-50"),
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("30"),
        source_currency="EUR",
        destination_amount=Decimal("30"),
        destination_currency="EUR",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )
    await db.close()

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.create(data=expense_create_data)
    await db_transaction.commit()

    # Assert
    assert transaction.base_currency_amount is None

    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == Decimal("60")
    assert account_db_after.base_balance == Decimal("-50")


@pytest.mark.parametrize(
    "currency, balance, base_balance, amount",
    [
        ("USD", Decimal("100"), Decimal("100"), Decimal("50")),
        ("EUR", Decimal("110"), Decimal("100"), Decimal("55")),
    ],
)
async def test_delete_expense_restores_account_balances(
    db: AsyncSession,
    db_transaction: AsyncSession,
    currency: str,
    balance: Decimal,
    base_balance: Decimal,
    amount: Decimal,
):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": f"Card {currency}",
        "currency": currency,
        "balance": balance,
        "base_balance": base_balance,
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=amount,
        source_currency=currency,
        destination_amount=amount,
        destination_currency=currency,
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction_before: Transaction = await transaction_processor.create(data=expense_create_data)
    await db.commit()
    await db.close()

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.delete(transaction_id=transaction_before.id)
    await db_transaction.commit()
    await db_transaction.close()

    # Assert
    assert transaction.status == EntityStatusType.DELETED
    assert transaction.postings[0].account.balance == balance

    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == balance
    assert account_db_after.base_balance == base_balance


async def test_delete_not_found(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    transaction_id: UUID = uuid4()
    user_id: UUID = uuid4()

    # Act
    with pytest.raises(EntityNotFound) as exc:
        transaction_processor: TransactionProcessor = factory.get_processor(
            db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
        )
        await transaction_processor.delete(transaction_id=transaction_id)
        await db_transaction.commit()
        await db_transaction.close()

    # Assert
    assert exc.value.status_code == status.HTTP_404_NOT_FOUND
    assert exc.value.message == "Entity not found"
    assert (
        exc.value.log_message
        == f"Transaction not found by {{'id': UUID('{transaction_id}'), 'user_id': UUID('{user_id}')}}"
    )
    assert exc.value.logger is not None
    assert exc.value.log_level == LogLevelType.ERROR
    assert exc.value.error_code == ErrorCodeType.ENTITY_NOT_FOUND

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0


async def test_create_expense_deleted_account(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Checking USD",
        "currency": "USD",
        "status": EntityStatusType.DELETED,
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="USD",
        destination_amount=Decimal("111"),
        destination_currency="RSD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )
    # Act / Assert
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(DeletedAccountTransactionForbidden) as exc:
        await transaction_processor.create(data=expense_create_data)
        await db_transaction.commit()

    assert exc.value.status_code == status.HTTP_403_FORBIDDEN
    assert exc.value.message == "Transactions of a deleted account are forbidden"
    assert exc.value.log_message == (
        f"Account `{account_db.id}` is deleted. Restore it to create or delete its transactions"
    )
    assert exc.value.logger is not None
    assert exc.value.log_level == LogLevelType.ERROR
    assert exc.value.error_code == ErrorCodeType.DELETED_ACCOUNT_TRANSACTION_FORBIDDEN

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0
    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == Decimal("0")


async def test_delete_deleted_account(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Checking USD",
        "currency": "USD",
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="USD",
        destination_amount=Decimal("111"),
        destination_currency="RSD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction_before: Transaction = await transaction_processor.create(data=expense_create_data)
    await db.commit()

    await account_crud.update_orm(
        db=db, id=account_db.id, obj_in={"status": EntityStatusType.DELETED.value}, commit=True
    )
    await db.close()

    # Act / Assert
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(DeletedAccountTransactionForbidden) as exc:
        await transaction_processor.delete(transaction_id=transaction_before.id)
        await db_transaction.commit()

    assert exc.value.status_code == status.HTTP_403_FORBIDDEN
    assert exc.value.error_code == ErrorCodeType.DELETED_ACCOUNT_TRANSACTION_FORBIDDEN
    assert exc.value.log_message == (
        f"Account `{account_db.id}` is deleted. Restore it to create or delete its transactions"
    )

    transaction_db: TransactionModel = await db.scalar(
        select(TransactionModel).where(TransactionModel.id == transaction_before.id)
    )
    assert transaction_db.status == EntityStatusType.ACTIVE
    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == Decimal("-1")
    assert account_db_after.base_balance == Decimal("-1")


async def test_create_expense_concurrent_keeps_both_balance_changes(
    db: AsyncSession, db_transaction: AsyncSession, other_db_transaction: AsyncSession
):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Checking USD",
        "currency": "USD",
        "balance": Decimal("100"),
        "base_balance": Decimal("100"),
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("10"),
        source_currency="USD",
        destination_amount=Decimal("10"),
        destination_currency="USD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )
    first_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    second_processor: TransactionProcessor = factory.get_processor(
        db=other_db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    waiting_on_lock_query: TextClause = text(
        "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )

    # Act
    await first_processor.create(data=expense_create_data)
    second_create: asyncio.Task = asyncio.create_task(second_processor.create(data=expense_create_data))

    async with asyncio.timeout(5):
        while not second_create.done() and await db.scalar(waiting_on_lock_query) == 0:
            await db.execute(text("SELECT pg_stat_clear_snapshot()"))
            await asyncio.sleep(0.01)

    await db_transaction.commit()
    await second_create
    await other_db_transaction.commit()

    # Assert
    await db.commit()
    account_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_after)
    assert account_after.balance == Decimal("80")
    assert account_after.base_balance == Decimal("80")

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 2


async def test_create_expense_new_base_currency_account_ok(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: AccountCreateRequest = AccountCreateRequest(
        kind=AccountKind.ASSET, name="Cash", currency="USD"
    )
    account: Account = await account_service.create_account(db=db, create_data=account_create_data, user_id=user_id)
    await db.commit()

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("10"),
        source_currency="USD",
        destination_amount=Decimal("10"),
        destination_currency="USD",
        from_account_id=account.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.create(data=expense_create_data)
    await db_transaction.commit()

    # Assert
    assert transaction.base_currency_amount == Decimal("10")

    account_db_after: AccountModel = await account_crud.get(db=db, id=account.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == Decimal("-10")
    assert account_db_after.base_balance == Decimal("-10")


async def test_create_expense_from_income_account(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    income_account_create_data: dict = {"kind": AccountKind.INCOME, "user_id": user_id, "name": "Salary"}
    income_account_db: AccountModel = await account_crud.create(db=db, obj_in=income_account_create_data, commit=True)
    category_create_data: dict = {
        "kind": AccountKind.EXPENSE,
        "classification_id": user_types[ClassificationKind.EXPENSE_CATEGORY],
        "category_purpose": CategoryPurpose.PERSONAL,
        "user_id": user_id,
        "name": "Food",
    }
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)
    location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_id, name="Some shop"), commit=True
    )

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="USD",
        destination_amount=Decimal("1"),
        destination_currency="USD",
        from_account_id=income_account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(AccountKindMismatch) as exc:
        await transaction_processor.create(data=expense_create_data)
        await db_transaction.commit()

    # Assert
    assert exc.value.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert exc.value.log_message == f"Account `{income_account_db.id}` is not an active account of kind ASSET"
    assert exc.value.error_code == ErrorCodeType.ACCOUNT_KIND_MISMATCH

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0


async def test_create_expense_category_of_other_kind(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Checking USD",
        "currency": "USD",
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)
    income_account_create_data: dict = {"kind": AccountKind.INCOME, "user_id": user_id, "name": "Salary"}
    income_account_db: AccountModel = await account_crud.create(db=db, obj_in=income_account_create_data, commit=True)
    location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_id, name="Some shop"), commit=True
    )

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("1"),
        source_currency="USD",
        destination_amount=Decimal("1"),
        destination_currency="USD",
        from_account_id=account_db.id,
        to_account_id=income_account_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(AccountKindMismatch) as exc:
        await transaction_processor.create(data=expense_create_data)
        await db_transaction.commit()

    # Assert
    assert exc.value.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert exc.value.log_message == f"Account `{income_account_db.id}` is not an active account of kind EXPENSE"
    assert exc.value.error_code == ErrorCodeType.ACCOUNT_KIND_MISMATCH

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0
    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == Decimal("0")


@pytest.mark.parametrize(
    "request_fields, expected_exception, expected_message, expected_error_code, log_message",
    [
        (
            {"location_id": None},
            FieldRequired,
            "Field location_id required",
            ErrorCodeType.FIELD_REQUIRED,
            "Transaction type EXPENSE needs location_id",
        ),
        (
            {"destination_amount": None},
            FieldRequired,
            "Field destination_amount required",
            ErrorCodeType.FIELD_REQUIRED,
            "Transaction type EXPENSE needs destination_amount",
        ),
        (
            {"income_period": date(2025, 2, 1)},
            FieldNotAllowed,
            "Field income_period not allowed",
            ErrorCodeType.FIELD_NOT_ALLOWED,
            "Transaction type EXPENSE does not take income_period",
        ),
    ],
)
async def test_create_expense_field_not_allowed_for_type(
    db: AsyncSession,
    db_transaction: AsyncSession,
    request_fields: dict,
    expected_exception: type[FieldRequired | FieldNotAllowed],
    expected_message: str,
    expected_error_code: ErrorCodeType,
    log_message: str,
):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Checking USD",
        "currency": "USD",
        "balance": Decimal("100"),
        "base_balance": Decimal("100"),
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        **{
            "transaction_date": date(2025, 2, 10),
            "source_amount": Decimal("1"),
            "source_currency": "USD",
            "destination_amount": Decimal("1"),
            "destination_currency": "USD",
            "from_account_id": account_db.id,
            "to_account_id": category_db.id,
            "location_id": location_db.id,
            **request_fields,
        }
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises((FieldRequired, FieldNotAllowed)) as exc:
        await transaction_processor.create(data=expense_create_data)
        await db_transaction.commit()

    # Assert
    assert type(exc.value) is expected_exception
    assert exc.value.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert exc.value.message == expected_message
    assert exc.value.log_message == log_message
    assert exc.value.error_code == expected_error_code

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0
    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == Decimal("100")


async def test_create_expense_base_currency_amount_not_allowed(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Card EUR",
        "currency": "EUR",
        "balance": Decimal("100"),
        "base_balance": Decimal("110"),
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)

    category_create_data: AccountCreate = AccountCreate(
        user_id=user_id,
        kind=AccountKind.EXPENSE,
        classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
        name="Food",
    )
    category_db: AccountModel = await account_crud.create(db=db, obj_in=category_create_data, commit=True)

    location_create_data: LocationCreate = LocationCreate(user_id=user_id, name="Some shop")
    location_db: LocationModel = await location_crud.create(db=db, obj_in=location_create_data, commit=True)

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("10"),
        source_currency="EUR",
        destination_amount=Decimal("10"),
        destination_currency="EUR",
        base_currency_amount=Decimal("11"),
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(BaseCurrencyAmountNotAllowed) as exc:
        await transaction_processor.create(data=expense_create_data)
        await db_transaction.commit()

    # Assert
    assert exc.value.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert exc.value.message == "Base currency amount not allowed"
    assert exc.value.log_message == (
        f"A base_currency_amount of 11 was sent for account `{account_db.id}`, whose base currency amount is derived"
    )
    assert exc.value.error_code == ErrorCodeType.BASE_CURRENCY_AMOUNT_NOT_ALLOWED

    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert len(transactions) == 0
    account_db_after: AccountModel = await account_crud.get(db=db, id=account_db.id)
    await db.refresh(account_db_after)
    assert account_db_after.balance == Decimal("100")
    assert account_db_after.base_balance == Decimal("110")


async def test_create_expense_back_dated_takes_rate_of_its_date(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    # Two incomes of 100 EUR, worth 100 USD on January 1 and 300 USD on January 20
    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Cash EUR",
        "currency": "EUR",
        "balance": Decimal("200"),
        "base_balance": Decimal("400"),
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)
    income_source_db: AccountModel = await account_crud.create(
        db=db, obj_in=AccountCreate(user_id=user_id, kind=AccountKind.INCOME, name="Salary"), commit=True
    )
    category_db: AccountModel = await account_crud.create(
        db=db,
        obj_in=AccountCreate(
            user_id=user_id,
            kind=AccountKind.EXPENSE,
            classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
            name="Food",
        ),
        commit=True,
    )
    location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_id, name="Some shop"), commit=True
    )

    for transaction_date, base_amount in [(date(2025, 1, 1), Decimal("100")), (date(2025, 1, 20), Decimal("300"))]:
        await transaction_crud.create_with_postings(
            db=db,
            obj_in=TransactionCreate(
                user_id=user_id,
                transaction_type=TransactionType.INCOME,
                transaction_date=transaction_date,
                base_currency_amount=base_amount,
                income_period=date(2025, 1, 1),
            ),
            postings=[
                PostingCreate(
                    account_id=income_source_db.id, amount=Decimal("-100"), currency="EUR", base_amount=-base_amount
                ),
                PostingCreate(account_id=account_db.id, amount=Decimal("100"), currency="EUR", base_amount=base_amount),
            ],
        )
        await db.commit()

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 1, 10),
        source_amount=Decimal("50"),
        source_currency="EUR",
        destination_amount=Decimal("50"),
        destination_currency="EUR",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.create(data=expense_create_data)
    await db_transaction.commit()

    # Assert
    # Only the first income precedes it, so it is valued at 1 EUR for 1 USD rather than the average of both
    assert transaction.base_currency_amount == Decimal("50")
    assert [(posting.account.id, posting.amount, posting.base_amount) for posting in transaction.postings] == [
        (account_db.id, Decimal("-50"), Decimal("-50")),
        (category_db.id, Decimal("50"), Decimal("50")),
    ]
    assert transaction.postings[0].account.balance == Decimal("150")
    assert transaction.postings[0].account.base_balance == Decimal("350")

    account = (
        await db.execute(
            select(AccountModel.balance, AccountModel.base_balance).where(AccountModel.id == account_db.id)
        )
    ).one()
    assert tuple(account) == (Decimal("150"), Decimal("350"))


async def test_create_expense_back_dated_on_emptied_account_ok(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    # Funded with 100 EUR on January 1 and emptied on January 20, so the account has no rate today
    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Cash EUR",
        "currency": "EUR",
        "balance": Decimal("0"),
        "base_balance": Decimal("0"),
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)
    income_source_db: AccountModel = await account_crud.create(
        db=db, obj_in=AccountCreate(user_id=user_id, kind=AccountKind.INCOME, name="Salary"), commit=True
    )
    category_db: AccountModel = await account_crud.create(
        db=db,
        obj_in=AccountCreate(
            user_id=user_id,
            kind=AccountKind.EXPENSE,
            classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
            name="Food",
        ),
        commit=True,
    )
    location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_id, name="Some shop"), commit=True
    )

    await transaction_crud.create_with_postings(
        db=db,
        obj_in=TransactionCreate(
            user_id=user_id,
            transaction_type=TransactionType.INCOME,
            transaction_date=date(2025, 1, 1),
            base_currency_amount=Decimal("120"),
            income_period=date(2025, 1, 1),
        ),
        postings=[
            PostingCreate(
                account_id=income_source_db.id, amount=Decimal("-100"), currency="EUR", base_amount=Decimal("-120")
            ),
            PostingCreate(account_id=account_db.id, amount=Decimal("100"), currency="EUR", base_amount=Decimal("120")),
        ],
    )
    await db.commit()
    await transaction_crud.create_with_postings(
        db=db,
        obj_in=TransactionCreate(
            user_id=user_id,
            transaction_type=TransactionType.EXPENSE,
            transaction_date=date(2025, 1, 20),
            base_currency_amount=Decimal("120"),
            location_id=location_db.id,
        ),
        postings=[
            PostingCreate(
                account_id=account_db.id, amount=Decimal("-100"), currency="EUR", base_amount=Decimal("-120")
            ),
            PostingCreate(account_id=category_db.id, amount=Decimal("100"), currency="EUR", base_amount=Decimal("120")),
        ],
    )
    await db.commit()

    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 1, 10),
        source_amount=Decimal("40"),
        source_currency="EUR",
        destination_amount=Decimal("40"),
        destination_currency="EUR",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.create(data=expense_create_data)
    await db_transaction.commit()

    # Assert
    # Valued at the rate of January 10, 1.2 USD for 1 EUR
    assert transaction.base_currency_amount == Decimal("48")
    assert transaction.postings[0].account.balance == Decimal("-40")
    assert transaction.postings[0].account.base_balance == Decimal("-48")


async def test_delete_expense_revalues_later_expense(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    # Incomes of 100 + 100 EUR worth 100 + 300 USD, expenses of 50 EUR valued -50 and -350 * 50 / 150 USD
    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Cash EUR",
        "currency": "EUR",
        "balance": Decimal("100"),
        "base_balance": Decimal("233.33"),
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)
    income_source_db: AccountModel = await account_crud.create(
        db=db, obj_in=AccountCreate(user_id=user_id, kind=AccountKind.INCOME, name="Salary"), commit=True
    )
    category_db: AccountModel = await account_crud.create(
        db=db,
        obj_in=AccountCreate(
            user_id=user_id,
            kind=AccountKind.EXPENSE,
            classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
            name="Food",
        ),
        commit=True,
    )
    location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_id, name="Some shop"), commit=True
    )

    for transaction_date, base_amount in [(date(2025, 1, 1), Decimal("100")), (date(2025, 1, 20), Decimal("300"))]:
        await transaction_crud.create_with_postings(
            db=db,
            obj_in=TransactionCreate(
                user_id=user_id,
                transaction_type=TransactionType.INCOME,
                transaction_date=transaction_date,
                base_currency_amount=base_amount,
                income_period=date(2025, 1, 1),
            ),
            postings=[
                PostingCreate(
                    account_id=income_source_db.id, amount=Decimal("-100"), currency="EUR", base_amount=-base_amount
                ),
                PostingCreate(account_id=account_db.id, amount=Decimal("100"), currency="EUR", base_amount=base_amount),
            ],
        )
        await db.commit()

    expenses_db: list[TransactionModel] = []
    for transaction_date, base_amount in [(date(2025, 1, 10), Decimal("50")), (date(2025, 1, 25), Decimal("116.67"))]:
        expense_db: TransactionModel = await transaction_crud.create_with_postings(
            db=db,
            obj_in=TransactionCreate(
                user_id=user_id,
                transaction_type=TransactionType.EXPENSE,
                transaction_date=transaction_date,
                base_currency_amount=base_amount,
                location_id=location_db.id,
            ),
            postings=[
                PostingCreate(
                    account_id=account_db.id, amount=Decimal("-50"), currency="EUR", base_amount=-base_amount
                ),
                PostingCreate(account_id=category_db.id, amount=Decimal("50"), currency="EUR", base_amount=base_amount),
            ],
        )
        await db.commit()
        expenses_db.append(expense_db)

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.delete(transaction_id=expenses_db[0].id)
    await db_transaction.commit()

    # Assert
    assert transaction.status == EntityStatusType.DELETED
    assert transaction.postings[0].account.balance == Decimal("150")
    assert transaction.postings[0].account.base_balance == Decimal("300")

    # Without the first expense the later one is valued 400 * 50 / 200
    later_expense_amount = (
        await db.execute(select(TransactionModel.base_currency_amount).where(TransactionModel.id == expenses_db[1].id))
    ).scalar_one()
    assert later_expense_amount == Decimal("100")

    later_expense_postings = (
        await db.execute(
            select(PostingModel.account_id, PostingModel.amount, PostingModel.base_amount)
            .where(PostingModel.transaction_id == expenses_db[1].id)
            .order_by(PostingModel.amount)
        )
    ).all()
    assert [tuple(posting) for posting in later_expense_postings] == [
        (account_db.id, Decimal("-50"), Decimal("-100")),
        (category_db.id, Decimal("50"), Decimal("100")),
    ]


async def test_update_expense_ok(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    old_account_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Checking USD",
            "currency": "USD",
        },
        commit=True,
    )
    new_account_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Credit card",
            "currency": "USD",
        },
        commit=True,
    )
    old_category_db: AccountModel = await account_crud.create(
        db=db,
        obj_in=AccountCreate(
            user_id=user_id,
            kind=AccountKind.EXPENSE,
            classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
            name="Food",
        ),
        commit=True,
    )
    new_category_db: AccountModel = await account_crud.create(
        db=db,
        obj_in=AccountCreate(
            user_id=user_id,
            kind=AccountKind.EXPENSE,
            classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
            name="Rent",
        ),
        commit=True,
    )
    old_location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_id, name="Some shop"), commit=True
    )
    new_location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_id, name="Landlord"), commit=True
    )

    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction_before: Transaction = await transaction_processor.create(
        data=MovementRequest(
            transaction_date=date(2025, 2, 10),
            source_amount=Decimal("10"),
            source_currency="USD",
            destination_amount=Decimal("10"),
            destination_currency="USD",
            from_account_id=old_account_db.id,
            to_account_id=old_category_db.id,
            location_id=old_location_db.id,
        )
    )
    await db.commit()
    await db.close()

    update_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 5),
        comment="R",
        source_amount=Decimal("25"),
        source_currency="USD",
        destination_amount=Decimal("2900"),
        destination_currency="RSD",
        from_account_id=new_account_db.id,
        to_account_id=new_category_db.id,
        location_id=new_location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.update(
        transaction_id=transaction_before.id, data=update_data
    )
    await db_transaction.commit()

    # Assert
    assert transaction.id == transaction_before.id
    assert transaction.created_at == transaction_before.created_at
    assert transaction.transaction_type == TransactionType.EXPENSE
    assert transaction.transaction_date == date(2025, 2, 5)
    assert transaction.comment == "R"
    assert transaction.base_currency_amount == Decimal("25")
    assert transaction.location.id == new_location_db.id
    assert [
        (posting.account.id, posting.amount, posting.currency, posting.base_amount) for posting in transaction.postings
    ] == [
        (new_account_db.id, Decimal("-25"), "USD", Decimal("-25")),
        (new_category_db.id, Decimal("2900"), "RSD", Decimal("25")),
    ]

    postings: list[PostingModel] = (await db.scalars(select(PostingModel).order_by(PostingModel.amount))).all()
    assert [(posting.transaction_id, posting.account_id, posting.amount) for posting in postings] == [
        (transaction.id, new_account_db.id, Decimal("-25")),
        (transaction.id, new_category_db.id, Decimal("2900")),
    ]

    old_account_db_after: AccountModel = await account_crud.get(db=db, id=old_account_db.id)
    await db.refresh(old_account_db_after)
    assert (old_account_db_after.balance, old_account_db_after.base_balance) == (Decimal("0"), Decimal("0"))
    new_account_db_after: AccountModel = await account_crud.get(db=db, id=new_account_db.id)
    await db.refresh(new_account_db_after)
    assert (new_account_db_after.balance, new_account_db_after.base_balance) == (Decimal("-25"), Decimal("-25"))


async def test_update_expense_revalues_later_expense(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    # Incomes of 100 + 100 EUR worth 100 + 300 USD, expenses of 50 EUR valued -50 and -350 * 50 / 150 USD
    account_create_data: dict = {
        "kind": AccountKind.ASSET,
        "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
        "user_id": user_id,
        "name": "Cash EUR",
        "currency": "EUR",
        "balance": Decimal("100"),
        "base_balance": Decimal("233.33"),
    }
    account_db: AccountModel = await account_crud.create(db=db, obj_in=account_create_data, commit=True)
    income_source_db: AccountModel = await account_crud.create(
        db=db, obj_in=AccountCreate(user_id=user_id, kind=AccountKind.INCOME, name="Salary"), commit=True
    )
    category_db: AccountModel = await account_crud.create(
        db=db,
        obj_in=AccountCreate(
            user_id=user_id,
            kind=AccountKind.EXPENSE,
            classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
            name="Food",
        ),
        commit=True,
    )
    location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_id, name="Some shop"), commit=True
    )

    for transaction_date, base_amount in [(date(2025, 1, 1), Decimal("100")), (date(2025, 1, 20), Decimal("300"))]:
        await transaction_crud.create_with_postings(
            db=db,
            obj_in=TransactionCreate(
                user_id=user_id,
                transaction_type=TransactionType.INCOME,
                transaction_date=transaction_date,
                base_currency_amount=base_amount,
                income_period=date(2025, 1, 1),
            ),
            postings=[
                PostingCreate(
                    account_id=income_source_db.id, amount=Decimal("-100"), currency="EUR", base_amount=-base_amount
                ),
                PostingCreate(account_id=account_db.id, amount=Decimal("100"), currency="EUR", base_amount=base_amount),
            ],
        )
        await db.commit()

    expenses_db: list[TransactionModel] = []
    for transaction_date, base_amount in [(date(2025, 1, 10), Decimal("50")), (date(2025, 1, 25), Decimal("116.67"))]:
        expense_db: TransactionModel = await transaction_crud.create_with_postings(
            db=db,
            obj_in=TransactionCreate(
                user_id=user_id,
                transaction_type=TransactionType.EXPENSE,
                transaction_date=transaction_date,
                base_currency_amount=base_amount,
                location_id=location_db.id,
            ),
            postings=[
                PostingCreate(
                    account_id=account_db.id, amount=Decimal("-50"), currency="EUR", base_amount=-base_amount
                ),
                PostingCreate(account_id=category_db.id, amount=Decimal("50"), currency="EUR", base_amount=base_amount),
            ],
        )
        await db.commit()
        expenses_db.append(expense_db)

    update_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 1, 22),
        source_amount=Decimal("50"),
        source_currency="EUR",
        destination_amount=Decimal("50"),
        destination_currency="EUR",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.update(transaction_id=expenses_db[0].id, data=update_data)
    await db_transaction.commit()

    # Assert
    # Moved after the second income, the expense is valued at 400 / 200 and so is the later one, at 300 / 150
    assert transaction.base_currency_amount == Decimal("100")
    assert transaction.postings[0].account.balance == Decimal("100")
    assert transaction.postings[0].account.base_balance == Decimal("200")

    later_expense_amount = (
        await db.execute(select(TransactionModel.base_currency_amount).where(TransactionModel.id == expenses_db[1].id))
    ).scalar_one()
    assert later_expense_amount == Decimal("100")


async def test_update_expense_crossing_zero_revalues_repayment_crossing_back(
    db: AsyncSession, db_transaction: AsyncSession
):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_id: UUID = user_db.id
    await account_service.create_default_accounts(db=db, user_id=user_id, base_currency="USD")
    await db.commit()
    checking_db: AccountModel = await account_crud.get(db=db, user_id=user_id, kind=AccountKind.ASSET, name="Wallet")
    await account_crud.update_orm(
        db=db, obj_in={"balance": Decimal("1000"), "base_balance": Decimal("1000")}, id=checking_db.id, commit=True
    )
    card: Account = await account_service.create_account(
        db=db, user_id=user_id, create_data=AccountCreateRequest(kind=AccountKind.ASSET, name="Card", currency="EUR")
    )
    income_source: Account = await account_service.create_account(
        db=db, user_id=user_id, create_data=AccountCreateRequest(kind=AccountKind.INCOME, name="Salary")
    )
    category: Account = await account_service.create_account(
        db=db,
        user_id=user_id,
        create_data=AccountCreateRequest(kind=AccountKind.EXPENSE, name="Food"),
    )
    location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_id, name="Shop"), commit=True
    )
    await db.commit()

    # 100 EUR worth 110 USD, an expense of 150 EUR taking the card below zero and 100 EUR bought for 120 USD
    # taking it back above zero
    movements: list[tuple[TransactionType, MovementRequest]] = [
        (
            TransactionType.INCOME,
            MovementRequest(
                transaction_date=date(2025, 1, 1),
                from_account_id=income_source.id,
                to_account_id=card.id,
                source_amount=Decimal("100"),
                source_currency="EUR",
                destination_amount=Decimal("100"),
                destination_currency="EUR",
                base_currency_amount=Decimal("110"),
                income_period=date(2025, 1, 1),
            ),
        ),
        (
            TransactionType.EXPENSE,
            MovementRequest(
                transaction_date=date(2025, 1, 5),
                from_account_id=card.id,
                to_account_id=category.id,
                source_amount=Decimal("150"),
                source_currency="EUR",
                destination_amount=Decimal("150"),
                destination_currency="EUR",
                location_id=location_db.id,
            ),
        ),
        (
            TransactionType.TRANSFER,
            MovementRequest(
                transaction_date=date(2025, 1, 10),
                from_account_id=checking_db.id,
                to_account_id=card.id,
                source_amount=Decimal("120"),
                source_currency="USD",
                destination_amount=Decimal("100"),
                destination_currency="EUR",
            ),
        ),
    ]
    transactions: list[Transaction] = []
    for transaction_type, movement in movements:
        processor: TransactionProcessor = factory.get_processor(
            db=db, user_id=user_id, transaction_type=transaction_type
        )
        transactions.append(await processor.create(data=movement))
        await db.commit()

    update_data: MovementRequest = movements[1][1].model_copy(
        update={"source_amount": Decimal("120"), "destination_amount": Decimal("120")}
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.update(transaction_id=transactions[1].id, data=update_data)
    await db_transaction.commit()

    # Assert
    # The expense of 120 EUR is valued at 110 / 100 and leaves a debt of 20 EUR worth 22 USD
    assert transaction.base_currency_amount == Decimal("132")

    # The repayment of the debt costs 24 of its 120 USD, so the card keeps 80 EUR worth 96 USD
    # and the 2 USD the debt cost more moves to the EQUITY account
    exchange_postings = (
        await db.execute(
            select(PostingModel.amount, PostingModel.base_amount)
            .where(PostingModel.transaction_id == transactions[2].id, PostingModel.amount == 0)
            .order_by(PostingModel.base_amount)
        )
    ).all()
    assert [tuple(posting) for posting in exchange_postings] == [
        (Decimal("0"), Decimal("-2")),
        (Decimal("0"), Decimal("2")),
    ]
    card_after = (
        await db.execute(select(AccountModel.balance, AccountModel.base_balance).where(AccountModel.id == card.id))
    ).one()
    assert tuple(card_after) == (Decimal("80"), Decimal("96"))


async def test_update_expense_after_income_drops_valued_date(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    # An expense of 10 EUR on an account without a rate, valued at 11 USD by the later income of 100 EUR worth 110 USD
    account_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Cash EUR",
            "currency": "EUR",
            "balance": Decimal("90"),
            "base_balance": Decimal("99"),
        },
        commit=True,
    )
    income_source_db: AccountModel = await account_crud.create(
        db=db, obj_in=AccountCreate(user_id=user_id, kind=AccountKind.INCOME, name="Salary"), commit=True
    )
    category_db: AccountModel = await account_crud.create(
        db=db,
        obj_in=AccountCreate(
            user_id=user_id,
            kind=AccountKind.EXPENSE,
            classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
            name="Food",
        ),
        commit=True,
    )
    location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_id, name="Some shop"), commit=True
    )
    expense_db: TransactionModel = await transaction_crud.create_with_postings(
        db=db,
        obj_in=TransactionCreate(
            user_id=user_id,
            transaction_type=TransactionType.EXPENSE,
            transaction_date=date(2025, 1, 10),
            base_currency_amount=Decimal("11"),
            location_id=location_db.id,
        ),
        postings=[
            PostingCreate(account_id=account_db.id, amount=Decimal("-10"), currency="EUR", base_amount=Decimal("-11")),
            PostingCreate(account_id=category_db.id, amount=Decimal("10"), currency="EUR", base_amount=Decimal("11")),
        ],
    )
    await transaction_crud.update_valued_dates(db=db, valued_dates={expense_db.id: date(2025, 1, 15)})
    await transaction_crud.create_with_postings(
        db=db,
        obj_in=TransactionCreate(
            user_id=user_id,
            transaction_type=TransactionType.INCOME,
            transaction_date=date(2025, 1, 15),
            base_currency_amount=Decimal("110"),
            income_period=date(2025, 1, 1),
        ),
        postings=[
            PostingCreate(
                account_id=income_source_db.id, amount=Decimal("-100"), currency="EUR", base_amount=Decimal("-110")
            ),
            PostingCreate(account_id=account_db.id, amount=Decimal("100"), currency="EUR", base_amount=Decimal("110")),
        ],
    )
    await db.commit()

    update_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 1, 20),
        source_amount=Decimal("20"),
        source_currency="EUR",
        destination_amount=Decimal("20"),
        destination_currency="EUR",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.update(transaction_id=expense_db.id, data=update_data)
    await db_transaction.commit()

    # Assert
    # Moved after the income, the expense takes the rate of 1.1 on its own date
    assert transaction.base_currency_amount == Decimal("22")
    assert transaction.postings[0].account.balance == Decimal("80")
    assert transaction.postings[0].account.base_balance == Decimal("88")

    valued_on: date | None = await db.scalar(
        select(TransactionModel.valued_on).where(TransactionModel.id == expense_db.id)
    )
    assert valued_on is None


async def test_update_expense_deleted_account(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    old_account_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Checking USD",
            "currency": "USD",
        },
        commit=True,
    )
    new_account_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Cash USD",
            "currency": "USD",
        },
        commit=True,
    )
    category_db: AccountModel = await account_crud.create(
        db=db,
        obj_in=AccountCreate(
            user_id=user_id,
            kind=AccountKind.EXPENSE,
            classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
            name="Food",
        ),
        commit=True,
    )
    location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_id, name="Some shop"), commit=True
    )

    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction_before: Transaction = await transaction_processor.create(
        data=MovementRequest(
            transaction_date=date(2025, 2, 10),
            source_amount=Decimal("10"),
            source_currency="USD",
            destination_amount=Decimal("10"),
            destination_currency="USD",
            from_account_id=old_account_db.id,
            to_account_id=category_db.id,
            location_id=location_db.id,
        )
    )
    await db.commit()

    await account_crud.update_orm(
        db=db, id=old_account_db.id, obj_in={"status": EntityStatusType.DELETED.value}, commit=True
    )
    await db.close()

    update_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=Decimal("10"),
        source_currency="USD",
        destination_amount=Decimal("10"),
        destination_currency="USD",
        from_account_id=new_account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act / Assert
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    with pytest.raises(DeletedAccountTransactionForbidden) as exc:
        await transaction_processor.update(transaction_id=transaction_before.id, data=update_data)

    assert exc.value.status_code == status.HTTP_403_FORBIDDEN
    assert exc.value.error_code == ErrorCodeType.DELETED_ACCOUNT_TRANSACTION_FORBIDDEN

    postings: list[PostingModel] = (await db.scalars(select(PostingModel).order_by(PostingModel.amount))).all()
    assert [posting.account_id for posting in postings] == [old_account_db.id, category_db.id]


async def test_update_expense_to_other_account_revalues_later_expense_of_old_account(
    db: AsyncSession, db_transaction: AsyncSession
):
    # Arrange
    user_create_data: UserCreate = UserCreate(
        username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"
    )
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create_data, commit=True)
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    # Incomes of 100 + 100 EUR worth 100 + 300 USD, expenses of 50 EUR valued -50 and -350 * 50 / 150 USD
    old_account_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Cash EUR",
            "currency": "EUR",
            "balance": Decimal("100"),
            "base_balance": Decimal("233.33"),
        },
        commit=True,
    )
    # An income of 100 EUR worth 120 USD
    new_account_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Card EUR",
            "currency": "EUR",
            "balance": Decimal("100"),
            "base_balance": Decimal("120"),
        },
        commit=True,
    )
    income_source_db: AccountModel = await account_crud.create(
        db=db, obj_in=AccountCreate(user_id=user_id, kind=AccountKind.INCOME, name="Salary"), commit=True
    )
    category_db: AccountModel = await account_crud.create(
        db=db,
        obj_in=AccountCreate(
            user_id=user_id,
            kind=AccountKind.EXPENSE,
            classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
            name="Food",
        ),
        commit=True,
    )
    location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_id, name="Some shop"), commit=True
    )

    for account_id, transaction_date, base_amount in [
        (old_account_db.id, date(2025, 1, 1), Decimal("100")),
        (new_account_db.id, date(2025, 1, 1), Decimal("120")),
        (old_account_db.id, date(2025, 1, 20), Decimal("300")),
    ]:
        await transaction_crud.create_with_postings(
            db=db,
            obj_in=TransactionCreate(
                user_id=user_id,
                transaction_type=TransactionType.INCOME,
                transaction_date=transaction_date,
                base_currency_amount=base_amount,
                income_period=date(2025, 1, 1),
            ),
            postings=[
                PostingCreate(
                    account_id=income_source_db.id, amount=Decimal("-100"), currency="EUR", base_amount=-base_amount
                ),
                PostingCreate(account_id=account_id, amount=Decimal("100"), currency="EUR", base_amount=base_amount),
            ],
        )
        await db.commit()

    expenses_db: list[TransactionModel] = []
    for transaction_date, base_amount in [(date(2025, 1, 10), Decimal("50")), (date(2025, 1, 25), Decimal("116.67"))]:
        expense_db: TransactionModel = await transaction_crud.create_with_postings(
            db=db,
            obj_in=TransactionCreate(
                user_id=user_id,
                transaction_type=TransactionType.EXPENSE,
                transaction_date=transaction_date,
                base_currency_amount=base_amount,
                location_id=location_db.id,
            ),
            postings=[
                PostingCreate(
                    account_id=old_account_db.id, amount=Decimal("-50"), currency="EUR", base_amount=-base_amount
                ),
                PostingCreate(account_id=category_db.id, amount=Decimal("50"), currency="EUR", base_amount=base_amount),
            ],
        )
        await db.commit()
        expenses_db.append(expense_db)

    update_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 1, 10),
        source_amount=Decimal("50"),
        source_currency="EUR",
        destination_amount=Decimal("50"),
        destination_currency="EUR",
        from_account_id=new_account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.update(transaction_id=expenses_db[0].id, data=update_data)
    await db_transaction.commit()

    # Assert
    # The moved expense takes the new account's rate of 1.2, and the old account's later expense is valued at 400 / 200
    assert transaction.base_currency_amount == Decimal("60")
    later_expense_amount = (
        await db.execute(select(TransactionModel.base_currency_amount).where(TransactionModel.id == expenses_db[1].id))
    ).scalar_one()
    assert later_expense_amount == Decimal("100")

    old_account_db_after: AccountModel = await account_crud.get(db=db, id=old_account_db.id)
    await db.refresh(old_account_db_after)
    assert (old_account_db_after.balance, old_account_db_after.base_balance) == (Decimal("150"), Decimal("300"))
    new_account_db_after: AccountModel = await account_crud.get(db=db, id=new_account_db.id)
    await db.refresh(new_account_db_after)
    assert (new_account_db_after.balance, new_account_db_after.base_balance) == (Decimal("50"), Decimal("60"))


@pytest.mark.parametrize(
    ("source_amount", "destination_amount"),
    [(Decimal("100"), Decimal("1.234")), (Decimal("100.00"), Decimal("1.230"))],
    ids=["exact_digits", "trailing_zeros"],
)
async def test_create_expense_amounts_within_currency_digits_ok(
    db: AsyncSession, db_transaction: AsyncSession, source_amount: Decimal, destination_amount: Decimal
):
    # Arrange
    user_db: UserModel = await user_crud.create(
        db=db,
        obj_in=UserCreate(username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"),
        commit=True,
    )
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    account_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_db.id,
            "name": "Yen card",
            "currency": "JPY",
        },
        commit=True,
    )
    category_db: AccountModel = await account_crud.create(
        db=db,
        obj_in=AccountCreate(
            user_id=user_db.id,
            kind=AccountKind.EXPENSE,
            classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
            name="Food",
        ),
        commit=True,
    )
    location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_db.id, name="Some shop"), commit=True
    )
    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=source_amount,
        source_currency="JPY",
        destination_amount=destination_amount,
        destination_currency="KWD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )

    # Act
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_db.id, transaction_type=TransactionType.EXPENSE
    )
    transaction: Transaction = await transaction_processor.create(data=expense_create_data)
    await db_transaction.commit()

    # Assert
    assert [(posting.amount, posting.currency) for posting in transaction.postings] == [
        (-source_amount, "JPY"),
        (destination_amount, "KWD"),
    ]


@pytest.mark.parametrize(
    ("source_amount", "destination_amount", "message"),
    [
        (Decimal("100.5"), Decimal("1.234"), "source_amount has more than 0 decimal places for JPY"),
        (Decimal("100"), Decimal("1.2345"), "destination_amount has more than 3 decimal places for KWD"),
    ],
    ids=["source_amount", "destination_amount"],
)
async def test_create_expense_amount_precision_exceeded(
    db: AsyncSession, db_transaction: AsyncSession, source_amount: Decimal, destination_amount: Decimal, message: str
):
    # Arrange
    user_db: UserModel = await user_crud.create(
        db=db,
        obj_in=UserCreate(username="test", registration_provider=ProviderType.TELEGRAM, base_currency="USD"),
        commit=True,
    )
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    account_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_db.id,
            "name": "Yen card",
            "currency": "JPY",
        },
        commit=True,
    )
    category_db: AccountModel = await account_crud.create(
        db=db,
        obj_in=AccountCreate(
            user_id=user_db.id,
            kind=AccountKind.EXPENSE,
            classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
            name="Food",
        ),
        commit=True,
    )
    location_db: LocationModel = await location_crud.create(
        db=db, obj_in=LocationCreate(user_id=user_db.id, name="Some shop"), commit=True
    )
    expense_create_data: MovementRequest = MovementRequest(
        transaction_date=date(2025, 2, 10),
        source_amount=source_amount,
        source_currency="JPY",
        destination_amount=destination_amount,
        destination_currency="KWD",
        from_account_id=account_db.id,
        to_account_id=category_db.id,
        location_id=location_db.id,
    )
    transaction_processor: TransactionProcessor = factory.get_processor(
        db=db_transaction, user_id=user_db.id, transaction_type=TransactionType.EXPENSE
    )

    # Act / Assert
    with pytest.raises(AmountPrecisionExceeded) as exc:
        await transaction_processor.create(data=expense_create_data)

    await db_transaction.rollback()

    assert exc.value.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert exc.value.error_code == ErrorCodeType.AMOUNT_PRECISION
    assert exc.value.message == message
    transactions: list[TransactionModel] = (await db.scalars(select(TransactionModel))).all()
    assert transactions == []
