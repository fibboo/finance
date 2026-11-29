from datetime import date, datetime, UTC
from decimal import Decimal
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.configs.logging_settings import get_logger
from app.crud.accounting.currency import currency_crud
from app.crud.user.user import user_crud
from app.exceptions.conflict_409 import BaseCurrencyNotSet
from app.exceptions.not_fount_404 import EntityNotFound
from app.exceptions.unprocessable_422 import AmountPrecisionExceeded
from app.models.accounting.currency import Currency as CurrencyModel
from app.models.user.user import User as UserModel
from app.schemas.accounting.currency import Currency, CurrencyItem
from app.schemas.base import AMOUNT_MAX_DIGITS, CurrencyCode
from app.utils import utils

logger = get_logger(logger_name=__name__)


async def get_currency(*, db: AsyncSession, code: CurrencyCode) -> Currency:
    currency_db: CurrencyModel | None = await currency_crud.get_or_none(db=db, code=code)
    if currency_db is None:
        raise EntityNotFound(entity=CurrencyModel, search_params={"code": code}, logger=logger)

    currency: Currency = Currency.model_validate(currency_db)
    return currency


async def get_base_currency(*, db: AsyncSession, user_id: UUID) -> Currency:
    user_db: UserModel | None = await user_crud.get_or_none(db=db, id=user_id)
    if user_db is None:
        raise EntityNotFound(entity=UserModel, search_params={"id": user_id}, logger=logger)

    if user_db.base_currency is None:
        raise BaseCurrencyNotSet(user_id=user_id, logger=logger)

    base_currency: Currency = await get_currency(db=db, code=user_db.base_currency)
    return base_currency


async def get_currencies(*, db: AsyncSession, user_id: UUID) -> list[CurrencyItem]:
    recent_use_dates: tuple[date, date] = utils.get_recent_use_dates(today=datetime.now(UTC).date())
    currencies_db: list[CurrencyModel] = await currency_crud.get_currencies_by_recent_use(
        db=db, user_id=user_id, recent_use_dates=recent_use_dates
    )
    currencies: list[CurrencyItem] = [
        CurrencyItem(key=currency_db.code, label=currency_db.name, minor_units=currency_db.minor_units)
        for currency_db in currencies_db
    ]
    return currencies


def is_within_minor_units(*, amount: Decimal, minor_units: int) -> bool:
    is_within_precision: bool = utils.round_to_minor_units(amount=amount, minor_units=minor_units) == amount
    return is_within_precision


def get_amount_precision_message(*, field: str, currency: CurrencyCode, minor_units: int) -> str:
    message: str = f"{field} has more than {minor_units} decimal places for {currency}"
    return message


def get_max_integer_digits(*, minor_units: int) -> int:
    max_integer_digits: int = AMOUNT_MAX_DIGITS - minor_units
    return max_integer_digits


def validate_amount_precision(*, field: str, amount: Decimal | None, currency: CurrencyCode, minor_units: int) -> None:
    if amount is None:
        return

    is_within_precision: bool = is_within_minor_units(amount=amount, minor_units=minor_units)
    if not is_within_precision:
        message: str = get_amount_precision_message(field=field, currency=currency, minor_units=minor_units)
        raise AmountPrecisionExceeded(message=message, amount=amount, logger=logger)
