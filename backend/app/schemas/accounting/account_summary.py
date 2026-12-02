from decimal import Decimal
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, StringConstraints

from app.schemas.accounting.summary import CurrencyRate
from app.schemas.base import EntityStatusType


class AccountSummaryRequest(BaseModel):
    search_term: Annotated[str, StringConstraints(min_length=3)] | None = None
    classification_ids: list[UUID] = []
    statuses: list[EntityStatusType] = [EntityStatusType.ACTIVE]


class AccountBalanceSummary(BaseModel):
    account_count: int
    total_balance: Decimal
    estimated_total_balance: Decimal | None
    has_unvalued_balance: bool
    estimate_rates: list[CurrencyRate]


class AccountTypeBalance(AccountBalanceSummary):
    classification_id: UUID


class AccountSummary(BaseModel):
    total: AccountBalanceSummary
    filtered: AccountBalanceSummary
    types: list[AccountTypeBalance]
