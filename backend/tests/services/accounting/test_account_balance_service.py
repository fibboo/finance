from datetime import date
from decimal import Decimal
from uuid import UUID

import pytest
from sqlalchemy import Row
from sqlalchemy.ext.asyncio import AsyncSession

from app.crud.accounting.account import account_crud
from app.crud.accounting.location import location_crud
from app.crud.accounting.posting import posting_crud
from app.crud.accounting.transaction import transaction_crud
from app.crud.user.user import user_crud
from app.models.accounting.account import Account as AccountModel
from app.models.accounting.location import Location as LocationModel
from app.models.user.user import User as UserModel
from app.schemas.accounting.account import AccountCreate, AccountKind
from app.schemas.accounting.account_summary import AccountBalanceSummary
from app.schemas.accounting.classification import ClassificationKind
from app.schemas.accounting.location import LocationCreate
from app.schemas.accounting.posting import PostingCreate
from app.schemas.accounting.summary import CurrencyRate
from app.schemas.accounting.transaction import TransactionCreate, TransactionType
from app.schemas.base import CurrencyCode
from app.schemas.user.external_user import ProviderType
from app.schemas.user.user import UserCreate
from app.services.accounting import classification_service
from app.services.accounting.account_balance_service import get_balance_summary, get_base_minor_units


@pytest.mark.parametrize(
    "base_currency, minor_units",
    [(None, 2), ("USD", 2), ("JPY", 0), ("KWD", 3)],
)
async def test_get_base_minor_units(db: AsyncSession, base_currency: CurrencyCode | None, minor_units: int):
    # arrange
    user_db: UserModel = await user_crud.create(
        db=db,
        obj_in=UserCreate(username="owner", registration_provider=ProviderType.TELEGRAM, base_currency=base_currency),
        commit=True,
    )

    # act
    base_minor_units: int = await get_base_minor_units(db=db, user_id=user_db.id)

    # assert
    assert base_minor_units == minor_units


@pytest.mark.parametrize(
    "base_currency_rates, estimated_total_balance, estimate_rates",
    [
        # 1 EUR is 1.25 USD and 1 GEL is 0.40 USD: 100.00 - 37.50 - 2.00
        (
            {"EUR": Decimal("1.25"), "GEL": Decimal("0.4")},
            Decimal("60.50"),
            [CurrencyRate(currency="EUR", rate=Decimal("1.25")), CurrencyRate(currency="GEL", rate=Decimal("0.4"))],
        ),
        # without a GEL rate the estimate is unknown, never a partial sum
        (
            {"EUR": Decimal("1.25")},
            None,
            [CurrencyRate(currency="EUR", rate=Decimal("1.25"))],
        ),
    ],
)
async def test_get_balance_summary_estimates_negative_unvalued_balances(
    db: AsyncSession,
    base_currency_rates: dict[CurrencyCode, Decimal],
    estimated_total_balance: Decimal | None,
    estimate_rates: list[CurrencyRate],
):
    # arrange
    user_db: UserModel = await user_crud.create(
        db=db,
        obj_in=UserCreate(username="owner", registration_provider=ProviderType.TELEGRAM, base_currency="USD"),
        commit=True,
    )
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id
    usd_account_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Checking",
            "currency": "USD",
            "balance": Decimal("100.004"),
            "base_balance": Decimal("100.004"),
        },
        commit=True,
    )

    # the EUR card owes 30 EUR waiting for a value, the GEL card 5 GEL, and the RSD card is left out of the population
    eur_card_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Card EUR",
            "currency": "EUR",
        },
        commit=True,
    )
    gel_card_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Card GEL",
            "currency": "GEL",
        },
        commit=True,
    )
    rsd_card_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Card RSD",
            "currency": "RSD",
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
        db=db, obj_in=LocationCreate(user_id=user_id, name="Shop"), commit=True
    )
    unvalued_expenses: list[tuple[AccountModel, CurrencyCode, Decimal]] = [
        (eur_card_db, "EUR", Decimal("30")),
        (gel_card_db, "GEL", Decimal("5")),
        (rsd_card_db, "RSD", Decimal("1000")),
    ]
    for card_db, currency, amount in unvalued_expenses:
        await transaction_crud.create_with_postings(
            db=db,
            obj_in=TransactionCreate(
                user_id=user_id,
                transaction_type=TransactionType.EXPENSE,
                transaction_date=date(2026, 10, 3),
                base_currency_amount=None,
                location_id=location_db.id,
            ),
            postings=[
                PostingCreate(account_id=card_db.id, amount=-amount, currency=currency, base_amount=None),
                PostingCreate(account_id=category_db.id, amount=amount, currency=currency, base_amount=None),
            ],
        )

    await db.commit()
    accounts_db: list[AccountModel] = [usd_account_db, eur_card_db, gel_card_db]
    unvalued_sums: list[Row] = await posting_crud.get_unvalued_sums(
        db=db, account_ids=[eur_card_db.id, gel_card_db.id, rsd_card_db.id]
    )

    # act
    balance_summary: AccountBalanceSummary = get_balance_summary(
        accounts_db=accounts_db,
        unvalued_sums=unvalued_sums,
        base_currency_rates=base_currency_rates,
        base_minor_units=2,
    )

    # assert
    assert balance_summary == AccountBalanceSummary(
        account_count=3,
        total_balance=Decimal("100.00"),
        estimated_total_balance=estimated_total_balance,
        has_unvalued_balance=True,
        estimate_rates=estimate_rates,
    )


async def test_get_balance_summary_empty():
    # act
    balance_summary: AccountBalanceSummary = get_balance_summary(
        accounts_db=[], unvalued_sums=[], base_currency_rates={}, base_minor_units=0
    )

    # assert
    assert balance_summary.model_dump(mode="json") == {
        "account_count": 0,
        "total_balance": "0",
        "estimated_total_balance": None,
        "has_unvalued_balance": False,
        "estimate_rates": [],
    }
