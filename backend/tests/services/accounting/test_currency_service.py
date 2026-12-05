from datetime import date, datetime, timedelta, UTC
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
import time_machine
from sqlalchemy.ext.asyncio import AsyncSession
from starlette import status

from app.configs.logging_settings import LogLevelType
from app.crud.accounting.account import account_crud
from app.crud.accounting.location import location_crud
from app.crud.accounting.transaction import transaction_crud
from app.crud.user.user import user_crud
from app.exceptions.conflict_409 import BaseCurrencyNotSet
from app.exceptions.not_fount_404 import EntityNotFound
from app.exceptions.unprocessable_422 import AmountPrecisionExceeded
from app.models.accounting.account import Account as AccountModel
from app.models.accounting.location import Location as LocationModel
from app.models.accounting.transaction import Transaction as TransactionModel
from app.models.user.user import User as UserModel
from app.schemas.accounting.account import AccountKind, CategoryPurpose
from app.schemas.accounting.classification import ClassificationKind
from app.schemas.accounting.currency import Currency, CurrencyItem
from app.schemas.accounting.location import LocationCreate
from app.schemas.accounting.posting import PostingCreate
from app.schemas.accounting.transaction import TransactionCreate, TransactionType
from app.schemas.base import EntityStatusType
from app.schemas.error_response import ErrorCodeType
from app.schemas.user.external_user import ProviderType
from app.schemas.user.user import UserCreate
from app.services.accounting import classification_service
from app.services.accounting.currency_service import (
    get_base_currency,
    get_currencies,
    get_currency,
    validate_amount_precision,
)


async def test_get_currency(db: AsyncSession):
    # Act
    currency: Currency = await get_currency(db=db, code="KWD")

    # Assert
    assert currency == Currency(code="KWD", name="Kuwaiti Dinar", minor_units=3)


async def test_get_currency_unknown_code(db: AsyncSession):
    # Act / Assert
    with pytest.raises(EntityNotFound) as exc:
        await get_currency(db=db, code="XXX")

    assert exc.value.error_code == ErrorCodeType.ENTITY_NOT_FOUND
    assert exc.value.log_message == "Currency not found by {'code': 'XXX'}"


@time_machine.travel(datetime(2026, 6, 15, 12, tzinfo=UTC), tick=False)
async def test_get_currencies_recent_use_order(db: AsyncSession):
    # Arrange
    user_db: UserModel = await user_crud.create(
        db=db, obj_in=UserCreate(username="owner", registration_provider=ProviderType.TELEGRAM), commit=True
    )
    user_id: UUID = user_db.id
    other_user_db: UserModel = await user_crud.create(
        db=db, obj_in=UserCreate(username="other-user", registration_provider=ProviderType.TELEGRAM), commit=True
    )
    other_user_id: UUID = other_user_db.id
    today: date = date(2026, 6, 15)
    wallets_db: dict[UUID, AccountModel] = {}
    categories_db: dict[UUID, AccountModel] = {}
    locations_db: dict[UUID, LocationModel] = {}
    for owner_id in [user_id, other_user_id]:
        owner_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
            db=db, user_id=owner_id
        )
        await db.commit()
        wallets_db[owner_id] = await account_crud.create(
            db=db,
            obj_in={
                "user_id": owner_id,
                "kind": AccountKind.ASSET,
                "classification_id": owner_types[ClassificationKind.MONEY_ACCOUNT],
                "name": "Wallet",
                "currency": "USD",
            },
            commit=True,
        )
        categories_db[owner_id] = await account_crud.create(
            db=db,
            obj_in={
                "user_id": owner_id,
                "kind": AccountKind.EXPENSE,
                "classification_id": owner_types[ClassificationKind.EXPENSE_CATEGORY],
                "category_purpose": CategoryPurpose.PERSONAL,
                "name": "Groceries",
            },
            commit=True,
        )
        locations_db[owner_id] = await location_crud.create(
            db=db, obj_in=LocationCreate(user_id=owner_id, name="Some shop"), commit=True
        )

    # USD and EUR are used three times today in expenses paid in EUR from USD, one posting each; RUB three times
    # dated tomorrow (still a local today east of UTC), two postings each, which are no extra uses; GEL twice within
    # the 90 days up to today and RSD once; TRY three times each two days ahead, 90 days ago, in deleted expenses and
    # in the expenses of another user, so that any of them counted would put TRY ahead of RUB
    expenses: list[tuple[UUID, str, str, date, EntityStatusType]] = [
        (user_id, "USD", "EUR", today, EntityStatusType.ACTIVE),
        (user_id, "USD", "EUR", today, EntityStatusType.ACTIVE),
        (user_id, "USD", "EUR", today, EntityStatusType.ACTIVE),
        (user_id, "RUB", "RUB", today + timedelta(days=1), EntityStatusType.ACTIVE),
        (user_id, "RUB", "RUB", today + timedelta(days=1), EntityStatusType.ACTIVE),
        (user_id, "RUB", "RUB", today + timedelta(days=1), EntityStatusType.ACTIVE),
        (user_id, "GEL", "GEL", today - timedelta(days=1), EntityStatusType.ACTIVE),
        (user_id, "GEL", "GEL", today - timedelta(days=89), EntityStatusType.ACTIVE),
        (user_id, "RSD", "RSD", today, EntityStatusType.ACTIVE),
        (user_id, "TRY", "TRY", today + timedelta(days=2), EntityStatusType.ACTIVE),
        (user_id, "TRY", "TRY", today + timedelta(days=2), EntityStatusType.ACTIVE),
        (user_id, "TRY", "TRY", today + timedelta(days=2), EntityStatusType.ACTIVE),
        (user_id, "TRY", "TRY", today - timedelta(days=90), EntityStatusType.ACTIVE),
        (user_id, "TRY", "TRY", today - timedelta(days=90), EntityStatusType.ACTIVE),
        (user_id, "TRY", "TRY", today - timedelta(days=90), EntityStatusType.ACTIVE),
        (user_id, "TRY", "TRY", today, EntityStatusType.DELETED),
        (user_id, "TRY", "TRY", today, EntityStatusType.DELETED),
        (user_id, "TRY", "TRY", today, EntityStatusType.DELETED),
        (other_user_id, "TRY", "TRY", today, EntityStatusType.ACTIVE),
        (other_user_id, "TRY", "TRY", today, EntityStatusType.ACTIVE),
        (other_user_id, "TRY", "TRY", today, EntityStatusType.ACTIVE),
    ]
    for owner_id, source_currency, destination_currency, transaction_date, transaction_status in expenses:
        expense_db: TransactionModel = await transaction_crud.create_with_postings(
            db=db,
            obj_in=TransactionCreate(
                user_id=owner_id,
                transaction_type=TransactionType.EXPENSE,
                transaction_date=transaction_date,
                base_currency_amount=Decimal("10"),
                location_id=locations_db[owner_id].id,
            ),
            postings=[
                PostingCreate(
                    account_id=wallets_db[owner_id].id,
                    amount=Decimal("-10"),
                    currency=source_currency,
                    base_amount=Decimal("-10"),
                ),
                PostingCreate(
                    account_id=categories_db[owner_id].id,
                    amount=Decimal("10"),
                    currency=destination_currency,
                    base_amount=Decimal("10"),
                ),
            ],
        )
        await transaction_crud.update_orm(db=db, obj_in={"status": transaction_status}, id=expense_db.id)
    await db.commit()

    # Act
    currencies: list[CurrencyItem] = await get_currencies(db=db, user_id=user_id)

    # Assert
    assert currencies == [
        CurrencyItem(key="USD", label="US Dollar", minor_units=2),
        CurrencyItem(key="EUR", label="Euro", minor_units=2),
        CurrencyItem(key="RUB", label="Russian Ruble", minor_units=2),
        CurrencyItem(key="GEL", label="Georgian Lari", minor_units=2),
        CurrencyItem(key="RSD", label="Serbian Dinar", minor_units=2),
        CurrencyItem(key="TRY", label="Turkish Lira", minor_units=2),
        CurrencyItem(key="JPY", label="Japanese Yen", minor_units=0),
        CurrencyItem(key="KWD", label="Kuwaiti Dinar", minor_units=3),
    ]


async def test_get_currencies_without_transactions(db: AsyncSession):
    # Act
    currencies: list[CurrencyItem] = await get_currencies(db=db, user_id=uuid4())

    # Assert
    assert [currency.key for currency in currencies] == ["USD", "EUR", "RSD", "GEL", "TRY", "RUB", "JPY", "KWD"]


async def test_get_base_currency(db: AsyncSession):
    # Arrange
    user_db: UserModel = await user_crud.create(
        db=db,
        obj_in=UserCreate(username="test", registration_provider=ProviderType.TELEGRAM, base_currency="KWD"),
        commit=True,
    )

    # Act
    base_currency: Currency = await get_base_currency(db=db, user_id=user_db.id)

    # Assert
    assert base_currency == Currency(code="KWD", name="Kuwaiti Dinar", minor_units=3)


async def test_get_base_currency_not_set(db: AsyncSession, db_transaction: AsyncSession):
    # Arrange
    user_create = UserCreate(username="test", registration_provider=ProviderType.TELEGRAM)
    user_db: UserModel = await user_crud.create(db=db, obj_in=user_create, commit=True)

    # Act / Assert
    with pytest.raises(BaseCurrencyNotSet) as exc:
        await get_base_currency(db=db_transaction, user_id=user_db.id)

    await db_transaction.rollback()

    assert exc.value.status_code == status.HTTP_409_CONFLICT
    assert exc.value.error_code == ErrorCodeType.BASE_CURRENCY_NOT_SET
    assert exc.value.log_level == LogLevelType.INFO


async def test_get_base_currency_user_not_found(db: AsyncSession):
    # Act / Assert
    with pytest.raises(EntityNotFound) as exc:
        await get_base_currency(db=db, user_id=uuid4())

    assert exc.value.status_code == status.HTTP_404_NOT_FOUND
    assert exc.value.error_code == ErrorCodeType.ENTITY_NOT_FOUND


@pytest.mark.parametrize(
    ("amount", "currency", "minor_units"),
    [
        (Decimal("1"), "JPY", 0),
        (Decimal("1.00"), "JPY", 0),
        (Decimal("1.01"), "USD", 2),
        (Decimal("1.010"), "USD", 2),
        (Decimal("1.001"), "KWD", 3),
        (None, "JPY", 0),
    ],
    ids=["zero_digits", "zero_digits_trailing_zeros", "two_digits", "two_digits_trailing_zero", "three_digits", "none"],
)
def test_validate_amount_precision_ok(amount: Decimal | None, currency: str, minor_units: int):
    # Act
    result: None = validate_amount_precision(
        field="source_amount", amount=amount, currency=currency, minor_units=minor_units
    )

    # Assert
    assert result is None


@pytest.mark.parametrize(
    ("amount", "currency", "minor_units"),
    [(Decimal("1.1"), "JPY", 0), (Decimal("1.001"), "USD", 2), (Decimal("1.0001"), "KWD", 3)],
    ids=["zero_digits", "two_digits", "three_digits"],
)
def test_validate_amount_precision_exceeded(amount: Decimal, currency: str, minor_units: int):
    # Act / Assert
    with pytest.raises(AmountPrecisionExceeded) as exc:
        validate_amount_precision(field="source_amount", amount=amount, currency=currency, minor_units=minor_units)

    assert exc.value.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert exc.value.error_code == ErrorCodeType.AMOUNT_PRECISION
    assert exc.value.message == f"source_amount has more than {minor_units} decimal places for {currency}"
