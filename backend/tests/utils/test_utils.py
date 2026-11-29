from datetime import datetime
from decimal import Decimal

import pytest

from app.schemas.accounting.transaction import (
    Order,
    OrderDirectionType,
    OrderFieldType,
    TransactionRequest,
    TransactionType,
)
from app.schemas.base import EntityStatusType
from app.utils import utils


def test_hash_equality():
    req1 = TransactionRequest(
        page=2,
        size=30,
        orders=[Order(field=OrderFieldType.TRANSACTION_DATE, ordering=OrderDirectionType.DESC)],
        base_currency_amount_from=Decimal("100.00"),
        base_currency_amount_to=Decimal("200.00"),
        date_from=datetime(2025, 1, 1),
        date_to=datetime(2025, 1, 31),
        transaction_types=[TransactionType.TRANSFER],
        statuses=[EntityStatusType.ACTIVE],
    )
    req2 = TransactionRequest(
        page=2,
        size=30,
        orders=[Order(field=OrderFieldType.TRANSACTION_DATE, ordering=OrderDirectionType.DESC)],
        base_currency_amount_from=Decimal("100.00"),
        base_currency_amount_to=Decimal("200.00"),
        date_from=datetime(2025, 1, 1),
        date_to=datetime(2025, 1, 31),
        transaction_types=[TransactionType.TRANSFER],
        statuses=[EntityStatusType.ACTIVE],
    )
    assert hash(req1) == hash(req2)


def test_hash_inequality():
    req1 = TransactionRequest(page=2, size=30)
    req2 = TransactionRequest(page=3, size=30)
    assert hash(req1) != hash(req2)


def test_hash_after_mutation():
    req = TransactionRequest(page=2, size=30)
    initial_hash = hash(req)
    # Modify the orders list
    req.orders.append(Order(field=OrderFieldType.CREATED_AT, ordering=OrderDirectionType.DESC))
    new_hash = hash(req)
    assert initial_hash != new_hash


def test_hash_secret():
    # Act
    secret_hash: str = utils.hash_secret(secret="one_time_code")

    # Assert
    assert secret_hash == "03b411ef0f044a8472f1b7de95e53f992c9bf7131f6c15cc7a29c83f2a09f91c"


# 14200.00 over 5298.51 is 2.6799987166..., kept to 10 places
@pytest.mark.parametrize(
    "balance, base_balance, expected_base_currency_rate",
    [
        (Decimal("14200.00"), Decimal("5298.51"), "2.6799987166"),
        (Decimal("100.00"), Decimal("100.00"), "1.0000000000"),
        (Decimal("-50.00"), Decimal("-100.00"), "0.5000000000"),
        (Decimal("0"), Decimal("0"), "0"),
        (Decimal("0"), Decimal("12.50"), "0"),
        (Decimal("250.00"), Decimal("0"), "0"),
    ],
    ids=["other_currency", "base_currency", "negative_balance", "empty_account", "no_balance", "no_base_balance"],
)
def test_get_base_currency_rate(balance: Decimal, base_balance: Decimal, expected_base_currency_rate: str):
    # Act
    base_currency_rate: Decimal = utils.get_base_currency_rate(balance=balance, base_balance=base_balance)

    # Assert
    assert str(base_currency_rate) == expected_base_currency_rate


@pytest.mark.parametrize(
    "amount, minor_units, expected_rounded_amount",
    [
        (Decimal("1046.7"), 2, "1046.70"),
        (Decimal("0"), 2, "0.00"),
        (Decimal("2.345"), 2, "2.34"),
        (Decimal("2.355"), 2, "2.36"),
        (Decimal("-5298.5074"), 2, "-5298.51"),
        (Decimal("0"), 0, "0"),
        (Decimal("2.5"), 0, "2"),
        (Decimal("3.5"), 0, "4"),
        (Decimal("1046.7"), 0, "1047"),
        (Decimal("0"), 3, "0.000"),
        (Decimal("2.3445"), 3, "2.344"),
        (Decimal("2.3455"), 3, "2.346"),
        (Decimal("1046.7"), 3, "1046.700"),
    ],
    ids=[
        "two_one_decimal",
        "two_zero",
        "two_half_down_to_even",
        "two_half_up_to_even",
        "two_negative",
        "zero_zero",
        "zero_half_down_to_even",
        "zero_half_up_to_even",
        "zero_one_decimal",
        "three_zero",
        "three_half_down_to_even",
        "three_half_up_to_even",
        "three_one_decimal",
    ],
)
def test_round_to_minor_units(amount: Decimal, minor_units: int, expected_rounded_amount: str):
    # Act
    rounded_amount: Decimal = utils.round_to_minor_units(amount=amount, minor_units=minor_units)

    # Assert
    assert str(rounded_amount) == expected_rounded_amount
