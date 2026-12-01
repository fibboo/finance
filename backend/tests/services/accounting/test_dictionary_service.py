from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.accounting.currency import CurrencyItem
from app.schemas.accounting.dictionary import AccountingDictionaries
from app.schemas.dictionary import DictionaryItem
from app.services.accounting import dictionary_service


async def test_get_accounting_dictionaries(db: AsyncSession):
    # Act
    dictionaries: AccountingDictionaries = await dictionary_service.get_accounting_dictionaries(db=db)

    # Assert
    # the currencies come from the rows the engine fixture inserts, in the positions the currency position revision sets
    assert dictionaries.currencies == [
        CurrencyItem(key="USD", label="US Dollar", minor_units=2),
        CurrencyItem(key="EUR", label="Euro", minor_units=2),
        CurrencyItem(key="RSD", label="Serbian Dinar", minor_units=2),
        CurrencyItem(key="GEL", label="Georgian Lari", minor_units=2),
        CurrencyItem(key="TRY", label="Turkish Lira", minor_units=2),
        CurrencyItem(key="RUB", label="Russian Ruble", minor_units=2),
        CurrencyItem(key="JPY", label="Japanese Yen", minor_units=0),
        CurrencyItem(key="KWD", label="Kuwaiti Dinar", minor_units=3),
    ]
    assert dictionaries.transaction_types == [
        DictionaryItem(key="EXPENSE", label="Expense"),
        DictionaryItem(key="INCOME", label="Income"),
        DictionaryItem(key="TRANSFER", label="Transfer"),
        DictionaryItem(key="ADJUSTMENT", label="Adjustment"),
    ]
    assert dictionaries.transaction_orders == [
        DictionaryItem(key="transaction_date:desc", label="Newest first"),
        DictionaryItem(key="transaction_date:asc", label="Oldest first"),
        DictionaryItem(key="base_currency_amount:desc", label="Largest first"),
        DictionaryItem(key="base_currency_amount:asc", label="Smallest first"),
    ]
    assert dictionaries.import_columns == [
        DictionaryItem(key="TYPE", label="Type"),
        DictionaryItem(key="DATE", label="Date"),
        DictionaryItem(key="FROM", label="From"),
        DictionaryItem(key="TO", label="To"),
        DictionaryItem(key="AMOUNT", label="Amount"),
        DictionaryItem(key="CURRENCY", label="Currency"),
        DictionaryItem(key="TO_AMOUNT", label="To amount"),
        DictionaryItem(key="TO_CURRENCY", label="To currency"),
        DictionaryItem(key="BASE_AMOUNT", label="Base amount"),
        DictionaryItem(key="INCOME_MONTH", label="Income month"),
        DictionaryItem(key="LOCATION", label="Location"),
        DictionaryItem(key="COMMENT", label="Comment"),
    ]
    assert dictionaries.import_entity_kinds == [
        DictionaryItem(key="MONEY_ACCOUNT", label="Money account"),
        DictionaryItem(key="CATEGORY", label="Category"),
        DictionaryItem(key="INCOME_SOURCE", label="Income source"),
        DictionaryItem(key="LOCATION", label="Location"),
    ]
    assert dictionaries.import_match_issues == [
        DictionaryItem(key="AMBIGUOUS", label="Several matches"),
        DictionaryItem(key="CURRENCY_MISMATCH", label="Other currency"),
        DictionaryItem(key="DELETED", label="Deleted"),
        DictionaryItem(key="CURRENCY_CONFLICT", label="Conflicting currencies"),
        DictionaryItem(key="UNASSIGNED", label="Not assigned"),
    ]
    assert dictionaries.import_statuses == [
        DictionaryItem(key="REVIEW", label="In review"),
        DictionaryItem(key="PREVIEWING", label="Previewing"),
        DictionaryItem(key="APPLYING", label="Applying"),
        DictionaryItem(key="APPLIED", label="Applied"),
        DictionaryItem(key="CANCELLED", label="Cancelled"),
    ]
