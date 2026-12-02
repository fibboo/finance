from datetime import date, datetime, UTC
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Row
from sqlalchemy.ext.asyncio import AsyncSession

from app.crud.accounting.account import account_crud
from app.crud.accounting.classification import classification_crud
from app.crud.accounting.posting import posting_crud
from app.models.accounting.account import Account as AccountModel
from app.models.accounting.classification import Classification as ClassificationModel
from app.schemas.accounting.account_summary import (
    AccountBalanceSummary,
    AccountSummary,
    AccountSummaryRequest,
    AccountTypeBalance,
)
from app.schemas.accounting.classification import ClassificationKind
from app.schemas.base import CurrencyCode
from app.services.accounting import account_balance_service, exchange_rate_service
from app.utils import utils


def _get_type_balances(
    *,
    accounts_db: list[AccountModel],
    classifications_db: list[ClassificationModel],
    use_counts: list[Row],
    unvalued_sums: list[Row],
    base_currency_rates: dict[CurrencyCode, Decimal],
    base_minor_units: int,
) -> list[AccountTypeBalance]:
    account_use_counts: dict[UUID, int] = {use_count.account_id: use_count.use_count for use_count in use_counts}
    type_names: dict[UUID, str] = {
        classification_db.id: classification_db.name for classification_db in classifications_db
    }
    type_accounts_db: dict[UUID, list[AccountModel]] = {}
    type_use_counts: dict[UUID, int] = {}
    for account_db in accounts_db:
        if account_db.classification_id not in type_names:
            continue

        type_accounts_db.setdefault(account_db.classification_id, []).append(account_db)
        type_use_counts[account_db.classification_id] = type_use_counts.get(
            account_db.classification_id, 0
        ) + account_use_counts.get(account_db.id, 0)

    classification_ids: list[UUID] = sorted(
        type_accounts_db,
        key=lambda classification_id: (
            -type_use_counts[classification_id],
            type_names[classification_id].lower(),
            classification_id,
        ),
    )
    type_balances: list[AccountTypeBalance] = []
    for classification_id in classification_ids:
        balance_summary: AccountBalanceSummary = account_balance_service.get_balance_summary(
            accounts_db=type_accounts_db[classification_id],
            unvalued_sums=unvalued_sums,
            base_currency_rates=base_currency_rates,
            base_minor_units=base_minor_units,
        )
        type_balances.append(AccountTypeBalance(**dict(balance_summary), classification_id=classification_id))

    return type_balances


async def get_account_summary(*, db: AsyncSession, request: AccountSummaryRequest, user_id: UUID) -> AccountSummary:
    recent_use_dates: tuple[date, date] = utils.get_recent_use_dates(today=datetime.now(UTC).date())
    base_minor_units: int = await account_balance_service.get_base_minor_units(db=db, user_id=user_id)
    active_accounts_db: list[AccountModel] = await account_crud.get_active_money_accounts(db=db, user_id=user_id)
    filtered_accounts_db: list[AccountModel] = await account_crud.get_money_accounts(
        db=db, request=request, user_id=user_id
    )
    active_account_ids: list[UUID] = [account_db.id for account_db in active_accounts_db]
    account_ids: set[UUID] = set(active_account_ids)
    account_ids.update(account_db.id for account_db in filtered_accounts_db)
    unvalued_sums: list[Row] = await posting_crud.get_unvalued_sums(db=db, account_ids=list(account_ids))
    if len(unvalued_sums) > 0:
        base_currency_rates: dict[CurrencyCode, Decimal] = await exchange_rate_service.get_base_currency_rates(
            db=db, user_id=user_id
        )
    else:
        base_currency_rates: dict[CurrencyCode, Decimal] = {}

    use_counts: list[Row] = await account_crud.get_use_counts(
        db=db, user_id=user_id, account_ids=active_account_ids, recent_use_dates=recent_use_dates
    )
    classifications_db: list[ClassificationModel] = await classification_crud.get_user_classifications(
        db=db, user_id=user_id, kind=ClassificationKind.MONEY_ACCOUNT
    )

    account_summary = AccountSummary(
        total=account_balance_service.get_balance_summary(
            accounts_db=active_accounts_db,
            unvalued_sums=unvalued_sums,
            base_currency_rates=base_currency_rates,
            base_minor_units=base_minor_units,
        ),
        filtered=account_balance_service.get_balance_summary(
            accounts_db=filtered_accounts_db,
            unvalued_sums=unvalued_sums,
            base_currency_rates=base_currency_rates,
            base_minor_units=base_minor_units,
        ),
        types=_get_type_balances(
            accounts_db=active_accounts_db,
            classifications_db=classifications_db,
            use_counts=use_counts,
            unvalued_sums=unvalued_sums,
            base_currency_rates=base_currency_rates,
            base_minor_units=base_minor_units,
        ),
    )
    return account_summary
