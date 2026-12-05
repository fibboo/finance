import calendar
from datetime import date, datetime, UTC
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Row
from sqlalchemy.ext.asyncio import AsyncSession

from app.crud.accounting.account import account_crud
from app.crud.accounting.posting import posting_crud
from app.crud.accounting.transaction import transaction_crud
from app.models.accounting.account import Account as AccountModel
from app.schemas.accounting.summary import CurrencyAmount, CurrencyRate, ExpenseTypeSpending, Summary
from app.schemas.base import CurrencyCode
from app.services.accounting import account_balance_service, exchange_rate_service
from app.utils import utils


def _get_month_bounds(*, month: date) -> tuple[date, date]:
    days_in_month: int = calendar.monthrange(month.year, month.month)[1]
    month_bounds: tuple[date, date] = (month.replace(day=1), month.replace(day=days_in_month))
    return month_bounds


def _get_estimated_unvalued_spent(
    *, unvalued_spent: list[CurrencyAmount], base_currency_rates: dict[CurrencyCode, Decimal], base_minor_units: int
) -> Decimal | None:
    if len(unvalued_spent) == 0:
        return None

    estimated_unvalued_spent: Decimal = Decimal("0")
    for currency_amount in unvalued_spent:
        estimate: Decimal | None = exchange_rate_service.get_estimate(
            amount=currency_amount.amount,
            currency=currency_amount.currency,
            base_currency_rates=base_currency_rates,
            base_minor_units=base_minor_units,
        )
        if estimate is None:
            return None

        estimated_unvalued_spent += estimate

    return estimated_unvalued_spent


def _get_estimate_rates(
    *,
    accounts_db: list[AccountModel],
    unvalued_account_sums: list[Row],
    unvalued_spent: list[CurrencyAmount],
    base_currency_rates: dict[CurrencyCode, Decimal],
) -> list[CurrencyRate]:
    estimated_currencies: set[CurrencyCode] = account_balance_service.get_estimated_currencies(
        accounts_db=accounts_db, unvalued_sums=unvalued_account_sums
    )
    estimated_currencies.update(currency_amount.currency for currency_amount in unvalued_spent)

    estimate_rates: list[CurrencyRate] = account_balance_service.get_estimate_rates(
        currencies=estimated_currencies, base_currency_rates=base_currency_rates
    )
    return estimate_rates


def _get_spending_by_type(
    *,
    valued_sums: list[Row],
    unvalued_sums: list[Row],
    base_currency_rates: dict[CurrencyCode, Decimal],
    base_minor_units: int,
) -> list[ExpenseTypeSpending]:
    valued_spent: dict[UUID, Decimal] = {valued_sum.classification_id: valued_sum.amount for valued_sum in valued_sums}
    unvalued_spent: dict[UUID, list[CurrencyAmount]] = {}
    for unvalued_sum in unvalued_sums:
        currency_amount = CurrencyAmount(currency=unvalued_sum.currency, amount=unvalued_sum.amount)
        unvalued_spent.setdefault(unvalued_sum.classification_id, []).append(currency_amount)

    spending_by_type: list[ExpenseTypeSpending] = []
    for classification_id in valued_spent.keys() | unvalued_spent.keys():
        spent: Decimal = utils.round_to_minor_units(
            amount=valued_spent.get(classification_id, Decimal("0")), minor_units=base_minor_units
        )
        estimated_unvalued_spent: Decimal | None = _get_estimated_unvalued_spent(
            unvalued_spent=unvalued_spent.get(classification_id, []),
            base_currency_rates=base_currency_rates,
            base_minor_units=base_minor_units,
        )
        estimated_spent: Decimal | None = None
        if estimated_unvalued_spent is not None:
            estimated_spent = spent + estimated_unvalued_spent

        spending_by_type.append(
            ExpenseTypeSpending(
                classification_id=classification_id,
                spent=spent,
                has_unvalued=classification_id in unvalued_spent,
                estimated_spent=estimated_spent,
            )
        )

    return spending_by_type


async def get_summary(*, db: AsyncSession, user_id: UUID, month: date | None) -> Summary:
    month_date: date = datetime.now(UTC).date() if month is None else month
    first_day, last_day = _get_month_bounds(month=month_date)
    base_minor_units: int = await account_balance_service.get_base_minor_units(db=db, user_id=user_id)
    accounts_db: list[AccountModel] = await account_crud.get_active_money_accounts(db=db, user_id=user_id)
    sums: Row = await transaction_crud.get_income_and_expense_sums(
        db=db, user_id=user_id, date_from=first_day, date_to=last_day
    )

    unvalued_sums: list[Row] = await transaction_crud.get_unvalued_expense_sums(
        db=db, user_id=user_id, date_from=first_day, date_to=last_day
    )
    type_sums: list[Row] = await transaction_crud.get_personal_expense_sums_by_classification(
        db=db, user_id=user_id, date_from=first_day, date_to=last_day
    )
    unvalued_type_sums: list[Row] = await transaction_crud.get_unvalued_personal_expense_sums_by_classification(
        db=db, user_id=user_id, date_from=first_day, date_to=last_day
    )

    total_balance: Decimal = account_balance_service.get_total_balance(
        accounts_db=accounts_db, base_minor_units=base_minor_units
    )
    earned: Decimal = utils.round_to_minor_units(amount=sums.income, minor_units=base_minor_units)
    spent: Decimal = utils.round_to_minor_units(amount=sums.expense, minor_units=base_minor_units)
    income_costs: Decimal = utils.round_to_minor_units(amount=sums.income_costs, minor_units=base_minor_units)
    unvalued_spent: list[CurrencyAmount] = [
        CurrencyAmount(currency=unvalued_sum.currency, amount=unvalued_sum.amount) for unvalued_sum in unvalued_sums
    ]
    unvalued_income_costs: list[CurrencyAmount] = [
        CurrencyAmount(currency=unvalued_sum.currency, amount=unvalued_sum.income_costs)
        for unvalued_sum in unvalued_sums
        if unvalued_sum.income_costs > 0
    ]
    unvalued_personal_spending: list[CurrencyAmount] = [
        CurrencyAmount(currency=unvalued_sum.currency, amount=unvalued_sum.amount - unvalued_sum.income_costs)
        for unvalued_sum in unvalued_sums
        if unvalued_sum.amount > unvalued_sum.income_costs
    ]

    account_ids: list[UUID] = [account_db.id for account_db in accounts_db]
    unvalued_account_sums: list[Row] = await posting_crud.get_unvalued_sums(db=db, account_ids=account_ids)
    if len(unvalued_spent) > 0 or len(unvalued_account_sums) > 0:
        base_currency_rates: dict[CurrencyCode, Decimal] = await exchange_rate_service.get_base_currency_rates(
            db=db, user_id=user_id
        )
    else:
        base_currency_rates: dict[CurrencyCode, Decimal] = {}

    unvalued_estimates: dict[UUID, Decimal | None] = account_balance_service.get_unvalued_estimates(
        accounts_db=accounts_db,
        unvalued_sums=unvalued_account_sums,
        base_currency_rates=base_currency_rates,
        base_minor_units=base_minor_units,
    )
    estimated_total_balance: Decimal | None = account_balance_service.get_estimated_total_balance(
        total_balance=total_balance, unvalued_estimates=unvalued_estimates
    )
    estimated_unvalued_spent: Decimal | None = _get_estimated_unvalued_spent(
        unvalued_spent=unvalued_spent,
        base_currency_rates=base_currency_rates,
        base_minor_units=base_minor_units,
    )
    estimated_unvalued_income_costs: Decimal | None = _get_estimated_unvalued_spent(
        unvalued_spent=unvalued_income_costs,
        base_currency_rates=base_currency_rates,
        base_minor_units=base_minor_units,
    )
    estimated_unvalued_personal_spending: Decimal | None = _get_estimated_unvalued_spent(
        unvalued_spent=unvalued_personal_spending,
        base_currency_rates=base_currency_rates,
        base_minor_units=base_minor_units,
    )
    estimated_income_costs: Decimal | None = None
    if estimated_unvalued_income_costs is not None:
        estimated_income_costs = income_costs + estimated_unvalued_income_costs

    estimated_personal_spending: Decimal | None = None
    if estimated_unvalued_personal_spending is not None:
        estimated_personal_spending = spent - income_costs + estimated_unvalued_personal_spending

    estimate_rates: list[CurrencyRate] = _get_estimate_rates(
        accounts_db=accounts_db,
        unvalued_account_sums=unvalued_account_sums,
        unvalued_spent=unvalued_spent,
        base_currency_rates=base_currency_rates,
    )
    spending_by_type: list[ExpenseTypeSpending] = _get_spending_by_type(
        valued_sums=type_sums,
        unvalued_sums=unvalued_type_sums,
        base_currency_rates=base_currency_rates,
        base_minor_units=base_minor_units,
    )
    summary = Summary(
        month=first_day,
        total_balance=total_balance,
        estimated_total_balance=estimated_total_balance,
        earned=earned,
        spent=spent,
        income_costs=income_costs,
        net_income=earned - income_costs,
        personal_spending=spent - income_costs,
        left_over=earned - spent,
        unvalued_spent=unvalued_spent,
        estimated_unvalued_spent=estimated_unvalued_spent,
        estimate_rates=estimate_rates,
        has_unvalued_income_costs=len(unvalued_income_costs) > 0,
        has_unvalued_personal_spending=len(unvalued_personal_spending) > 0,
        estimated_income_costs=estimated_income_costs,
        estimated_personal_spending=estimated_personal_spending,
        spending_by_type=spending_by_type,
    )
    return summary
