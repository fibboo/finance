from datetime import date, datetime, timedelta, UTC
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
import time_machine
from fastapi_pagination import Page
from pytest_httpx import HTTPXMock
from sqlalchemy.ext.asyncio import AsyncSession

from app.crud.accounting.account import account_crud
from app.crud.accounting.classification import classification_crud
from app.crud.accounting.location import location_crud
from app.crud.accounting.transaction import transaction_crud
from app.crud.user.user import user_crud
from app.models.accounting.account import Account as AccountModel
from app.models.accounting.classification import Classification as ClassificationModel
from app.models.accounting.location import Location as LocationModel
from app.models.accounting.transaction import Transaction as TransactionModel
from app.models.user.user import User as UserModel
from app.schemas.accounting.account import Account, AccountCreate, AccountKind, AccountRequest
from app.schemas.accounting.account_summary import (
    AccountBalanceSummary,
    AccountSummary,
    AccountSummaryRequest,
    AccountTypeBalance,
)
from app.schemas.accounting.classification import ClassificationKind
from app.schemas.accounting.location import LocationCreate
from app.schemas.accounting.posting import PostingCreate
from app.schemas.accounting.summary import CurrencyRate, Summary
from app.schemas.accounting.transaction import TransactionCreate, TransactionType
from app.schemas.base import CurrencyCode, EntityStatusType
from app.schemas.user.external_user import ProviderType
from app.schemas.user.user import UserCreate
from app.services.accounting import account_service, classification_service, summary_service
from app.services.accounting.account_summary_service import get_account_summary


async def test_get_account_summary_by_type_and_selection(db: AsyncSession, httpx_mock: HTTPXMock):
    # arrange
    user_db: UserModel = await user_crud.create(
        db=db,
        obj_in=UserCreate(username="owner", registration_provider=ProviderType.TELEGRAM, base_currency="USD"),
        commit=True,
    )
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id
    cash_type_db: ClassificationModel = await classification_crud.create(
        db=db, obj_in={"user_id": user_id, "kind": ClassificationKind.MONEY_ACCOUNT, "name": "Cash"}, commit=True
    )
    cards_type_db: ClassificationModel = await classification_crud.create(
        db=db, obj_in={"user_id": user_id, "kind": ClassificationKind.MONEY_ACCOUNT, "name": "Cards"}, commit=True
    )
    await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "user_id": user_id,
            "name": "Checking",
            "currency": "USD",
            "balance": Decimal("100"),
            "base_balance": Decimal("100"),
            "classification_id": cash_type_db.id,
        },
        commit=True,
    )

    # the EUR card owes 10 EUR waiting for a value; a deleted card of the same type is left out of the active ones
    eur_card_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "user_id": user_id,
            "name": "Card EUR",
            "currency": "EUR",
            "balance": Decimal("-10"),
            "classification_id": cards_type_db.id,
        },
        commit=True,
    )
    await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "user_id": user_id,
            "name": "Old card",
            "currency": "USD",
            "classification_id": cards_type_db.id,
            "status": EntityStatusType.DELETED,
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
            PostingCreate(account_id=eur_card_db.id, amount=Decimal("-10"), currency="EUR", base_amount=None),
            PostingCreate(account_id=category_db.id, amount=Decimal("10"), currency="EUR", base_amount=None),
        ],
    )
    await db.commit()

    # another user's account in another user's type is never shown, even when its type is asked for
    other_user_db: UserModel = await user_crud.create(
        db=db,
        obj_in=UserCreate(username="other", registration_provider=ProviderType.TELEGRAM, base_currency="USD"),
        commit=True,
    )
    other_type_db: ClassificationModel = await classification_crud.create(
        db=db,
        obj_in={"user_id": other_user_db.id, "kind": ClassificationKind.MONEY_ACCOUNT, "name": "Cards"},
        commit=True,
    )
    await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "user_id": other_user_db.id,
            "name": "Other",
            "currency": "USD",
            "balance": Decimal("1000"),
            "base_balance": Decimal("1000"),
            "classification_id": other_type_db.id,
        },
        commit=True,
    )

    # 1 EUR is 1.25 USD
    httpx_mock.add_response(
        method="GET",
        url="https://open.er-api.test/v6/latest/USD",
        json={"result": "success", "base_code": "USD", "rates": {"USD": 1, "EUR": 0.8}},
    )
    request = AccountSummaryRequest(classification_ids=[cards_type_db.id, other_type_db.id])

    # act
    account_summary: AccountSummary = await get_account_summary(db=db, request=request, user_id=user_id)

    # assert
    assert account_summary.model_dump(mode="json") == {
        "total": {
            "account_count": 2,
            "total_balance": "100.00",
            "estimated_total_balance": "87.50",
            "has_unvalued_balance": True,
            "estimate_rates": [{"currency": "EUR", "rate": "1.25"}],
        },
        "filtered": {
            "account_count": 1,
            "total_balance": "0.00",
            "estimated_total_balance": "-12.50",
            "has_unvalued_balance": True,
            "estimate_rates": [{"currency": "EUR", "rate": "1.25"}],
        },
        "types": [
            {
                "account_count": 1,
                "total_balance": "0.00",
                "estimated_total_balance": "-12.50",
                "has_unvalued_balance": True,
                "estimate_rates": [{"currency": "EUR", "rate": "1.25"}],
                "classification_id": str(cards_type_db.id),
            },
            {
                "account_count": 1,
                "total_balance": "100.00",
                "estimated_total_balance": None,
                "has_unvalued_balance": False,
                "estimate_rates": [],
                "classification_id": str(cash_type_db.id),
            },
        ],
    }


@pytest.mark.parametrize(
    "search_term, type_names, statuses, account_count, total_balance",
    [
        (None, [], [EntityStatusType.ACTIVE], 106, Decimal("155.00")),
        ("travel", [], [EntityStatusType.ACTIVE], 12, Decimal("61.00")),
        ("travel", ["Cash"], [EntityStatusType.ACTIVE], 11, Decimal("11.00")),
        ("travel", ["Savings"], [EntityStatusType.ACTIVE, EntityStatusType.DELETED], 2, Decimal("50.00")),
        (None, [], [EntityStatusType.DELETED], 2, Decimal("0.00")),
        (None, ["Unknown"], [EntityStatusType.ACTIVE], 0, Decimal("0.00")),
    ],
)
async def test_get_account_summary_complete_selection(
    db: AsyncSession,
    search_term: str | None,
    type_names: list[str],
    statuses: list[EntityStatusType],
    account_count: int,
    total_balance: Decimal,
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
    cash_type_db: ClassificationModel = await classification_crud.create(
        db=db, obj_in={"user_id": user_id, "kind": ClassificationKind.MONEY_ACCOUNT, "name": "Cash"}, commit=True
    )
    savings_type_db: ClassificationModel = await classification_crud.create(
        db=db, obj_in={"user_id": user_id, "kind": ClassificationKind.MONEY_ACCOUNT, "name": "Savings"}, commit=True
    )
    type_ids: dict[str, UUID] = {"Cash": cash_type_db.id, "Savings": savings_type_db.id, "Unknown": uuid4()}

    # 105 cash accounts of 1.00 each, more than a page holds; every tenth is named Travel (11 of them)
    cash_accounts: list[dict] = []
    for number in range(105):
        name: str = f"Travel {number:03}" if number % 10 == 0 else f"Wallet {number:03}"
        cash_accounts.append(
            {
                "kind": AccountKind.ASSET,
                "user_id": user_id,
                "name": name,
                "currency": "USD",
                "balance": Decimal("1"),
                "base_balance": Decimal("1"),
                "classification_id": cash_type_db.id,
            }
        )
    await account_crud.create_batch(db=db, objs_in=cash_accounts, commit=True)

    # a deposit of 50.00 found by its description, and two deleted savings accounts, one of them named Travel
    savings_accounts: list[dict] = [
        {
            "kind": AccountKind.ASSET,
            "user_id": user_id,
            "name": "Deposit",
            "description": "Travel fund",
            "currency": "USD",
            "balance": Decimal("50"),
            "base_balance": Decimal("50"),
            "classification_id": savings_type_db.id,
        },
        {
            "kind": AccountKind.ASSET,
            "user_id": user_id,
            "name": "Travel box",
            "currency": "USD",
            "classification_id": savings_type_db.id,
            "status": EntityStatusType.DELETED,
        },
        {
            "kind": AccountKind.ASSET,
            "user_id": user_id,
            "name": "Old deposit",
            "currency": "USD",
            "classification_id": savings_type_db.id,
            "status": EntityStatusType.DELETED,
        },
    ]
    await account_crud.create_batch(db=db, objs_in=savings_accounts, commit=True)

    # categories and another user's money account never count, whatever they are named
    await account_crud.create(
        db=db,
        obj_in=AccountCreate(
            user_id=user_id,
            kind=AccountKind.EXPENSE,
            classification_id=user_types[ClassificationKind.EXPENSE_CATEGORY],
            name="Travel",
        ),
        commit=True,
    )
    other_user_db: UserModel = await user_crud.create(
        db=db, obj_in=UserCreate(username="other", registration_provider=ProviderType.TELEGRAM), commit=True
    )
    other_user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(
        db=db, user_id=other_user_db.id
    )
    await db.commit()
    await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "user_id": other_user_db.id,
            "classification_id": other_user_types[ClassificationKind.MONEY_ACCOUNT],
            "name": "Travel other",
            "currency": "USD",
            "balance": Decimal("1000"),
            "base_balance": Decimal("1000"),
        },
        commit=True,
    )
    request = AccountSummaryRequest(
        search_term=search_term,
        classification_ids=[type_ids[type_name] for type_name in type_names],
        statuses=statuses,
    )

    # act
    account_summary: AccountSummary = await get_account_summary(db=db, request=request, user_id=user_id)

    # assert
    assert account_summary.filtered == AccountBalanceSummary(
        account_count=account_count,
        total_balance=total_balance,
        estimated_total_balance=None,
        has_unvalued_balance=False,
        estimate_rates=[],
    )
    assert account_summary.total == AccountBalanceSummary(
        account_count=106,
        total_balance=Decimal("155.00"),
        estimated_total_balance=None,
        has_unvalued_balance=False,
        estimate_rates=[],
    )
    assert account_summary.types == [
        AccountTypeBalance(
            account_count=105,
            total_balance=Decimal("105.00"),
            estimated_total_balance=None,
            has_unvalued_balance=False,
            estimate_rates=[],
            classification_id=cash_type_db.id,
        ),
        AccountTypeBalance(
            account_count=1,
            total_balance=Decimal("50.00"),
            estimated_total_balance=None,
            has_unvalued_balance=False,
            estimate_rates=[],
            classification_id=savings_type_db.id,
        ),
    ]


async def test_get_account_summary_minor_units_and_missing_rate(db: AsyncSession, httpx_mock: HTTPXMock):
    # arrange
    user_db: UserModel = await user_crud.create(
        db=db,
        obj_in=UserCreate(username="owner", registration_provider=ProviderType.TELEGRAM, base_currency="JPY"),
        commit=True,
    )
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id
    main_type_db: ClassificationModel = await classification_crud.create(
        db=db, obj_in={"user_id": user_id, "kind": ClassificationKind.MONEY_ACCOUNT, "name": "Main"}, commit=True
    )
    cards_type_db: ClassificationModel = await classification_crud.create(
        db=db, obj_in={"user_id": user_id, "kind": ClassificationKind.MONEY_ACCOUNT, "name": "Cards"}, commit=True
    )

    # base values round to whole yen: 1500.6 to 1501 and -700.4 to -700; the KWD account owes 1.000 KWD valued at
    # -700.4 JPY and 0.250 KWD more waiting for a value, the EUR and GEL cards owe only unvalued amounts
    await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "user_id": user_id,
            "name": "Checking",
            "currency": "USD",
            "balance": Decimal("10"),
            "base_balance": Decimal("1500.6"),
            "classification_id": main_type_db.id,
        },
        commit=True,
    )
    kwd_account_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "user_id": user_id,
            "name": "Dinar",
            "currency": "KWD",
            "balance": Decimal("-1.250"),
            "base_balance": Decimal("-700.4"),
            "classification_id": main_type_db.id,
        },
        commit=True,
    )
    eur_card_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "user_id": user_id,
            "name": "Card EUR",
            "currency": "EUR",
            "balance": Decimal("-20"),
            "classification_id": cards_type_db.id,
        },
        commit=True,
    )
    gel_card_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "user_id": user_id,
            "name": "Card GEL",
            "currency": "GEL",
            "balance": Decimal("-5"),
            "classification_id": cards_type_db.id,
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
        (kwd_account_db, "KWD", Decimal("0.250")),
        (eur_card_db, "EUR", Decimal("20")),
        (gel_card_db, "GEL", Decimal("5")),
    ]
    for account_db, currency, amount in unvalued_expenses:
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
                PostingCreate(account_id=account_db.id, amount=-amount, currency=currency, base_amount=None),
                PostingCreate(account_id=category_db.id, amount=amount, currency=currency, base_amount=None),
            ],
        )

    await db.commit()

    # 1 KWD is 500 JPY and 1 EUR is 187.5 JPY; the provider has no GEL rate
    httpx_mock.add_response(
        method="GET",
        url="https://open.er-api.test/v6/latest/USD",
        json={"result": "success", "base_code": "USD", "rates": {"USD": 1, "JPY": 150, "KWD": 0.3, "EUR": 0.8}},
    )
    request = AccountSummaryRequest(classification_ids=[main_type_db.id])

    # act
    account_summary: AccountSummary = await get_account_summary(db=db, request=request, user_id=user_id)

    # assert
    kwd_rate = CurrencyRate(currency="KWD", rate=Decimal("500"))
    eur_rate = CurrencyRate(currency="EUR", rate=Decimal("187.5"))
    assert account_summary == AccountSummary(
        total=AccountBalanceSummary(
            account_count=4,
            total_balance=Decimal("801"),
            estimated_total_balance=None,
            has_unvalued_balance=True,
            estimate_rates=[eur_rate, kwd_rate],
        ),
        filtered=AccountBalanceSummary(
            account_count=2,
            total_balance=Decimal("801"),
            estimated_total_balance=Decimal("676"),
            has_unvalued_balance=True,
            estimate_rates=[kwd_rate],
        ),
        types=[
            AccountTypeBalance(
                account_count=2,
                total_balance=Decimal("0"),
                estimated_total_balance=None,
                has_unvalued_balance=True,
                estimate_rates=[eur_rate],
                classification_id=cards_type_db.id,
            ),
            AccountTypeBalance(
                account_count=2,
                total_balance=Decimal("801"),
                estimated_total_balance=Decimal("676"),
                has_unvalued_balance=True,
                estimate_rates=[kwd_rate],
                classification_id=main_type_db.id,
            ),
        ],
    )


async def test_get_account_summary_agrees_with_accounts_and_summary(db: AsyncSession, httpx_mock: HTTPXMock):
    # arrange
    user_db: UserModel = await user_crud.create(
        db=db,
        obj_in=UserCreate(username="owner", registration_provider=ProviderType.TELEGRAM, base_currency="USD"),
        commit=True,
    )
    user_types: dict[ClassificationKind, UUID] = await classification_service.ensure_defaults(db=db, user_id=user_db.id)
    await db.commit()
    user_id: UUID = user_db.id

    # each base value rounds on its own: 100.005 to 100.00 and 0.015 to 0.02; the EUR card is valued in part
    await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Checking",
            "currency": "USD",
            "balance": Decimal("100.005"),
            "base_balance": Decimal("100.005"),
        },
        commit=True,
    )
    await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Spare",
            "currency": "GEL",
            "balance": Decimal("0.04"),
            "base_balance": Decimal("0.015"),
        },
        commit=True,
    )
    eur_card_db: AccountModel = await account_crud.create(
        db=db,
        obj_in={
            "kind": AccountKind.ASSET,
            "classification_id": user_types[ClassificationKind.MONEY_ACCOUNT],
            "user_id": user_id,
            "name": "Card EUR",
            "currency": "EUR",
            "balance": Decimal("-130"),
            "base_balance": Decimal("-110"),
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
            PostingCreate(account_id=eur_card_db.id, amount=Decimal("-30"), currency="EUR", base_amount=None),
            PostingCreate(account_id=category_db.id, amount=Decimal("30"), currency="EUR", base_amount=None),
        ],
    )
    await db.commit()

    # 1 EUR is 1.25 USD
    httpx_mock.add_response(
        method="GET",
        url="https://open.er-api.test/v6/latest/USD",
        json={"result": "success", "base_code": "USD", "rates": {"USD": 1, "EUR": 0.8}},
    )
    summary: Summary = await summary_service.get_summary(db=db, user_id=user_id, month=date(2026, 10, 1))
    accounts: Page[Account] = await account_service.get_accounts(
        db=db, request=AccountRequest(kinds=[AccountKind.ASSET]), user_id=user_id
    )

    # act
    account_summary: AccountSummary = await get_account_summary(db=db, request=AccountSummaryRequest(), user_id=user_id)

    # assert
    estimated_balances: list[Decimal] = [
        account.base_currency_balance if account.estimated_base_balance is None else account.estimated_base_balance
        for account in accounts.items
    ]
    assert account_summary.total.total_balance == Decimal("-9.98")
    assert account_summary.total.total_balance == summary.total_balance
    assert account_summary.total.total_balance == sum(account.base_currency_balance for account in accounts.items)
    assert account_summary.total.estimated_total_balance == Decimal("-47.48")
    assert account_summary.total.estimated_total_balance == summary.estimated_total_balance
    assert account_summary.total.estimated_total_balance == sum(estimated_balances)
    assert account_summary.filtered == account_summary.total


@time_machine.travel(datetime(2026, 6, 15, 12, tzinfo=UTC), tick=False)
async def test_get_account_summary_types_by_recent_use(db: AsyncSession):
    # arrange
    user_db: UserModel = await user_crud.create(
        db=db,
        obj_in=UserCreate(username="owner", registration_provider=ProviderType.TELEGRAM, base_currency="USD"),
        commit=True,
    )
    user_id: UUID = user_db.id
    today: date = date(2026, 6, 15)
    types_db: dict[str, ClassificationModel] = {}
    for type_name in ["Transfers", "Edge end", "Edge start", "alpha", "Beta", "Outside", "Deleted only", "Unused"]:
        types_db[type_name] = await classification_crud.create(
            db=db,
            obj_in={"user_id": user_id, "kind": ClassificationKind.MONEY_ACCOUNT, "name": type_name},
            commit=True,
        )

    # every type but Unused has an active account at a zero balance, except Deleted only, whose account is deleted
    accounts_db: dict[str, AccountModel] = {}
    account_types: list[tuple[str, str, EntityStatusType]] = [
        ("From", "Transfers", EntityStatusType.ACTIVE),
        ("To", "Transfers", EntityStatusType.ACTIVE),
        ("End", "Edge end", EntityStatusType.ACTIVE),
        ("Start", "Edge start", EntityStatusType.ACTIVE),
        ("Alpha account", "alpha", EntityStatusType.ACTIVE),
        ("Beta account", "Beta", EntityStatusType.ACTIVE),
        ("Outside account", "Outside", EntityStatusType.ACTIVE),
        ("Deleted account", "Deleted only", EntityStatusType.DELETED),
    ]
    for account_name, type_name, account_status in account_types:
        accounts_db[account_name] = await account_crud.create(
            db=db,
            obj_in={
                "kind": AccountKind.ASSET,
                "user_id": user_id,
                "name": account_name,
                "currency": "USD",
                "classification_id": types_db[type_name].id,
                "status": account_status,
            },
            commit=True,
        )

    equity_db: AccountModel = await account_crud.create(
        db=db,
        obj_in=AccountCreate(user_id=user_id, kind=AccountKind.EQUITY, name="Adjustments"),
        commit=True,
    )

    # Transfers: two transfers between its own two accounts count once for each account, 4 in all; Edge end: 3
    # adjustments on the window's last day, tomorrow; Edge start: 2 on its first day, 89 days ago; Outside: 5 a day
    # past each edge and one deleted inside the window, none of which counts, so alpha, Beta and Outside tie at 0
    adjustments: list[tuple[str, date, EntityStatusType]] = [
        ("End", today + timedelta(days=1), EntityStatusType.ACTIVE),
        ("End", today + timedelta(days=1), EntityStatusType.ACTIVE),
        ("End", today + timedelta(days=1), EntityStatusType.ACTIVE),
        ("Start", today - timedelta(days=89), EntityStatusType.ACTIVE),
        ("Start", today - timedelta(days=89), EntityStatusType.ACTIVE),
        ("Outside account", today - timedelta(days=90), EntityStatusType.ACTIVE),
        ("Outside account", today - timedelta(days=90), EntityStatusType.ACTIVE),
        ("Outside account", today - timedelta(days=90), EntityStatusType.ACTIVE),
        ("Outside account", today + timedelta(days=2), EntityStatusType.ACTIVE),
        ("Outside account", today + timedelta(days=2), EntityStatusType.ACTIVE),
        ("Outside account", today, EntityStatusType.DELETED),
    ]
    for account_name, transaction_date, transaction_status in adjustments:
        adjustment_db: TransactionModel = await transaction_crud.create_with_postings(
            db=db,
            obj_in=TransactionCreate(
                user_id=user_id,
                transaction_type=TransactionType.ADJUSTMENT,
                transaction_date=transaction_date,
                base_currency_amount=Decimal("1"),
            ),
            postings=[
                PostingCreate(account_id=equity_db.id, amount=Decimal("-1"), currency="USD", base_amount=Decimal("-1")),
                PostingCreate(
                    account_id=accounts_db[account_name].id,
                    amount=Decimal("1"),
                    currency="USD",
                    base_amount=Decimal("1"),
                ),
            ],
        )
        await transaction_crud.update_orm(db=db, obj_in={"status": transaction_status}, id=adjustment_db.id)

    for transaction_date in [today, today - timedelta(days=1)]:
        await transaction_crud.create_with_postings(
            db=db,
            obj_in=TransactionCreate(
                user_id=user_id,
                transaction_type=TransactionType.TRANSFER,
                transaction_date=transaction_date,
                base_currency_amount=Decimal("1"),
            ),
            postings=[
                PostingCreate(
                    account_id=accounts_db["From"].id, amount=Decimal("-1"), currency="USD", base_amount=Decimal("-1")
                ),
                PostingCreate(
                    account_id=accounts_db["To"].id, amount=Decimal("1"), currency="USD", base_amount=Decimal("1")
                ),
            ],
        )

    await db.commit()

    # act
    account_summary: AccountSummary = await get_account_summary(db=db, request=AccountSummaryRequest(), user_id=user_id)

    # assert
    type_names: dict[UUID, str] = {type_db.id: type_name for type_name, type_db in types_db.items()}
    assert [type_names[type_balance.classification_id] for type_balance in account_summary.types] == [
        "Transfers",
        "Edge end",
        "Edge start",
        "alpha",
        "Beta",
        "Outside",
    ]
    assert [type_balance.account_count for type_balance in account_summary.types] == [2, 1, 1, 1, 1, 1]
    assert [type_balance.total_balance for type_balance in account_summary.types] == [Decimal("0.00")] * 6
