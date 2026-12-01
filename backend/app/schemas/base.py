from decimal import Decimal
from enum import Enum
from typing import Annotated, TypeAlias

from pydantic import Field, StringConstraints


class EntityStatusType(str, Enum):
    ACTIVE = "ACTIVE"
    DELETED = "DELETED"


class ListOrderType(str, Enum):
    NAME = "name"
    RECENT_USE = "recent_use"


AMOUNT_MAX_DIGITS: int = 15

CurrencyCode: TypeAlias = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
RequestAmount: TypeAlias = Annotated[Decimal, Field(gt=Decimal("0"), max_digits=AMOUNT_MAX_DIGITS)]
TransactionComment: TypeAlias = Annotated[str, StringConstraints(min_length=1, max_length=256)]
