from decimal import Decimal
from uuid import UUID

from sqlalchemy import Row
from sqlalchemy.ext.asyncio import AsyncSession

from app.crud.user.user import user_crud
from app.models.accounting.account import Account as AccountModel
from app.models.user.user import User as UserModel
from app.schemas.accounting.account_summary import AccountBalanceSummary
from app.schemas.accounting.currency import Currency
from app.schemas.accounting.summary import CurrencyRate
from app.schemas.base import CurrencyCode
from app.services.accounting import currency_service, exchange_rate_service
from app.utils import utils

NO_BASE_CURRENCY_MINOR_UNITS: int = 2


async def get_base_minor_units(*, db: AsyncSession, user_id: UUID) -> int:
    user_db: UserModel | None = await user_crud.get_or_none(db=db, id=user_id)
    if user_db is None or user_db.base_currency is None:
        return NO_BASE_CURRENCY_MINOR_UNITS

    base_currency: Currency = await currency_service.get_currency(db=db, code=user_db.base_currency)
    return base_currency.minor_units


def get_total_balance(*, accounts_db: list[AccountModel], base_minor_units: int) -> Decimal:
    total_balance: Decimal = utils.round_to_minor_units(amount=Decimal("0"), minor_units=base_minor_units)
    for account_db in accounts_db:
        total_balance += utils.round_to_minor_units(amount=account_db.base_balance, minor_units=base_minor_units)

    return total_balance


def get_unvalued_estimates(
    *,
    accounts_db: list[AccountModel],
    unvalued_sums: list[Row],
    base_currency_rates: dict[CurrencyCode, Decimal],
    base_minor_units: int,
) -> dict[UUID, Decimal | None]:
    currencies: dict[UUID, CurrencyCode] = {account_db.id: account_db.currency for account_db in accounts_db}
    unvalued_estimates: dict[UUID, Decimal | None] = {}
    for unvalued_sum in unvalued_sums:
        unvalued_estimates[unvalued_sum.account_id] = exchange_rate_service.get_estimate(
            amount=unvalued_sum.amount,
            currency=currencies[unvalued_sum.account_id],
            base_currency_rates=base_currency_rates,
            base_minor_units=base_minor_units,
        )

    return unvalued_estimates


def get_estimated_total_balance(
    *, total_balance: Decimal, unvalued_estimates: dict[UUID, Decimal | None]
) -> Decimal | None:
    if len(unvalued_estimates) == 0 or None in unvalued_estimates.values():
        return None

    estimated_total_balance: Decimal = total_balance
    for unvalued_estimate in unvalued_estimates.values():
        estimated_total_balance += unvalued_estimate

    return estimated_total_balance


def get_estimated_currencies(*, accounts_db: list[AccountModel], unvalued_sums: list[Row]) -> set[CurrencyCode]:
    currencies: dict[UUID, CurrencyCode] = {account_db.id: account_db.currency for account_db in accounts_db}
    estimated_currencies: set[CurrencyCode] = {currencies[unvalued_sum.account_id] for unvalued_sum in unvalued_sums}
    return estimated_currencies


def get_estimate_rates(
    *, currencies: set[CurrencyCode], base_currency_rates: dict[CurrencyCode, Decimal]
) -> list[CurrencyRate]:
    estimate_rates: list[CurrencyRate] = [
        CurrencyRate(currency=currency, rate=base_currency_rates[currency])
        for currency in sorted(currencies)
        if currency in base_currency_rates
    ]
    return estimate_rates


def get_balance_summary(
    *,
    accounts_db: list[AccountModel],
    unvalued_sums: list[Row],
    base_currency_rates: dict[CurrencyCode, Decimal],
    base_minor_units: int,
) -> AccountBalanceSummary:
    account_ids: set[UUID] = {account_db.id for account_db in accounts_db}
    account_unvalued_sums: list[Row] = [
        unvalued_sum for unvalued_sum in unvalued_sums if unvalued_sum.account_id in account_ids
    ]
    total_balance: Decimal = get_total_balance(accounts_db=accounts_db, base_minor_units=base_minor_units)
    unvalued_estimates: dict[UUID, Decimal | None] = get_unvalued_estimates(
        accounts_db=accounts_db,
        unvalued_sums=account_unvalued_sums,
        base_currency_rates=base_currency_rates,
        base_minor_units=base_minor_units,
    )
    estimated_currencies: set[CurrencyCode] = get_estimated_currencies(
        accounts_db=accounts_db, unvalued_sums=account_unvalued_sums
    )
    balance_summary = AccountBalanceSummary(
        account_count=len(accounts_db),
        total_balance=total_balance,
        estimated_total_balance=get_estimated_total_balance(
            total_balance=total_balance, unvalued_estimates=unvalued_estimates
        ),
        has_unvalued_balance=len(unvalued_estimates) > 0,
        estimate_rates=get_estimate_rates(currencies=estimated_currencies, base_currency_rates=base_currency_rates),
    )
    return balance_summary
